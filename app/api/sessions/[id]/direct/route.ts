import { getCurrentUserId } from "../../../../../src/auth/get-current-user";
import { getPersona } from "../../../../../src/personas/roles";
import { suggestPersonaForInput } from "../../../../../src/orchestrator/routing";
import { loadSessionState, setDirective } from "../../../../../src/orchestrator/persistence";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: sessionId } = await params;
  const userId = await getCurrentUserId(request.headers);
  if (!userId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const { text, personaId } = body as { text?: string; personaId?: string | null };
  if (!text) {
    return Response.json({ error: "text is required" }, { status: 400 });
  }

  const { session } = await loadSessionState(sessionId).catch(() => ({ session: null }));
  if (!session || session.userId !== userId) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  if (personaId && !session.personaIds.includes(personaId)) {
    return Response.json({ error: `${personaId} is not on this panel` }, { status: 400 });
  }

  let targetId = personaId ?? null;
  if (!targetId) {
    targetId = await suggestPersonaForInput(text, session.personaIds.map(getPersona));
  }

  const applied = await setDirective(sessionId, text, targetId);
  if (!applied) {
    return Response.json({ error: "Session isn't running — nobody to call on right now" }, { status: 409 });
  }

  return Response.json({ ok: true });
}
