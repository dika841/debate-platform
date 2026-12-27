import type { Database } from "@app/database";
import {
	contentReports,
	debateRooms,
	debateRounds,
	roundSubmissions,
	userProfiles,
	users,
} from "@app/database/schema";
import {
	APPLICATION_ERROR_CODE,
	ApplicationError,
	type ReportCategory,
	REPORT_STATUS,
	type ReportStatus,
	type TeamSide,
} from "@app/shared";
import { and, desc, eq, isNull, lt, or, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { decodeCursor, encodeCursor } from "#/platform/persistence/cursor.ts";
import type {
	NewReport,
	ReportListFilter,
	ReportPage,
	ReportRepository,
	ReportWithRelations,
	ResolveReportPatch,
} from "../../application/ports/report-repository.ts";

const submissionAuthor = alias(users, "submission_author");
const submissionAuthorProfile = alias(userProfiles, "submission_author_profile");

type ReportRow = {
	id: string;
	roomId: string;
	submissionId: string | null;
	reporterId: string;
	category: string;
	details: string;
	status: string;
	resolutionNote: string | null;
	resolvedById: string | null;
	resolvedAt: Date | null;
	createdAt: Date;
	updatedAt: Date;
	roomTitle: string;
	reporterName: string;
	reporterDisplayName: string | null;
	reporterUsername: string | null;
	submissionContent: string | null;
	submissionTeam: string | null;
	submissionRoundNumber: number | null;
	submissionSubmittedAt: Date | null;
	submissionHiddenAt: Date | null;
	submissionHiddenReason: string | null;
	submissionAuthorId: string | null;
	submissionAuthorName: string | null;
	submissionAuthorDisplayName: string | null;
	submissionAuthorUsername: string | null;
};

const reportSelection = {
	id: contentReports.id,
	roomId: contentReports.roomId,
	submissionId: contentReports.submissionId,
	reporterId: contentReports.reporterId,
	category: contentReports.category,
	details: contentReports.details,
	status: contentReports.status,
	resolutionNote: contentReports.resolutionNote,
	resolvedById: contentReports.resolvedById,
	resolvedAt: contentReports.resolvedAt,
	createdAt: contentReports.createdAt,
	updatedAt: contentReports.updatedAt,
	roomTitle: debateRooms.title,
	reporterName: users.name,
	reporterDisplayName: userProfiles.displayName,
	reporterUsername: userProfiles.username,
	submissionContent: roundSubmissions.content,
	submissionTeam: roundSubmissions.team,
	submissionRoundNumber: debateRounds.roundNumber,
	submissionSubmittedAt: roundSubmissions.submittedAt,
	submissionHiddenAt: roundSubmissions.hiddenAt,
	submissionHiddenReason: roundSubmissions.hiddenReason,
	submissionAuthorId: roundSubmissions.authorId,
	submissionAuthorName: submissionAuthor.name,
	submissionAuthorDisplayName: submissionAuthorProfile.displayName,
	submissionAuthorUsername: submissionAuthorProfile.username,
};

const rowToReport = (row: ReportRow): ReportWithRelations => ({
	report: {
		id: row.id,
		roomId: row.roomId,
		submissionId: row.submissionId,
		reporterId: row.reporterId,
		category: row.category as ReportCategory,
		details: row.details,
		status: row.status as ReportStatus,
		resolutionNote: row.resolutionNote,
		resolvedById: row.resolvedById,
		resolvedAt: row.resolvedAt,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	},
	room: { id: row.roomId, title: row.roomTitle },
	reporter: {
		id: row.reporterId,
		displayName: row.reporterDisplayName ?? row.reporterName,
		username: row.reporterUsername,
	},
	submission:
		row.submissionId &&
		row.submissionContent !== null &&
		row.submissionTeam !== null &&
		row.submissionRoundNumber !== null &&
		row.submissionSubmittedAt !== null &&
		row.submissionAuthorId !== null &&
		row.submissionAuthorName !== null
			? {
					id: row.submissionId,
					content: row.submissionContent,
					team: row.submissionTeam as TeamSide,
					roundNumber: row.submissionRoundNumber,
					submittedAt: row.submissionSubmittedAt,
					hiddenAt: row.submissionHiddenAt,
					hiddenReason: row.submissionHiddenReason,
					author: {
						id: row.submissionAuthorId,
						displayName: row.submissionAuthorDisplayName ?? row.submissionAuthorName,
						username: row.submissionAuthorUsername,
					},
				}
			: null,
});

export const createDrizzleReportRepository = (db: Database): ReportRepository => {
	const findById = async (id: string): Promise<ReportWithRelations | null> => {
		const [row] = await db
			.select(reportSelection)
			.from(contentReports)
			.innerJoin(debateRooms, eq(contentReports.roomId, debateRooms.id))
			.innerJoin(users, eq(contentReports.reporterId, users.id))
			.leftJoin(userProfiles, eq(userProfiles.userId, users.id))
			.leftJoin(roundSubmissions, eq(contentReports.submissionId, roundSubmissions.id))
			.leftJoin(debateRounds, eq(roundSubmissions.roundId, debateRounds.id))
			.leftJoin(submissionAuthor, eq(roundSubmissions.authorId, submissionAuthor.id))
			.leftJoin(submissionAuthorProfile, eq(submissionAuthorProfile.userId, submissionAuthor.id))
			.where(eq(contentReports.id, id))
			.limit(1);

		return row ? rowToReport(row) : null;
	};

	return {
		async create(input: NewReport) {
			await db.insert(contentReports).values({
				id: input.id,
				roomId: input.roomId,
				submissionId: input.submissionId,
				reporterId: input.reporterId,
				category: input.category,
				details: input.details,
				createdAt: input.createdAt,
				updatedAt: input.createdAt,
			});

			const created = await findById(input.id);

			if (!created) {
				throw new Error("Report insert failed");
			}

			return created;
		},

		findById,

		async list(filter: ReportListFilter): Promise<ReportPage> {
			const conditions: SQL[] = [];

			if (filter.status) {
				conditions.push(eq(contentReports.status, filter.status));
			}

			const cursor = decodeCursor(filter.cursor);
			if (cursor) {
				const cursorCondition = or(
					lt(contentReports.createdAt, cursor.timestamp),
					and(eq(contentReports.createdAt, cursor.timestamp), lt(contentReports.id, cursor.id)),
				);

				if (cursorCondition) {
					conditions.push(cursorCondition);
				}
			}

			const rows = await db
				.select(reportSelection)
				.from(contentReports)
				.innerJoin(debateRooms, eq(contentReports.roomId, debateRooms.id))
				.innerJoin(users, eq(contentReports.reporterId, users.id))
				.leftJoin(userProfiles, eq(userProfiles.userId, users.id))
				.leftJoin(roundSubmissions, eq(contentReports.submissionId, roundSubmissions.id))
				.leftJoin(debateRounds, eq(roundSubmissions.roundId, debateRounds.id))
				.leftJoin(submissionAuthor, eq(roundSubmissions.authorId, submissionAuthor.id))
				.leftJoin(submissionAuthorProfile, eq(submissionAuthorProfile.userId, submissionAuthor.id))
				.where(conditions.length > 0 ? and(...conditions) : undefined)
				.orderBy(desc(contentReports.createdAt), desc(contentReports.id))
				.limit(filter.limit + 1);

			const hasMore = rows.length > filter.limit;
			const pageRows = hasMore ? rows.slice(0, filter.limit) : rows;
			const items = pageRows.map(rowToReport);
			const lastItem = items.at(-1);

			return {
				items,
				nextCursor:
					hasMore && lastItem
						? encodeCursor({
								timestamp: lastItem.report.createdAt,
								id: lastItem.report.id,
							})
						: null,
			};
		},

		async resolve(id: string, patch: ResolveReportPatch) {
			await db.transaction(async (tx) => {
				const [updated] = await tx
					.update(contentReports)
					.set({
						status: patch.status,
						resolutionNote: patch.resolutionNote,
						resolvedById: patch.resolvedById,
						resolvedAt: patch.resolvedAt,
						updatedAt: patch.resolvedAt,
					})
					.where(and(eq(contentReports.id, id), eq(contentReports.status, REPORT_STATUS.PENDING)))
					.returning({ id: contentReports.id });

				if (!updated) {
					throw new ApplicationError(
						APPLICATION_ERROR_CODE.CONFLICT,
						"Report is no longer pending",
					);
				}

				if (patch.hideSubmission) {
					await tx
						.update(roundSubmissions)
						.set({
							hiddenAt: patch.hideSubmission.hiddenAt,
							hiddenById: patch.hideSubmission.hiddenById,
							hiddenReason: patch.hideSubmission.hiddenReason,
						})
						.where(
							and(
								eq(roundSubmissions.id, patch.hideSubmission.submissionId),
								isNull(roundSubmissions.hiddenAt),
							),
						);
				}
			});

			const result = await findById(id);

			if (!result) {
				throw new Error("Report not found after update");
			}

			return result;
		},
	};
};
