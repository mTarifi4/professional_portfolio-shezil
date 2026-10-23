import { createECDH, createHmac } from "node:crypto";
import webPush from "web-push";

const P256_ORDER = BigInt(
  "0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551",
);

let cachedPublicKey: string | undefined;

function getSubject(): string {
  if (process.env.WEB_PUSH_SUBJECT) return process.env.WEB_PUSH_SUBJECT;
  const domain =
    process.env.REPLIT_DOMAINS?.split(",")[0]?.trim() ||
    process.env.REPLIT_DEV_DOMAIN?.trim();
  return domain
    ? `https://${domain.replace(/^https?:\/\//, "")}`
    : "https://localhost";
}

export function configureWebPush(): string {
  if (cachedPublicKey) return cachedPublicKey;

  const sessionSecret = process.env.SESSION_SECRET;
  if (!sessionSecret) {
    throw new Error("Push notification signing is not configured.");
  }

  // Derive a dedicated, stable P-256 VAPID key with a domain-separated seed.
  // The private value stays in this server process and is never returned.
  const digest = createHmac("sha256", sessionSecret)
    .update("shezil-web-push-vapid-v1")
    .digest();
  const scalar = (BigInt(`0x${digest.toString("hex")}`) % (P256_ORDER - 1n)) + 1n;
  const privateKey = Buffer.from(scalar.toString(16).padStart(64, "0"), "hex");
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(privateKey);
  const publicKey = ecdh.getPublicKey(undefined, "uncompressed").toString("base64url");

  webPush.setVapidDetails(
    getSubject(),
    publicKey,
    privateKey.toString("base64url"),
  );
  cachedPublicKey = publicKey;
  return publicKey;
}

export { webPush };
