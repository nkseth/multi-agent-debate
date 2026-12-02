import { getCurrentUserId } from "../../../../../src/auth/get-current-user";
import { resumeSession } from "../../../../../src/orchestrator/session";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: sessionId } = await params;
  const userId = await getCurrentUserId(request.headers);
  if (!userId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const { answer } = body as { answer?: string };
  if (!answer) {
    return Response.json({ error: "answer is required" }, { status: 400 });
  }

  // Resolve as soon as ownership is verified and the session is claimed —
  // not after the full remaining debate finishes. Same fire-and-forget
  // shape as session creation: a failure AFTER onResumed fires is a
  // background turn-loop error (logged, not surfaced to this request,
  // since the client is already watching via the stream endpoint).
  let resumed = false;
  try {
    await new Promise<void>((resolve, reject) => {
      resumeSession(sessionId, answer, userId, {
        onResumed: () => {
          resumed = true;
          resolve();
        },
      }).catch((err) => {
        if (resumed) {
          console.error("Resumed session failed in the background:", err);
        } else {
          reject(err);
        }
      });
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Resume failed";
    const status = message.includes("does not belong to") ? 404 : 400;
    return Response.json({ error: message }, { status });
  }

  return Response.json({ ok: true });
}
