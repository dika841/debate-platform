import { describe, expect, it } from "vitest";
import {
	listNotificationsInputSchema,
	listNotificationsOutputSchema,
	markAllNotificationsReadOutputSchema,
	notificationPreferencesSchema,
	notificationSchema,
	unsubscribeNotificationsInputSchema,
	updateNotificationPreferencesInputSchema,
} from "./notifications.ts";

const notification = {
	id: "notification-1",
	type: "ROUND_RESULT" as const,
	title: "Round 1 result",
	body: "PRO: PRO 3 · CONTRA 1 (4 votes).",
	roomId: "room-1",
	roundId: "round-1",
	readAt: null,
	emailedAt: null,
	createdAt: "2026-07-01T10:00:00.000Z",
};

describe("notifications contract", () => {
	it("accepts a notification payload", () => {
		expect(notificationSchema.parse(notification).type).toBe("ROUND_RESULT");
	});

	it("accepts a dispatched email timestamp", () => {
		const parsed = notificationSchema.parse({
			...notification,
			emailedAt: "2026-07-01T10:05:00.000Z",
		});
		expect(parsed.emailedAt).toBe("2026-07-01T10:05:00.000Z");
	});

	it("validates list filters and rejects unknown notification types", () => {
		const parsed = listNotificationsInputSchema.parse({
			unreadOnly: true,
			type: "DEADLINE_REMINDER",
		});
		expect(parsed).toMatchObject({ unreadOnly: true, type: "DEADLINE_REMINDER" });
		expect(() => listNotificationsInputSchema.parse({ type: "UNKNOWN" })).toThrow();
	});

	it("accepts a list with unread metadata", () => {
		const parsed = listNotificationsOutputSchema.parse({
			items: [notification],
			nextCursor: null,
			unreadCount: 1,
		});

		expect(parsed.unreadCount).toBe(1);
	});

	it("accepts a mark-all result", () => {
		expect(markAllNotificationsReadOutputSchema.parse({ updated: 4 }).updated).toBe(4);
	});

	it("rejects unknown notification types", () => {
		expect(() => notificationSchema.parse({ ...notification, type: "UNKNOWN" })).toThrow();
	});

	it("accepts notification preferences with a nullable update timestamp", () => {
		const defaults = notificationPreferencesSchema.parse({
			emailDigestEnabled: true,
			mutedTypes: [],
			updatedAt: null,
		});
		expect(defaults).toEqual({ emailDigestEnabled: true, mutedTypes: [], updatedAt: null });

		const saved = notificationPreferencesSchema.parse({
			emailDigestEnabled: false,
			mutedTypes: ["ROUND_OPENED", "ROUND_VOTING"],
			updatedAt: "2026-07-01T10:05:00.000Z",
		});
		expect(saved.mutedTypes).toEqual(["ROUND_OPENED", "ROUND_VOTING"]);
	});

	it("validates preference mutations", () => {
		expect(
			updateNotificationPreferencesInputSchema.parse({
				emailDigestEnabled: false,
				mutedTypes: ["REPORT_RESOLVED"],
			}),
		).toEqual({ emailDigestEnabled: false, mutedTypes: ["REPORT_RESOLVED"] });

		expect(() =>
			updateNotificationPreferencesInputSchema.parse({
				emailDigestEnabled: true,
				mutedTypes: ["ROUND_OPENED", "ROUND_OPENED"],
			}),
		).toThrow();
		expect(() =>
			updateNotificationPreferencesInputSchema.parse({
				emailDigestEnabled: true,
				mutedTypes: ["UNKNOWN"],
			}),
		).toThrow();
	});

	it("validates unsubscribe tokens", () => {
		expect(unsubscribeNotificationsInputSchema.parse({ token: "  0123456789abcdef  " })).toEqual({
			token: "0123456789abcdef",
		});
		expect(() => unsubscribeNotificationsInputSchema.parse({ token: "short" })).toThrow();
	});
});
