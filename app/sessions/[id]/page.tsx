import { headers } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { auth } from "../../../src/auth/config";
import { getEpisodesForSession, loadSessionState } from "../../../src/orchestrator/persistence";
import { getPersona } from "../../../src/personas/roles";
import LiveSession from "./live-session";

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login");
  }
  const { id } = await params;

  const state = await loadSessionState(id).catch(() => null);
  if (!state || state.session.userId !== session.user.id) {
    notFound();
  }

  const roster = state.session.personaIds.map((personaId) => {
    const persona = getPersona(personaId);
    return { id: persona.id, name: persona.name };
  });

  const episodes = await getEpisodesForSession(id);

  return (
    <LiveSession
      sessionId={id}
      pitch={state.session.pitch}
      roster={roster}
      initialEpisodes={episodes.map((episode) => episode.summary)}
    />
  );
}
