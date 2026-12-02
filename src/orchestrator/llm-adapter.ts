import { generateObject, NoObjectGeneratedError } from "ai";
import { TurnSchema, type Turn, type TranscriptEntry } from "./turn-schema";
import { getOpenRouter } from "./provider";
import { renderPromptContext, type PromptContext } from "./episode-memory";
import type { Persona } from "../personas/roles";

function buildPrompt(
  persona: Persona,
  pitch: string,
  transcript: TranscriptEntry[],
  closing: boolean,
  context?: PromptContext,
): string {
  const last = transcript[transcript.length - 1];
  const calledOn = last?.type === "user_message" && last.addressedPersonaId === persona.id;

  const historySection =
    context && (context.episodeSummaries.length > 0 || context.recentTurns.length > 0)
      ? `Discussion so far:\n${renderPromptContext(context)}`
      : transcript.length > 0
        ? `Discussion so far:\n${transcript
            .map((entry) => {
              if (entry.type === "agent_turn")
                return `${entry.personaName} (${entry.turn.stance}): ${entry.turn.message}`;
              if (entry.type === "user_message") {
                return entry.addressedPersonaName
                  ? `User (to ${entry.addressedPersonaName}): ${entry.text}`
                  : `User: ${entry.text}`;
              }
              return `User: ${entry.answer}`;
            })
            .join("\n\n")}`
        : "No prior turns — you are opening the discussion.";

  return [
    `The pitch being discussed:\n${pitch}`,
    historySection,
    closing
      ? 'This is your closing turn — the discussion has reached its round limit. You MUST set action to "final_verdict" and include a verdict with your recommendation and reasoning. Do not set action to "continue" or "ask_user".'
      : calledOn
        ? "The user just called on you directly, mid-discussion — respond to what they said and to the discussion so far, as your persona."
        : "It's your turn. Respond as your persona, following your instructions exactly.",
  ].join("\n\n");
}

function fallbackTurn(reason: string): Turn {
  return {
    stance: "partial",
    message: `[Unable to produce a valid response: ${reason}]`,
    concern: "This panelist was unable to respond cleanly this turn — treat their absence as a gap in coverage, not as implicit agreement.",
    action: "continue",
    question: null,
    verdict: null,
  };
}

/**
 * Gets one persona's next turn as validated, structured data.
 * Never throws on malformed model output — fails open onto a visible
 * placeholder turn instead (research/PITFALLS.md #5 / #4).
 */
export async function generateTurn(
  persona: Persona,
  transcript: TranscriptEntry[],
  pitch: string,
  opts: { closing?: boolean } = {},
  context?: PromptContext,
): Promise<Turn> {
  const openrouter = getOpenRouter();
  const prompt = buildPrompt(persona, pitch, transcript, opts.closing ?? false, context);
  const model = persona.webSearch
    ? openrouter(persona.model, { plugins: [{ id: "web", max_results: 5 }] })
    : openrouter(persona.model);

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const { object } = await generateObject({
        model,
        schema: TurnSchema,
        system: persona.systemPrompt,
        prompt:
          attempt === 1
            ? prompt
            : `${prompt}\n\nYour previous response did not match the required schema. Respond again, strictly following the schema: include stance, message, concern, action, and question/verdict only when action requires them.`,
      });
      return object;
    } catch (error) {
      const isSchemaFailure =
        NoObjectGeneratedError.isInstance(error) ||
        (error instanceof Error && /schema|validation/i.test(error.message));
      if (!isSchemaFailure || attempt === 2) {
        if (isSchemaFailure) {
          return fallbackTurn("model response did not match the required schema after retry");
        }
        throw error;
      }
      // isSchemaFailure && attempt === 1: loop again for the retry.
    }
  }

  // Unreachable, but keeps the return type honest.
  return fallbackTurn("unexpected adapter state");
}
