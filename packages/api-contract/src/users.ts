import { ROOM_STATUS } from "@app/shared";
import { z } from "zod";
import { membershipRoleSchema, teamSideSchema } from "./memberships.ts";

export const USERNAME_PATTERN = /^[a-z0-9_]{3,30}$/;

const publicUsernameSchema = z
	.string()
	.trim()
	.toLowerCase()
	.regex(USERNAME_PATTERN, "Username must be 3-30 characters: a-z, 0-9, underscore");

export const profileSchema = z.object({
	username: z.string().nullable(),
	displayName: z.string(),
	avatarUrl: z.string().nullable(),
	bio: z.string().nullable(),
});

export const userProfileSchema = z.object({
	id: z.string(),
	email: z.string().email(),
	name: z.string(),
	image: z.string().nullable(),
	role: z.string(),
	twoFactorEnabled: z.boolean(),
	profile: profileSchema,
});

export const updateProfileInputSchema = z.object({
	displayName: z.string().trim().min(1).max(80).optional(),
	username: z
		.string()
		.trim()
		.toLowerCase()
		.regex(USERNAME_PATTERN, "Username must be 3-30 characters: a-z, 0-9, underscore")
		.optional(),
	bio: z.string().max(500).nullable().optional(),
	avatarUrl: z.string().url().max(2048).nullable().optional(),
});

export const publicProfileRoomStatusSchema = z.enum([
	ROOM_STATUS.PUBLISHED,
	ROOM_STATUS.IN_PROGRESS,
	ROOM_STATUS.COMPLETED,
]);

export const publicProfileRoomSchema = z.object({
	id: z.string(),
	title: z.string(),
	motion: z.string(),
	status: publicProfileRoomStatusSchema,
	publishedAt: z.string().nullable(),
});

export const publicProfileJoinedRoomSchema = publicProfileRoomSchema.extend({
	role: membershipRoleSchema,
	team: teamSideSchema.nullable(),
	joinedAt: z.string(),
});

export const publicProfileArgumentSchema = z.object({
	id: z.string(),
	room: z.object({ id: z.string(), title: z.string() }),
	roundNumber: z.number().int().positive(),
	team: teamSideSchema,
	content: z.string(),
	submittedAt: z.string(),
});

export const publicProfileStatsSchema = z.object({
	hosted: z.number().int().nonnegative(),
	joined: z.number().int().nonnegative(),
	arguments: z.number().int().nonnegative(),
});

export const publicProfileCursorsSchema = z.object({
	hostedRooms: z.string().nullable(),
	joinedRooms: z.string().nullable(),
	arguments: z.string().nullable(),
});

export const publicProfileSchema = z.object({
	id: z.string(),
	username: z.string(),
	displayName: z.string(),
	bio: z.string().nullable(),
	avatarUrl: z.string().nullable(),
	joinedAt: z.string(),
	stats: publicProfileStatsSchema,
	hostedRooms: z.array(publicProfileRoomSchema),
	joinedRooms: z.array(publicProfileJoinedRoomSchema),
	arguments: z.array(publicProfileArgumentSchema),
	cursors: publicProfileCursorsSchema,
});

export const publicProfileInputSchema = z.object({
	username: publicUsernameSchema,
});

export const publicActivityInputSchema = z.object({
	username: publicUsernameSchema,
	cursor: z.string().min(1).optional(),
	limit: z.number().int().min(1).max(50).optional(),
});

export const publicHostedRoomsOutputSchema = z.object({
	items: z.array(publicProfileRoomSchema),
	nextCursor: z.string().nullable(),
});

export const publicJoinedRoomsOutputSchema = z.object({
	items: z.array(publicProfileJoinedRoomSchema),
	nextCursor: z.string().nullable(),
});

export const publicArgumentsOutputSchema = z.object({
	items: z.array(publicProfileArgumentSchema),
	nextCursor: z.string().nullable(),
});

export type UserProfile = z.infer<typeof userProfileSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileInputSchema>;
export type PublicProfileInput = z.infer<typeof publicProfileInputSchema>;
export type PublicProfile = z.infer<typeof publicProfileSchema>;
export type PublicProfileCursors = z.infer<typeof publicProfileCursorsSchema>;
export type PublicActivityInput = z.infer<typeof publicActivityInputSchema>;
export type PublicHostedRoomsResult = z.infer<typeof publicHostedRoomsOutputSchema>;
export type PublicJoinedRoomsResult = z.infer<typeof publicJoinedRoomsOutputSchema>;
export type PublicArgumentsResult = z.infer<typeof publicArgumentsOutputSchema>;
