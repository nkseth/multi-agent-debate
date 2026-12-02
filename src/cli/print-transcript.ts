import type { TranscriptEntry } from "../orchestrator/turn-schema";

export function printTurn(entry: TranscriptEntry) {
  console.log(`\n${"─".repeat(60)}`);
  if (entry.type === "user_answer") {
    console.log(`User: ${entry.answer}`);
    return;
  }
  if (entry.type === "user_message") {
    console.log(`User${entry.addressedPersonaName ? ` (to ${entry.addressedPersonaName})` : ""}: ${entry.text}`);
    return;
  }

  const { personaName, turn } = entry;
  console.log(`${personaName} [${turn.stance}]`);
  console.log(turn.message);
  console.log(`⚠ Concern: ${turn.concern}`);
  if (turn.action === "ask_user") {
    console.log(`❓ Question for user: ${turn.question}`);
  }
  if (turn.action === "final_verdict" && turn.verdict) {
    console.log(`✅ Verdict: ${turn.verdict.recommendation} — ${turn.verdict.reasoning}`);
  }
}

export function printSummary(transcript: TranscriptEntry[], personaIds: string[]) {
  for (const personaId of personaIds) {
    const lastTurn = [...transcript]
      .reverse()
      .find((e) => e.type === "agent_turn" && e.personaId === personaId);
    if (!lastTurn || lastTurn.type !== "agent_turn") continue;
    const summary =
      lastTurn.turn.action === "final_verdict" && lastTurn.turn.verdict
        ? `${lastTurn.turn.verdict.recommendation} — ${lastTurn.turn.verdict.reasoning}`
        : `(no final verdict — last stance: ${lastTurn.turn.stance})`;
    console.log(`${lastTurn.personaName}: ${summary}`);
  }
}

export function printSessionFooter(sessionId: string, endReason: string, transcript: TranscriptEntry[]) {
  const agentTurns = transcript.filter((e) => e.type === "agent_turn").length;
  console.log(`\n${"=".repeat(60)}`);
  console.log(`Session ${sessionId}`);
  console.log(`Ended: ${endReason} (${agentTurns} agent turns)\n`);
}
