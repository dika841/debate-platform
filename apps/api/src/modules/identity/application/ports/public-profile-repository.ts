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
};

export interface PublicProfileRepository {
	findByUsername(
		username: string,
		limits: PublicProfileLimits,
	): Promise<PublicProfileSnapshot | null>;
}
