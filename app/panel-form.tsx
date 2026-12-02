"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { avatarColorClass, initials } from "../src/personas/avatar";

interface RoleOption {
  id: string;
  name: string;
  bio: string;
}

export default function PanelForm({ roles }: { roles: RoleOption[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [pitch, setPitch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (selected.length === 0) {
      setError("Pick at least one panelist.");
      return;
    }
    if (!pitch.trim()) {
      setError("Enter a pitch.");
      return;
    }

    setSubmitting(true);
    const res = await fetch("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pitch, personaIds: selected }),
    });
    setSubmitting(false);

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? "Failed to start session");
      return;
    }

    const { sessionId } = await res.json();
    router.push(`/sessions/${sessionId}`);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-7">
      <fieldset>
        <legend className="mb-4 text-sm font-medium text-muted">Pick your panel</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {roles.map((role) => {
            const checked = selected.includes(role.id);
            return (
              <label
                key={role.id}
                className={`group flex cursor-pointer gap-4 rounded-2xl border p-4 transition-all ${
                  checked
                    ? "border-accent bg-surface-2 shadow-md shadow-accent/10"
                    : "border-line bg-surface-2/50 hover:border-muted-2 hover:bg-surface-2"
                }`}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={checked}
                  onChange={() => toggle(role.id)}
                />
                <span
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-surface shadow-sm transition-transform group-hover:scale-105 ${avatarColorClass(role.id)}`}
                >
                  {initials(role.name)}
                </span>
                <span>
                  <span className="block text-sm font-semibold">{role.name}</span>
                  <span className="block text-xs leading-relaxed text-muted">{role.bio}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <label className="block space-y-2">
        <span className="text-sm font-medium text-muted">Your pitch</span>
        <textarea
          value={pitch}
          onChange={(e) => setPitch(e.target.value)}
          rows={6}
          required
          className="w-full rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-white placeholder-muted-2 outline-none transition-colors focus:border-accent"
          placeholder="Describe your startup idea in a few sentences…"
        />
      </label>

      {error && <p className="text-sm text-danger">{error}</p>}

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-full bg-accent px-6 py-2.5 text-sm font-semibold text-surface shadow-lg shadow-accent/20 transition-all hover:bg-accent-2 active:scale-[0.98] disabled:opacity-50 sm:w-auto"
      >
        {submitting ? "Starting…" : "Start debate"}
      </button>
    </form>
  );
}
