import type { PublicActivityInput } from "@app/api-contract";
import { DomainError } from "@app/shared";
import { describe, expect, it } from "vitest";
import type { PublicProfileRepository } from "../ports/public-profile-repository.ts";
import {
	listPublicArguments,
	listPublicHostedRooms,
	listPublicJoinedRooms,
} from "./list-public-activity.ts";

const repository = (overrides: Partial<PublicProfileRepository> = {}): PublicProfileRepository => ({
	findByUsername: async () => null,
	findPublicUserId: async () => "user-1",
	listPublicHostedRooms: async () => ({ items: [], nextCursor: null }),
	listPublicJoinedRooms: async () => ({ items: [], nextCursor: null }),
	listPublicArguments: async () => ({ items: [], nextCursor: null }),
	...overrides,
});

describe("public profile activity lists", () => {
	it("maps hosted rooms and forwards the cursor and limit", async () => {
		let received: {
			readonly userId: string;
			readonly cursor?: string | null;
			readonly limit: number;
		} | null = null;

		const result = await listPublicHostedRooms(
			{
				repository: repository({
					listPublicHostedRooms: async (userId, cursor, limit) => {
						received = { userId, cursor, limit };
						return {
							items: [
								{
									id: "room-1",
									title: "Climate debate",
									motion: "This house would price carbon",
									status: "PUBLISHED",
									publishedAt: new Date("2026-04-01T10:00:00.000Z"),
								},
							],
							nextCursor: "next-page",
						};
					},
				}),
			},
			{ username: " Demo_User ", cursor: "cursor-1", limit: 5 },
		);

		expect(received).toEqual({ userId: "user-1", cursor: "cursor-1", limit: 5 });
		expect(result).toEqual({
			items: [
				{
					id: "room-1",
					title: "Climate debate",
					motion: "This house would price carbon",
					status: "PUBLISHED",
					publishedAt: "2026-04-01T10:00:00.000Z",
				},
			],
			nextCursor: "next-page",
		});
	});

	it("maps joined rooms and arguments", async () => {
		const input: PublicActivityInput = { username: "demo_user" };
		const joined = await listPublicJoinedRooms(
			{
				repository: repository({
					listPublicJoinedRooms: async () => ({
						items: [
							{
								id: "room-2",
								title: "Voting debate",
								motion: "This house would make voting mandatory",
								status: "IN_PROGRESS",
								publishedAt: null,
								role: "PARTICIPANT",
								team: "PRO",
								joinedAt: new Date("2026-04-02T10:10:00.000Z"),
							},
						],
						nextCursor: null,
					}),
				}),
			},
			input,
		);
		expect(joined.items[0]).toMatchObject({
			id: "room-2",
			role: "PARTICIPANT",
			team: "PRO",
			joinedAt: "2026-04-02T10:10:00.000Z",
		});

		const argumentsResult = await listPublicArguments(
			{
				repository: repository({
					listPublicArguments: async () => ({
						items: [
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
						nextCursor: null,
					}),
				}),
			},
			input,
		);
		expect(argumentsResult.items[0]).toMatchObject({
			room: { id: "room-1", title: "Climate debate" },
			content: "A public argument.",
		});
	});

	it("returns not found for missing profiles and rejects invalid usernames", async () => {
		const missing = repository({ findPublicUserId: async () => null });

		await expect(
			listPublicHostedRooms({ repository: missing }, { username: "missing_user" }),
		).rejects.toMatchObject({ code: "RESOURCE_NOT_FOUND" });
		await expect(
			listPublicJoinedRooms({ repository: missing }, { username: "bad name" }),
		).rejects.toBeInstanceOf(DomainError);
	});
});
