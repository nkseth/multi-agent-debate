import { generateObject } from "ai";
import { z } from "zod";
import { getOpenRouter } from "./provider";
import type { Persona } from "../personas/roles";
import type { TranscriptEntry } from "./turn-schema";

export const EpisodeSummarySchema = z.object({
  keyClaims: z.array(
    z.object({
      personaId: z.string(),
      personaName: z.string(),
      claim: z.string(),
      stance: z.enum(["agree", "disagree", "partial"]),
    }),
  ),
  openDisagreements: z.array(
    z.object({
      between: z.array(z.string()),
      topic: z.string(),
    }),
  ),
  unansweredQuestions: z.array(z.string()),
  // Stored as an array rather than a record because strict structured-output
  // providers (Anthropic/Azure via OpenRouter) reject JSON schemas that use
  // propertyNames/additionalProperties for dynamic object keys.
  verdictStatus: z.array(
    z.object({
      personaId: z.string(),
      status: z.enum(["pending", "given"]),
    }),
  ),
  themes: z.array(z.string()),
});

export type EpisodeSummary = z.infer<typeof EpisodeSummarySchema>;

export interface Episode {
  id: number;
  sessionId: string;
  startSeqNo: number;
  endSeqNo: number;
  summary: EpisodeSummary;
  createdAt: Date;
}

export interface PromptContext {
  /** Compressed summaries of earlier rounds. */
  episodeSummaries: EpisodeSummary[];
  /** Raw recent turns kept in full context. */
  recentTurns: TranscriptEntry[];
}

const SUMMARIZER_MODEL = "anthropic/claude-haiku-4.5";
const DEFAULT_MAX_RECENT_TURNS = 6;

function formatTurn(entry: TranscriptEntry): string {
  if (entry.type === "agent_turn") {
    const v = entry.turn.verdict;
    const verdictLine = v ? ` [verdict: ${v.recommendation} — ${v.reasoning}]` : "";
    return `${entry.personaName} (${entry.turn.stance}): ${entry.turn.message}${verdictLine}\nConcern: ${entry.turn.concern}`;
  }
  if (entry.type === "user_message") {
    return entry.addressedPersonaName
      ? `User (to ${entry.addressedPersonaName}): ${entry.text}`
      : `User: ${entry.text}`;
  }
  return `User answer: ${entry.answer}`;
}

function renderEpisodeSummary(summary: EpisodeSummary): string {
  const claims = summary.keyClaims
    .map((c) => `- ${c.personaName} (${c.stance}): ${c.claim}`)
    .join("\n");
  const disagreements = summary.openDisagreements
    .map((d) => `- ${d.between.join(" vs ")}: ${d.topic}`)
    .join("\n");
  const questions = summary.unansweredQuestions.map((q) => `- ${q}`).join("\n");
  const verdicts = summary.verdictStatus
    .map(({ personaId, status }) => `- ${personaId}: ${status}`)
    .join("\n");
  const themes = summary.themes.map((t) => `- ${t}`).join("\n");

  return [
    "Key claims:",
    claims || "- None captured",
    "",
    "Open disagreements:",
    disagreements || "- None captured",
    "",
    "Unanswered questions:",
    questions || "- None",
    "",
    "Verdict status:",
    verdicts || "- None",
    "",
    "Themes:",
    themes || "- None captured",
  ].join("\n");
}

/**
 * True when a full round of agent turns has just completed and we haven't
 * already summarized up to the current point.
 */
export function shouldCreateEpisode(
  transcript: TranscriptEntry[],
  personas: Persona[],
  lastEpisodeEndSeqNo: number,
): boolean {
  const agentTurnCount = transcript.filter((e) => e.type === "agent_turn").length;
  return (
    agentTurnCount > 0 &&
    agentTurnCount % personas.length === 0 &&
    transcript.length - 1 > lastEpisodeEndSeqNo
  );
}

/**
 * Compress a segment of the transcript into a structured episode summary.
 */
export async function summarizeEpisode(
  transcript: TranscriptEntry[],
  personas: Persona[],
  startSeqNo: number,
  endSeqNo: number,
): Promise<EpisodeSummary> {
  const slice = transcript.slice(startSeqNo, endSeqNo + 1);
  const history = slice.map(formatTurn).join("\n\n");

  const openrouter = getOpenRouter();
  const model = openrouter(SUMMARIZER_MODEL);

  const system = `You are a debate transcript summarizer. Compress the provided panel-discussion segment into a structured summary that preserves:
- Each panelist's key claims and overall stance
- Active disagreements between panelists
- Unanswered questions or missing facts
- Who has already rendered a final verdict
- The main themes discussed

Be concise but specific. Name panelists explicitly. Do not lose disagreement or soften critique.`;

  const prompt = [
    "Panelists:",
    personas.map((p) => `- ${p.name} (${p.id}): ${p.bio}`).join("\n"),
    "",
    "Segment to summarize:",
    history,
  ].join("\n");

  const { object } = await generateObject({
    model,
    schema: EpisodeSummarySchema,
    system,
    prompt,
  });

  // Ensure every persona has a verdict entry, defaulting to pending.
  const verdictStatus = object.verdictStatus.filter((v) => personas.some((p) => p.id === v.personaId));
  for (const persona of personas) {
    if (!verdictStatus.some((v) => v.personaId === persona.id)) {
      verdictStatus.push({ personaId: persona.id, status: "pending" });
    }
  }
  object.verdictStatus = verdictStatus;

  return object;
}

/**
 * Build the context that goes into an LLM prompt: compressed episodes for
 * older turns plus the raw recent turns for immediacy.
 */
export function buildPromptContext(
  transcript: TranscriptEntry[],
  episodes: Episode[],
  maxRecentTurns = DEFAULT_MAX_RECENT_TURNS,
): PromptContext {
  const recentTurns = transcript.slice(Math.max(0, transcript.length - maxRecentTurns));
  return {
    episodeSummaries: episodes.map((e) => e.summary),
    recentTurns,
  };
}

/**
 * Format the prompt context as human-readable text for the LLM.
 */
export function renderPromptContext(context: PromptContext): string {
  const parts: string[] = [];

  if (context.episodeSummaries.length > 0) {
    parts.push(
      "=== Earlier discussion (summarized) ===",
      ...context.episodeSummaries.map(
        (summary, index) => `--- Episode ${index + 1} ---\n${renderEpisodeSummary(summary)}`,
      ),
    );
  }

  if (context.recentTurns.length > 0) {
    parts.push(
      "",
      "=== Recent turns ===",
      context.recentTurns.map(formatTurn).join("\n\n"),
    );
  }

  return parts.join("\n");
}
