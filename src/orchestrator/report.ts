import * as persistence from "./persistence";
import { generateNextSteps } from "./next-steps";
import type { TranscriptEntry, AgentTurnEntry } from "./turn-schema";

export type Recommendation = "validated" | "concerns" | "rejected";
export type OverallRecommendation = Recommendation | "no_verdict";

export interface RoleVerdict {
  personaId: string;
  personaName: string;
  recommendation: Recommendation;
  reasoning: string;
}

export interface Scorecard {
  validatedCount: number;
  concernsCount: number;
  rejectedCount: number;
  overallRecommendation: OverallRecommendation;
}

export interface ReportNextStep {
  action: string;
  concernReferenced: string;
}

export interface Report {
  sessionId: string;
  pitch: string;
  perRoleVerdicts: RoleVerdict[];
  scorecard: Scorecard;
  nextSteps: ReportNextStep[];
  transcript: TranscriptEntry[];
}

function isAgentTurn(e: TranscriptEntry): e is AgentTurnEntry {
  return e.type === "agent_turn";
}

function extractVerdicts(transcript: TranscriptEntry[]): RoleVerdict[] {
  const verdicts: RoleVerdict[] = [];
  for (const entry of transcript.filter(isAgentTurn)) {
    if (entry.turn.action !== "final_verdict" || !entry.turn.verdict) continue;
    verdicts.push({
      personaId: entry.personaId,
      personaName: entry.personaName,
      recommendation: entry.turn.verdict.recommendation,
      reasoning: entry.turn.verdict.reasoning,
    });
  }
  return verdicts;
}

/**
 * Deterministic — no LLM call. Tie-broken toward the more cautious outcome
 * (rejected > concerns > validated) so an ambiguous split never rounds up
 * to a falsely reassuring overall recommendation.
 *
 * Zero verdicts (every persona hit the cap without ever concluding) is its
 * own outcome, "no_verdict" — NOT a tie that resolves to "rejected". A
 * session where nobody actually reached a conclusion is a different, and
 * differently actionable, situation than one where the panel positively
 * rejected the idea, and reporting the latter would be misleading.
 */
export function computeScorecard(verdicts: RoleVerdict[]): Scorecard {
  const validatedCount = verdicts.filter((v) => v.recommendation === "validated").length;
  const concernsCount = verdicts.filter((v) => v.recommendation === "concerns").length;
  const rejectedCount = verdicts.filter((v) => v.recommendation === "rejected").length;

  if (verdicts.length === 0) {
    return { validatedCount, concernsCount, rejectedCount, overallRecommendation: "no_verdict" };
  }

  const counts: [Recommendation, number][] = [
    ["rejected", rejectedCount],
    ["concerns", concernsCount],
    ["validated", validatedCount],
  ];
  const maxVotes = Math.max(rejectedCount, concernsCount, validatedCount);
  const overallRecommendation = counts.find(([, count]) => count === maxVotes)![0];

  return { validatedCount, concernsCount, rejectedCount, overallRecommendation };
}

function extractConcerns(transcript: TranscriptEntry[]): string[] {
  return transcript.filter(isAgentTurn).map((e) => e.turn.concern);
}

export async function generateReport(sessionId: string): Promise<Report> {
  const { session, transcript } = await persistence.loadSessionState(sessionId);

  if (session.status !== "complete") {
    throw new Error(
      `Session ${sessionId} is not complete (status: ${session.status}) — cannot generate a report ` +
        "for a session still in progress or awaiting an answer.",
    );
  }

  const perRoleVerdicts = extractVerdicts(transcript);
  const scorecard = computeScorecard(perRoleVerdicts);

  const concerns = extractConcerns(transcript);
  const rawNextSteps = await generateNextSteps(session.pitch, concerns);
  const nextSteps: ReportNextStep[] = rawNextSteps.map((step) => ({
    action: step.action,
    concernReferenced: concerns[step.concernIndex],
  }));

  await persistence.saveReport(sessionId, { perRoleVerdicts, scorecard, nextSteps });

  return {
    sessionId,
    pitch: session.pitch,
    perRoleVerdicts,
    scorecard,
    nextSteps,
    transcript,
  };
}
