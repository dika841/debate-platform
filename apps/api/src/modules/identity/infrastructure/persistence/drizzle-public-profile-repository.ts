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
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { PublicProfileLimits, PublicProfileRoomStatus } from "../../domain/public-profile.ts";
import type {
	PublicProfileRepository,
	PublicProfileSnapshot,
} from "../../application/ports/public-profile-repository.ts";

const PUBLIC_STATUSES = [...PUBLIC_ROOM_STATUSES];

const rowCount = (rows: readonly { readonly value: number }[]): number =>
	Number(rows[0]?.value ?? 0);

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
				})
				.from(debateRooms)
				.where(and(eq(debateRooms.hostId, userId), inArray(debateRooms.status, PUBLIC_STATUSES)))
				.orderBy(desc(debateRooms.createdAt), desc(debateRooms.id))
				.limit(limits.hostedRooms),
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
				})
				.from(roomMemberships)
				.innerJoin(debateRooms, eq(debateRooms.id, roomMemberships.roomId))
				.where(
					and(eq(roomMemberships.userId, userId), inArray(debateRooms.status, PUBLIC_STATUSES)),
				)
				.orderBy(desc(roomMemberships.joinedAt), desc(roomMemberships.id))
				.limit(limits.joinedRooms),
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
				.limit(limits.arguments),
		]);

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
			hostedRooms: hostedRows.map((room) => ({
				id: room.id,
				title: room.title,
				motion: room.motion,
				status: room.status as PublicProfileRoomStatus,
				publishedAt: room.publishedAt,
			})),
			joinedRooms: joinedRows.map((room) => ({
				id: room.id,
				title: room.title,
				motion: room.motion,
				status: room.status as PublicProfileRoomStatus,
				publishedAt: room.publishedAt,
				role: room.role as MembershipRole,
				team: room.team as TeamSide | null,
				joinedAt: room.joinedAt,
			})),
			arguments: argumentRows.map((argument) => ({
				id: argument.id,
				content: argument.content,
				team: argument.team as TeamSide,
				roundNumber: argument.roundNumber,
				submittedAt: argument.submittedAt,
				roomId: argument.roomId,
				roomTitle: argument.roomTitle,
			})),
		};

		return snapshot;
	},
});
