"use client";

import { useState, useTransition } from "react";
import { setNewPassword } from "@/app/actions/auth";
import { attempt } from "@/lib/attempt";

export default function NewPasswordForm({ email }: { email: string }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, startT] = useTransition();

  return (
    <form
      className="flex w-full max-w-md flex-col gap-3 rounded-card border-2 border-ink bg-card p-8 shadow-resting"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startT(async () => {
          // a saved password redirects home, so only a failure comes back
          const result = await attempt(() => setNewPassword(password));
          if (!result.ok) setError(result.error ?? "Something went wrong.");
        });
      }}
    >
      <h1 className="font-display text-heading text-ink">Pick a new password</h1>
      <p className="text-body text-text-secondary">For {email}</p>
      {/* lets a password manager update the right entry */}
      <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
      <input
        type="password"
        required
        minLength={8}
        aria-label="New password"
        autoComplete="new-password"
        placeholder="New password (8+ characters)"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className="w-full rounded-btn border-2 border-ink bg-cream px-3 py-2 text-body text-ink placeholder:text-text-faint focus:bg-card focus:outline-none"
      />
      {error && (
        <p
          role="alert"
          className="rounded-chip border-2 border-ink bg-tomato px-3 py-2 text-meta font-semibold text-white"
        >
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="mt-1 rounded-btn border-2 border-ink bg-gold px-4 py-2.5 font-sans text-body font-semibold text-ink shadow-resting transition-shadow hover:bg-gold-hover hover:shadow-elevated disabled:opacity-60"
      >
        {busy ? "Saving…" : "Save password"}
      </button>
    </form>
  );
}
