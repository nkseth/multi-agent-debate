import "dotenv/config";
import assert from "node:assert/strict";
import { runSession, type GenerateTurnFn } from "./session";
import * as persistence from "./persistence";
import type { Turn } from "./turn-schema";
import { getOrCreateDevUserId } from "../../scripts/seed-dev-user";

function continueTurn(): Turn {
  return {
    stance: "agree",
    message: "continuing",
    concern: "a concern",
    action: "continue",
    question: null,
    verdict: null,
  };
}

async function testNeverExceedsCap(userId: string) {
  const alwaysContinue: GenerateTurnFn = async () => continueTurn();
  const { transcript, endReason } = await runSession(
    userId,
    "test pitch",
    ["senior-developer", "investor"],
    { maxTurns: 4, generateTurnFn: alwaysContinue },
  );
  assert.ok(
    transcript.length <= 4,
    `Expected at most 4 turns, got ${transcript.length}`,
  );
  assert.equal(endReason, "cap");
  console.log(`✓ cap respected: ${transcript.length} turns, endReason=${endReason}`);
}

async function testHaltsOnAskUser(userId: string) {
  let callCount = 0;
  const askOnTurnTwo: GenerateTurnFn = async () => {
    callCount++;
    if (callCount === 2) {
      return {
        stance: "partial",
        message: "I need more info",
        concern: "missing detail",
        action: "ask_user",
        question: "What is the pricing model?",
        verdict: null,
      };
    }
    return continueTurn();
  };

  const { transcript, endReason } = await runSession(
    userId,
    "test pitch",
    ["senior-developer", "investor", "researcher"],
    { maxTurns: 20, generateTurnFn: askOnTurnTwo },
  );

  // The question is recorded immediately, but the rest of the round finishes
  // so every panelist gets a voice before pausing.
  assert.equal(transcript.length, 3, `Expected exactly 3 turns, got ${transcript.length}`);
  assert.equal(endReason, "ask_user");
  const askingEntry = transcript[1];
  assert.equal(askingEntry.type, "agent_turn");
  assert.equal(askingEntry.type === "agent_turn" && askingEntry.turn.action, "ask_user");
  console.log(`✓ halts cleanly on ask_user: stopped at turn ${transcript.length}`);
}

/**
 * Simulates a user "calling on" a persona mid-debate: normal rotation is
 * senior-developer -> researcher -> investor, but a directive fired during
 * the first turn's generation should pull investor in next, out of order.
 */
async function testCallOnRedirect(userId: string) {
  let sessionId = "";
  let calls = 0;
  const generate: GenerateTurnFn = async () => {
    calls++;
    if (calls === 1) {
      // Set from inside the awaited generate call so it's guaranteed
      // committed before the loop's next-turn directive check runs.
      const applied = await persistence.setDirective(sessionId, "what about churn?", "investor");
      assert.ok(applied, "directive should apply to a running session");
    }
    return continueTurn();
  };

  const { transcript } = await runSession(
    userId,
    "test pitch",
    ["senior-developer", "researcher", "investor"],
    { maxTurns: 6, generateTurnFn: generate, onSessionCreated: (id) => (sessionId = id) },
  );

  assert.equal(transcript[1].type, "user_message");
  assert.equal(transcript[1].type === "user_message" && transcript[1].addressedPersonaId, "investor");
  assert.equal(transcript[2].type, "agent_turn");
  assert.equal(transcript[2].type === "agent_turn" && transcript[2].personaId, "investor");
  console.log("✓ calling on a persona pulls them in next, out of rotation order");
}

async function main() {
  const userId = await getOrCreateDevUserId();
  await testNeverExceedsCap(userId);
  await testHaltsOnAskUser(userId);
  await testCallOnRedirect(userId);
  console.log("\nAll session scheduler checks passed.");
  process.exit(0);
}

main().catch((err) => {
  console.error("Session test failed:", err);
  process.exit(1);
});
