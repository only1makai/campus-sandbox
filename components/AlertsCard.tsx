"use client";

import { useEffect, useState, useTransition } from "react";
import { motion } from "framer-motion";
import { Bell } from "lucide-react";
import { currentSubscription, saveSubscription, turnOffAlerts } from "@/lib/push-client";
import { tapPress, transitionFast } from "@/lib/motion";

type State = "loading" | "hidden" | "install" | "off" | "on" | "blocked";

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

async function detect(): Promise<State> {
  if (!PUBLIC_KEY) return "hidden";
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    // iPhones allow alerts only for sites added to the Home Screen.
    return /iPhone|iPad/.test(navigator.userAgent) ? "install" : "hidden";
  }
  if (Notification.permission === "denied") return "blocked";
  const subscription = await currentSubscription();
  if (!subscription || Notification.permission !== "granted") return "off";
  // Save again: someone else may have used this browser since.
  return (await saveSubscription(subscription)) ? "on" : "off";
}

/**
 * Turns alerts on or off for this device: new messages and saved searches share
 * one switch. In a chat it only shows while
 * alerts are off (`promptOnly`); the inbox always shows it.
 */
export default function AlertsCard({
  promptOnly = false,
  prompt = "Get an alert for new messages when the app is closed.",
}: {
  promptOnly?: boolean;
  prompt?: string;
}) {
  const [state, setState] = useState<State>("loading");
  const [error, setError] = useState<string | null>(null);
  const [busy, startT] = useTransition();

  useEffect(() => {
    detect().then(setState, () => setState("hidden"));
  }, []);

  const turnOn = () => {
    setError(null);
    startT(async () => {
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "blocked" : "off");
          return;
        }
        const registration = await navigator.serviceWorker.register("/sw.js");
        await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: PUBLIC_KEY,
        });
        if (!(await saveSubscription(subscription))) throw new Error("not saved");
        setState("on");
      } catch (err) {
        console.warn("[alerts] turning on failed:", err);
        setError("Couldn't turn on alerts. Try again in a moment.");
      }
    });
  };

  if (state === "loading" || state === "hidden") return null;
  if (promptOnly && (state === "on" || state === "blocked")) return null;

  if (state === "off") {
    return (
      <div className="mt-3 rounded-card border-2 border-ink bg-card p-3 shadow-resting">
        <div className="flex items-center justify-between gap-3">
          <p className="text-meta text-text-secondary">
            {prompt}
          </p>
          <motion.button
            type="button"
            onClick={turnOn}
            disabled={busy}
            whileTap={tapPress}
            transition={transitionFast}
            className="flex shrink-0 items-center gap-1.5 rounded-btn border-2 border-ink bg-gold px-3 py-2 font-sans text-meta font-semibold text-ink shadow-resting transition-shadow hover:shadow-elevated hover:bg-gold-hover disabled:opacity-60"
          >
            <Bell size={15} />
            {busy ? "…" : "Turn on"}
          </motion.button>
        </div>
        {error && (
          <p className="mt-2 rounded-chip border-2 border-ink bg-tomato px-2 py-1 text-meta font-semibold text-white">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <p className="mt-3 text-meta text-text-secondary">
      {state === "install" &&
        "To get alerts on iPhone, tap Share, then Add to Home Screen, and open the app from there."}
      {state === "blocked" && "Alerts are blocked for this site in your browser settings."}
      {state === "on" && (
        <>
          Alerts are on for this device.{" "}
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              startT(async () => {
                await turnOffAlerts();
                setState("off");
              })
            }
            className="font-semibold text-link-blue hover:underline"
          >
            Turn off
          </button>
        </>
      )}
    </p>
  );
}
