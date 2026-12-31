import { describe, expect, it } from "vitest";
import { JOBS, runScheduledJobs } from "./jobs.ts";

describe("worker jobs", () => {
	it("skips every job without a database URL", async () => {
		const results = await runScheduledJobs(new Date("2026-05-01T00:00:00.000Z"), {});

		expect(results).toHaveLength(6);

		for (const name of Object.values(JOBS)) {
			const result = results.find((entry) => entry.name === name);

			expect(result).toMatchObject({
				name,
				executed: false,
				reason: "DATABASE_URL is not configured",
			});
		}
	});

	it("reports no expired rounds when every job stays idle", async () => {
		const results = await runScheduledJobs(new Date("2026-05-01T00:00:00.000Z"), {
			DATABASE_URL: "postgresql://unused:unused@localhost:5432/unused",
		});

		expect(results.map((result) => result.name)).toEqual([
			JOBS.ROUND_DEADLINE,
			JOBS.VOTING_CLOSE,
			JOBS.RESULTS_FINALIZE,
			JOBS.DEADLINE_REMINDERS,
			JOBS.NOTIFICATION_DISPATCH,
			JOBS.RETENTION_CLEANUP,
		]);
	});
});
