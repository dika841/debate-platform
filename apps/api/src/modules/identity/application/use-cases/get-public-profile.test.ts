import { ApplicationError, DomainError } from "@app/shared";
import { describe, expect, it } from "vitest";
import type {
	PublicProfileRepository,
	PublicProfileSnapshot,
} from "../ports/public-profile-repository.ts";
import { getPublicProfile } from "./get-public-profile.ts";

const snapshot: PublicProfileSnapshot = {
	profile: {
		id: "user-1",
		username: "demo_user",
		displayName: "Demo User",
		bio: "Policy debater",
		avatarUrl: null,
		joinedAt: new Date("2026-04-01T10:00:00.000Z"),
	},
	stats: { hosted: 1, joined: 1, arguments: 1 },
	hostedRooms: [
		{
			id: "room-1",
			title: "Climate debate",
			motion: "This house would price carbon",
			status: "COMPLETED",
			publishedAt: new Date("2026-04-01T10:05:00.000Z"),
		},
	],
	joinedRooms: [
		{
			id: "room-2",
			title: "Voting debate",
			motion: "This house would make voting mandatory",
			status: "IN_PROGRESS",
			publishedAt: new Date("2026-04-02T10:05:00.000Z"),
			role: "PARTICIPANT",
			team: "PRO",
			joinedAt: new Date("2026-04-02T10:10:00.000Z"),
		},
	],
	arguments: [
		{
			id: "submission-1",
			content: "A public argument.",
			team: "PRO",
			roundNumber: 1,
			submittedAt: new Date("2026-04-03T10:15:00.000Z"),
			roomId: "room-1",
			roomTitle: "Climate debate",
		},
	],
	cursors: { hostedRooms: null, joinedRooms: null, arguments: null },
};

const repositoryWith = (found: PublicProfileSnapshot | null): PublicProfileRepository => ({
	findByUsername: async () => found,
	findPublicUserId: async () => (found ? found.profile.id : null),
	listPublicHostedRooms: async () => ({ items: [], nextCursor: null }),
	listPublicJoinedRooms: async () => ({ items: [], nextCursor: null }),
	listPublicArguments: async () => ({ items: [], nextCursor: null }),
});

describe("getPublicProfile", () => {
	it("maps a public profile snapshot for the requested username", async () => {
		let receivedUsername = "";
		const result = await getPublicProfile(
			{
				repository: {
					findByUsername: async (username, limits) => {
						receivedUsername = username;
						expect(limits.hostedRooms).toBeGreaterThan(0);
						return snapshot;
					},
					findPublicUserId: async () => "user-1",
					listPublicHostedRooms: async () => ({ items: [], nextCursor: null }),
					listPublicJoinedRooms: async () => ({ items: [], nextCursor: null }),
					listPublicArguments: async () => ({ items: [], nextCursor: null }),
				},
			},
			" Demo_User ",
		);

		expect(receivedUsername).toBe("demo_user");
		expect(result).toMatchObject({
			username: "demo_user",
			displayName: "Demo User",
			joinedAt: "2026-04-01T10:00:00.000Z",
			stats: { hosted: 1, joined: 1, arguments: 1 },
			cursors: { hostedRooms: null, joinedRooms: null, arguments: null },
			arguments: [
				{
					room: { id: "room-1", title: "Climate debate" },
					team: "PRO",
					roundNumber: 1,
				},
			],
		});
	});

	it("throws not found for an unknown username", async () => {
		await expect(
			getPublicProfile({ repository: repositoryWith(null) }, "missing_user"),
		).rejects.toMatchObject({ code: "RESOURCE_NOT_FOUND" });
	});

	it("throws an application error subtype for unknown profiles", async () => {
		await expect(
			getPublicProfile({ repository: repositoryWith(null) }, "missing_user"),
		).rejects.toBeInstanceOf(ApplicationError);
	});

	it("rejects invalid usernames", async () => {
		await expect(
			getPublicProfile({ repository: repositoryWith(snapshot) }, "bad name"),
		).rejects.toBeInstanceOf(DomainError);
	});
});
