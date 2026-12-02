import { eq, and, asc, desc, isNotNull } from "drizzle-orm";
import { db } from "../db/client";
import { sessions, events, episodes, reports } from "../db/schema";
import { getPersona } from "../personas/roles";
import type { Turn, TranscriptEntry } from "./turn-schema";
import type { Episode, EpisodeSummary } from "./episode-memory";

export type SessionStatus = "running" | "paused_for_user" | "complete";

export interface SessionRow {
  id: string;
  userId: string;
  pitch: string;
  personaIds: string[];
  maxTurns: number;
  status: SessionStatus;
  pendingQuestion: string | null;
  createdAt: Date;
}

const UNIQUE_VIOLATION = "23505";

export async function createSession(
  userId: string,
  pitch: string,
  personaIds: string[],
  maxTurns: number,
): Promise<string> {
  const [row] = await db
    .insert(sessions)
    .values({ userId, pitch, personaIds, maxTurns })
    .returning({ id: sessions.id });
  return row.id;
}

/** Ordered newest first — what a session-history dashboard needs. */
export async function getSessionsForUser(userId: string): Promise<SessionRow[]> {
  const rows = await db
    .select()
    .from(sessions)
    .where(eq(sessions.userId, userId))
    .orderBy(desc(sessions.createdAt));
  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    pitch: row.pitch,
    personaIds: row.personaIds,
    maxTurns: row.maxTurns,
    status: row.status as SessionStatus,
    pendingQuestion: row.pendingQuestion,
    createdAt: row.createdAt,
  }));
}

export async function appendEvent(
  sessionId: string,
  seqNo: number,
  event: { personaId: string | null; type: "agent_turn" | "user_answer" | "user_message"; payload: unknown },
): Promise<void> {
  try {
    await db.insert(events).values({
      sessionId,
      seqNo,
      personaId: event.personaId,
      type: event.type,
      payload: event.payload as object,
    });
  } catch (error: unknown) {
    // A duplicate (sessionId, seqNo) means this event was already recorded
    // (e.g. a retried caller) — treat as already-applied, not a failure.
    const code = (error as { code?: string } | undefined)?.code;
    if (code !== UNIQUE_VIOLATION) throw error;
  }
}

export async function updateSessionStatus(
  sessionId: string,
  status: SessionStatus,
  pendingQuestion: string | null,
): Promise<void> {
  await db
    .update(sessions)
    .set({ status, pendingQuestion, updatedAt: new Date() })
    .where(eq(sessions.id, sessionId));
}

export async function loadSessionState(
  sessionId: string,
): Promise<{ session: SessionRow; transcript: TranscriptEntry[] }> {
  const [sessionRow] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
  if (!sessionRow) {
    throw new Error(`Session ${sessionId} not found`);
  }

  const eventRows = await db
    .select()
    .from(events)
    .where(eq(events.sessionId, sessionId))
    .orderBy(asc(events.seqNo));

  const transcript: TranscriptEntry[] = eventRows.map((row) => {
    if (row.type === "agent_turn") {
      const persona = getPersona(row.personaId!);
      return {
        type: "agent_turn" as const,
        personaId: persona.id,
        personaName: persona.name,
        turn: row.payload as Turn,
      };
    }
    if (row.type === "user_message") {
      const payload = row.payload as { text: string; addressedPersonaId: string | null; addressedPersonaName: string | null };
      return { type: "user_message" as const, ...payload };
    }
    return {
      type: "user_answer" as const,
      answer: (row.payload as { answer: string }).answer,
    };
  });

  return {
    session: {
      id: sessionRow.id,
      userId: sessionRow.userId,
      pitch: sessionRow.pitch,
      personaIds: sessionRow.personaIds,
      maxTurns: sessionRow.maxTurns,
      status: sessionRow.status as SessionStatus,
      pendingQuestion: sessionRow.pendingQuestion,
      createdAt: sessionRow.createdAt,
    },
    transcript,
  };
}

/**
 * Atomic compare-and-swap concurrency guard: only one caller can ever win
 * the transition out of `paused_for_user` for a given session. Relies on
 * Postgres's row-level locking for a single UPDATE statement — no advisory
 * locks or external lock library needed at this scale (research/PITFALLS.md #3).
 */
export async function claimPausedSession(sessionId: string): Promise<boolean> {
  const updated = await db
    .update(sessions)
    .set({ status: "running", updatedAt: new Date() })
    .where(and(eq(sessions.id, sessionId), eq(sessions.status, "paused_for_user")))
    .returning({ id: sessions.id });
  return updated.length > 0;
}

/**
 * Records a user "calling on" a panelist. Only takes effect while the
 * session is actively running — a paused session already has its own
 * answer flow, and a complete one has nothing left to interject into.
 */
export async function setDirective(
  sessionId: string,
  text: string,
  personaId: string | null,
): Promise<boolean> {
  const updated = await db
    .update(sessions)
    .set({ directiveText: text, directivePersonaId: personaId, updatedAt: new Date() })
    .where(and(eq(sessions.id, sessionId), eq(sessions.status, "running")))
    .returning({ id: sessions.id });
  return updated.length > 0;
}

/**
 * Atomically claims-and-clears the pending directive, if any, so the turn
 * loop and a concurrent request can never both act on the same one — same
 * compare-and-swap shape as claimPausedSession.
 */
export async function consumeDirective(
  sessionId: string,
): Promise<{ text: string; personaId: string | null } | null> {
  // UPDATE ... RETURNING reflects the row AFTER the SET is applied, so
  // clearing and reading in one statement would hand back the nulls we just
  // wrote instead of the directive itself. SELECT FOR UPDATE first (locking
  // the row against a concurrent claim), then clear — same atomicity as a
  // single CAS statement, but reading the pre-clear values.
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ text: sessions.directiveText, personaId: sessions.directivePersonaId })
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), isNotNull(sessions.directiveText)))
      .for("update");
    if (!row) return null;
    await tx.update(sessions).set({ directiveText: null, directivePersonaId: null }).where(eq(sessions.id, sessionId));
    return { text: row.text!, personaId: row.personaId };
  });
}

export async function saveEpisode(
  sessionId: string,
  startSeqNo: number,
  endSeqNo: number,
  summary: EpisodeSummary,
): Promise<void> {
  try {
    await db.insert(episodes).values({
      sessionId,
      startSeqNo,
      endSeqNo,
      summary: summary as object,
    });
  } catch (error: unknown) {
    // A duplicate (sessionId, endSeqNo) means this episode was already saved
    // (e.g. a retried caller) — treat as already-applied, not a failure.
    const code = (error as { code?: string } | undefined)?.code;
    if (code !== UNIQUE_VIOLATION) throw error;
  }
}

export async function getEpisodesForSession(sessionId: string): Promise<Episode[]> {
  const rows = await db
    .select()
    .from(episodes)
    .where(eq(episodes.sessionId, sessionId))
    .orderBy(asc(episodes.endSeqNo));
  return rows.map((row) => ({
    id: row.id,
    sessionId: row.sessionId,
    startSeqNo: row.startSeqNo,
    endSeqNo: row.endSeqNo,
    summary: row.summary as EpisodeSummary,
    createdAt: row.createdAt,
  }));
}

/** Upserts on sessionId — regenerating a report replaces it, never duplicates. */
export async function saveReport(
  sessionId: string,
  data: { perRoleVerdicts: unknown; scorecard: unknown; nextSteps: unknown },
): Promise<void> {
  await db
    .insert(reports)
    .values({
      sessionId,
      perRoleVerdicts: data.perRoleVerdicts as object,
      scorecard: data.scorecard as object,
      nextSteps: data.nextSteps as object,
    })
    .onConflictDoUpdate({
      target: reports.sessionId,
      set: {
        perRoleVerdicts: data.perRoleVerdicts as object,
        scorecard: data.scorecard as object,
        nextSteps: data.nextSteps as object,
      },
    });
}
