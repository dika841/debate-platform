import type { Database } from "@app/database";
import {
	debateRooms,
	debateRounds,
	roomMemberships,
	roundSubmissions,
	userProfiles,
	users,
} from "@app/database/schema";
import {
	type MembershipRole,
	PUBLIC_ROOM_STATUSES,
	ROUND_STATUS,
	type TeamSide,
} from "@app/shared";
import { and, desc, eq, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { decodeCursor, encodeCursor } from "#/platform/persistence/cursor.ts";
import type { PublicProfileLimits, PublicProfileRoomStatus } from "../../domain/public-profile.ts";
import type {
	PublicActivityPage,
	PublicProfileArgument,
	PublicProfileJoinedRoom,
	PublicProfileRoom,
	PublicProfileRepository,
	PublicProfileSnapshot,
} from "../../application/ports/public-profile-repository.ts";

const PUBLIC_STATUSES = [...PUBLIC_ROOM_STATUSES];

const rowCount = (rows: readonly { readonly value: number }[]): number =>
	Number(rows[0]?.value ?? 0);

const paginateRows = <T>(
	rows: readonly T[],
	limit: number,
	cursorOf: (row: T) => { readonly timestamp: Date; readonly id: string },
): { readonly pageRows: readonly T[]; readonly nextCursor: string | null } => {
	const hasMore = rows.length > limit;
	const pageRows = hasMore ? rows.slice(0, limit) : rows;
	const last = pageRows.at(-1);

	return {
		pageRows,
		nextCursor: hasMore && last ? encodeCursor(cursorOf(last)) : null,
	};
};

export const createDrizzlePublicProfileRepository = (db: Database): PublicProfileRepository => ({
	async findByUsername(username: string, limits: PublicProfileLimits) {
		const [profileRow] = await db
			.select({
				id: users.id,
				username: userProfiles.username,
				displayName: userProfiles.displayName,
				bio: userProfiles.bio,
				avatarUrl: userProfiles.avatarUrl,
				joinedAt: users.createdAt,
			})
			.from(userProfiles)
			.innerJoin(users, eq(users.id, userProfiles.userId))
			.where(eq(userProfiles.username, username))
			.limit(1);

		if (!profileRow?.username) {
			return null;
		}

		const userId = profileRow.id;

		const [
			hostedCountRows,
			joinedCountRows,
			argumentCountRows,
			hostedRows,
			joinedRows,
			argumentRows,
		] = await Promise.all([
			db
				.select({ value: sql<number>`count(*)::int` })
				.from(debateRooms)
				.where(and(eq(debateRooms.hostId, userId), inArray(debateRooms.status, PUBLIC_STATUSES))),
			db
				.select({ value: sql<number>`count(*)::int` })
				.from(roomMemberships)
				.innerJoin(debateRooms, eq(debateRooms.id, roomMemberships.roomId))
				.where(
					and(eq(roomMemberships.userId, userId), inArray(debateRooms.status, PUBLIC_STATUSES)),
				),
			db
				.select({ value: sql<number>`count(*)::int` })
				.from(roundSubmissions)
				.innerJoin(debateRooms, eq(debateRooms.id, roundSubmissions.roomId))
				.innerJoin(debateRounds, eq(debateRounds.id, roundSubmissions.roundId))
				.where(
					and(
						eq(roundSubmissions.authorId, userId),
						isNull(roundSubmissions.hiddenAt),
						eq(debateRounds.status, ROUND_STATUS.CLOSED),
						inArray(debateRooms.status, PUBLIC_STATUSES),
					),
				),
			db
				.select({
					id: debateRooms.id,
					title: debateRooms.title,
					motion: debateRooms.motion,
					status: debateRooms.status,
					publishedAt: debateRooms.publishedAt,
					createdAt: debateRooms.createdAt,
				})
				.from(debateRooms)
				.where(and(eq(debateRooms.hostId, userId), inArray(debateRooms.status, PUBLIC_STATUSES)))
				.orderBy(desc(debateRooms.createdAt), desc(debateRooms.id))
				.limit(limits.hostedRooms + 1),
			db
				.select({
					id: debateRooms.id,
					title: debateRooms.title,
					motion: debateRooms.motion,
					status: debateRooms.status,
					publishedAt: debateRooms.publishedAt,
					role: roomMemberships.role,
					team: roomMemberships.team,
					joinedAt: roomMemberships.joinedAt,
					membershipId: roomMemberships.id,
				})
				.from(roomMemberships)
				.innerJoin(debateRooms, eq(debateRooms.id, roomMemberships.roomId))
				.where(
					and(eq(roomMemberships.userId, userId), inArray(debateRooms.status, PUBLIC_STATUSES)),
				)
				.orderBy(desc(roomMemberships.joinedAt), desc(roomMemberships.id))
				.limit(limits.joinedRooms + 1),
			db
				.select({
					id: roundSubmissions.id,
					content: roundSubmissions.content,
					team: roundSubmissions.team,
					submittedAt: roundSubmissions.submittedAt,
					roundNumber: debateRounds.roundNumber,
					roomId: debateRooms.id,
					roomTitle: debateRooms.title,
				})
				.from(roundSubmissions)
				.innerJoin(debateRounds, eq(debateRounds.id, roundSubmissions.roundId))
				.innerJoin(debateRooms, eq(debateRooms.id, roundSubmissions.roomId))
				.where(
					and(
						eq(roundSubmissions.authorId, userId),
						isNull(roundSubmissions.hiddenAt),
						eq(debateRounds.status, ROUND_STATUS.CLOSED),
						inArray(debateRooms.status, PUBLIC_STATUSES),
					),
				)
				.orderBy(desc(roundSubmissions.submittedAt), desc(roundSubmissions.id))
				.limit(limits.arguments + 1),
		]);

		const hostedPage = paginateRows(hostedRows, limits.hostedRooms, (room) => ({
			timestamp: room.createdAt,
			id: room.id,
		}));
		const joinedPage = paginateRows(joinedRows, limits.joinedRooms, (room) => ({
			timestamp: room.joinedAt,
			id: room.membershipId,
		}));
		const argumentPage = paginateRows(argumentRows, limits.arguments, (argument) => ({
			timestamp: argument.submittedAt,
			id: argument.id,
		}));

		const snapshot: PublicProfileSnapshot = {
			profile: {
				id: profileRow.id,
				username: profileRow.username,
				displayName: profileRow.displayName,
				bio: profileRow.bio,
				avatarUrl: profileRow.avatarUrl,
				joinedAt: profileRow.joinedAt,
			},
			stats: {
				hosted: rowCount(hostedCountRows),
				joined: rowCount(joinedCountRows),
				arguments: rowCount(argumentCountRows),
			},
			hostedRooms: hostedPage.pageRows.map((room) => ({
				id: room.id,
				title: room.title,
				motion: room.motion,
				status: room.status as PublicProfileRoomStatus,
				publishedAt: room.publishedAt,
			})),
			joinedRooms: joinedPage.pageRows.map((room) => ({
				id: room.id,
				title: room.title,
				motion: room.motion,
				status: room.status as PublicProfileRoomStatus,
				publishedAt: room.publishedAt,
				role: room.role as MembershipRole,
				team: room.team as TeamSide | null,
				joinedAt: room.joinedAt,
			})),
			arguments: argumentPage.pageRows.map((argument) => ({
				id: argument.id,
				content: argument.content,
				team: argument.team as TeamSide,
				roundNumber: argument.roundNumber,
				submittedAt: argument.submittedAt,
				roomId: argument.roomId,
				roomTitle: argument.roomTitle,
			})),
			cursors: {
				hostedRooms: hostedPage.nextCursor,
				joinedRooms: joinedPage.nextCursor,
				arguments: argumentPage.nextCursor,
			},
		};

		return snapshot;
	},

	async findPublicUserId(username: string) {
		const [row] = await db
			.select({ userId: userProfiles.userId })
			.from(userProfiles)
			.where(eq(userProfiles.username, username))
			.limit(1);

		return row?.userId ?? null;
	},

	async listPublicHostedRooms(
		userId: string,
		cursor: string | null | undefined,
		limit: number,
	): Promise<PublicActivityPage<PublicProfileRoom>> {
		const conditions: SQL[] = [
			eq(debateRooms.hostId, userId),
			inArray(debateRooms.status, PUBLIC_STATUSES),
		];
		const decoded = decodeCursor(cursor);

		if (decoded) {
			const condition = or(
				lt(debateRooms.createdAt, decoded.timestamp),
				and(eq(debateRooms.createdAt, decoded.timestamp), lt(debateRooms.id, decoded.id)),
			);
			if (condition) {
				conditions.push(condition);
			}
		}

		const rows = await db
			.select({
				id: debateRooms.id,
				title: debateRooms.title,
				motion: debateRooms.motion,
				status: debateRooms.status,
				publishedAt: debateRooms.publishedAt,
				createdAt: debateRooms.createdAt,
			})
			.from(debateRooms)
			.where(and(...conditions))
			.orderBy(desc(debateRooms.createdAt), desc(debateRooms.id))
			.limit(limit + 1);
		const page = paginateRows(rows, limit, (room) => ({ timestamp: room.createdAt, id: room.id }));

		return {
			items: page.pageRows.map((room) => ({
				id: room.id,
				title: room.title,
				motion: room.motion,
				status: room.status as PublicProfileRoomStatus,
				publishedAt: room.publishedAt,
			})),
			nextCursor: page.nextCursor,
		};
	},

	async listPublicJoinedRooms(
		userId: string,
		cursor: string | null | undefined,
		limit: number,
	): Promise<PublicActivityPage<PublicProfileJoinedRoom>> {
		const conditions: SQL[] = [
			eq(roomMemberships.userId, userId),
			inArray(debateRooms.status, PUBLIC_STATUSES),
		];
		const decoded = decodeCursor(cursor);

		if (decoded) {
			const condition = or(
				lt(roomMemberships.joinedAt, decoded.timestamp),
				and(eq(roomMemberships.joinedAt, decoded.timestamp), lt(roomMemberships.id, decoded.id)),
			);
			if (condition) {
				conditions.push(condition);
			}
		}

		const rows = await db
			.select({
				id: debateRooms.id,
				title: debateRooms.title,
				motion: debateRooms.motion,
				status: debateRooms.status,
				publishedAt: debateRooms.publishedAt,
				role: roomMemberships.role,
				team: roomMemberships.team,
				joinedAt: roomMemberships.joinedAt,
				membershipId: roomMemberships.id,
			})
			.from(roomMemberships)
			.innerJoin(debateRooms, eq(debateRooms.id, roomMemberships.roomId))
			.where(and(...conditions))
			.orderBy(desc(roomMemberships.joinedAt), desc(roomMemberships.id))
			.limit(limit + 1);
		const page = paginateRows(rows, limit, (room) => ({
			timestamp: room.joinedAt,
			id: room.membershipId,
		}));

		return {
			items: page.pageRows.map((room) => ({
				id: room.id,
				title: room.title,
				motion: room.motion,
				status: room.status as PublicProfileRoomStatus,
				publishedAt: room.publishedAt,
				role: room.role as MembershipRole,
				team: room.team as TeamSide | null,
				joinedAt: room.joinedAt,
			})),
			nextCursor: page.nextCursor,
		};
	},

	async listPublicArguments(
		userId: string,
		cursor: string | null | undefined,
		limit: number,
	): Promise<PublicActivityPage<PublicProfileArgument>> {
		const conditions: SQL[] = [
			eq(roundSubmissions.authorId, userId),
			isNull(roundSubmissions.hiddenAt),
			eq(debateRounds.status, ROUND_STATUS.CLOSED),
			inArray(debateRooms.status, PUBLIC_STATUSES),
		];
		const decoded = decodeCursor(cursor);

		if (decoded) {
			const condition = or(
				lt(roundSubmissions.submittedAt, decoded.timestamp),
				and(
					eq(roundSubmissions.submittedAt, decoded.timestamp),
					lt(roundSubmissions.id, decoded.id),
				),
			);
			if (condition) {
				conditions.push(condition);
			}
		}

		const rows = await db
			.select({
				id: roundSubmissions.id,
				content: roundSubmissions.content,
				team: roundSubmissions.team,
				submittedAt: roundSubmissions.submittedAt,
				roundNumber: debateRounds.roundNumber,
				roomId: debateRooms.id,
				roomTitle: debateRooms.title,
			})
			.from(roundSubmissions)
			.innerJoin(debateRounds, eq(debateRounds.id, roundSubmissions.roundId))
			.innerJoin(debateRooms, eq(debateRooms.id, roundSubmissions.roomId))
			.where(and(...conditions))
			.orderBy(desc(roundSubmissions.submittedAt), desc(roundSubmissions.id))
			.limit(limit + 1);
		const page = paginateRows(rows, limit, (argument) => ({
			timestamp: argument.submittedAt,
			id: argument.id,
		}));

		return {
			items: page.pageRows.map((argument) => ({
				id: argument.id,
				content: argument.content,
				team: argument.team as TeamSide,
				roundNumber: argument.roundNumber,
				submittedAt: argument.submittedAt,
				roomId: argument.roomId,
				roomTitle: argument.roomTitle,
			})),
			nextCursor: page.nextCursor,
		};
	},
});
