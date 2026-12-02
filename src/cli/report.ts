import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { generateReport } from "../orchestrator/report";
import { renderMarkdown } from "../orchestrator/report-export";

function parseArgs(argv: string[]): { sessionId: string } {
  const args = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i]?.replace(/^--/, "");
    const value = argv[i + 1];
    if (key && value) args.set(key, value);
  }

  const sessionId = args.get("session");
  if (!sessionId) {
    console.error("Usage: pnpm report --session <id>");
    process.exit(1);
  }
  return { sessionId };
}

async function main() {
  const { sessionId } = parseArgs(process.argv.slice(2));

  console.log(`Generating report for session ${sessionId}...\n`);
  const report = await generateReport(sessionId);

  console.log(`Overall: ${report.scorecard.overallRecommendation.toUpperCase()}`);
  console.log(
    `Validated: ${report.scorecard.validatedCount}  Concerns: ${report.scorecard.concernsCount}  Rejected: ${report.scorecard.rejectedCount}\n`,
  );
  console.log("Next steps:");
  report.nextSteps.forEach((step, i) => console.log(`  ${i + 1}. ${step.action}`));

  const markdown = renderMarkdown(report, report.pitch);
  mkdirSync("reports", { recursive: true });
  const filePath = `reports/${sessionId}.md`;
  writeFileSync(filePath, markdown);

  console.log(`\nReport written to ${filePath}`);
  process.exit(0);
}

main().catch((err) => {
  console.error("Report generation failed:", err);
  process.exit(1);
});
