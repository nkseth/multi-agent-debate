import type { Report } from "./report";

export function renderMarkdown(report: Report, pitch: string): string {
  const lines: string[] = [];

  lines.push(`# Report: ${pitch}`, "");

  const overall =
    report.scorecard.overallRecommendation === "no_verdict"
      ? "NO VERDICT REACHED"
      : report.scorecard.overallRecommendation.toUpperCase();

  lines.push("## Scorecard", "");
  lines.push(`**Overall recommendation: ${overall}**`, "");
  lines.push(
    `- Validated: ${report.scorecard.validatedCount}`,
    `- Concerns: ${report.scorecard.concernsCount}`,
    `- Rejected: ${report.scorecard.rejectedCount}`,
    "",
  );

  lines.push("## Per-Role Verdicts", "");
  if (report.perRoleVerdicts.length === 0) {
    lines.push("_No panelist reached a final verdict._", "");
  } else {
    for (const v of report.perRoleVerdicts) {
      lines.push(`### ${v.personaName} — ${v.recommendation}`, "", v.reasoning, "");
    }
  }

  lines.push("## Next Steps", "");
  if (report.nextSteps.length === 0) {
    lines.push("_No next steps generated._", "");
  } else {
    report.nextSteps.forEach((step, i) => {
      lines.push(`${i + 1}. ${step.action}`, `   > Addresses: ${step.concernReferenced}`, "");
    });
  }

  lines.push("## Raw Transcript", "");
  for (const entry of report.transcript) {
    if (entry.type === "user_answer") {
      lines.push(`**User:** ${entry.answer}`, "");
    } else if (entry.type === "user_message") {
      lines.push(`**User${entry.addressedPersonaName ? ` (to ${entry.addressedPersonaName})` : ""}:** ${entry.text}`, "");
    } else {
      lines.push(
        `**${entry.personaName}** (${entry.turn.stance}): ${entry.turn.message}`,
        `> Concern: ${entry.turn.concern}`,
        "",
      );
    }
  }

  return lines.join("\n");
}
