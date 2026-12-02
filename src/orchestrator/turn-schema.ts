import { z } from "zod";

// question/verdict are nullable (not optional): OpenAI's strict structured-output
// mode requires every schema property to be listed in `required`, so "optional"
// fields must be modeled as present-but-nullable rather than absent, or requests
// to OpenAI models fail schema validation outright (Anthropic/Google tolerate
// either form, so this has to be shaped for the strictest provider).
export const TurnSchema = z
  .object({
    stance: z.enum(["agree", "disagree", "partial"]),
    message: z.string().min(1),
    concern: z.string().min(1),
    action: z.enum(["continue", "ask_user", "final_verdict"]),
    question: z.string().min(1).nullable(),
    verdict: z
      .object({
        recommendation: z.enum(["validated", "concerns", "rejected"]),
        reasoning: z.string().min(1),
      })
      .nullable(),
  })
  .refine((turn) => turn.action !== "ask_user" || turn.question != null, {
    message: "question is required when action is ask_user",
    path: ["question"],
  })
  .refine((turn) => turn.action !== "final_verdict" || turn.verdict != null, {
    message: "verdict is required when action is final_verdict",
    path: ["verdict"],
  });

export type Turn = z.infer<typeof TurnSchema>;

export interface AgentTurnEntry {
  type: "agent_turn";
  personaId: string;
  personaName: string;
  turn: Turn;
}

export interface UserAnswerEntry {
  type: "user_answer";
  answer: string;
}

/** A user "calling on" a panelist mid-debate — doesn't pause the session, see runLoop. */
export interface UserMessageEntry {
  type: "user_message";
  text: string;
  addressedPersonaId: string | null;
  addressedPersonaName: string | null;
}

export type TranscriptEntry = AgentTurnEntry | UserAnswerEntry | UserMessageEntry;
