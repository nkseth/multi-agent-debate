import "dotenv/config";
import { resumeSession } from "../orchestrator/session";
import { printTurn, printSummary, printSessionFooter } from "./print-transcript";
import { getOrCreateDevUserId } from "../../scripts/seed-dev-user";

function parseArgs(argv: string[]): { sessionId: string; answer: string; userId?: string } {
  const args = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i]?.replace(/^--/, "");
    const value = argv[i + 1];
    if (key && value) args.set(key, value);
  }

  const sessionId = args.get("session");
  const answer = args.get("answer");

  if (!sessionId || !answer) {
    console.error('Usage: pnpm debate:resume --session <id> --answer "your answer here" [--user <id>]');
    process.exit(1);
  }

  return { sessionId, answer, userId: args.get("user") };
}

async function main() {
  const { sessionId, answer, userId: userIdArg } = parseArgs(process.argv.slice(2));
  const userId = userIdArg ?? (await getOrCreateDevUserId());

  console.log(`Resuming session ${sessionId} with answer: "${answer}"\n`);

  const { transcript, endReason } = await resumeSession(sessionId, answer, userId, {
    onTurn: printTurn,
  });

  printSessionFooter(sessionId, endReason, transcript);
  const personaIds = [
    ...new Set(
      transcript
        .filter((e): e is Extract<typeof e, { type: "agent_turn" }> => e.type === "agent_turn")
        .map((e) => e.personaId),
    ),
  ];
  printSummary(transcript, personaIds);

  if (endReason === "ask_user") {
    const lastEntry = transcript[transcript.length - 1];
    const question = lastEntry?.type === "agent_turn" ? lastEntry.turn.question : null;
    console.log(`\nWaiting on your answer to: "${question}"`);
    console.log(`Resume with:\n  pnpm debate:resume --session ${sessionId} --answer "your answer here"`);
  }

  process.exit(0);
}

main().catch((err) => {
  console.error("Resume failed:", err);
  process.exit(1);
});
