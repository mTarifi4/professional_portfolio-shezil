import { createHash, randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { db, shezilPushDevicesTable, shezilRemindersTable, type Reminder } from "@workspace/db";
import app from "../app";

export const PUSH_TARGET = {
  endpoint: "https://push.example.test/subscription",
  p256dh: "test-p256dh",
  auth: "test-auth",
};

export function newDeviceToken() {
  return randomBytes(32).toString("hex");
}

export function deviceKeyFor(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function resetDatabase() {
  // Reminders are removed with their device.
  await db.delete(shezilPushDevicesTable);
}

export async function seedDevice(
  deviceKey: string,
  timezone: string,
  reminders: Array<Omit<Reminder, "deviceKey" | "lastSentAt"> & { lastSentAt?: Date | null }>,
) {
  await db.insert(shezilPushDevicesTable).values({ deviceKey, timezone, ...PUSH_TARGET });
  if (reminders.length) {
    await db.insert(shezilRemindersTable).values(reminders.map((reminder) => ({ ...reminder, deviceKey })));
  }
}

export async function startTestServer() {
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/api`,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}
