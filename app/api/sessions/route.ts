import { getCurrentUserId } from "../../../src/auth/get-current-user";
import { runSession } from "../../../src/orchestrator/session";

export async function POST(request: Request) {
  const userId = await getCurrentUserId(request.headers);
  if (!userId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const { pitch, personaIds } = body as { pitch?: string; personaIds?: string[] };
  if (!pitch || !personaIds || personaIds.length === 0) {
    return Response.json({ error: "pitch and personaIds are required" }, { status: 400 });
  }

  // Resolve as soon as the session row exists — don't wait for the full,
  // potentially many-turn debate to finish before responding. If runSession
  // throws AFTER the session was created, that's a background failure
  // (logged, not surfaced to this request — the client is already watching
  // the session via the stream endpoint by then). If it throws BEFORE ever
  // creating a session, this request correctly fails.
  //
  // # ponytail: fire-and-forget works here because this is one long-running
  // `next dev`/`next start` Node process, not a serverless function that
  // freezes after the response — if this ever deploys somewhere that does
  // (e.g. Vercel functions), the turn loop needs a real background job
  // queue instead. Not needed for v1's local-only scope.
  let created = false;
  const sessionId = await new Promise<string>((resolve, reject) => {
    runSession(userId, pitch, personaIds, {
      onSessionCreated: (id) => {
        created = true;
        resolve(id);
      },
    }).catch((err) => {
      if (created) {
        console.error(`Session run failed in the background:`, err);
      } else {
        reject(err);
      }
    });
  });

  return Response.json({ sessionId });
}
