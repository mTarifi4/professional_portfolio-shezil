import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export type StoredReminder = {
  id: string;
  title: string;
  kind: "custom" | "medication" | "post-meal";
  enabled: boolean;
  time: string | null;
  scheduledAt: string | null;
  lastSentAt: string | null;
};

export const shezilPushDevicesTable = pgTable(
  "shezil_push_devices",
  {
    deviceKey: text("device_key").primaryKey(),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    timezone: text("timezone").notNull().default("UTC"),
    reminders: jsonb("reminders")
      .$type<StoredReminder[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index("shezil_push_devices_endpoint_idx").on(table.endpoint)],
);
