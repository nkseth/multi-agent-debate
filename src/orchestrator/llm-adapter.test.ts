import "dotenv/config";
import assert from "node:assert/strict";
import { generateTurn } from "./llm-adapter";
import { TurnSchema } from "./turn-schema";
import { getPersona } from "../personas/roles";

async function testRealCall() {
  const persona = getPersona("senior-developer");
  const turn = await generateTurn(
    persona,
    [],
    "A subscription box that mails a different artisanal cat food flavor every month.",
  );

  const parsed = TurnSchema.safeParse(turn);
  assert.ok(parsed.success, `Turn did not match schema: ${JSON.stringify(parsed.error?.issues)}`);
  assert.ok(
    ["continue", "ask_user", "final_verdict"].includes(turn.action),
    `Unexpected action: ${turn.action}`,
  );
  assert.ok(turn.concern.length > 0, "Turn must include a concrete concern");
  console.log("✓ real call returns schema-valid turn:", JSON.stringify(turn, null, 2));
}

function testFallbackOnMalformedOutput() {
  // Directly exercise the schema the adapter validates against, simulating
  // what the adapter's fallback path guards: a response missing required
  // fields must fail validation rather than silently passing through.
  const malformed = { stance: "agree", message: "hi" }; // missing concern/action
  const parsed = TurnSchema.safeParse(malformed);
  assert.equal(parsed.success, false, "Malformed turn should fail schema validation");
  console.log("✓ malformed output correctly fails schema validation");
}

async function main() {
  testFallbackOnMalformedOutput();
  await testRealCall();
  console.log("\nAll adapter checks passed.");
}

main().catch((err) => {
  console.error("Adapter test failed:", err);
  process.exit(1);
});
