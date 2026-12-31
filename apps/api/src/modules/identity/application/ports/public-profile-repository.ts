import type { MembershipRole, TeamSide } from "@app/shared";
import type { PublicProfileLimits, PublicProfileRoomStatus } from "../../domain/public-profile.ts";

export type PublicProfilePerson = {
	readonly id: string;
	readonly username: string;
	readonly displayName: string;
	readonly bio: string | null;
	readonly avatarUrl: string | null;
	readonly joinedAt: Date;
};

export type PublicProfileRoom = {
	readonly id: string;
	readonly title: string;
	readonly motion: string;
	readonly status: PublicProfileRoomStatus;
	readonly publishedAt: Date | null;
};

export type PublicProfileJoinedRoom = PublicProfileRoom & {
	readonly role: MembershipRole;
	readonly team: TeamSide | null;
	readonly joinedAt: Date;
};

export type PublicProfileArgument = {
	readonly id: string;
	readonly content: string;
	readonly team: TeamSide;
	readonly roundNumber: number;
	readonly submittedAt: Date;
	readonly roomId: string;
	readonly roomTitle: string;
};

export type PublicProfileCursors = {
	readonly hostedRooms: string | null;
	readonly joinedRooms: string | null;
	readonly arguments: string | null;
};

export type PublicActivityPage<T> = {
	readonly items: readonly T[];
	readonly nextCursor: string | null;
};

export type PublicProfileSnapshot = {
	readonly profile: PublicProfilePerson;
	readonly stats: {
		readonly hosted: number;
		readonly joined: number;
		readonly arguments: number;
	};
	readonly hostedRooms: readonly PublicProfileRoom[];
	readonly joinedRooms: readonly PublicProfileJoinedRoom[];
	readonly arguments: readonly PublicProfileArgument[];
	readonly cursors: PublicProfileCursors;
};

export interface PublicProfileRepository {
	findByUsername(
		username: string,
		limits: PublicProfileLimits,
	): Promise<PublicProfileSnapshot | null>;
	findPublicUserId(username: string): Promise<string | null>;
	listPublicHostedRooms(
		userId: string,
		cursor: string | null | undefined,
		limit: number,
	): Promise<PublicActivityPage<PublicProfileRoom>>;
	listPublicJoinedRooms(
		userId: string,
		cursor: string | null | undefined,
		limit: number,
	): Promise<PublicActivityPage<PublicProfileJoinedRoom>>;
	listPublicArguments(
		userId: string,
		cursor: string | null | undefined,
		limit: number,
	): Promise<PublicActivityPage<PublicProfileArgument>>;
}
