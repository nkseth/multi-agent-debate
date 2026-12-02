import "dotenv/config";
import assert from "node:assert/strict";
import { computeScorecard, generateReport, type RoleVerdict } from "./report";
import { createSession } from "./persistence";
import { getOrCreateDevUserId } from "../../scripts/seed-dev-user";

function verdict(recommendation: RoleVerdict["recommendation"]): RoleVerdict {
  return { personaId: "x", personaName: "X", recommendation, reasoning: "because" };
}

function testScorecardTieBreak() {
  // Tie between validated and concerns: must resolve to the more cautious
  // outcome (concerns), not round up to validated.
  const tie = computeScorecard([verdict("validated"), verdict("concerns")]);
  assert.equal(tie.overallRecommendation, "concerns", "tie should favor the more cautious outcome");

  // A single rejected among several validated still wins if it has the most
  // votes... but with more validated votes, validated should win on count.
  const outnumbered = computeScorecard([
    verdict("validated"),
    verdict("validated"),
    verdict("rejected"),
  ]);
  assert.equal(outnumbered.overallRecommendation, "validated", "clear majority should win regardless of severity order");

  // Three-way tie: severity order rejected > concerns > validated decides.
  const threeWayTie = computeScorecard([verdict("validated"), verdict("concerns"), verdict("rejected")]);
  assert.equal(threeWayTie.overallRecommendation, "rejected", "three-way tie should favor the most cautious outcome");

  // Zero verdicts (every persona hit the cap without concluding) must NOT
  // resolve to "rejected" via the tie-break — that would misreport "the
  // panel rejected this" when actually nobody reached a conclusion at all.
  const noVerdicts = computeScorecard([]);
  assert.equal(noVerdicts.overallRecommendation, "no_verdict", "zero verdicts must not default to rejected");

  console.log("✓ scorecard tie-break logic resolves toward the more cautious outcome");
}

async function testRejectsIncompleteSession() {
  const userId = await getOrCreateDevUserId();
  const sessionId = await createSession(userId, "test pitch", ["senior-developer"], 4);
  // Freshly created session defaults to status "running", never completed.
  await assert.rejects(
    () => generateReport(sessionId),
    /is not complete/,
    "Expected generateReport to reject a non-complete session with a clear error",
  );
  console.log("✓ generateReport rejects a non-complete session with a clear error");
}

async function main() {
  testScorecardTieBreak();
  await testRejectsIncompleteSession();
  console.log("\nAll report generator checks passed.");
  process.exit(0);
}

main().catch((err) => {
  console.error("Report test failed:", err);
  process.exit(1);
});
