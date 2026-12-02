import { z } from "zod";
import { generateObject } from "ai";
import { getOpenRouter } from "./provider";
import { ROLE_LIBRARY } from "../personas/roles";

// concernIndex is a plain z.number(), not z.number().int(): Anthropic's
// structured-output backend (via OpenRouter) rejects integer-typed JSON
// schemas that carry minimum/maximum constraints outright ("properties
// maximum, minimum are not supported") — and zod's .int() itself emits
// those bounds when converted to JSON Schema, not just an explicit .min()/
// .max(). Both integer-ness and range validation happen in application
// code below instead — the schema only guarantees "a number."
const NextStepsSchema = z.object({
  steps: z
    .array(
      z.object({
        action: z.string().min(1),
        concernIndex: z.number(),
      }),
    )
    .min(1),
});

export interface NextStep {
  action: string;
  concernIndex: number;
}

/**
 * Turns the concerns actually captured during a debate into concrete next
 * steps. Each step MUST cite a concernIndex from the provided list — the
 * model is not asked to summarize or invent concerns, only to propose an
 * action addressing one that was actually raised (research/PITFALLS.md #5).
 */
export async function generateNextSteps(pitch: string, concerns: string[]): Promise<NextStep[]> {
  if (concerns.length === 0) return [];

  const openrouter = getOpenRouter();
  const concernList = concerns.map((c, i) => `[${i}] ${c}`).join("\n\n");

  const { object } = await generateObject({
    // Not a persona turn — reuse one existing model rather than adding a
    // dedicated "synthesis model" config for a single non-persona call.
    model: openrouter(ROLE_LIBRARY[0].model),
    schema: NextStepsSchema,
    system:
      "You turn a list of concerns raised during a startup idea review into a concrete action plan. " +
      "You do not invent new concerns and you do not paraphrase around the list — every step you " +
      "produce must address one specific concern from the numbered list you're given, referenced by " +
      "its index.",
    prompt: [
      `The pitch: ${pitch}`,
      `Concerns raised during the review, numbered:\n${concernList}`,
      "Produce 3-6 concrete, actionable next steps. Each step's concernIndex MUST be the number of " +
        "the concern from the list above that it addresses. Do not leave concernIndex out and do not " +
        "invent an index outside the given list.",
    ].join("\n\n"),
  });

  // The schema guarantees a number, not an in-range integer index — a model
  // can still emit an out-of-range, negative, or non-integer value, so
  // validate before trusting it (see the schema comment above for why these
  // checks live here instead of in the schema).
  const valid = object.steps.filter(
    (step) =>
      Number.isInteger(step.concernIndex) &&
      step.concernIndex >= 0 &&
      step.concernIndex < concerns.length,
  );
  const dropped = object.steps.length - valid.length;
  if (dropped > 0) {
    console.warn(`generateNextSteps: dropped ${dropped} step(s) with an out-of-range concernIndex`);
  }
  return valid;
}
