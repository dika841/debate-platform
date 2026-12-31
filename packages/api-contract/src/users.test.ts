import { describe, expect, it } from "vitest";
import {
	publicActivityInputSchema,
	publicHostedRoomsOutputSchema,
	publicProfileInputSchema,
	publicProfileSchema,
	updateProfileInputSchema,
	userProfileSchema,
} from "./users.ts";

describe("user profile contract", () => {
	it("accepts a complete profile", () => {
		const parsed = userProfileSchema.parse({
			id: "user-1",
			email: "demo@example.com",
			name: "Demo",
			image: null,
			role: "USER",
			twoFactorEnabled: false,
			profile: {
				username: "demo_user",
				displayName: "Demo User",
				avatarUrl: null,
				bio: null,
			},
		});

		expect(parsed.profile.username).toBe("demo_user");
	});

	it("normalizes usernames to lowercase", () => {
		const parsed = updateProfileInputSchema.parse({ username: "Demo_User" });
		expect(parsed.username).toBe("demo_user");
	});

	it("rejects invalid usernames", () => {
		expect(() => updateProfileInputSchema.parse({ username: "ab" })).toThrow();
		expect(() => updateProfileInputSchema.parse({ username: "bad name" })).toThrow();
	});

	it("normalizes and validates public profile lookups", () => {
		expect(publicProfileInputSchema.parse({ username: " Demo_User " })).toEqual({
			username: "demo_user",
		});
		expect(() => publicProfileInputSchema.parse({ username: "bad name" })).toThrow();
	});

	it("accepts a public profile payload", () => {
		const parsed = publicProfileSchema.parse({
			id: "user-1",
			username: "demo_user",
			displayName: "Demo User",
			bio: "Policy debater",
			avatarUrl: null,
			joinedAt: "2026-04-01T10:00:00.000Z",
			stats: { hosted: 1, joined: 1, arguments: 1 },
			hostedRooms: [
				{
					id: "room-1",
					title: "Climate debate",
					motion: "This house would price carbon",
					status: "COMPLETED",
					publishedAt: "2026-04-01T10:00:00.000Z",
				},
			],
			joinedRooms: [
				{
					id: "room-2",
					title: "Voting debate",
					motion: "This house would make voting mandatory",
					status: "IN_PROGRESS",
					publishedAt: "2026-04-01T10:00:00.000Z",
					role: "PARTICIPANT",
					team: "PRO",
					joinedAt: "2026-04-01T10:05:00.000Z",
				},
			],
			arguments: [
				{
					id: "submission-1",
					room: { id: "room-1", title: "Climate debate" },
					roundNumber: 1,
					team: "PRO",
					content: "A public argument.",
					submittedAt: "2026-04-01T10:10:00.000Z",
				},
			],
			cursors: { hostedRooms: "next-hosted", joinedRooms: null, arguments: null },
		});

		expect(parsed.stats.arguments).toBe(1);
		expect(parsed.arguments[0]?.room.id).toBe("room-1");
		expect(parsed.cursors.hostedRooms).toBe("next-hosted");
	});

	it("validates public activity pagination inputs and outputs", () => {
		const input = publicActivityInputSchema.parse({
			username: " Demo_User ",
			cursor: "cursor-1",
			limit: 10,
		});
		expect(input).toEqual({ username: "demo_user", cursor: "cursor-1", limit: 10 });
		expect(() => publicActivityInputSchema.parse({ username: "bad name" })).toThrow();

		const output = publicHostedRoomsOutputSchema.parse({
			items: [
				{
					id: "room-1",
					title: "Climate debate",
					motion: "This house would price carbon",
					status: "PUBLISHED",
					publishedAt: null,
				},
			],
			nextCursor: "cursor-2",
		});
		expect(output.nextCursor).toBe("cursor-2");
	});
});
