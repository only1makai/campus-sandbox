"use client";

import { useState, useTransition } from "react";
import { motion } from "framer-motion";
import {
  requestPasswordReset,
  resendConfirmation,
  signInAction,
  signUpAction,
} from "@/app/actions/auth";
import { attempt } from "@/lib/attempt";
import { fadeUp, tapPress, transitionFast } from "@/lib/motion";

const inputClass =
  "w-full rounded-btn border-2 border-ink bg-cream px-3 py-2 text-body text-ink placeholder:text-text-faint focus:outline-none focus:bg-card";

const TITLE = {
  signin: "Welcome back, slug",
  signup: "Join the sandbox",
  forgot: "Forgot your password?",
};
const SUBTITLE = {
  signin: "Sign in to upvote and ship.",
  signup: "UCSC students only — your @ucsc.edu email is your student badge.",
  forgot: "Enter your email and we'll send a link to pick a new one.",
};
const SUBMIT = { signin: "Sign in", signup: "Sign up", forgot: "Email me a link" };

export default function AuthCard({
  next,
  contextLine,
  failedLink,
}: {
  /** validated deep-link destination to land on after auth */
  next?: string;
  /** contextual sub-heading for the current destination, if known */
  contextLine?: string;
  /** they came from an emailed link that didn't work */
  failedLink?: "confirmation" | "reset";
} = {}) {
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** which email we just sent; the card then says to check the inbox */
  const [sent, setSent] = useState<"confirmation" | "reset" | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [resent, setResent] = useState(false);
  const [busy, startTransition] = useTransition();

  const submit = () => {
    setError(null);
    setUnconfirmed(false);
    startTransition(async () => {
      if (mode === "forgot") {
        const result = await attempt(() => requestPasswordReset(email));
        if (result.ok) setSent("reset");
        else setError(result.error ?? "Something went wrong.");
        return;
      }
      const result =
        mode === "signin"
          ? await attempt(() => signInAction({ email, password, next }))
          : await attempt(() => signUpAction({ email, password, handle, displayName, next }));
      // redirect() throws past this point on success
      if (result && !result.ok) {
        setError(result.error ?? "Something went wrong.");
        setUnconfirmed("unconfirmed" in result && !!result.unconfirmed);
      } else if (result?.confirmationPending) setSent("confirmation");
    });
  };

  const resend = () => {
    setError(null);
    setResent(false);
    startTransition(async () => {
      const result = await attempt(() => resendConfirmation(email, next));
      if (!result.ok) {
        setError(result.error ?? "Something went wrong.");
        return;
      }
      setUnconfirmed(false);
      setSent("confirmation");
      setResent(true);
    });
  };

  const changeMode = (to: typeof mode) => {
    setMode(to);
    setSent(null);
    setError(null);
    setUnconfirmed(false);
    setResent(false);
  };

  const linkClass =
    "mt-4 min-h-6 text-meta font-semibold text-link-blue underline-offset-2 hover:underline disabled:opacity-60";

  if (sent) {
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
          {sent === "confirmation"
            ? `We sent a confirmation link to ${email.trim()}. Click it and you're a verified slug.`
            : `If ${email.trim()} has an account, we sent it a link to pick a new password. Open it in this browser.`}
        </p>
        <p className="mt-2 text-meta text-text-secondary">
          Nothing after a few minutes? Check your spam folder.
        </p>
        {error && (
          <p role="alert" className="mt-3 text-meta font-semibold text-tomato">
            {error}
          </p>
        )}
        {resent && (
          <p role="status" className="mt-3 text-meta font-semibold text-ink">
            Sent again.
          </p>
        )}
        <div className="flex justify-center gap-6">
          {sent === "confirmation" && (
            <button type="button" disabled={busy} onClick={resend} className={linkClass}>
              {busy ? "Sending…" : "Send it again"}
            </button>
          )}
          <button type="button" onClick={() => changeMode("signin")} className={linkClass}>
            Back to sign in
          </button>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      {...fadeUp}
      className="w-full max-w-md rounded-card border-2 border-ink bg-card p-8 shadow-resting"
    >
      <h1 className="font-display text-heading text-ink">
        {TITLE[mode]}
      </h1>
      {contextLine && mode !== "forgot" && (
        <p className="mt-1 text-meta font-semibold text-gold-active">{contextLine}</p>
      )}
      <p className="mt-1 text-body text-text-secondary">
        {SUBTITLE[mode]}
      </p>

      {failedLink && (
        <p className="mt-3 rounded-btn border-2 border-border-soft bg-cream px-3 py-2 text-meta text-ink">
          That email link didn&apos;t work. It may be old or already used.{" "}
          {failedLink === "confirmation"
            ? "If you've confirmed before, just sign in."
            : "Tap Forgot password to get a new one."}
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
        {mode !== "forgot" && (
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
        )}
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
        {unconfirmed && (
          <button type="button" disabled={busy} onClick={resend} className={`${linkClass} mt-0 self-start`}>
            Resend the confirmation email
          </button>
        )}

        <motion.button
          type="submit"
          disabled={busy}
          whileTap={tapPress}
          transition={transitionFast}
          className="mt-1 rounded-btn border-2 border-ink bg-gold px-4 py-2.5 font-sans text-body font-semibold text-ink shadow-resting transition-shadow hover:shadow-elevated hover:bg-gold-hover active:bg-gold-active disabled:opacity-60"
        >
          {busy ? "One sec…" : SUBMIT[mode]}
        </motion.button>
      </form>

      <div className="flex flex-wrap justify-between gap-x-6">
        <button
          type="button"
          onClick={() => changeMode(mode === "signin" ? "signup" : "signin")}
          className={linkClass}
        >
          {mode === "signin" ? "New here? Create an account" : "Already a slug? Sign in"}
        </button>
        {mode === "signin" && (
          <button type="button" onClick={() => changeMode("forgot")} className={linkClass}>
            Forgot password?
          </button>
        )}
      </div>
    </motion.div>
  );
}
