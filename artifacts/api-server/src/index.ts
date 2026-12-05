import app from "./app";
import { env } from "./lib/env";
import { logger } from "./lib/logger";
import { sendPush } from "./lib/push-config";
import { startReminderScheduler } from "./lib/reminder-scheduler";

app.listen(env.PORT, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port: env.PORT }, "Server listening");
  startReminderScheduler(sendPush);
});
