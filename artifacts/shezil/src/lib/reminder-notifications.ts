export type ReminderKind = "custom" | "medication" | "post-meal";
export type ReminderForPush = {
  id: string;
  title: string;
  kind?: ReminderKind;
  enabled: boolean;
  time?: string;
  scheduledAt?: string;
};
export type SyncedReminder = ReminderForPush & {
  kind: ReminderKind;
  time: string | null;
  scheduledAt: string | null;
  lastSentAt: string | null;
};

const DEVICE_TOKEN_KEY = "shezil.push.device.v1";
const API_ROOT = "/api";

function getDeviceToken() {
  let token = localStorage.getItem(DEVICE_TOKEN_KEY);
  if (!token) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    token = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(DEVICE_TOKEN_KEY, token);
  }
  return token;
}

function decodeApplicationServerKey(encoded: string) {
  const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const binary = window.atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

async function request<T>(
  path: string,
  token?: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) headers.set("X-Shezil-Device", token);
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await fetch(`${API_ROOT}${path}`, { ...init, headers });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error || `Notification server returned ${response.status}.`);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

function reminderPayload(reminders: ReminderForPush[]) {
  return {
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    reminders: reminders.map((reminder) => ({
      id: reminder.id,
      title: reminder.title,
      kind: reminder.kind ?? "custom",
      enabled: reminder.enabled,
      ...(reminder.time ? { time: reminder.time } : {}),
      ...(reminder.scheduledAt ? { scheduledAt: reminder.scheduledAt } : {}),
    })),
  };
}

export async function enableBackgroundReminders(reminders: ReminderForPush[]) {
  if (!("Notification" in window) || !("serviceWorker" in navigator)) {
    throw new Error("This browser does not support Web Push notifications.");
  }
  if (!("PushManager" in window)) {
    throw new Error("Push notifications are unavailable in this browser context. On iPhone, install Shezil to the Home Screen first.");
  }
  const permission =
    Notification.permission === "granted"
      ? "granted"
      : await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notification permission was not granted.");
  }

  const token = getDeviceToken();
  const { publicKey } = await request<{ publicKey: string }>("/push/public-key");
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeApplicationServerKey(publicKey),
    });
  }
  const serialized = subscription.toJSON();
  if (!serialized.endpoint || !serialized.keys?.p256dh || !serialized.keys.auth) {
    throw new Error("The browser returned an incomplete push subscription.");
  }
  await request("/push/subscription", token, {
    method: "PUT",
    body: JSON.stringify({
      endpoint: serialized.endpoint,
      keys: { p256dh: serialized.keys.p256dh, auth: serialized.keys.auth },
    }),
  });
  const synced = await syncBackgroundReminders(reminders, token);
  return { reminders: synced };
}

export async function syncBackgroundReminders(reminders: ReminderForPush[], token = getDeviceToken()) {
  const result = await request<{ timezone: string; reminders: SyncedReminder[] }>(
    "/reminders",
    token,
    { method: "PUT", body: JSON.stringify(reminderPayload(reminders)) },
  );
  return result.reminders;
}

export async function loadBackgroundReminders() {
  const token = getDeviceToken();
  return request<{ timezone: string; reminders: SyncedReminder[] }>("/reminders", token);
}

export async function disableBackgroundReminders() {
  const token = getDeviceToken();
  await request<void>("/push/subscription", token, { method: "DELETE" });
  if (!("serviceWorker" in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) await subscription.unsubscribe();
  } catch {
    // The server schedule has already been removed; browser cleanup is best-effort.
  }
}
