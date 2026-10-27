import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  db,
  shezilPushDevicesTable,
  type StoredReminder,
} from "@workspace/db";
import {
  DeletePushSubscriptionHeader,
  GetDeviceRemindersHeader,
  GetDeviceRemindersResponse,
  GetPushPublicKeyResponse,
  SyncDeviceRemindersBody,
  SyncDeviceRemindersHeader,
  SyncDeviceRemindersResponse,
  UpsertPushSubscriptionBody,
  UpsertPushSubscriptionHeader,
  UpsertPushSubscriptionResponse,
} from "@workspace/api-zod";
import { configureWebPush } from "../lib/push-config";

const router: IRouter = Router();

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function responseReminder(reminder: StoredReminder) {
  return {
    ...reminder,
    time: reminder.time,
    scheduledAt: reminder.scheduledAt,
    lastSentAt: reminder.lastSentAt,
  };
}

function isValidTimeZone(timezone: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

router.get("/push/public-key", (req, res): void => {
  try {
    res.json(GetPushPublicKeyResponse.parse({ publicKey: configureWebPush() }));
  } catch (error) {
    req.log.warn({ err: error }, "Web Push key is unavailable");
    res.status(503).json({ error: "Background notifications are unavailable." });
  }
});

router.put("/push/subscription", async (req, res): Promise<void> => {
  const headers = UpsertPushSubscriptionHeader.safeParse({
    "X-Shezil-Device": req.get("X-Shezil-Device") ?? "",
  });
  if (!headers.success) {
    res.status(400).json({ error: "A valid device token is required." });
    return;
  }
  const body = UpsertPushSubscriptionBody.safeParse(req.body);
  if (!body.success || !body.data.endpoint.startsWith("https://")) {
    res.status(400).json({ error: "A valid secure browser push subscription is required." });
    return;
  }
  try {
    configureWebPush();
  } catch {
    res.status(503).json({ error: "Background notifications are unavailable." });
    return;
  }

  const deviceKey = hashToken(headers.data["X-Shezil-Device"]);
  await db
    .insert(shezilPushDevicesTable)
    .values({
      deviceKey,
      endpoint: body.data.endpoint,
      p256dh: body.data.keys.p256dh,
      auth: body.data.keys.auth,
    })
    .onConflictDoUpdate({
      target: shezilPushDevicesTable.deviceKey,
      set: {
        endpoint: body.data.endpoint,
        p256dh: body.data.keys.p256dh,
        auth: body.data.keys.auth,
        updatedAt: new Date(),
      },
    });
  res.json(UpsertPushSubscriptionResponse.parse({ subscribed: true }));
});

router.delete("/push/subscription", async (req, res): Promise<void> => {
  const headers = DeletePushSubscriptionHeader.safeParse({
    "X-Shezil-Device": req.get("X-Shezil-Device") ?? "",
  });
  if (!headers.success) {
    res.status(400).json({ error: "A valid device token is required." });
    return;
  }
  await db
    .delete(shezilPushDevicesTable)
    .where(eq(shezilPushDevicesTable.deviceKey, hashToken(headers.data["X-Shezil-Device"])));
  res.sendStatus(204);
});

router.get("/reminders", async (req, res): Promise<void> => {
  const headers = GetDeviceRemindersHeader.safeParse({
    "X-Shezil-Device": req.get("X-Shezil-Device") ?? "",
  });
  if (!headers.success) {
    res.status(400).json({ error: "A valid device token is required." });
    return;
  }
  const deviceKey = hashToken(headers.data["X-Shezil-Device"]);
  const [device] = await db
    .select({
      timezone: shezilPushDevicesTable.timezone,
      reminders: shezilPushDevicesTable.reminders,
    })
    .from(shezilPushDevicesTable)
    .where(eq(shezilPushDevicesTable.deviceKey, deviceKey))
    .limit(1);
  if (!device) {
    res.status(404).json({ error: "This device has no active push subscription." });
    return;
  }
  res.json(
    GetDeviceRemindersResponse.parse({
      timezone: device.timezone,
      reminders: device.reminders.map(responseReminder),
    }),
  );
});

router.put("/reminders", async (req, res): Promise<void> => {
  const headers = SyncDeviceRemindersHeader.safeParse({
    "X-Shezil-Device": req.get("X-Shezil-Device") ?? "",
  });
  if (!headers.success) {
    res.status(400).json({ error: "A valid device token is required." });
    return;
  }
  const body = SyncDeviceRemindersBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "A valid timezone and reminder schedule are required." });
    return;
  }
  if (!isValidTimeZone(body.data.timezone)) {
    res.status(400).json({ error: "A valid timezone and reminder schedule are required." });
    return;
  }
  if (body.data.reminders.some((reminder) =>
    reminder.kind === "post-meal"
      ? !reminder.scheduledAt
      : !reminder.scheduledAt && !reminder.time,
  )) {
    res.status(400).json({ error: "Each reminder needs a valid one-time date or daily time." });
    return;
  }
  const deviceKey = hashToken(headers.data["X-Shezil-Device"]);
  const [device] = await db
    .select({ reminders: shezilPushDevicesTable.reminders })
    .from(shezilPushDevicesTable)
    .where(eq(shezilPushDevicesTable.deviceKey, deviceKey))
    .limit(1);
  if (!device) {
    res.status(404).json({ error: "This device has no active push subscription." });
    return;
  }

  const previousById = new Map(device.reminders.map((reminder) => [reminder.id, reminder]));
  const reminders: StoredReminder[] = body.data.reminders.map((reminder) => {
    const previous = previousById.get(reminder.id);
    const time = reminder.time ?? null;
    const scheduledAt = reminder.scheduledAt?.toISOString() ?? null;
    const unchanged =
      previous?.kind === reminder.kind &&
      previous.time === time &&
      previous.scheduledAt === scheduledAt;
    const expired =
      scheduledAt !== null &&
      Date.now() - new Date(scheduledAt).getTime() > 180_000 &&
      !(unchanged && previous?.lastSentAt);
    const alreadyFired = scheduledAt !== null && Boolean(unchanged && previous?.lastSentAt);
    return {
      id: reminder.id,
      title: reminder.title,
      kind: reminder.kind,
      enabled: reminder.enabled && !expired && !alreadyFired,
      time,
      scheduledAt,
      lastSentAt: unchanged ? previous.lastSentAt : null,
    };
  });

  const [updated] = await db
    .update(shezilPushDevicesTable)
    .set({
      timezone: body.data.timezone,
      reminders,
      updatedAt: new Date(),
    })
    .where(eq(shezilPushDevicesTable.deviceKey, deviceKey))
    .returning({
      timezone: shezilPushDevicesTable.timezone,
      reminders: shezilPushDevicesTable.reminders,
    });
  res.json(
    SyncDeviceRemindersResponse.parse({
      timezone: updated.timezone,
      reminders: updated.reminders.map(responseReminder),
    }),
  );
});

export default router;
