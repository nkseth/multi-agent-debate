import { getCurrentUserId } from "../../../../../src/auth/get-current-user";
import { loadSessionState } from "../../../../../src/orchestrator/persistence";

export const dynamic = "force-dynamic";

const POLL_INTERVAL_MS = 700;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: sessionId } = await params;
  const userId = await getCurrentUserId(request.headers);
  if (!userId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 404, not 403, on a mismatched owner — don't reveal that a session with
  // this id exists at all to someone who doesn't own it.
  const initial = await loadSessionState(sessionId).catch(() => null);
  if (!initial || initial.session.userId !== userId) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      let sentCount = 0;
      while (!closed) {
        const { session, transcript } = await loadSessionState(sessionId);

        for (let i = sentCount; i < transcript.length; i++) {
          send("turn", transcript[i]);
        }
        sentCount = transcript.length;

        if (session.status === "paused_for_user" || session.status === "complete") {
          send("end", { status: session.status, pendingQuestion: session.pendingQuestion });
          closed = true;
          controller.close();
          return;
        }

        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      }
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
