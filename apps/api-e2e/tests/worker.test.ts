import { JOBS, runScheduledJobs } from "@app/worker";
import { afterAll, describe, expect, inject, it } from "vitest";
import { closeDatabase, execute, query } from "./support/db.ts";
import { emailFor } from "./support/http.ts";

const databaseUrl = process.env.DATABASE_URL;
const runId = inject("runId");

const NOW = new Date("2026-08-01T12:00:00.000Z");

type NotificationRow = {
	readonly id: string;
	readonly emailed_at: Date | null;
};

type RoundRow = {
	readonly id: string;
	readonly status: string;
	readonly opens_at: Date | null;
	readonly submission_deadline: Date | null;
	readonly voting_deadline: Date | null;
};

type NotificationTypeRow = {
	readonly type: string;
};

type RoundResultRow = {
	readonly round_id: string;
	readonly outcome: string;
	readonly pro_count: number;
	readonly contra_count: number;
	readonly total_votes: number;
	readonly finalized_by_id: string;
};

type RoomResultRow = {
	readonly room_id: string;
	readonly outcome: string;
	readonly pro_wins: number;
	readonly contra_wins: number;
	readonly draws: number;
	readonly finalized_by_id: string;
};

const createUser = async (
	id: string,
	name: string,
	label: string,
	now: Date,
): Promise<{ readonly id: string; readonly email: string }> => {
	const email = emailFor(runId, label);

	await execute(
		`insert into users
			(id, name, email, email_verified, role, two_factor_enabled, created_at, updated_at)
		 values ($1, $2, $3, true, 'USER', false, $4, $4)`,
		[id, name, email, now],
	);

	return { id, email };
};

const insertNotification = async (input: {
	readonly id: string;
	readonly userId: string;
	readonly title: string;
	readonly body: string;
	readonly createdAt: Date;
	readonly readAt?: Date | null;
	readonly type?: string;
}): Promise<void> => {
	await execute(
		`insert into notifications (id, user_id, type, title, body, read_at, created_at)
		 values ($1, $2, $3, $4, $5, $6, $7)`,
		[
			input.id,
			input.userId,
			input.type ?? "ROUND_OPENED",
			input.title,
			input.body,
			input.readAt ?? null,
			input.createdAt,
		],
	);
};

describe.skipIf(!databaseUrl)("worker automation integration", () => {
	afterAll(async () => {
		await closeDatabase();
	});

	it("emails unread notifications once, skips read/recent rows, and retries failures", async () => {
		const url = databaseUrl as string;
		const one = await createUser(crypto.randomUUID(), "Email One", "worker-email-one", NOW);
		const two = await createUser(crypto.randomUUID(), "Email Two", "worker-email-two", NOW);
		const three = await createUser(crypto.randomUUID(), "Email Three", "worker-email-three", NOW);
		const earlier = new Date(NOW.getTime() - 5 * 60_000);

		const firstEmailId = crypto.randomUUID();
		const readEmailId = crypto.randomUUID();
		const recentEmailId = crypto.randomUUID();
		const secondEmailId = crypto.randomUUID();

		await insertNotification({
			id: firstEmailId,
			userId: one.id,
			title: "Round 2 opened",
			body: "Round 2 is now open for submissions.",
			createdAt: earlier,
		});
		await insertNotification({
			id: readEmailId,
			userId: one.id,
			title: "Already read",
			body: "This notification was opened in the app.",
			createdAt: earlier,
			readAt: new Date(NOW.getTime() - 2 * 60_000),
		});
		await insertNotification({
			id: recentEmailId,
			userId: one.id,
			title: "Still fresh",
			body: "Created inside the grace window.",
			createdAt: new Date(NOW.getTime() - 30_000),
		});
		await insertNotification({
			id: secondEmailId,
			userId: two.id,
			title: "Voting opened",
			body: "Round 1 is now open for voting.",
			createdAt: earlier,
		});

		const requests: {
			readonly authorization: string | null;
			readonly body: {
				readonly from: string;
				readonly to: string;
				readonly subject: string;
				readonly text: string;
			};
		}[] = [];
		const fetchImpl: typeof fetch = async (_input, init) => {
			const headers = new Headers(init?.headers);
			requests.push({
				authorization: headers.get("authorization"),
				body: JSON.parse(String(init?.body)) as (typeof requests)[number]["body"],
			});
			return new Response(null, { status: 200 });
		};
		const env = {
			NODE_ENV: "test",
			DATABASE_URL: url,
			RESEND_API_KEY: "re_test",
			EMAIL_FROM: "Debate Platform <debate@example.com>",
			WEB_ORIGIN: "https://debate.example.com",
			fetchImpl,
		};

		const results = await runScheduledJobs(NOW, env);
		const dispatch = results.find((result) => result.name === JOBS.NOTIFICATION_DISPATCH);

		expect(dispatch).toEqual({
			name: JOBS.NOTIFICATION_DISPATCH,
			executed: true,
			reason: "delivered 2 email(s) for 2 notification(s)",
		});
		expect(requests).toHaveLength(2);

		for (const request of requests) {
			expect(request.authorization).toBe("Bearer re_test");
			expect(request.body.from).toBe("Debate Platform <debate@example.com>");
			expect(request.body.text).toContain("https://debate.example.com/notifications");
			expect(request.body.text).toMatch(
				/https:\/\/debate\.example\.com\/unsubscribe\?token=[0-9a-f-]{36}/,
			);
		}

		const preferenceTokens = await query<{
			readonly user_id: string;
			readonly email_unsubscribe_token: string | null;
		}>(
			`select user_id, email_unsubscribe_token from notification_preferences
			 where user_id = any($1::text[])`,
			[[one.id, two.id]],
		);
		expect(preferenceTokens).toHaveLength(2);
		expect(
			new Set(preferenceTokens.map((row) => row.email_unsubscribe_token).filter(Boolean)).size,
		).toBe(2);

		const byRecipient = new Map(requests.map((request) => [request.body.to, request.body]));
		expect(byRecipient.get(one.email)?.text).toContain(
			"- Round 2 opened: Round 2 is now open for submissions.",
		);
		expect(byRecipient.get(two.email)?.text).toContain(
			"- Voting opened: Round 1 is now open for voting.",
		);

		const marked = await query<NotificationRow>(
			`select id, emailed_at from notifications where id = any($1::text[]) order by id`,
			[[firstEmailId, readEmailId, recentEmailId, secondEmailId]],
		);
		const emailedAtById = new Map(marked.map((row) => [row.id, row.emailed_at?.getTime() ?? null]));
		expect(emailedAtById.get(firstEmailId)).toBe(NOW.getTime());
		expect(emailedAtById.get(secondEmailId)).toBe(NOW.getTime());
		expect(emailedAtById.get(readEmailId)).toBeNull();
		expect(emailedAtById.get(recentEmailId)).toBeNull();

		const rerun = await runScheduledJobs(NOW, env);
		expect(rerun.find((result) => result.name === JOBS.NOTIFICATION_DISPATCH)).toEqual({
			name: JOBS.NOTIFICATION_DISPATCH,
			executed: false,
			reason: "no pending notifications",
		});
		expect(requests).toHaveLength(2);

		const retryId = crypto.randomUUID();
		await insertNotification({
			id: retryId,
			userId: three.id,
			title: "Retry me",
			body: "Provider was temporarily unavailable.",
			createdAt: earlier,
		});

		let failNext = true;
		const flakyFetch: typeof fetch = async () => {
			if (failNext) {
				failNext = false;
				return new Response(null, { status: 503 });
			}
			return new Response(null, { status: 200 });
		};
		const flakyEnv = { ...env, fetchImpl: flakyFetch };

		const failedRun = await runScheduledJobs(NOW, flakyEnv);
		expect(failedRun.find((result) => result.name === JOBS.NOTIFICATION_DISPATCH)).toEqual({
			name: JOBS.NOTIFICATION_DISPATCH,
			executed: true,
			reason: "delivered 0 email(s) for 0 notification(s), 1 failed",
		});
		const [pendingAfterFailure] = await query<NotificationRow>(
			`select id, emailed_at from notifications where id = $1`,
			[retryId],
		);
		expect(pendingAfterFailure?.emailed_at).toBeNull();

		const retriedRun = await runScheduledJobs(NOW, flakyEnv);
		expect(retriedRun.find((result) => result.name === JOBS.NOTIFICATION_DISPATCH)).toEqual({
			name: JOBS.NOTIFICATION_DISPATCH,
			executed: true,
			reason: "delivered 1 email(s) for 1 notification(s)",
		});
		const [retried] = await query<NotificationRow>(
			`select id, emailed_at from notifications where id = $1`,
			[retryId],
		);
		expect(retried?.emailed_at?.getTime()).toBe(NOW.getTime());

		const prodId = crypto.randomUUID();
		const four = await createUser(crypto.randomUUID(), "Email Four", "worker-email-four", NOW);
		await insertNotification({
			id: prodId,
			userId: four.id,
			title: "Production pending",
			body: "No provider key configured.",
			createdAt: earlier,
		});

		const prodRun = await runScheduledJobs(NOW, {
			NODE_ENV: "production",
			DATABASE_URL: url,
			fetchImpl: flakyFetch,
		});
		expect(prodRun.find((result) => result.name === JOBS.NOTIFICATION_DISPATCH)).toEqual({
			name: JOBS.NOTIFICATION_DISPATCH,
			executed: false,
			reason: "RESEND_API_KEY is not configured",
		});
		const [prodPending] = await query<NotificationRow>(
			`select id, emailed_at from notifications where id = $1`,
			[prodId],
		);
		expect(prodPending?.emailed_at).toBeNull();
	});

	it("opens voting and closes voting with next-round advancement on schedule", async () => {
		const url = databaseUrl as string;
		const host = await createUser(crypto.randomUUID(), "Worker Host", "worker-round-host", NOW);
		const roomId = crypto.randomUUID();
		const roundOneId = crypto.randomUUID();
		const roundTwoId = crypto.randomUUID();
		const submissionDeadline = new Date(NOW.getTime() - 60_000);

		await execute(
			`insert into debate_rooms
				(id, host_id, title, motion, status, team_size, round_count,
				 submission_duration_minutes, voting_duration_minutes, spectator_voting_enabled,
				 published_at, assignment_finalized_at, created_at, updated_at)
			 values ($1, $2, 'Worker room', 'This house would automate deadlines', 'IN_PROGRESS', 1, 2,
				 5, 5, true, $3, $3, $3, $3)`,
			[roomId, host.id, new Date(NOW.getTime() - 3_600_000)],
		);
		await execute(
			`insert into debate_rounds
				(id, room_id, round_number, status, opens_at, submission_deadline, voting_deadline, created_at, updated_at)
			 values ($1, $2, 1, 'OPEN', $3, $4, null, $3, $3)`,
			[roundOneId, roomId, new Date(NOW.getTime() - 600_000), submissionDeadline],
		);
		await execute(
			`insert into debate_rounds
				(id, room_id, round_number, status, created_at, updated_at)
			 values ($1, $2, 2, 'PENDING', $3, $3)`,
			[roundTwoId, roomId, NOW],
		);

		const env = {
			NODE_ENV: "test",
			DATABASE_URL: url,
			RESEND_API_KEY: "re_test",
			EMAIL_FROM: "Debate Platform <debate@example.com>",
			WEB_ORIGIN: "https://debate.example.com",
			fetchImpl: (async () => new Response(null, { status: 200 })) as typeof fetch,
		};

		const first = await runScheduledJobs(NOW, env);
		expect(first.find((result) => result.name === JOBS.ROUND_DEADLINE)).toEqual({
			name: JOBS.ROUND_DEADLINE,
			executed: true,
			reason: "1 round(s) entered voting",
		});
		expect(first.find((result) => result.name === JOBS.VOTING_CLOSE)).toEqual({
			name: JOBS.VOTING_CLOSE,
			executed: false,
			reason: "no expired voting",
		});

		const [votingRound] = await query<RoundRow>(
			`select id, status, opens_at, submission_deadline, voting_deadline
			 from debate_rounds where id = $1`,
			[roundOneId],
		);
		expect(votingRound?.status).toBe("VOTING");
		expect(votingRound?.voting_deadline?.getTime()).toBe(submissionDeadline.getTime() + 5 * 60_000);

		const votingNotifications = await query<NotificationTypeRow>(
			`select type from notifications where user_id = $1 and type = 'ROUND_VOTING'`,
			[host.id],
		);
		expect(votingNotifications).toHaveLength(1);

		const later = new Date(NOW.getTime() + 10 * 60_000);
		const second = await runScheduledJobs(later, env);
		expect(second.find((result) => result.name === JOBS.VOTING_CLOSE)).toEqual({
			name: JOBS.VOTING_CLOSE,
			executed: true,
			reason: "1 round(s) closed, 1 round(s) opened",
		});

		const rounds = await query<RoundRow>(
			`select id, status, opens_at, submission_deadline, voting_deadline
			 from debate_rounds where room_id = $1 order by round_number`,
			[roomId],
		);
		expect(rounds.map((round) => round.status)).toEqual(["CLOSED", "OPEN"]);
		expect(rounds[1]?.opens_at?.getTime()).toBe(later.getTime());
		expect(rounds[1]?.submission_deadline?.getTime()).toBe(later.getTime() + 5 * 60_000);
		expect(rounds[1]?.voting_deadline?.getTime()).toBe(later.getTime() + 10 * 60_000);

		const openedNotifications = await query<NotificationTypeRow>(
			`select type from notifications where user_id = $1 and type = 'ROUND_OPENED' and round_id = $2`,
			[host.id, roundTwoId],
		);
		expect(openedNotifications).toHaveLength(1);
	});

	it("skips digests for disabled users and muted notification types", async () => {
		const url = databaseUrl as string;
		const now = new Date("2026-08-02T12:00:00.000Z");
		const earlier = new Date(now.getTime() - 5 * 60_000);
		const disabled = await createUser(crypto.randomUUID(), "Digest Off", "worker-digest-off", now);
		const partial = await createUser(
			crypto.randomUUID(),
			"Digest Partial",
			"worker-digest-partial",
			now,
		);

		await execute(`update notifications set read_at = $1 where read_at is null`, [now]);
		await execute(
			`insert into notification_preferences (user_id, email_digest_enabled, muted_types, updated_at)
			 values ($1, false, $2::jsonb, $3)`,
			[disabled.id, "[]", now],
		);
		await execute(
			`insert into notification_preferences (user_id, email_digest_enabled, muted_types, updated_at)
			 values ($1, true, $2::jsonb, $3)`,
			[partial.id, '["ROUND_OPENED"]', now],
		);

		const disabledId = crypto.randomUUID();
		const mutedId = crypto.randomUUID();
		const includedId = crypto.randomUUID();

		await insertNotification({
			id: disabledId,
			userId: disabled.id,
			title: "Digest disabled",
			body: "This user turned off email digests.",
			createdAt: earlier,
		});
		await insertNotification({
			id: mutedId,
			userId: partial.id,
			title: "Muted round opened",
			body: "This notification type is muted.",
			createdAt: earlier,
		});
		await insertNotification({
			id: includedId,
			userId: partial.id,
			type: "DEBATE_STARTED",
			title: "Debate started event",
			body: "This notification type is still included.",
			createdAt: earlier,
		});

		const requests: {
			readonly to: string;
			readonly text: string;
		}[] = [];
		const fetchImpl: typeof fetch = async (_input, init) => {
			const body = JSON.parse(String(init?.body)) as {
				readonly to: string;
				readonly text: string;
			};
			requests.push({ to: body.to, text: body.text });
			return new Response(null, { status: 200 });
		};
		const env = {
			NODE_ENV: "test",
			DATABASE_URL: url,
			RESEND_API_KEY: "re_test",
			WEB_ORIGIN: "https://debate.example.com",
			fetchImpl,
		};

		const results = await runScheduledJobs(now, env);
		expect(results.find((result) => result.name === JOBS.NOTIFICATION_DISPATCH)).toEqual({
			name: JOBS.NOTIFICATION_DISPATCH,
			executed: true,
			reason: "delivered 1 email(s) for 1 notification(s)",
		});
		expect(requests).toHaveLength(1);
		expect(requests[0]?.to).toBe(partial.email);
		expect(requests[0]?.text).toContain(
			"- Debate started event: This notification type is still included.",
		);
		expect(requests[0]?.text).not.toContain("Muted round opened");

		const rows = await query<NotificationRow>(
			`select id, emailed_at from notifications where id = any($1::text[]) order by id`,
			[[disabledId, mutedId, includedId]],
		);
		const emailedAtById = new Map(rows.map((row) => [row.id, row.emailed_at?.getTime() ?? null]));
		expect(emailedAtById.get(disabledId)).toBeNull();
		expect(emailedAtById.get(mutedId)).toBeNull();
		expect(emailedAtById.get(includedId)).toBe(now.getTime());

		const rerun = await runScheduledJobs(now, env);
		expect(rerun.find((result) => result.name === JOBS.NOTIFICATION_DISPATCH)).toEqual({
			name: JOBS.NOTIFICATION_DISPATCH,
			executed: false,
			reason: "no pending notifications",
		});
		expect(requests).toHaveLength(1);
	});

	it("auto-finalizes closed rounds and completes rooms once voting ends", async () => {
		const url = databaseUrl as string;
		const now = new Date("2026-08-03T12:00:00.000Z");
		const host = await createUser(crypto.randomUUID(), "Results Host", "worker-results-host", now);
		const voter = await createUser(
			crypto.randomUUID(),
			"Results Voter",
			"worker-results-voter",
			now,
		);
		const roomId = crypto.randomUUID();
		const roundId = crypto.randomUUID();
		const emptyRoomId = crypto.randomUUID();
		const emptyRoundId = crypto.randomUUID();

		await execute(`update notifications set read_at = $1 where read_at is null`, [now]);

		await execute(
			`insert into debate_rooms
				(id, host_id, title, motion, status, team_size, round_count,
				 submission_duration_minutes, voting_duration_minutes, spectator_voting_enabled,
				 published_at, assignment_finalized_at, created_at, updated_at)
			 values ($1, $2, 'Results room', 'This house would finalize results automatically', 'IN_PROGRESS', 1, 1,
				 5, 5, true, $3, $3, $3, $3)`,
			[roomId, host.id, new Date(now.getTime() - 3_600_000)],
		);
		await execute(
			`insert into debate_rounds
				(id, room_id, round_number, status, opens_at, submission_deadline, voting_deadline, created_at, updated_at)
			 values ($1, $2, 1, 'CLOSED', $3, $4, $3, $3, $3)`,
			[roundId, roomId, new Date(now.getTime() - 600_000), new Date(now.getTime() - 300_000)],
		);
		await execute(
			`insert into round_votes (id, round_id, room_id, voter_id, team, cast_at)
			 values ($1, $2, $3, $4, 'PRO', $5), ($6, $2, $3, $7, 'CONTRA', $5)`,
			[crypto.randomUUID(), roundId, roomId, host.id, now, crypto.randomUUID(), voter.id],
		);

		await execute(
			`insert into debate_rooms
				(id, host_id, title, motion, status, team_size, round_count,
				 submission_duration_minutes, voting_duration_minutes, spectator_voting_enabled,
				 published_at, assignment_finalized_at, created_at, updated_at)
			 values ($1, $2, 'Empty results room', 'This house would skip rounds without votes', 'IN_PROGRESS', 1, 1,
				 5, 5, true, $3, $3, $3, $3)`,
			[emptyRoomId, host.id, new Date(now.getTime() - 3_600_000)],
		);
		await execute(
			`insert into debate_rounds
				(id, room_id, round_number, status, opens_at, submission_deadline, voting_deadline, created_at, updated_at)
			 values ($1, $2, 1, 'CLOSED', $3, $4, $3, $3, $3)`,
			[
				emptyRoundId,
				emptyRoomId,
				new Date(now.getTime() - 600_000),
				new Date(now.getTime() - 300_000),
			],
		);

		const env = {
			NODE_ENV: "test",
			DATABASE_URL: url,
			RESEND_API_KEY: "re_test",
			EMAIL_FROM: "Debate Platform <debate@example.com>",
			WEB_ORIGIN: "https://debate.example.com",
			fetchImpl: (async () => new Response(null, { status: 200 })) as typeof fetch,
		};

		const results = await runScheduledJobs(now, env);
		expect(results.find((result) => result.name === JOBS.RESULTS_FINALIZE)).toEqual({
			name: JOBS.RESULTS_FINALIZE,
			executed: true,
			reason: "finalized 1 round result(s), 1 room result(s)",
		});

		const roundResult = await query<RoundResultRow>(
			`select round_id, outcome, pro_count, contra_count, total_votes, finalized_by_id
			 from round_results where round_id = $1`,
			[roundId],
		);
		expect(roundResult).toEqual([
			{
				round_id: roundId,
				outcome: "DRAW",
				pro_count: 1,
				contra_count: 1,
				total_votes: 2,
				finalized_by_id: host.id,
			},
		]);

		const roomResult = await query<RoomResultRow>(
			`select room_id, outcome, pro_wins, contra_wins, draws, finalized_by_id
			 from room_results where room_id = $1`,
			[roomId],
		);
		expect(roomResult).toEqual([
			{
				room_id: roomId,
				outcome: "DRAW",
				pro_wins: 0,
				contra_wins: 0,
				draws: 1,
				finalized_by_id: host.id,
			},
		]);

		const [completedRoom] = await query<{ readonly status: string }>(
			`select status from debate_rooms where id = $1`,
			[roomId],
		);
		expect(completedRoom?.status).toBe("COMPLETED");

		const resultNotifications = await query<NotificationTypeRow>(
			`select type from notifications
			 where user_id = $1 and room_id = $2 and type in ('ROUND_RESULT', 'ROOM_RESULT')`,
			[host.id, roomId],
		);
		expect(resultNotifications.map((row) => row.type).sort()).toEqual([
			"ROOM_RESULT",
			"ROUND_RESULT",
		]);

		const auditRows = await query<{ readonly action: string; readonly actor_role: string }>(
			`select action, actor_role from audit_events
			 where entity_id = any($1::text[]) and action in ('result.finalize_round', 'result.finalize_room')
			 order by action`,
			[[roundId, roomId]],
		);
		expect(auditRows).toEqual([
			{ action: "result.finalize_room", actor_role: "SYSTEM" },
			{ action: "result.finalize_round", actor_role: "SYSTEM" },
		]);

		const [emptyRoom] = await query<{ readonly status: string }>(
			`select status from debate_rooms where id = $1`,
			[emptyRoomId],
		);
		expect(emptyRoom?.status).toBe("IN_PROGRESS");
		const emptyResults = await query<{ readonly id: string }>(
			`select id from round_results where round_id = $1`,
			[emptyRoundId],
		);
		expect(emptyResults).toHaveLength(0);

		const rerun = await runScheduledJobs(now, env);
		expect(rerun.find((result) => result.name === JOBS.RESULTS_FINALIZE)).toEqual({
			name: JOBS.RESULTS_FINALIZE,
			executed: false,
			reason: "no results ready",
		});
	});

	it("sends deadline reminders once to pending participants, spectators and the host", async () => {
		const url = databaseUrl as string;
		const now = new Date("2026-08-04T12:00:00.000Z");
		const host = await createUser(
			crypto.randomUUID(),
			"Reminder Host",
			"worker-reminder-host",
			now,
		);
		const pending = await createUser(
			crypto.randomUUID(),
			"Reminder Pending",
			"worker-reminder-pending",
			now,
		);
		const submitted = await createUser(
			crypto.randomUUID(),
			"Reminder Submitted",
			"worker-reminder-submitted",
			now,
		);
		const spectatorPending = await createUser(
			crypto.randomUUID(),
			"Reminder Spectator Pending",
			"worker-reminder-spectator-pending",
			now,
		);
		const spectatorVoted = await createUser(
			crypto.randomUUID(),
			"Reminder Spectator Voted",
			"worker-reminder-spectator-voted",
			now,
		);

		await execute(`update notifications set read_at = $1 where read_at is null`, [now]);

		const roomId = crypto.randomUUID();
		const submissionRoundId = crypto.randomUUID();
		const votingRoundId = crypto.randomUUID();
		const farRoomId = crypto.randomUUID();
		const farRoundId = crypto.randomUUID();
		const publishedAt = new Date(now.getTime() - 3_600_000);
		const submissionDeadline = new Date(now.getTime() + 10 * 60_000);
		const votingDeadline = new Date(now.getTime() + 12 * 60_000);
		const farDeadline = new Date(now.getTime() + 30 * 60_000);

		await execute(
			`insert into debate_rooms
				(id, host_id, title, motion, status, team_size, round_count,
				 submission_duration_minutes, voting_duration_minutes, spectator_voting_enabled,
				 published_at, assignment_finalized_at, created_at, updated_at)
			 values ($1, $2, 'Reminder room', 'This house would remind debaters about deadlines', 'IN_PROGRESS', 1, 2,
				 30, 30, true, $3, $3, $3, $3)`,
			[roomId, host.id, publishedAt],
		);
		await execute(
			`insert into room_memberships (id, room_id, user_id, role, joined_at)
			 values ($1, $2, $3, 'PARTICIPANT', $4), ($5, $2, $6, 'PARTICIPANT', $4),
			        ($7, $2, $8, 'SPECTATOR', $4), ($9, $2, $10, 'SPECTATOR', $4)`,
			[
				crypto.randomUUID(),
				roomId,
				pending.id,
				publishedAt,
				crypto.randomUUID(),
				submitted.id,
				crypto.randomUUID(),
				spectatorPending.id,
				crypto.randomUUID(),
				spectatorVoted.id,
			],
		);
		await execute(
			`insert into debate_rounds
				(id, room_id, round_number, status, opens_at, submission_deadline, voting_deadline, created_at, updated_at)
			 values ($1, $2, 1, 'OPEN', $3, $4, null, $3, $3)`,
			[submissionRoundId, roomId, publishedAt, submissionDeadline],
		);
		await execute(
			`insert into debate_rounds
				(id, room_id, round_number, status, opens_at, submission_deadline, voting_deadline, created_at, updated_at)
			 values ($1, $2, 2, 'VOTING', $3, $4, $5, $3, $3)`,
			[votingRoundId, roomId, publishedAt, new Date(now.getTime() - 60_000), votingDeadline],
		);
		await execute(
			`insert into round_submissions (id, round_id, room_id, author_id, team, content, submitted_at)
			 values ($1, $2, $3, $4, 'PRO', 'Submitted argument content.', $5)`,
			[crypto.randomUUID(), submissionRoundId, roomId, submitted.id, publishedAt],
		);
		await execute(
			`insert into round_votes (id, round_id, room_id, voter_id, team, cast_at)
			 values ($1, $2, $3, $4, 'PRO', $5)`,
			[crypto.randomUUID(), votingRoundId, roomId, spectatorVoted.id, now],
		);

		await execute(
			`insert into debate_rooms
				(id, host_id, title, motion, status, team_size, round_count,
				 submission_duration_minutes, voting_duration_minutes, spectator_voting_enabled,
				 published_at, assignment_finalized_at, created_at, updated_at)
			 values ($1, $2, 'Far deadline room', 'This house would ignore distant deadlines', 'IN_PROGRESS', 1, 1,
				 60, 60, true, $3, $3, $3, $3)`,
			[farRoomId, host.id, publishedAt],
		);
		await execute(
			`insert into room_memberships (id, room_id, user_id, role, joined_at)
			 values ($1, $2, $3, 'PARTICIPANT', $4)`,
			[crypto.randomUUID(), farRoomId, pending.id, publishedAt],
		);
		await execute(
			`insert into debate_rounds
				(id, room_id, round_number, status, opens_at, submission_deadline, voting_deadline, created_at, updated_at)
			 values ($1, $2, 1, 'OPEN', $3, $4, null, $3, $3)`,
			[farRoundId, farRoomId, publishedAt, farDeadline],
		);

		const env = {
			NODE_ENV: "test",
			DATABASE_URL: url,
			RESEND_API_KEY: "re_test",
			EMAIL_FROM: "Debate Platform <debate@example.com>",
			WEB_ORIGIN: "https://debate.example.com",
			DEADLINE_REMINDER_MINUTES: "15",
			fetchImpl: (async () => new Response(null, { status: 200 })) as typeof fetch,
		};

		const results = await runScheduledJobs(now, env);
		expect(results.find((result) => result.name === JOBS.DEADLINE_REMINDERS)).toEqual({
			name: JOBS.DEADLINE_REMINDERS,
			executed: true,
			reason: "sent 1 submission reminder(s), 2 voting reminder(s)",
		});

		const reminderRows = await query<{
			readonly user_id: string;
			readonly title: string;
			readonly body: string;
		}>(
			`select user_id, title, body from notifications
			 where room_id = $1 and type = 'DEADLINE_REMINDER'`,
			[roomId],
		);
		expect(reminderRows).toHaveLength(3);
		expect(reminderRows).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					user_id: pending.id,
					title: "Submission deadline approaching",
					body: "Round 1 submissions are due in about 10 minutes.",
				}),
				expect.objectContaining({
					user_id: host.id,
					title: "Voting deadline approaching",
					body: "Round 2 voting closes in about 12 minutes.",
				}),
				expect.objectContaining({
					user_id: spectatorPending.id,
					title: "Voting deadline approaching",
					body: "Round 2 voting closes in about 12 minutes.",
				}),
			]),
		);
		expect(reminderRows.some((row) => row.user_id === submitted.id)).toBe(false);
		expect(reminderRows.some((row) => row.user_id === spectatorVoted.id)).toBe(false);

		const flagRows = await query<{
			readonly id: string;
			readonly submission_reminder_sent_at: Date | null;
			readonly voting_reminder_sent_at: Date | null;
		}>(
			`select id, submission_reminder_sent_at, voting_reminder_sent_at
			 from debate_rounds where id = any($1::text[]) order by id`,
			[[submissionRoundId, votingRoundId, farRoundId]],
		);
		const flagsById = new Map(flagRows.map((row) => [row.id, row]));
		expect(flagsById.get(submissionRoundId)?.submission_reminder_sent_at?.getTime()).toBe(
			now.getTime(),
		);
		expect(flagsById.get(votingRoundId)?.voting_reminder_sent_at?.getTime()).toBe(now.getTime());
		expect(flagsById.get(farRoundId)?.submission_reminder_sent_at).toBeNull();

		const farReminders = await query<{ readonly id: string }>(
			`select id from notifications where room_id = $1 and type = 'DEADLINE_REMINDER'`,
			[farRoomId],
		);
		expect(farReminders).toHaveLength(0);

		const rerun = await runScheduledJobs(now, env);
		expect(rerun.find((result) => result.name === JOBS.DEADLINE_REMINDERS)).toEqual({
			name: JOBS.DEADLINE_REMINDERS,
			executed: false,
			reason: "no upcoming deadlines",
		});
		const reminderCountAfter = await query<{ readonly count: string }>(
			`select count(*)::text as count from notifications
			 where room_id = $1 and type = 'DEADLINE_REMINDER'`,
			[roomId],
		);
		expect(reminderCountAfter[0]?.count).toBe("3");
	});
});
