"use client";

import { useState, useTransition } from "react";
import { motion } from "framer-motion";
import { signInAction, signUpAction } from "@/app/actions/auth";
import { attempt } from "@/lib/attempt";
import { fadeUp, tapPress, transitionFast } from "@/lib/motion";

const inputClass =
  "w-full rounded-btn border-2 border-ink bg-cream px-3 py-2 text-body text-ink placeholder:text-text-faint focus:outline-none focus:bg-card";

export default function AuthCard({
  next,
  contextLine,
  linkFailed = false,
}: {
  /** validated deep-link destination to land on after auth */
  next?: string;
  /** contextual sub-heading for the current destination, if known */
  contextLine?: string;
  /** they came from an email confirmation link that didn't work */
  linkFailed?: boolean;
} = {}) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState(false);
  const [busy, startTransition] = useTransition();

  const submit = () => {
    setError(null);
    startTransition(async () => {
      const result =
        mode === "signin"
          ? await attempt(() => signInAction({ email, password, next }))
          : await attempt(() => signUpAction({ email, password, handle, displayName, next }));
      // redirect() throws past this point on success
      if (result && !result.ok) setError(result.error ?? "Something went wrong.");
      else if (result?.confirmationPending) setPendingConfirmation(true);
    });
  };

  if (pendingConfirmation) {
    return (
      <motion.div
        {...fadeUp}
        className="w-full max-w-md rounded-card border-2 border-ink bg-card p-8 text-center shadow-resting"
      >
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-chip border-2 border-ink bg-gold font-display text-3xl shadow-resting">
          ✉
        </span>
        <h2 className="mt-4 font-display text-heading text-ink">Check your inbox</h2>
        <p className="mt-2 text-body text-text-secondary">
          We sent a confirmation link to your @ucsc.edu address. Click it and
          you&apos;re a verified slug.
        </p>
      </motion.div>
    );
  }

  return (
    <motion.div
      {...fadeUp}
      className="w-full max-w-md rounded-card border-2 border-ink bg-card p-8 shadow-resting"
    >
      <h1 className="font-display text-heading text-ink">
        {mode === "signin" ? "Welcome back, slug" : "Join the sandbox"}
      </h1>
      {contextLine && (
        <p className="mt-1 text-meta font-semibold text-gold-active">{contextLine}</p>
      )}
      <p className="mt-1 text-body text-text-secondary">
        {mode === "signin"
          ? "Sign in to upvote and ship."
          : "UCSC students only — your @ucsc.edu email is your student badge."}
      </p>

      {linkFailed && (
        <p className="mt-3 rounded-btn border-2 border-border-soft bg-cream px-3 py-2 text-meta text-ink">
          That email link didn&apos;t work. It may be old or already used. If you&apos;ve
          confirmed before, just sign in.
        </p>
      )}

      <form
        className="mt-6 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          type="email"
          aria-label="UCSC email"
          autoComplete="email"
          required
          placeholder="sammy.slug@ucsc.edu"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputClass}
        />
        <input
          type="password"
          aria-label="Password"
          autoComplete={mode === "signin" ? "current-password" : "new-password"}
          required
          minLength={8}
          placeholder="Password (8+ characters)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputClass}
        />
        {mode === "signup" && (
          <>
            <input
              type="text"
              required
              aria-label="Handle"
              autoComplete="username"
              autoCapitalize="none"
              placeholder="handle (e.g. sammy.ships)"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              className={inputClass}
            />
            <input
              type="text"
              aria-label="Display name (optional)"
              autoComplete="name"
              placeholder="Display name (optional)"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className={inputClass}
            />
          </>
        )}

        {error && (
          <p role="alert" className="rounded-chip border-2 border-ink bg-tomato px-3 py-2 text-meta font-semibold text-white">
            {error}
          </p>
        )}

        <motion.button
          type="submit"
          disabled={busy}
          whileTap={tapPress}
          transition={transitionFast}
          className="mt-1 rounded-btn border-2 border-ink bg-gold px-4 py-2.5 font-sans text-body font-semibold text-ink shadow-resting transition-shadow hover:shadow-elevated hover:bg-gold-hover active:bg-gold-active disabled:opacity-60"
        >
          {busy ? "One sec…" : mode === "signin" ? "Sign in" : "Sign up"}
        </motion.button>
      </form>

      <button
        type="button"
        onClick={() => {
          setMode(mode === "signin" ? "signup" : "signin");
          setError(null);
        }}
        className="mt-4 text-meta font-semibold text-link-blue underline-offset-2 hover:underline"
      >
        {mode === "signin" ? "New here? Create an account" : "Already a slug? Sign in"}
      </button>
    </motion.div>
  );
}
