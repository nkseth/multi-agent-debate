import "dotenv/config";
import assert from "node:assert/strict";
import {
  createSession,
  appendEvent,
  loadSessionState,
  updateSessionStatus,
  claimPausedSession,
} from "./persistence";
import type { Turn } from "./turn-schema";
import { getOrCreateDevUserId } from "../../scripts/seed-dev-user";

function fakeTurn(message: string): Turn {
  return {
    stance: "agree",
    message,
    concern: "a concern",
    action: "continue",
    question: null,
    verdict: null,
  };
}

async function testCreateAppendLoad(userId: string) {
  const sessionId = await createSession(userId, "test pitch", ["senior-developer", "investor"], 20);
  await appendEvent(sessionId, 0, {
    personaId: "senior-developer",
    type: "agent_turn",
    payload: fakeTurn("first turn"),
  });
  await appendEvent(sessionId, 1, {
    personaId: "investor",
    type: "agent_turn",
    payload: fakeTurn("second turn"),
  });

  const { transcript } = await loadSessionState(sessionId);
  assert.equal(transcript.length, 2, `Expected 2 transcript entries, got ${transcript.length}`);
  const [first, second] = transcript;
  assert.equal(first.type === "agent_turn" && first.turn.message, "first turn");
  assert.equal(second.type === "agent_turn" && second.turn.message, "second turn");
  console.log("✓ create/append/load round-trips correctly, in order");
  return sessionId;
}

async function testClaimRejectsWhenNotPaused(sessionId: string) {
  // Session is still "running" (never paused) at this point.
  const claimed = await claimPausedSession(sessionId);
  assert.equal(claimed, false, "Expected claim to fail on a non-paused session");
  console.log("✓ claimPausedSession returns false for a non-paused session");
}

async function testConcurrentClaimOnlyOneWins(userId: string) {
  const sessionId = await createSession(userId, "concurrency test pitch", ["senior-developer"], 20);
  await updateSessionStatus(sessionId, "paused_for_user", "some question");

  const results = await Promise.all([
    claimPausedSession(sessionId),
    claimPausedSession(sessionId),
  ]);

  const winners = results.filter(Boolean).length;
  assert.equal(winners, 1, `Expected exactly 1 winner, got ${winners}`);
  console.log("✓ exactly one of two concurrent claims wins");
}

async function main() {
  const userId = await getOrCreateDevUserId();
  const sessionId = await testCreateAppendLoad(userId);
  await testClaimRejectsWhenNotPaused(sessionId);
  await testConcurrentClaimOnlyOneWins(userId);
  console.log("\nAll persistence checks passed.");
  process.exit(0);
}

main().catch((err) => {
  console.error("Persistence test failed:", err);
  process.exit(1);
});
