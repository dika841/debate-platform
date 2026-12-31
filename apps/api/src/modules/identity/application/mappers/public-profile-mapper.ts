import type { PublicProfile } from "@app/api-contract";
import type {
	PublicProfileArgument,
	PublicProfileJoinedRoom,
	PublicProfileRoom,
	PublicProfileSnapshot,
} from "../ports/public-profile-repository.ts";

export const toPublicProfileRoomDto = (room: PublicProfileRoom) => ({
	id: room.id,
	title: room.title,
	motion: room.motion,
	status: room.status,
	publishedAt: room.publishedAt?.toISOString() ?? null,
});

export const toPublicProfileJoinedRoomDto = (room: PublicProfileJoinedRoom) => ({
	...toPublicProfileRoomDto(room),
	role: room.role,
	team: room.team,
	joinedAt: room.joinedAt.toISOString(),
});

export const toPublicProfileArgumentDto = (argument: PublicProfileArgument) => ({
	id: argument.id,
	room: { id: argument.roomId, title: argument.roomTitle },
	roundNumber: argument.roundNumber,
	team: argument.team,
	content: argument.content,
	submittedAt: argument.submittedAt.toISOString(),
});

export const toPublicProfileDto = ({
	profile,
	stats,
	hostedRooms,
	joinedRooms,
	arguments: publicArguments,
	cursors,
}: PublicProfileSnapshot): PublicProfile => ({
	id: profile.id,
	username: profile.username,
	displayName: profile.displayName,
	bio: profile.bio,
	avatarUrl: profile.avatarUrl,
	joinedAt: profile.joinedAt.toISOString(),
	stats: {
		hosted: stats.hosted,
		joined: stats.joined,
		arguments: stats.arguments,
	},
	hostedRooms: hostedRooms.map(toPublicProfileRoomDto),
	joinedRooms: joinedRooms.map(toPublicProfileJoinedRoomDto),
	arguments: publicArguments.map(toPublicProfileArgumentDto),
	cursors,
});
