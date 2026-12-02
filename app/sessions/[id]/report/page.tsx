import { headers } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { auth } from "../../../../src/auth/config";
import { loadSessionState } from "../../../../src/orchestrator/persistence";
import { generateReport } from "../../../../src/orchestrator/report";
import { avatarColorClass, initials } from "../../../../src/personas/avatar";

const RECOMMENDATION_CLASS: Record<string, string> = {
  validated: "bg-success/15 text-success",
  concerns: "bg-warning/15 text-warning",
  rejected: "bg-danger/15 text-danger",
  no_verdict: "bg-tile text-muted",
};

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login");
  }
  const { id } = await params;

  const state = await loadSessionState(id).catch(() => null);
  if (!state || state.session.userId !== session.user.id) {
    notFound();
  }
  if (state.session.status !== "complete") {
    redirect(`/sessions/${id}`);
  }

  const report = await generateReport(id);
  const overall = report.scorecard.overallRecommendation;

  return (
    <main className="mx-auto max-w-2xl px-6 py-10">
      <a href="/dashboard" className="text-sm font-medium text-accent hover:underline">
        ← My sessions
      </a>
      <h1 className="mt-4 mb-8 text-xl font-semibold leading-snug">{report.pitch}</h1>

      <section className="mb-8 rounded-2xl border border-line bg-surface-2 p-5">
        <h2 className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">Scorecard</h2>
        <span
          className={`inline-block rounded-full px-3 py-1 text-sm font-semibold ${RECOMMENDATION_CLASS[overall]}`}
        >
          {overall === "no_verdict" ? "No verdict reached" : overall.toUpperCase()}
        </span>
        <p className="mt-3 text-sm text-muted">
          Validated: {report.scorecard.validatedCount} · Concerns: {report.scorecard.concernsCount} ·
          Rejected: {report.scorecard.rejectedCount}
        </p>
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">
          Per-role verdicts
        </h2>
        {report.perRoleVerdicts.length === 0 ? (
          <p className="text-sm text-muted">No panelist reached a final verdict.</p>
        ) : (
          <div className="space-y-3">
            {report.perRoleVerdicts.map((v) => (
              <div key={v.personaId} className="rounded-2xl border border-line bg-surface-2 p-4 transition-colors hover:border-muted-2">
                <div className="mb-2 flex items-center gap-2">
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-surface ${avatarColorClass(v.personaId)}`}
                  >
                    {initials(v.personaName)}
                  </span>
                  <span className="text-sm font-semibold">{v.personaName}</span>
                  <span
                    className={`ml-auto rounded-full px-2.5 py-1 text-xs font-medium ${RECOMMENDATION_CLASS[v.recommendation]}`}
                  >
                    {v.recommendation}
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-muted">{v.reasoning}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">Next steps</h2>
        {report.nextSteps.length === 0 ? (
          <p className="text-sm text-muted">No next steps generated.</p>
        ) : (
          <ol className="space-y-3">
            {report.nextSteps.map((step, i) => (
              <li key={i} className="rounded-2xl border border-line bg-surface-2 p-4">
                <p className="text-sm leading-relaxed">
                  <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent/10 text-xs font-semibold text-accent">
                    {i + 1}
                  </span>
                  {step.action}
                </p>
                <p className="mt-2 border-l-2 border-line pl-3 text-xs text-muted italic">
                  Addresses: {step.concernReferenced}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">Raw transcript</h2>
        <div className="space-y-4">
          {report.transcript.map((entry, i) =>
            entry.type === "user_answer" ? (
              <p key={i} className="rounded-2xl bg-tile p-3 text-sm">
                <strong>You:</strong> {entry.answer}
              </p>
            ) : entry.type === "user_message" ? (
              <p key={i} className="rounded-2xl bg-tile p-3 text-sm">
                <strong>You{entry.addressedPersonaName ? ` → ${entry.addressedPersonaName}` : ""}:</strong>{" "}
                {entry.text}
              </p>
            ) : (
              <div key={i}>
                <p className="text-sm leading-relaxed">
                  <strong>{entry.personaName}</strong>{" "}
                  <span className="text-muted">({entry.turn.stance})</span> — {entry.turn.message}
                </p>
                <p className="mt-1 border-l-2 border-line pl-3 text-xs text-muted italic">
                  Concern: {entry.turn.concern}
                </p>
              </div>
            ),
          )}
        </div>
      </section>

      <a
        href={`/api/sessions/${id}/report.md`}
        download
        className="inline-block rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface shadow-lg shadow-accent/20 transition-all hover:bg-accent-2 active:scale-[0.98]"
      >
        Download markdown
      </a>
    </main>
  );
}
