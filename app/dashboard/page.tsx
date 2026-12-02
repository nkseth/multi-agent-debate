import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "../../src/auth/config";
import { getSessionsForUser } from "../../src/orchestrator/persistence";

function statusLabel(status: string): string {
  if (status === "complete") return "Complete";
  if (status === "paused_for_user") return "Waiting on your answer";
  return "In progress";
}

function statusClass(status: string): string {
  if (status === "complete") return "bg-success/15 text-success";
  if (status === "paused_for_user") return "bg-warning/15 text-warning";
  return "bg-accent/15 text-accent";
}

export default async function DashboardPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login");
  }

  const sessions = await getSessionsForUser(session.user.id);

  return (
    <main className="mx-auto max-w-2xl px-6 py-10">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">My sessions</h1>
          <p className="mt-1 text-sm text-muted">Continue or review your debates</p>
        </div>
        <a
          href="/"
          className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-surface shadow-lg shadow-accent/20 transition-all hover:bg-accent-2 active:scale-[0.98]"
        >
          New debate
        </a>
      </div>

      {sessions.length === 0 ? (
        <div className="rounded-3xl border border-line bg-surface-2/50 p-10 text-center">
          <p className="mb-3 text-sm text-muted">No sessions yet.</p>
          <a href="/" className="font-medium text-accent hover:underline">
            Start your first debate
          </a>
        </div>
      ) : (
        <ul className="space-y-3">
          {sessions.map((s) => {
            const href = s.status === "complete" ? `/sessions/${s.id}/report` : `/sessions/${s.id}`;
            const pitchPreview = s.pitch.length > 120 ? `${s.pitch.slice(0, 120)}...` : s.pitch;
            return (
              <li key={s.id}>
                <a
                  href={href}
                  className="group block rounded-2xl border border-line bg-surface-2 p-4 transition-all hover:border-muted-2 hover:bg-surface-2/80 hover:shadow-md"
                >
                  <p className="mb-3 text-sm leading-relaxed">{pitchPreview}</p>
                  <div className="flex items-center gap-3 text-xs text-muted">
                    <span className={`rounded-full px-2.5 py-1 font-medium ${statusClass(s.status)}`}>
                      {statusLabel(s.status)}
                    </span>
                    <span>{new Date(s.createdAt).toLocaleString()}</span>
                    <span className="ml-auto font-medium text-accent opacity-0 transition-opacity group-hover:opacity-100">
                      Open →
                    </span>
                  </div>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
