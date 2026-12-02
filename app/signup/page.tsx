"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "../../src/auth/client";

const inputClass =
  "w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-white placeholder-muted-2 outline-none transition-colors focus:border-accent";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const { error: signUpError } = await authClient.signUp.email({ name, email, password });
    setSubmitting(false);
    if (signUpError) {
      setError(signUpError.message ?? "Sign up failed");
      return;
    }
    router.push("/");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,_var(--color-surface-2),_var(--color-surface))] p-6">
      <div className="w-full max-w-sm rounded-3xl border border-line bg-surface-2/90 p-8 shadow-2xl backdrop-blur">
        <div className="mb-6 text-center">
          <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/10 text-xl font-bold text-accent">
            P
          </div>
          <h1 className="text-xl font-semibold">Create an account</h1>
          <p className="mt-1 text-sm text-muted">Start debating your ideas</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-1.5 text-sm text-muted">
            Name
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
          <label className="block space-y-1.5 text-sm text-muted">
            Email
            <input
              type="email"
              className={inputClass}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          <label className="block space-y-1.5 text-sm text-muted">
            Password
            <input
              type="password"
              className={inputClass}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
            />
          </label>
          {error && <p className="text-sm text-danger">{error}</p>}
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-full bg-accent py-2.5 text-sm font-semibold text-surface shadow-lg shadow-accent/20 transition-all hover:bg-accent-2 active:scale-[0.98] disabled:opacity-50"
          >
            {submitting ? "Signing up…" : "Sign up"}
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-muted">
          Already have an account?{" "}
          <a href="/login" className="font-medium text-accent hover:underline">
            Log in
          </a>
        </p>
      </div>
    </main>
  );
}
