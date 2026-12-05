import { createHash } from "node:crypto";
import type { Request } from "express";
import type { UpsertPushSubscriptionHeader } from "@workspace/api-zod";

type DeviceHeaderSchema = typeof UpsertPushSubscriptionHeader;

/**
 * Reads the per-browser token from `X-Shezil-Device` and returns the key it is
 * stored under. Only the hash is persisted, so the database alone cannot be
 * used to act as a device.
 */
export function readDeviceKey(req: Request, schema: DeviceHeaderSchema): string | null {
  const parsed = schema.safeParse({ "X-Shezil-Device": req.get("X-Shezil-Device") ?? "" });
  if (!parsed.success) return null;
  return createHash("sha256").update(parsed.data["X-Shezil-Device"]).digest("hex");
}
