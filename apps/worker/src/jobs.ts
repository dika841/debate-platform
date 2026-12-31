import { databaseCreate, type DatabaseTransaction } from "@app/database";
import {
	auditEvents,
	contentReports,
	debateRooms,
	debateRounds,
	notifications,
	roomMemberships,
	roomResults,
	roundResults,
	roundSubmissions,
	roundVotes,
} from "@app/database/schema";
import { createLogger, redactError } from "@app/logger";
import {
	MEMBERSHIP_ROLE,
	NOTIFICATION_TYPE,
	REPORT_STATUS,
	RESULT_OUTCOME,
	ROOM_STATUS,
	ROUND_STATUS,
	TEAM_SIDE,
	type ResultOutcome,
} from "@app/shared";
import { and, asc, eq, gt, isNotNull, isNull, lt, lte, ne } from "drizzle-orm";
import {
	dispatchPendingNotifications,
	type NotificationDispatchEnv,
} from "./notification-dispatch.ts";

export const JOBS = {
	ROUND_DEADLINE: "round.deadline",
	VOTING_CLOSE: "voting.close",
	RESULTS_FINALIZE: "results.finalize",
	DEADLINE_REMINDERS: "deadline.reminders",
	NOTIFICATION_DISPATCH: "notification.dispatch",
	RETENTION_CLEANUP: "retention.cleanup",
} as const;

export const DEFAULT_DEADLINE_REMINDER_MINUTES = 15;

export type JobName = (typeof JOBS)[keyof typeof JOBS];

export type JobResult = {
	readonly name: JobName;
	readonly executed: boolean;
	readonly reason: string;
};

export type JobEnv = NotificationDispatchEnv & {
	readonly DATABASE_URL?: string;
	readonly DEADLINE_REMINDER_MINUTES?: string;
	readonly NOTIFICATION_RETENTION_DAYS?: string;
	readonly REPORT_RETENTION_DAYS?: string;
	readonly AUDIT_RETENTION_DAYS?: string;
	readonly fetchImpl?: typeof fetch;
};

export const logger = createLogger({
	base: { service: "worker" },
});

type NotificationDraft = {
	readonly roomId: string;
	readonly type: (typeof NOTIFICATION_TYPE)[keyof typeof NOTIFICATION_TYPE];
	readonly title: string;
	readonly body: string;
	readonly roundId: string | null;
};

const notifyUsers = async (
	tx: DatabaseTransaction,
	userIds: readonly string[],
	draft: NotificationDraft,
	now: Date,
): Promise<number> => {
	const recipients = [...new Set(userIds)];

	if (recipients.length === 0) {
		return 0;
	}

	await tx.insert(notifications).values(
		recipients.map((userId) => ({
			id: crypto.randomUUID(),
			userId,
			type: draft.type,
			title: draft.title,
			body: draft.body,
			roomId: draft.roomId,
			roundId: draft.roundId,
			createdAt: now,
		})),
	);

	return recipients.length;
};

const notifyRoom = async (
	tx: DatabaseTransaction,
	input: NotificationDraft & { readonly hostId: string },
	now: Date,
): Promise<void> => {
	const members = await tx
		.select({ userId: roomMemberships.userId })
		.from(roomMemberships)
		.where(eq(roomMemberships.roomId, input.roomId));

	await notifyUsers(tx, [input.hostId, ...members.map((member) => member.userId)], input, now);
};

const openVotingForExpiredRounds = async (
	databaseUrl: string,
	now: Date,
): Promise<{ voting: number }> => {
	const handle = databaseCreate(databaseUrl);

	try {
		return await handle.db.transaction(async (tx) => {
			const expiredSubmissions = await tx
				.select({
					id: debateRounds.id,
					roomId: debateRounds.roomId,
					hostId: debateRooms.hostId,
					roundNumber: debateRounds.roundNumber,
					submissionDeadline: debateRounds.submissionDeadline,
					votingDeadline: debateRounds.votingDeadline,
					votingDurationMinutes: debateRooms.votingDurationMinutes,
				})
				.from(debateRounds)
				.innerJoin(debateRooms, eq(debateRounds.roomId, debateRooms.id))
				.where(
					and(
						eq(debateRounds.status, ROUND_STATUS.OPEN),
						eq(debateRooms.status, ROOM_STATUS.IN_PROGRESS),
						lte(debateRounds.submissionDeadline, now),
					),
				);

			let voting = 0;

			for (const round of expiredSubmissions) {
				const votingDeadline =
					round.votingDeadline ??
					new Date(
						(round.submissionDeadline?.getTime() ?? now.getTime()) +
							round.votingDurationMinutes * 60_000,
					);

				const updated = await tx
					.update(debateRounds)
					.set({
						status: ROUND_STATUS.VOTING,
						votingDeadline,
						updatedAt: now,
					})
					.where(and(eq(debateRounds.id, round.id), eq(debateRounds.status, ROUND_STATUS.OPEN)))
					.returning({ id: debateRounds.id });

				if (updated.length > 0) {
					voting += 1;

					await notifyRoom(
						tx,
						{
							roomId: round.roomId,
							hostId: round.hostId,
							type: NOTIFICATION_TYPE.ROUND_VOTING,
							title: "Voting opened",
							body: `Round ${round.roundNumber} is now open for voting.`,
							roundId: round.id,
						},
						now,
					);
				}
			}

			return { voting };
		});
	} finally {
		await handle.close();
	}
};

const closeExpiredVotingRounds = async (
	databaseUrl: string,
	now: Date,
): Promise<{ closed: number; opened: number }> => {
	const handle = databaseCreate(databaseUrl);

	try {
		return await handle.db.transaction(async (tx) => {
			const expiredVoting = await tx
				.select({
					id: debateRounds.id,
					roomId: debateRounds.roomId,
					hostId: debateRooms.hostId,
					roundNumber: debateRounds.roundNumber,
					submissionDurationMinutes: debateRooms.submissionDurationMinutes,
					votingDurationMinutes: debateRooms.votingDurationMinutes,
				})
				.from(debateRounds)
				.innerJoin(debateRooms, eq(debateRounds.roomId, debateRooms.id))
				.where(
					and(
						eq(debateRounds.status, ROUND_STATUS.VOTING),
						eq(debateRooms.status, ROOM_STATUS.IN_PROGRESS),
						lte(debateRounds.votingDeadline, now),
					),
				);

			let closed = 0;
			let openedCount = 0;

			for (const round of expiredVoting) {
				const updated = await tx
					.update(debateRounds)
					.set({ status: ROUND_STATUS.CLOSED, updatedAt: now })
					.where(and(eq(debateRounds.id, round.id), eq(debateRounds.status, ROUND_STATUS.VOTING)))
					.returning({ id: debateRounds.id });

				if (updated.length === 0) {
					continue;
				}

				closed += 1;

				const nextSubmissionDeadline = new Date(
					now.getTime() + round.submissionDurationMinutes * 60_000,
				);
				const nextVotingDeadline = new Date(
					nextSubmissionDeadline.getTime() + round.votingDurationMinutes * 60_000,
				);

				const opened = await tx
					.update(debateRounds)
					.set({
						status: ROUND_STATUS.OPEN,
						opensAt: now,
						submissionDeadline: nextSubmissionDeadline,
						votingDeadline: nextVotingDeadline,
						updatedAt: now,
					})
					.where(
						and(
							eq(debateRounds.roomId, round.roomId),
							eq(debateRounds.roundNumber, round.roundNumber + 1),
							eq(debateRounds.status, ROUND_STATUS.PENDING),
						),
					)
					.returning({ id: debateRounds.id });

				if (opened.length > 0) {
					openedCount += 1;
					await notifyRoom(
						tx,
						{
							roomId: round.roomId,
							hostId: round.hostId,
							type: NOTIFICATION_TYPE.ROUND_OPENED,
							title: "New round opened",
							body: `Round ${round.roundNumber + 1} is now open for submissions.`,
							roundId: opened[0]?.id ?? null,
						},
						now,
					);
				}
			}

			return { closed, opened: openedCount };
		});
	} finally {
		await handle.close();
	}
};

const autoFinalizeResults = async (
	databaseUrl: string,
	now: Date,
): Promise<{ rounds: number; rooms: number }> => {
	const handle = databaseCreate(databaseUrl);

	try {
		return await handle.db.transaction(async (tx) => {
			let roundsFinalized = 0;
			let roomsFinalized = 0;

			const closedRounds = await tx
				.select({
					id: debateRounds.id,
					roomId: debateRounds.roomId,
					roundNumber: debateRounds.roundNumber,
					hostId: debateRooms.hostId,
				})
				.from(debateRounds)
				.innerJoin(debateRooms, eq(debateRounds.roomId, debateRooms.id))
				.leftJoin(roundResults, eq(roundResults.roundId, debateRounds.id))
				.where(
					and(
						eq(debateRooms.status, ROOM_STATUS.IN_PROGRESS),
						eq(debateRounds.status, ROUND_STATUS.CLOSED),
						isNull(roundResults.id),
					),
				)
				.orderBy(asc(debateRounds.id))
				.limit(100);

			for (const round of closedRounds) {
				const votes = await tx
					.select({ team: roundVotes.team })
					.from(roundVotes)
					.where(eq(roundVotes.roundId, round.id));
				const proCount = votes.filter((vote) => vote.team === TEAM_SIDE.PRO).length;
				const contraCount = votes.length - proCount;
				const totalVotes = proCount + contraCount;

				// Mirrors the results domain rule: a round without votes cannot be
				// finalized, so the host can still decide how to proceed manually.
				if (totalVotes < 1) {
					continue;
				}

				const outcome: ResultOutcome =
					proCount === contraCount
						? RESULT_OUTCOME.DRAW
						: proCount > contraCount
							? RESULT_OUTCOME.PRO
							: RESULT_OUTCOME.CONTRA;

				const inserted = await tx
					.insert(roundResults)
					.values({
						id: crypto.randomUUID(),
						roundId: round.id,
						roomId: round.roomId,
						outcome,
						proCount,
						contraCount,
						totalVotes,
						finalizedById: round.hostId,
						finalizedAt: now,
					})
					.onConflictDoNothing()
					.returning({ id: roundResults.id });

				if (inserted.length === 0) {
					continue;
				}

				roundsFinalized += 1;

				await notifyRoom(
					tx,
					{
						roomId: round.roomId,
						hostId: round.hostId,
						type: NOTIFICATION_TYPE.ROUND_RESULT,
						title: `Round ${round.roundNumber} result`,
						body: `${outcome}: PRO ${proCount} · CONTRA ${contraCount} (${totalVotes} votes).`,
						roundId: round.id,
					},
					now,
				);

				await tx.insert(auditEvents).values({
					id: crypto.randomUUID(),
					actorId: null,
					actorRole: "SYSTEM",
					action: "result.finalize_round",
					entityType: "round",
					entityId: round.id,
					metadata: {
						roomId: round.roomId,
						outcome,
						proCount,
						contraCount,
						totalVotes,
						auto: true,
					},
					createdAt: now,
				});
			}

			const openRooms = await tx
				.select({ id: debateRooms.id, hostId: debateRooms.hostId })
				.from(debateRooms)
				.leftJoin(roomResults, eq(roomResults.roomId, debateRooms.id))
				.where(and(eq(debateRooms.status, ROOM_STATUS.IN_PROGRESS), isNull(roomResults.id)))
				.orderBy(asc(debateRooms.id))
				.limit(100);

			for (const room of openRooms) {
				const rounds = await tx
					.select({
						status: debateRounds.status,
						outcome: roundResults.outcome,
					})
					.from(debateRounds)
					.leftJoin(roundResults, eq(roundResults.roundId, debateRounds.id))
					.where(eq(debateRounds.roomId, room.id));

				if (rounds.length === 0) {
					continue;
				}

				if (
					rounds.some((round) => round.status !== ROUND_STATUS.CLOSED || round.outcome === null)
				) {
					continue;
				}

				const outcomes = rounds.map((round) => round.outcome as ResultOutcome);
				const proWins = outcomes.filter((outcome) => outcome === RESULT_OUTCOME.PRO).length;
				const contraWins = outcomes.filter((outcome) => outcome === RESULT_OUTCOME.CONTRA).length;
				const draws = outcomes.filter((outcome) => outcome === RESULT_OUTCOME.DRAW).length;
				const outcome =
					proWins === contraWins
						? RESULT_OUTCOME.DRAW
						: proWins > contraWins
							? RESULT_OUTCOME.PRO
							: RESULT_OUTCOME.CONTRA;

				const inserted = await tx
					.insert(roomResults)
					.values({
						id: crypto.randomUUID(),
						roomId: room.id,
						outcome,
						proWins,
						contraWins,
						draws,
						finalizedById: room.hostId,
						finalizedAt: now,
					})
					.onConflictDoNothing()
					.returning({ id: roomResults.id });

				if (inserted.length === 0) {
					continue;
				}

				await tx
					.update(debateRooms)
					.set({ status: ROOM_STATUS.COMPLETED, updatedAt: now })
					.where(and(eq(debateRooms.id, room.id), eq(debateRooms.status, ROOM_STATUS.IN_PROGRESS)));

				roomsFinalized += 1;

				await notifyRoom(
					tx,
					{
						roomId: room.id,
						hostId: room.hostId,
						type: NOTIFICATION_TYPE.ROOM_RESULT,
						title: "Debate completed",
						body:
							outcome === RESULT_OUTCOME.DRAW
								? `The debate ended in a draw: PRO ${proWins} · CONTRA ${contraWins}.`
								: `${outcome} won the debate: PRO ${proWins} · CONTRA ${contraWins}.`,
						roundId: null,
					},
					now,
				);

				await tx.insert(auditEvents).values({
					id: crypto.randomUUID(),
					actorId: null,
					actorRole: "SYSTEM",
					action: "result.finalize_room",
					entityType: "room",
					entityId: room.id,
					metadata: {
						outcome,
						proWins,
						contraWins,
						draws,
						auto: true,
					},
					createdAt: now,
				});
			}

			return { rounds: roundsFinalized, rooms: roomsFinalized };
		});
	} finally {
		await handle.close();
	}
};

const sendDeadlineReminders = async (
	databaseUrl: string,
	now: Date,
	reminderMinutes: number,
): Promise<{ submission: number; voting: number }> => {
	const handle = databaseCreate(databaseUrl);
	const windowEnd = new Date(now.getTime() + reminderMinutes * 60_000);

	try {
		return await handle.db.transaction(async (tx) => {
			let submissionSent = 0;
			let votingSent = 0;

			const openRounds = await tx
				.select({
					id: debateRounds.id,
					roomId: debateRounds.roomId,
					roundNumber: debateRounds.roundNumber,
					submissionDeadline: debateRounds.submissionDeadline,
				})
				.from(debateRounds)
				.innerJoin(debateRooms, eq(debateRounds.roomId, debateRooms.id))
				.where(
					and(
						eq(debateRounds.status, ROUND_STATUS.OPEN),
						eq(debateRooms.status, ROOM_STATUS.IN_PROGRESS),
						isNotNull(debateRounds.submissionDeadline),
						gt(debateRounds.submissionDeadline, now),
						lte(debateRounds.submissionDeadline, windowEnd),
						isNull(debateRounds.submissionReminderSentAt),
					),
				)
				.orderBy(asc(debateRounds.id))
				.limit(100);

			for (const round of openRounds) {
				const marked = await tx
					.update(debateRounds)
					.set({ submissionReminderSentAt: now })
					.where(and(eq(debateRounds.id, round.id), isNull(debateRounds.submissionReminderSentAt)))
					.returning({ id: debateRounds.id });

				if (marked.length === 0 || !round.submissionDeadline) {
					continue;
				}

				const pending = await tx
					.select({ userId: roomMemberships.userId })
					.from(roomMemberships)
					.leftJoin(
						roundSubmissions,
						and(
							eq(roundSubmissions.roundId, round.id),
							eq(roundSubmissions.authorId, roomMemberships.userId),
						),
					)
					.where(
						and(
							eq(roomMemberships.roomId, round.roomId),
							eq(roomMemberships.role, MEMBERSHIP_ROLE.PARTICIPANT),
							isNull(roundSubmissions.id),
						),
					);
				const remaining = Math.max(
					1,
					Math.ceil((round.submissionDeadline.getTime() - now.getTime()) / 60_000),
				);

				submissionSent += await notifyUsers(
					tx,
					pending.map((member) => member.userId),
					{
						roomId: round.roomId,
						type: NOTIFICATION_TYPE.DEADLINE_REMINDER,
						title: "Submission deadline approaching",
						body: `Round ${round.roundNumber} submissions are due in about ${remaining} minutes.`,
						roundId: round.id,
					},
					now,
				);
			}

			const votingRounds = await tx
				.select({
					id: debateRounds.id,
					roomId: debateRounds.roomId,
					hostId: debateRooms.hostId,
					roundNumber: debateRounds.roundNumber,
					votingDeadline: debateRounds.votingDeadline,
					spectatorVotingEnabled: debateRooms.spectatorVotingEnabled,
				})
				.from(debateRounds)
				.innerJoin(debateRooms, eq(debateRounds.roomId, debateRooms.id))
				.where(
					and(
						eq(debateRounds.status, ROUND_STATUS.VOTING),
						eq(debateRooms.status, ROOM_STATUS.IN_PROGRESS),
						isNotNull(debateRounds.votingDeadline),
						gt(debateRounds.votingDeadline, now),
						lte(debateRounds.votingDeadline, windowEnd),
						isNull(debateRounds.votingReminderSentAt),
					),
				)
				.orderBy(asc(debateRounds.id))
				.limit(100);

			for (const round of votingRounds) {
				const marked = await tx
					.update(debateRounds)
					.set({ votingReminderSentAt: now })
					.where(and(eq(debateRounds.id, round.id), isNull(debateRounds.votingReminderSentAt)))
					.returning({ id: debateRounds.id });

				if (marked.length === 0 || !round.votingDeadline) {
					continue;
				}

				const [hostVote] = await tx
					.select({ id: roundVotes.id })
					.from(roundVotes)
					.where(and(eq(roundVotes.roundId, round.id), eq(roundVotes.voterId, round.hostId)))
					.limit(1);
				const pendingSpectators = round.spectatorVotingEnabled
					? await tx
							.select({ userId: roomMemberships.userId })
							.from(roomMemberships)
							.leftJoin(
								roundVotes,
								and(
									eq(roundVotes.roundId, round.id),
									eq(roundVotes.voterId, roomMemberships.userId),
								),
							)
							.where(
								and(
									eq(roomMemberships.roomId, round.roomId),
									eq(roomMemberships.role, MEMBERSHIP_ROLE.SPECTATOR),
									isNull(roundVotes.id),
								),
							)
					: [];
				const recipientIds = [
					...(hostVote ? [] : [round.hostId]),
					...pendingSpectators.map((spectator) => spectator.userId),
				];
				const remaining = Math.max(
					1,
					Math.ceil((round.votingDeadline.getTime() - now.getTime()) / 60_000),
				);

				votingSent += await notifyUsers(
					tx,
					recipientIds,
					{
						roomId: round.roomId,
						type: NOTIFICATION_TYPE.DEADLINE_REMINDER,
						title: "Voting deadline approaching",
						body: `Round ${round.roundNumber} voting closes in about ${remaining} minutes.`,
						roundId: round.id,
					},
					now,
				);
			}

			return { submission: submissionSent, voting: votingSent };
		});
	} finally {
		await handle.close();
	}
};

const retentionDays = (value: string | undefined, fallback: number): number => {
	const parsed = Number(value);
	return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const cleanupRetention = async (
	databaseUrl: string,
	now: Date,
	env: JobEnv,
): Promise<{ notifications: number; reports: number; audit: number }> => {
	const handle = databaseCreate(databaseUrl);

	try {
		const notificationCutoff = new Date(
			now.getTime() - retentionDays(env.NOTIFICATION_RETENTION_DAYS, 90) * 86_400_000,
		);
		const reportCutoff = new Date(
			now.getTime() - retentionDays(env.REPORT_RETENTION_DAYS, 365) * 86_400_000,
		);
		const auditCutoff = new Date(
			now.getTime() - retentionDays(env.AUDIT_RETENTION_DAYS, 730) * 86_400_000,
		);

		const deletedNotifications = await handle.db
			.delete(notifications)
			.where(and(isNotNull(notifications.readAt), lt(notifications.createdAt, notificationCutoff)))
			.returning({ id: notifications.id });

		const deletedReports = await handle.db
			.delete(contentReports)
			.where(
				and(
					ne(contentReports.status, REPORT_STATUS.PENDING),
					isNotNull(contentReports.resolvedAt),
					lt(contentReports.resolvedAt, reportCutoff),
				),
			)
			.returning({ id: contentReports.id });

		const deletedAudit = await handle.db
			.delete(auditEvents)
			.where(lt(auditEvents.createdAt, auditCutoff))
			.returning({ id: auditEvents.id });

		return {
			notifications: deletedNotifications.length,
			reports: deletedReports.length,
			audit: deletedAudit.length,
		};
	} finally {
		await handle.close();
	}
};

const failed = (name: JobName, reason: string): JobResult => ({
	name,
	executed: false,
	reason,
});

export const runScheduledJobs = async (
	now: Date,
	env: JobEnv = { DATABASE_URL: process.env.DATABASE_URL },
): Promise<readonly JobResult[]> => {
	const results: JobResult[] = [];

	if (!env.DATABASE_URL) {
		results.push(
			failed(JOBS.ROUND_DEADLINE, "DATABASE_URL is not configured"),
			failed(JOBS.VOTING_CLOSE, "DATABASE_URL is not configured"),
			failed(JOBS.RESULTS_FINALIZE, "DATABASE_URL is not configured"),
			failed(JOBS.DEADLINE_REMINDERS, "DATABASE_URL is not configured"),
			failed(JOBS.NOTIFICATION_DISPATCH, "DATABASE_URL is not configured"),
			failed(JOBS.RETENTION_CLEANUP, "DATABASE_URL is not configured"),
		);

		return results;
	}

	try {
		const outcome = await openVotingForExpiredRounds(env.DATABASE_URL, now);

		results.push({
			name: JOBS.ROUND_DEADLINE,
			executed: outcome.voting > 0,
			reason:
				outcome.voting > 0 ? `${outcome.voting} round(s) entered voting` : "no expired submissions",
		});
	} catch (error) {
		logger.error({ err: redactError(error) }, "job.round_deadline.failed");
		results.push(failed(JOBS.ROUND_DEADLINE, "round deadline job failed"));
	}

	try {
		const outcome = await closeExpiredVotingRounds(env.DATABASE_URL, now);

		results.push({
			name: JOBS.VOTING_CLOSE,
			executed: outcome.closed > 0 || outcome.opened > 0,
			reason:
				outcome.closed > 0 || outcome.opened > 0
					? `${outcome.closed} round(s) closed, ${outcome.opened} round(s) opened`
					: "no expired voting",
		});
	} catch (error) {
		logger.error({ err: redactError(error) }, "job.voting_close.failed");
		results.push(failed(JOBS.VOTING_CLOSE, "voting close job failed"));
	}

	try {
		const outcome = await autoFinalizeResults(env.DATABASE_URL, now);
		const finalized = outcome.rounds + outcome.rooms;

		results.push({
			name: JOBS.RESULTS_FINALIZE,
			executed: finalized > 0,
			reason:
				finalized > 0
					? `finalized ${outcome.rounds} round result(s), ${outcome.rooms} room result(s)`
					: "no results ready",
		});
	} catch (error) {
		logger.error({ err: redactError(error) }, "job.results_finalize.failed");
		results.push(failed(JOBS.RESULTS_FINALIZE, "results finalize job failed"));
	}

	try {
		const reminders = await sendDeadlineReminders(
			env.DATABASE_URL,
			now,
			retentionDays(env.DEADLINE_REMINDER_MINUTES, DEFAULT_DEADLINE_REMINDER_MINUTES),
		);
		const total = reminders.submission + reminders.voting;

		results.push({
			name: JOBS.DEADLINE_REMINDERS,
			executed: total > 0,
			reason:
				total > 0
					? `sent ${reminders.submission} submission reminder(s), ${reminders.voting} voting reminder(s)`
					: "no upcoming deadlines",
		});
	} catch (error) {
		logger.error({ err: redactError(error) }, "job.deadline_reminders.failed");
		results.push(failed(JOBS.DEADLINE_REMINDERS, "deadline reminders job failed"));
	}

	try {
		const outcome = await dispatchPendingNotifications({
			databaseUrl: env.DATABASE_URL,
			now,
			env,
			log: logger,
			fetchImpl: env.fetchImpl,
		});
		const attempted = outcome.delivered + outcome.failed;

		results.push({
			name: JOBS.NOTIFICATION_DISPATCH,
			executed: attempted > 0,
			reason:
				outcome.skippedReason ??
				`delivered ${outcome.delivered} email(s) for ${outcome.notifications} notification(s)${
					outcome.failed > 0 ? `, ${outcome.failed} failed` : ""
				}`,
		});
	} catch (error) {
		logger.error({ err: redactError(error) }, "job.notification_dispatch.failed");
		results.push(failed(JOBS.NOTIFICATION_DISPATCH, "notification dispatch job failed"));
	}

	try {
		const cleaned = await cleanupRetention(env.DATABASE_URL, now, env);
		const total = cleaned.notifications + cleaned.reports + cleaned.audit;

		results.push({
			name: JOBS.RETENTION_CLEANUP,
			executed: total > 0,
			reason:
				total > 0
					? `deleted ${cleaned.notifications} notification(s), ${cleaned.reports} report(s), ${cleaned.audit} audit event(s)`
					: "nothing to clean up",
		});
	} catch (error) {
		logger.error({ err: redactError(error) }, "job.retention.failed");
		results.push(failed(JOBS.RETENTION_CLEANUP, "retention cleanup failed"));
	}

	return results;
};
