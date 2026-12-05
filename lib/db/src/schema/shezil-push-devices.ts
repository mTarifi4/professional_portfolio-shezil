import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const shezilPushDevicesTable = pgTable(
  "shezil_push_devices",
  {
    deviceKey: text("device_key").primaryKey(),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    timezone: text("timezone").notNull().default("UTC"),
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
