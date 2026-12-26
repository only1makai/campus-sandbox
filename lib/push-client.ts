import { deletePushSubscription, savePushSubscription } from "@/app/actions/alerts";

/** This browser's push subscription, if alerts are on. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  // getRegistration, not `ready`: `ready` never settles when there's no worker.
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function saveSubscription(subscription: PushSubscription): Promise<boolean> {
  const { endpoint, keys } = subscription.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) return false;
  return (await savePushSubscription({ endpoint, p256dh: keys.p256dh, auth: keys.auth })).ok;
}

/**
 * Turn alerts off on this device. Also runs at sign-out, so the next person to
 * use a shared browser doesn't get this student's alerts.
 */
export async function turnOffAlerts(): Promise<void> {
  try {
    const subscription = await currentSubscription();
    if (!subscription) return;
    await deletePushSubscription(subscription.endpoint);
    await subscription.unsubscribe();
  } catch (err) {
    console.warn("[alerts] turning off failed:", err);
  }
}
