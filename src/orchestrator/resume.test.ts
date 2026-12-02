import "dotenv/config";
import assert from "node:assert/strict";
import { runSession, resumeSession, type GenerateTurnFn } from "./session";
import type { Turn, TranscriptEntry } from "./turn-schema";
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

function askTurn(question: string): Turn {
  return {
    stance: "partial",
    message: "need to ask",
    concern: "missing detail",
    action: "ask_user",
    question,
    verdict: null,
  };
}

async function testResumeRespectsOriginalCap() {
  // maxTurns=4, 2 personas: first turn asks a question (uses 1 of the 4).
  // After resuming, only 3 turns remain in the budget — the scheduler must
  // not reset or extend the cap just because the session was paused.
  let calls = 0;
  const askOnce: GenerateTurnFn = async () => {
    calls++;
    return calls === 1 ? askTurn("What's the budget?") : continueTurn();
  };

  const userId = await getOrCreateDevUserId();
  const started = await runSession(userId, "test pitch", ["senior-developer", "investor"], {
    maxTurns: 4,
    generateTurnFn: askOnce,
  });
  assert.equal(started.endReason, "ask_user");
  // The question is recorded immediately, but the rest of the round finishes
  // before pausing so every panelist has a voice.
  assert.equal(started.transcript.length, 2, "Expected 2 agent turns before pausing");

  const seenByAdapter: TranscriptEntry[][] = [];
  const alwaysContinue: GenerateTurnFn = async (_persona, transcript) => {
    seenByAdapter.push([...transcript]);
    return continueTurn();
  };

  const resumed = await resumeSession(started.sessionId, "the budget is $50k", userId, {
    generateTurnFn: alwaysContinue,
  });

  const agentTurns = resumed.transcript.filter((e) => e.type === "agent_turn");
  assert.ok(
    agentTurns.length <= 4,
    `Expected at most 4 agent turns total across pause/resume, got ${agentTurns.length}`,
  );
  assert.equal(resumed.endReason, "cap");

  // Confirm the user's answer was actually visible to the adapter on resume.
  const firstCallTranscript = seenByAdapter[0];
  const hasUserAnswer = firstCallTranscript.some(
    (e) => e.type === "user_answer" && e.answer === "the budget is $50k",
  );
  assert.ok(hasUserAnswer, "Expected the user's answer to be visible in the resumed transcript context");

  console.log(
    `✓ resume respects original cap: ${agentTurns.length} agent turns total, answer folded into context`,
  );
  process.exit(0);
}

testResumeRespectsOriginalCap().catch((err) => {
  console.error("Resume test failed:", err);
  process.exit(1);
});
