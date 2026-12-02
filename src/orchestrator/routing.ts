import { generateObject } from "ai";
import { z } from "zod";
import { getOpenRouter } from "./provider";
import type { Persona } from "../personas/roles";

const SuggestionSchema = z.object({
  personaId: z.string().nullable(),
  reason: z.string(),
});

/**
 * Decide which panelist a user's message is aimed at.
 * Returns null when the message is generic and should follow normal rotation.
 * Handles shorthand, typos, and "no, I want the X view" corrections.
 */
export async function suggestPersonaForInput(
  input: string,
  personas: Persona[],
): Promise<string | null> {
  const trimmed = input.trim();
  if (!trimmed || personas.length === 0) return null;

  const openrouter = getOpenRouter();
  const model = openrouter("google/gemini-2.5-flash-lite");

  const { object } = await generateObject({
    model,
    schema: SuggestionSchema,
    system: `You are a routing assistant for a panel-debate app.
Given the user's message and the panel roster, decide which panelist the user is asking to hear from.

Rules:
- Return a personaId ONLY if the user explicitly asks for that role, names/mentions the panelist, or the topic is clearly that panelist's domain.
- If the message is generic ("what do you all think?", "continue", "thanks", "go on", "ok"), return null.
- If the user corrects a previous misrouting ("no, I want the marketing view"), return the requested persona.
- Handle typos and shorthand such as "@prteam", "marekting", "dev", "eng".
- Prefer null over a weak guess.`,
    prompt: `Panelists:\n${personas.map((p) => `- ${p.id}: ${p.name} — ${p.bio}`).join("\n")}\n\nUser message:\n"""${trimmed}"""\n\nWhich panelist should respond next? Return the personaId or null.`,
  });

  const matched = personas.find((p) => p.id === object.personaId);
  return matched ? matched.id : null;
}
