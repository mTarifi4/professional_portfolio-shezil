import webPush from "web-push";
import { env } from "./env";

export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type PushSender = (target: PushTarget, payload: string, ttlSeconds: number) => Promise<void>;

const vapidDetails = {
  subject: env.VAPID_SUBJECT,
  publicKey: env.VAPID_PUBLIC_KEY,
  privateKey: env.VAPID_PRIVATE_KEY,
};

export const sendPush: PushSender = async (target, payload, ttlSeconds) => {
  await webPush.sendNotification(
    { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
    payload,
    { TTL: ttlSeconds, vapidDetails },
  );
};
