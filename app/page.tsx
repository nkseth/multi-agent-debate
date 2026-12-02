import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "../src/auth/config";
import { ROLE_LIBRARY } from "../src/personas/roles";
import PanelForm from "./panel-form";

export default async function HomePage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login");
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-10">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">PitchPanel</h1>
          <p className="mt-1 text-sm text-muted">Debate your startup idea with AI experts</p>
        </div>
        <a href="/dashboard" className="text-sm font-medium text-accent hover:underline">
          My sessions
        </a>
      </div>
      <PanelForm roles={ROLE_LIBRARY.map((p) => ({ id: p.id, name: p.name, bio: p.bio }))} />
    </main>
  );
}
