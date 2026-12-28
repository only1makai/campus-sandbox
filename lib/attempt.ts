import { unstable_rethrow } from "next/navigation";

const NO_ANSWER =
  "We couldn't confirm that went through. Check your connection, then try again. If it keeps happening, reload the page.";

/** Fits every action's result type; the auth actions name their message `error`. */
type NoAnswer = { ok: false; reason: "error"; message: string; error: string };

/**
 * Calls a server action from a client component. Actions return `{ ok: false }`
 * for errors they know about, but the call itself rejects when the phone is
 * offline or a new version was deployed since the page loaded. Inside a
 * transition that rejection reaches the error page, which replaces the form and
 * loses everything typed. This turns it into an ordinary `{ ok: false }`.
 *
 * The wording is careful on purpose: the server may have finished the work and
 * only the answer was lost.
 */
export async function attempt<T>(action: () => Promise<T>): Promise<T | NoAnswer> {
  try {
    return await action();
  } catch (err) {
    unstable_rethrow(err); // redirect() travels as an error too
    console.warn("[action] no answer:", err);
    return { ok: false, reason: "error", message: NO_ANSWER, error: NO_ANSWER };
  }
}
