import { inject } from "vitest";
import webPush from "web-push";

// Runs before each test file imports the app, so env validation sees these.
const vapidKeys = webPush.generateVAPIDKeys();
process.env.DATABASE_URL = inject("databaseUrl");
process.env.PORT = "8080";
process.env.VAPID_PUBLIC_KEY = vapidKeys.publicKey;
process.env.VAPID_PRIVATE_KEY = vapidKeys.privateKey;
process.env.VAPID_SUBJECT = "mailto:tests@shezil.local";
process.env.LOG_LEVEL = "silent";
