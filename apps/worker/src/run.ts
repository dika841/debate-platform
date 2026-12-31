import { logger, runScheduledJobs } from "./jobs.ts";

const INTERVAL_MS = 60_000;

const tick = async (): Promise<void> => {
	const results = await runScheduledJobs(new Date(), {
		NODE_ENV: process.env.NODE_ENV,
		DATABASE_URL: process.env.DATABASE_URL,
		WEB_ORIGIN: process.env.WEB_ORIGIN,
		RESEND_API_KEY: process.env.RESEND_API_KEY,
		EMAIL_FROM: process.env.EMAIL_FROM,
		DEADLINE_REMINDER_MINUTES: process.env.DEADLINE_REMINDER_MINUTES,
		NOTIFICATION_RETENTION_DAYS: process.env.NOTIFICATION_RETENTION_DAYS,
		REPORT_RETENTION_DAYS: process.env.REPORT_RETENTION_DAYS,
		AUDIT_RETENTION_DAYS: process.env.AUDIT_RETENTION_DAYS,
	});
	logger.debug({ results }, "worker.local.tick");
};

logger.info({ intervalMs: INTERVAL_MS }, "worker.local.start");

const interval = setInterval(() => {
	void tick();
}, INTERVAL_MS);

const shutdown = (signal: string): void => {
	logger.info({ signal }, "worker.local.stop");
	clearInterval(interval);
	process.exit(0);
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
