"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { supabaseServer } from "@/lib/supabase/server";
import { isUcscEmail, isValidHandle } from "@/lib/identity";
import { safeInternalPath } from "@/lib/redirect";

export interface AuthResult {
  ok: boolean;
  error?: string;
  /** signup landed but needs email confirmation */
  confirmationPending?: boolean;
  /** right password, but they never clicked the confirmation link */
  unconfirmed?: boolean;
}

/** Where emailed links come back to: whichever address this page was opened on. */
async function siteOrigin(): Promise<string> {
  return (await headers()).get("origin") ?? "http://localhost:3000";
}

const confirmUrl = (origin: string, next: string) =>
  `${origin}/auth/confirm?next=${encodeURIComponent(next)}`;

/** Supabase limits how often it emails one address. */
const emailError = (error: { status?: number }): string =>
  error.status === 429
    ? "We just sent one. Wait a minute, then try again."
    : "Couldn't send the email. Try again in a moment.";

/**
 * UCSC-gated email+password signup. The domain check here gives a friendly
 * error; the auth.users BEFORE INSERT trigger is the hard gate.
 */
export async function signUpAction(input: {
  email: string;
  password: string;
  handle: string;
  displayName: string;
  /** deep-link destination to land on after email confirmation */
  next?: string;
}): Promise<AuthResult> {
  const email = input.email.trim().toLowerCase();
  if (!isUcscEmail(email)) {
    return { ok: false, error: "Campus Sandbox is UCSC-only — use your @ucsc.edu email." };
  }
  if (input.password.length < 8) {
    return { ok: false, error: "Password needs at least 8 characters." };
  }
  const handle = input.handle.trim().toLowerCase();
  if (!isValidHandle(handle)) {
    return {
      ok: false,
      error: "Handle: 2–27 characters, lowercase letters, numbers, dots, dashes.",
    };
  }

  // The signup trigger adds a suffix to a taken handle instead of failing, and
  // handles are permanent, so say so while they can still pick another.
  const supabase = await supabaseServer();
  const { data: taken } = await supabase
    .from("profiles")
    .select("id")
    .eq("handle", handle)
    .maybeSingle();
  if (taken) return { ok: false, error: `@${handle} is taken. Pick another handle.` };

  // Carry the (validated) deep link through the email round-trip via the
  // confirmation URL — a cookie wouldn't survive the click on another device.
  const next = safeInternalPath(input.next);
  const origin = await siteOrigin();
  const { data, error } = await supabase.auth.signUp({
    email,
    password: input.password,
    options: {
      data: { handle, display_name: input.displayName.trim() || handle },
      emailRedirectTo: confirmUrl(origin, next),
    },
  });

  if (error) return { ok: false, error: error.message };

  // With email confirmation enabled there's no session yet.
  if (!data.session) return { ok: true, confirmationPending: true };
  redirect(next);
}

export async function signInAction(input: {
  email: string;
  password: string;
  /** deep-link destination to land on after sign-in */
  next?: string;
}): Promise<AuthResult> {
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithPassword({
    email: input.email.trim().toLowerCase(),
    password: input.password,
  });
  if (error?.code === "email_not_confirmed") {
    return {
      ok: false,
      unconfirmed: true,
      error: "Confirm your email first. Look for our link in your inbox.",
    };
  }
  if (error) return { ok: false, error: error.message };
  redirect(safeInternalPath(input.next));
}

export async function resendConfirmation(email: string, next?: string): Promise<AuthResult> {
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: email.trim().toLowerCase(),
    options: { emailRedirectTo: confirmUrl(await siteOrigin(), safeInternalPath(next)) },
  });
  return error ? { ok: false, error: emailError(error) } : { ok: true };
}

/** Emails a reset link. Succeeds for an unknown address too, so the form can't
 *  be used to find out who has an account. */
export async function requestPasswordReset(email: string): Promise<AuthResult> {
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: `${await siteOrigin()}/auth/reset`,
  });
  return error ? { ok: false, error: emailError(error) } : { ok: true };
}

/** Sets the signed-in person's password, after a reset link signed them in. */
export async function setNewPassword(password: string): Promise<AuthResult> {
  if (password.length < 8) {
    return { ok: false, error: "Password needs at least 8 characters." };
  }
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { ok: false, error: error.message };
  redirect("/");
}

export async function signOutAction(): Promise<void> {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  redirect("/");
}
