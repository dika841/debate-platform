import { APPLICATION_ERROR_CODE, NOTIFICATION_TYPE, type NotificationType } from "@app/shared";
import { describe, expect, it } from "vitest";
import type { MembershipRepository } from "#/modules/membership/application/ports/membership-repository.ts";
import type { RoomRepository } from "#/modules/debate-room/application/ports/room-repository.ts";
import { createNotificationService } from "../notification-service.ts";
import type {
	NewNotification,
	NotificationRecord,
	NotificationRepository,
} from "../ports/notification-repository.ts";
import {
	listNotifications,
	markAllNotificationsRead,
	markNotificationRead,
} from "./notifications.ts";
import {
	getNotificationPreferences,
	unsubscribeFromNotificationEmails,
	updateNotificationPreferences,
} from "./notification-preferences.ts";
import type {
	NotificationPreferencesRecord,
	NotificationPreferencesRepository,
} from "../ports/notification-preferences-repository.ts";

const NOW = new Date("2026-07-01T10:00:00.000Z");

const notificationWith = (
	id: string,
	overrides: Partial<NotificationRecord> = {},
): NotificationRecord => ({
	id,
	userId: "user-1",
	type: NOTIFICATION_TYPE.ROUND_OPENED,
	title: "Round opened",
	body: "Round 1 is now open.",
	roomId: "room-1",
	roundId: "round-1",
	readAt: null,
	emailedAt: null,
	createdAt: NOW,
	...overrides,
});

const createRepository = (seed: readonly NotificationRecord[] = []) => {
	let items = [...seed];

	const repository: NotificationRepository = {
		create: async (input: NewNotification) => {
			const created: NotificationRecord = {
				id: input.id,
				userId: input.userId,
				type: input.type as NotificationType,
				title: input.title,
				body: input.body,
				roomId: input.roomId,
				roundId: input.roundId,
				readAt: null,
				emailedAt: null,
				createdAt: input.createdAt,
			};
			items.push(created);
			return created;
		},
		createMany: async (inputs) => {
			for (const input of inputs) {
				items.push({
					id: input.id,
					userId: input.userId,
					type: input.type,
					title: input.title,
					body: input.body,
					roomId: input.roomId,
					roundId: input.roundId,
					readAt: null,
					emailedAt: null,
					createdAt: input.createdAt,
				});
			}
		},
		list: async (filter) => ({
			items: items
				.filter((item) => item.userId === filter.userId)
				.filter((item) => !filter.unreadOnly || item.readAt === null)
				.filter((item) => !filter.type || item.type === filter.type)
				.slice(0, filter.limit),
			nextCursor: null,
		}),
		unreadCount: async (userId) =>
			items.filter((item) => item.userId === userId && item.readAt === null).length,
		markRead: async (id, userId, readAt) => {
			const found = items.find((item) => item.id === id && item.userId === userId);

			if (!found) {
				return null;
			}

			const updated = { ...found, readAt: found.readAt ?? readAt };
			items = items.map((item) => (item.id === id ? updated : item));
			return updated;
		},
		markAllRead: async (userId, readAt) => {
			let updated = 0;
			items = items.map((item) => {
				if (item.userId === userId && item.readAt === null) {
					updated += 1;
					return { ...item, readAt };
				}
				return item;
			});
			return updated;
		},
	};

	return {
		repository,
		get items() {
			return items;
		},
	};
};

const clock = { now: () => new Date(NOW) };

describe("notification use cases", () => {
	it("lists notifications with an unread count", async () => {
		const harness = createRepository([
			notificationWith("n1"),
			notificationWith("n2", { readAt: NOW }),
			notificationWith("other", { userId: "user-2" }),
		]);

		const result = await listNotifications({ repository: harness.repository, clock }, "user-1", {});

		expect(result.items).toHaveLength(2);
		expect(result.unreadCount).toBe(1);
	});

	it("filters notifications by unread state and type while keeping the global unread count", async () => {
		const harness = createRepository([
			notificationWith("n1", { type: "ROUND_OPENED" }),
			notificationWith("n2", { type: "ROUND_RESULT", readAt: NOW }),
			notificationWith("n3", { type: "ROUND_RESULT" }),
		]);

		const unread = await listNotifications({ repository: harness.repository, clock }, "user-1", {
			unreadOnly: true,
		});
		expect(unread.items.map((item) => item.id)).toEqual(["n1", "n3"]);
		expect(unread.unreadCount).toBe(2);

		const roundResults = await listNotifications(
			{ repository: harness.repository, clock },
			"user-1",
			{ type: "ROUND_RESULT" },
		);
		expect(roundResults.items.map((item) => item.id)).toEqual(["n2", "n3"]);

		const combined = await listNotifications({ repository: harness.repository, clock }, "user-1", {
			type: "ROUND_RESULT",
			unreadOnly: true,
		});
		expect(combined.items.map((item) => item.id)).toEqual(["n3"]);
	});

	it("marks one notification and then all as read", async () => {
		const harness = createRepository([notificationWith("n1"), notificationWith("n2")]);

		const read = await markNotificationRead(
			{ repository: harness.repository, clock },
			"user-1",
			"n1",
		);
		expect(read.readAt).toBe(NOW.toISOString());

		const all = await markAllNotificationsRead({ repository: harness.repository, clock }, "user-1");
		expect(all.updated).toBe(1);
	});

	it("does not leak notifications from another user", async () => {
		const harness = createRepository([notificationWith("n1")]);

		await expect(
			markNotificationRead({ repository: harness.repository, clock }, "user-2", "n1"),
		).rejects.toMatchObject({ code: "RESOURCE_NOT_FOUND" });
	});
});

describe("notification preference use cases", () => {
	const createPreferencesRepository = () => {
		let stored: NotificationPreferencesRecord | null = null;

		const repository: NotificationPreferencesRepository = {
			findByUserId: async (userId) => (stored && stored.userId === userId ? stored : null),
			upsert: async (input) => {
				stored = {
					userId: input.userId,
					emailDigestEnabled: input.emailDigestEnabled,
					mutedTypes: input.mutedTypes,
					updatedAt: input.updatedAt,
				};
				return stored;
			},
			unsubscribeByToken: async (token, updatedAt) => {
				if (!stored || token !== "valid-unsubscribe-token") {
					return false;
				}

				stored = { ...stored, emailDigestEnabled: false, updatedAt };
				return true;
			},
		};

		return { repository };
	};

	it("returns defaults when the user has not saved preferences", async () => {
		const harness = createPreferencesRepository();

		const result = await getNotificationPreferences(
			{ repository: harness.repository, clock },
			"user-1",
		);

		expect(result).toEqual({ emailDigestEnabled: true, mutedTypes: [], updatedAt: null });
	});

	it("normalizes and persists muted types into canonical order", async () => {
		const harness = createPreferencesRepository();

		const saved = await updateNotificationPreferences(
			{ repository: harness.repository, clock },
			"user-1",
			{
				emailDigestEnabled: false,
				mutedTypes: [NOTIFICATION_TYPE.ROUND_VOTING, NOTIFICATION_TYPE.ROUND_OPENED],
			},
		);

		expect(saved).toEqual({
			emailDigestEnabled: false,
			mutedTypes: [NOTIFICATION_TYPE.ROUND_OPENED, NOTIFICATION_TYPE.ROUND_VOTING],
			updatedAt: NOW.toISOString(),
		});

		const reloaded = await getNotificationPreferences(
			{ repository: harness.repository, clock },
			"user-1",
		);
		expect(reloaded).toEqual(saved);
	});

	it("disables email digests through a valid unsubscribe token only", async () => {
		const harness = createPreferencesRepository();
		await updateNotificationPreferences({ repository: harness.repository, clock }, "user-1", {
			emailDigestEnabled: true,
			mutedTypes: [NOTIFICATION_TYPE.ROUND_OPENED],
		});

		await expect(
			unsubscribeFromNotificationEmails(
				{ repository: harness.repository, clock },
				"invalid-unsubscribe-token",
			),
		).rejects.toMatchObject({ code: APPLICATION_ERROR_CODE.RESOURCE_NOT_FOUND });

		const result = await unsubscribeFromNotificationEmails(
			{ repository: harness.repository, clock },
			"valid-unsubscribe-token",
		);
		expect(result).toEqual({ unsubscribed: true });

		const prefs = await getNotificationPreferences(
			{ repository: harness.repository, clock },
			"user-1",
		);
		expect(prefs).toMatchObject({
			emailDigestEnabled: false,
			mutedTypes: [NOTIFICATION_TYPE.ROUND_OPENED],
		});
	});
});

describe("notification service", () => {
	it("notifies room members while excluding the actor", async () => {
		const harness = createRepository();
		const rooms = {
			findById: async () => ({
				room: { id: "room-1", hostId: "host-1" },
				host: { id: "host-1", displayName: "Host", username: "host" },
			}),
		} as unknown as RoomRepository;
		const memberships = {
			listUserIds: async () => ["user-1", "user-2", "user-3"],
		} as unknown as MembershipRepository;

		const service = createNotificationService({
			repository: harness.repository,
			rooms,
			memberships,
			clock,
			generateId: (() => {
				let count = 0;
				return () => `notification-${++count}`;
			})(),
		});

		await service.notifyRoomMembers(
			"room-1",
			{
				type: NOTIFICATION_TYPE.ROUND_VOTING,
				title: "Voting opened",
				body: "Round 1 is open for voting.",
				roomId: "room-1",
				roundId: "round-1",
			},
			{ excludeUserId: "user-1" },
		);

		expect(harness.items.map((item) => item.userId)).toEqual(["user-2", "user-3"]);
	});

	it("notifies moderators while excluding the actor", async () => {
		const harness = createRepository();
		const service = createNotificationService({
			repository: harness.repository,
			rooms: {} as unknown as RoomRepository,
			memberships: {} as unknown as MembershipRepository,
			listModeratorIds: async () => ["mod-1", "admin-1", "reporter-1"],
			clock,
			generateId: (() => {
				let count = 0;
				return () => `notification-${++count}`;
			})(),
		});

		await service.notifyModerators(
			{
				type: NOTIFICATION_TYPE.REPORT_CREATED,
				title: "New report",
				body: "A spam report was submitted.",
				roomId: "room-1",
			},
			{ excludeUserId: "reporter-1" },
		);

		expect(harness.items.map((item) => item.userId)).toEqual(["mod-1", "admin-1"]);
	});

	it("notifies the room host", async () => {
		const harness = createRepository();
		const rooms = {
			findById: async () => ({
				room: { id: "room-1", hostId: "host-1" },
				host: { id: "host-1", displayName: "Host", username: "host" },
			}),
		} as unknown as RoomRepository;
		const memberships = {
			listUserIds: async () => [],
		} as unknown as MembershipRepository;

		const service = createNotificationService({
			repository: harness.repository,
			rooms,
			memberships,
			clock,
			generateId: () => "notification-1",
		});

		await service.notifyHost("room-1", {
			type: NOTIFICATION_TYPE.MEMBER_JOINED,
			title: "New member joined",
			body: "Aisha joined as participant.",
			roomId: "room-1",
		});

		expect(harness.items[0]?.userId).toBe("host-1");
	});
});
