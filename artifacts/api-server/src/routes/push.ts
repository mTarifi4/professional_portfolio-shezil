import { Router, type IRouter } from "express";
import {
  DeletePushSubscriptionHeader,
  GetPushPublicKeyResponse,
  UpsertPushSubscriptionBody,
  UpsertPushSubscriptionHeader,
  UpsertPushSubscriptionResponse,
} from "@workspace/api-zod";
import { readDeviceKey } from "../lib/device-token";
import { env } from "../lib/env";
import { deleteDevice, upsertDevice } from "../lib/store";

const router: IRouter = Router();

router.get("/push/public-key", (_req, res): void => {
  res.json(GetPushPublicKeyResponse.parse({ publicKey: env.VAPID_PUBLIC_KEY }));
});

router.put("/push/subscription", async (req, res): Promise<void> => {
  const deviceKey = readDeviceKey(req, UpsertPushSubscriptionHeader);
  if (!deviceKey) {
    res.status(400).json({ error: "A valid device token is required." });
    return;
  }
  const body = UpsertPushSubscriptionBody.safeParse(req.body);
  if (!body.success || !body.data.endpoint.startsWith("https://")) {
    res.status(400).json({ error: "A valid secure browser push subscription is required." });
    return;
  }
  await upsertDevice(deviceKey, {
    endpoint: body.data.endpoint,
    p256dh: body.data.keys.p256dh,
    auth: body.data.keys.auth,
  });
  res.json(UpsertPushSubscriptionResponse.parse({ subscribed: true }));
});

router.delete("/push/subscription", async (req, res): Promise<void> => {
  const deviceKey = readDeviceKey(req, DeletePushSubscriptionHeader);
  if (!deviceKey) {
    res.status(400).json({ error: "A valid device token is required." });
    return;
  }
  await deleteDevice(deviceKey);
  res.sendStatus(204);
});

export default router;
