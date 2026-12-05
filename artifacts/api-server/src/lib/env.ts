import { z } from "zod";

const GENERATE_KEYS_HINT = "generate a pair with `pnpm --filter @workspace/api-server exec web-push generate-vapid-keys`";

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive(),
  VAPID_PUBLIC_KEY: z
    .string()
    .regex(/^[A-Za-z0-9_-]{87}$/, `must be a base64url P-256 public key; ${GENERATE_KEYS_HINT}`),
  VAPID_PRIVATE_KEY: z
    .string()
    .regex(/^[A-Za-z0-9_-]{43}$/, `must be a base64url P-256 private key; ${GENERATE_KEYS_HINT}`),
  VAPID_SUBJECT: z
    .string()
    .regex(/^(mailto:\S+@\S+|https:\/\/\S+)$/, "must be a mailto: address or https:// URL that identifies the sender"),
});

function loadEnv() {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid API server environment:\n${problems}`);
  }
  return parsed.data;
}

export const env = loadEnv();
