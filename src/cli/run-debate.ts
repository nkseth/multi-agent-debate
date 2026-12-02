import "dotenv/config";
import { runSession } from "../orchestrator/session";
import { ROLE_LIBRARY } from "../personas/roles";
import { printTurn, printSummary, printSessionFooter } from "./print-transcript";
import { getOrCreateDevUserId } from "../../scripts/seed-dev-user";

function parseArgs(argv: string[]): { pitch: string; personaIds: string[]; userId?: string } {
  const args = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i]?.replace(/^--/, "");
    const value = argv[i + 1];
    if (key && value) args.set(key, value);
  }

  const pitch = args.get("pitch");
  const personasArg = args.get("personas");

  if (!pitch || !personasArg) {
    console.error(
      'Usage: pnpm debate --pitch "your pitch here" --personas id1,id2,id3 [--user <id>]\n\n' +
        `Available persona ids: ${ROLE_LIBRARY.map((p) => p.id).join(", ")}`,
    );
    process.exit(1);
  }

  return { pitch, personaIds: personasArg.split(",").map((s) => s.trim()), userId: args.get("user") };
}

async function main() {
  const { pitch, personaIds, userId: userIdArg } = parseArgs(process.argv.slice(2));
  const userId = userIdArg ?? (await getOrCreateDevUserId());

  console.log(`Pitch: ${pitch}`);
  console.log(`Panel: ${personaIds.join(", ")}\n`);

  const { sessionId, transcript, endReason } = await runSession(userId, pitch, personaIds, {
    onTurn: printTurn,
  });

  printSessionFooter(sessionId, endReason, transcript);
  printSummary(transcript, personaIds);

  if (endReason === "ask_user") {
    const lastEntry = transcript[transcript.length - 1];
    const question = lastEntry?.type === "agent_turn" ? lastEntry.turn.question : null;
    console.log(`\nWaiting on your answer to: "${question}"`);
    console.log(`Resume with:\n  pnpm debate:resume --session ${sessionId} --answer "your answer here"`);
  }

  // The Postgres client holds an open connection that would otherwise keep
  // this process alive indefinitely after the CLI's work is done.
  process.exit(0);
}

main().catch((err) => {
  console.error("Debate run failed:", err);
  process.exit(1);
});
