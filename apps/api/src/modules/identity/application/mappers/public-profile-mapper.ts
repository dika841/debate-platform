import type { PublicProfile } from "@app/api-contract";
import type { PublicProfileSnapshot } from "../ports/public-profile-repository.ts";

export const toPublicProfileDto = ({
	profile,
	stats,
	hostedRooms,
	joinedRooms,
	arguments: publicArguments,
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
	hostedRooms: hostedRooms.map((room) => ({
		id: room.id,
		title: room.title,
		motion: room.motion,
		status: room.status,
		publishedAt: room.publishedAt?.toISOString() ?? null,
	})),
	joinedRooms: joinedRooms.map((room) => ({
		id: room.id,
		title: room.title,
		motion: room.motion,
		status: room.status,
		publishedAt: room.publishedAt?.toISOString() ?? null,
		role: room.role,
		team: room.team,
		joinedAt: room.joinedAt.toISOString(),
	})),
	arguments: publicArguments.map((argument) => ({
		id: argument.id,
		room: { id: argument.roomId, title: argument.roomTitle },
		roundNumber: argument.roundNumber,
		team: argument.team,
		content: argument.content,
		submittedAt: argument.submittedAt.toISOString(),
	})),
});
