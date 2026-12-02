import { getPersona, type Persona } from "../personas/roles";
import { generateTurn } from "./llm-adapter";
import type { Turn, TranscriptEntry, AgentTurnEntry, UserMessageEntry } from "./turn-schema";
import * as persistence from "./persistence";
import {
  buildPromptContext,
  shouldCreateEpisode,
  summarizeEpisode,
  type Episode,
  type PromptContext,
} from "./episode-memory";
import { suggestPersonaForInput } from "./routing";

export type EndReason = "cap" | "all_verdicts" | "ask_user";

export interface SessionResult {
  sessionId: string;
  transcript: TranscriptEntry[];
  endReason: EndReason;
}

export type GenerateTurnFn = (
  persona: Persona,
  transcript: TranscriptEntry[],
  pitch: string,
  opts?: { closing?: boolean },
  context?: PromptContext,
) => Promise<Turn>;

export interface RunSessionOptions {
  /** Hard cap on total agent turns, enforced in code regardless of model output. */
  maxTurns?: number;
  onTurn?: (entry: TranscriptEntry) => void;
  /** Injectable for testing without hitting a real OpenRouter call. Defaults to the real adapter. */
  generateTurnFn?: GenerateTurnFn;
  /**
   * Fires as soon as the session row exists, before the turn loop runs.
   * Lets a caller (e.g. an API route) return the sessionId to the client
   * immediately instead of awaiting the full — potentially many-turn —
   * debate to complete.
   */
  onSessionCreated?: (sessionId: string) => void;
}

const DEFAULT_MAX_TURNS = 20;

function countAgentTurns(transcript: TranscriptEntry[]): number {
  return transcript.filter((e) => e.type === "agent_turn").length;
}

function isAgentTurn(e: TranscriptEntry): e is AgentTurnEntry {
  return e.type === "agent_turn";
}

/**
 * Deterministic turn scheduler: plain code decides who speaks next and
 * when to stop. The LLM only ever decides what a persona says and its
 * requested action — never whose turn it is or whether the loop continues.
 *
 * Every turn is persisted immediately as it happens (not batched), and a
 * pause for `ask_user` is a durable status transition, not an in-memory
 * wait — this function returns, it never blocks on the answer.
 *
 * Episodic memory: after each full round of agent turns, the transcript
 * segment is compressed into a structured episode summary. Subsequent
 * prompts receive the compressed episodes plus a small window of raw
 * recent turns, keeping context bounded as debates grow long.
 */
async function runLoop(
  sessionId: string,
  pitch: string,
  personas: Persona[],
  maxTurns: number,
  transcript: TranscriptEntry[],
  startPersonaIndex: number,
  generate: GenerateTurnFn,
  onTurn?: (entry: TranscriptEntry) => void,
  loadedEpisodes: Episode[] = [],
): Promise<SessionResult> {
  const episodes: Episode[] = [...loadedEpisodes];
  let lastEpisodeEndSeqNo = episodes.length > 0 ? episodes[episodes.length - 1].endSeqNo : -1;

  const verdictGiven = new Set<string>(
    transcript
      .filter(isAgentTurn)
      .filter((e) => e.turn.action === "final_verdict")
      .map((e) => e.personaId),
  );
  let seqNo = transcript.length;
  let pendingQuestion: string | null = null;

  const getTurnContext = (): PromptContext => buildPromptContext(transcript, episodes);

  const maybeCreateEpisode = async () => {
    if (!shouldCreateEpisode(transcript, personas, lastEpisodeEndSeqNo)) return;

    const startSeqNo = lastEpisodeEndSeqNo + 1;
    const endSeqNo = transcript.length - 1;
    try {
      const summary = await summarizeEpisode(transcript, personas, startSeqNo, endSeqNo);
      await persistence.saveEpisode(sessionId, startSeqNo, endSeqNo, summary);
      episodes.push({
        id: -1, // not used for in-memory context
        sessionId,
        startSeqNo,
        endSeqNo,
        summary,
        createdAt: new Date(),
      });
      lastEpisodeEndSeqNo = endSeqNo;
    } catch (error) {
      // Summarization is a best-effort optimization: if it fails, fall back
      // to passing the full recent window and try again next round.
      console.warn("Episode summarization failed, continuing without it:", error);
    }
  };

  const takeTurn = async (
    persona: Persona,
    turnOpts: { closing?: boolean } = {},
  ): Promise<AgentTurnEntry> => {
    const context = getTurnContext();
    const turn = await generate(persona, transcript, pitch, turnOpts, context);
    const entry: AgentTurnEntry = {
      type: "agent_turn",
      personaId: persona.id,
      personaName: persona.name,
      turn,
    };
    transcript.push(entry);
    await persistence.appendEvent(sessionId, seqNo++, {
      personaId: persona.id,
      type: "agent_turn",
      payload: turn,
    });
    onTurn?.(entry);

    // Track the latest question, but don't pause mid-round — let every
    // panelist respond before we stop for the user (this prevents one
    // panelist from monopolizing the conversation with repeated questions).
    if (entry.turn.action === "ask_user" && entry.turn.question) {
      pendingQuestion = entry.turn.question;
    }

    return entry;
  };

  // Reserve room for one closing round (at most one turn per persona) so the
  // forced-verdict pass below can never push total turns past maxTurns —
  // the cap is on total agent turns, not on "normal" rounds alone.
  const closingRoundBudget = personas.length;

  // Checked once before every turn (not just once per round) so calling on
  // a panelist reaches them within one turn's latency, not up to a full
  // rotation's worth. A hit overrides the scheduled speaker for this slot;
  // the scheduled persona simply speaks in a later slot instead of losing
  // their turn outright.
  const checkDirective = async (): Promise<Persona | undefined> => {
    const directive = await persistence.consumeDirective(sessionId);
    if (!directive) return undefined;
    const addressed = directive.personaId ? personas.find((p) => p.id === directive.personaId) : undefined;
    const entry: UserMessageEntry = {
      type: "user_message",
      text: directive.text,
      addressedPersonaId: addressed?.id ?? null,
      addressedPersonaName: addressed?.name ?? null,
    };
    transcript.push(entry);
    await persistence.appendEvent(sessionId, seqNo++, {
      personaId: null,
      type: "user_message",
      payload: { text: entry.text, addressedPersonaId: entry.addressedPersonaId, addressedPersonaName: entry.addressedPersonaName },
    });
    onTurn?.(entry);
    return addressed;
  };

  let nextIndex = startPersonaIndex;
  while (countAgentTurns(transcript) + closingRoundBudget <= maxTurns) {
    for (let i = 0; i < personas.length; i++) {
      if (countAgentTurns(transcript) + closingRoundBudget > maxTurns) break;

      const called = await checkDirective();
      const persona = called ?? personas[(nextIndex + i) % personas.length];

      const entry = await takeTurn(persona);

      if (entry.turn.action === "final_verdict") {
        verdictGiven.add(persona.id);
      }
    }
    nextIndex = 0; // only the first (possibly resumed) round starts mid-rotation

    await maybeCreateEpisode();

    if (verdictGiven.size === personas.length) {
      await persistence.updateSessionStatus(sessionId, "complete", null);
      return { sessionId, transcript, endReason: "all_verdicts" };
    }

    // Only pause after every panelist has had a chance to speak this round.
    if (pendingQuestion) {
      await persistence.updateSessionStatus(sessionId, "paused_for_user", pendingQuestion);
      return { sessionId, transcript, endReason: "ask_user" };
    }
  }

  // Cap reached: force one closing round for any persona without a verdict
  // yet, bounded by the reserved budget above so total agent turns never
  // exceed maxTurns regardless of what the model returns — that's what
  // makes the cap an actual hard cap (research/PITFALLS.md #2).
  for (const persona of personas) {
    if (verdictGiven.has(persona.id)) continue;
    if (countAgentTurns(transcript) >= maxTurns) break;
    await takeTurn(persona, { closing: true });
  }

  if (pendingQuestion) {
    await persistence.updateSessionStatus(sessionId, "paused_for_user", pendingQuestion);
    return { sessionId, transcript, endReason: "ask_user" };
  }

  await persistence.updateSessionStatus(sessionId, "complete", null);
  return { sessionId, transcript, endReason: "cap" };
}

export async function runSession(
  userId: string,
  pitch: string,
  personaIds: string[],
  opts: RunSessionOptions = {},
): Promise<SessionResult> {
  const maxTurns = opts.maxTurns ?? DEFAULT_MAX_TURNS;
  const generate = opts.generateTurnFn ?? generateTurn;
  const personas = personaIds.map(getPersona);

  const sessionId = await persistence.createSession(userId, pitch, personaIds, maxTurns);
  opts.onSessionCreated?.(sessionId);

  return runLoop(sessionId, pitch, personas, maxTurns, [], 0, generate, opts.onTurn, []);
}

export interface ResumeSessionOptions {
  onTurn?: (entry: TranscriptEntry) => void;
  generateTurnFn?: GenerateTurnFn;
  /**
   * Fires once ownership is verified and the session is successfully
   * claimed — before the turn loop runs. Same purpose as
   * RunSessionOptions.onSessionCreated: lets a caller (e.g. an API route)
   * confirm the resume was accepted without awaiting the full remaining
   * debate to complete.
   */
  onResumed?: () => void;
}

/**
 * Resumes a paused session from a completely fresh process: everything
 * needed is loaded from Postgres, nothing is carried over in memory from
 * the original run. Guarded by claimPausedSession so two concurrent
 * resume attempts on the same session can't both proceed.
 */
export async function resumeSession(
  sessionId: string,
  answer: string,
  userId: string,
  opts: ResumeSessionOptions = {},
): Promise<SessionResult> {
  // Ownership is checked BEFORE claiming, not after: claimPausedSession
  // mutates status away from "paused_for_user", and there's no path back to
  // it except through the normal turn loop. Checking after the claim would
  // mean a wrong-user request permanently strands the session — "running"
  // forever, claimable by no one, since nothing is actually left running it.
  const { session } = await persistence.loadSessionState(sessionId);
  if (session.userId !== userId) {
    throw new Error(`Session ${sessionId} does not belong to user ${userId}.`);
  }

  const claimed = await persistence.claimPausedSession(sessionId);
  if (!claimed) {
    throw new Error(
      `Session ${sessionId} is not awaiting an answer (already resumed, complete, or never paused).`,
    );
  }
  opts.onResumed?.();

  const { transcript } = await persistence.loadSessionState(sessionId);
  const loadedEpisodes = await persistence.getEpisodesForSession(sessionId);
  const personas = session.personaIds.map(getPersona);
  const generate = opts.generateTurnFn ?? generateTurn;

  // Route the answer to the panelist the user is asking for, if it's clear
  // from the text (e.g. "I want the marketing view"). Falls back to the
  // panelist who asked the question, then normal rotation.
  const routedId = await suggestPersonaForInput(answer, personas);
  const askingEntry = [...transcript].reverse().find(isAgentTurn);
  const startPersonaIndex = routedId
    ? Math.max(0, personas.findIndex((p) => p.id === routedId))
    : askingEntry
      ? Math.max(0, personas.findIndex((p) => p.id === askingEntry.personaId))
      : 0;

  const userEntry: TranscriptEntry = { type: "user_answer", answer };
  transcript.push(userEntry);
  await persistence.appendEvent(sessionId, transcript.length - 1, {
    personaId: null,
    type: "user_answer",
    payload: { answer },
  });
  opts.onTurn?.(userEntry);

  return runLoop(
    sessionId,
    session.pitch,
    personas,
    session.maxTurns,
    transcript,
    startPersonaIndex,
    generate,
    opts.onTurn,
    loadedEpisodes,
  );
}
