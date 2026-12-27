import { PUBLIC_ROOM_STATUSES } from "@app/shared";

export const PUBLIC_PROFILE_LIMITS = {
	hostedRooms: 6,
	joinedRooms: 6,
	arguments: 8,
} as const;

export const PUBLIC_PROFILE_ROOM_STATUSES = PUBLIC_ROOM_STATUSES as readonly (
	| "PUBLISHED"
	| "IN_PROGRESS"
	| "COMPLETED"
)[];

export type PublicProfileRoomStatus = (typeof PUBLIC_PROFILE_ROOM_STATUSES)[number];

export type PublicProfileLimits = {
	readonly hostedRooms: number;
	readonly joinedRooms: number;
	readonly arguments: number;
};
