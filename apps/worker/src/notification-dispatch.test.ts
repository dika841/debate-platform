import { createLogger } from "@app/logger";
import { describe, expect, it } from "vitest";
import {
	createResendEmailSender,
	deliverNotificationDigests,
	dispatchPendingNotifications,
	groupPendingNotifications,
	type PendingNotificationRow,
	renderNotificationDigest,
} from "./notification-dispatch.ts";

const NOW = new Date("2026-08-01T12:00:00.000Z");

const row = (
	id: string,
	overrides: Partial<PendingNotificationRow> = {},
): PendingNotificationRow => ({
	id,
	userId: "user-1",
	type: "ROUND_OPENED",
	title: "New round opened",
	body: "Round 2 is now open for submissions.",
	roomId: "room-1",
	roundId: "round-2",
	createdAt: new Date("2026-08-01T11:55:00.000Z"),
	userEmail: "debater@example.com",
	userName: "Debater One",
	...overrides,
});

const silentLog = createLogger({ level: "error", sink: () => {} });

describe("notification email grouping", () => {
	it("groups rows per recipient in query order", () => {
		const recipients = groupPendingNotifications([
			row("n1"),
			row("n2", { userId: "user-2", userEmail: "two@example.com", userName: "Debater Two" }),
			row("n3"),
		]);

		expect(recipients).toHaveLength(2);
		expect(recipients[0]).toMatchObject({
			userId: "user-1",
			email: "debater@example.com",
			displayName: "Debater One",
		});
		expect(recipients[0]?.notifications.map((item) => item.id)).toEqual(["n1", "n3"]);
		expect(recipients[1]?.notifications.map((item) => item.id)).toEqual(["n2"]);
	});

	it("caps notifications per user and recipients per tick", () => {
		const rows = [
			row("n1"),
			row("n2"),
			row("n3"),
			row("n4", { userId: "user-2", userEmail: "two@example.com" }),
			row("n5", { userId: "user-3", userEmail: "three@example.com" }),
		];

		const recipients = groupPendingNotifications(rows, { perUser: 2, users: 2 });

		expect(recipients.map((recipient) => recipient.userId)).toEqual(["user-1", "user-2"]);
		expect(recipients[0]?.notifications.map((item) => item.id)).toEqual(["n1", "n2"]);
		expect(recipients[1]?.notifications).toHaveLength(1);
	});
});

describe("notification digest rendering", () => {
	it("renders a singular digest with notification and room links", () => {
		const digest = renderNotificationDigest(
			{
				userId: "user-1",
				email: "debater@example.com",
				displayName: "Debater One",
				unsubscribeToken: "token-1",
				notifications: [row("n1")],
			},
			"https://debate.example.com/",
		);

		expect(digest.subject).toBe("1 new notification on Debate Platform");
		expect(digest.text).toContain("Hi Debater One,");
		expect(digest.text).toContain(
			"- New round opened: Round 2 is now open for submissions. (https://debate.example.com/rooms/room-1)",
		);
		expect(digest.text).toContain("https://debate.example.com/notifications");
		expect(digest.text).toContain(
			"Unsubscribe from email digests: https://debate.example.com/unsubscribe?token=token-1",
		);
	});

	it("renders a plural digest and falls back when the name is blank", () => {
		const digest = renderNotificationDigest(
			{
				userId: "user-1",
				email: "debater@example.com",
				displayName: " ",
				unsubscribeToken: "token-1",
				notifications: [
					row("n1"),
					row("n2", { roomId: null, title: "Report resolved", body: "Action taken." }),
				],
			},
			"https://debate.example.com",
		);

		expect(digest.subject).toBe("2 new notifications on Debate Platform");
		expect(digest.text).toContain("Hi debater,");
		expect(digest.text).toContain("- Report resolved: Action taken.");
		expect(digest.text).not.toContain("/rooms/room-1) (https://debate.example.com/notifications");
	});
});

describe("notification email delivery", () => {
	it("delivers one email per recipient", async () => {
		const sent: { to: string; subject: string }[] = [];
		const result = await deliverNotificationDigests(
			[
				{
					userId: "user-1",
					email: "one@example.com",
					displayName: "One",
					unsubscribeToken: "token-one",
					notifications: [row("n1")],
				},
				{
					userId: "user-2",
					email: "two@example.com",
					displayName: "Two",
					unsubscribeToken: "token-two",
					notifications: [row("n2", { userId: "user-2" })],
				},
			],
			{
				sendEmail: async (message) => {
					sent.push({ to: message.to, subject: message.subject });
				},
				webOrigin: "https://debate.example.com",
				log: silentLog,
			},
		);

		expect(sent).toEqual([
			{ to: "one@example.com", subject: "1 new notification on Debate Platform" },
			{ to: "two@example.com", subject: "1 new notification on Debate Platform" },
		]);
		expect(result).toEqual({ delivered: 2, failed: 0, notificationIds: ["n1", "n2"] });
	});

	it("continues after a failed recipient and only returns delivered ids", async () => {
		const result = await deliverNotificationDigests(
			[
				{
					userId: "user-1",
					email: "one@example.com",
					displayName: "One",
					unsubscribeToken: "token-one",
					notifications: [row("n1")],
				},
				{
					userId: "user-2",
					email: "two@example.com",
					displayName: "Two",
					unsubscribeToken: "token-two",
					notifications: [row("n2", { userId: "user-2" })],
				},
			],
			{
				sendEmail: async (message) => {
					if (message.to === "one@example.com") {
						throw new Error("provider unavailable");
					}
				},
				webOrigin: "https://debate.example.com",
				log: silentLog,
			},
		);

		expect(result).toEqual({ delivered: 1, failed: 1, notificationIds: ["n2"] });
	});

	it("sends Resend requests and throws for non-2xx responses", async () => {
		const requests: { url: string; init?: RequestInit }[] = [];
		const sender = createResendEmailSender({
			apiKey: "re_test",
			from: "Debate <debate@example.com>",
			fetchImpl: async (url, init) => {
				requests.push({ url: String(url), init });
				return new Response(null, { status: 200 });
			},
		});

		await sender({
			to: "debater@example.com",
			subject: "1 new notification on Debate Platform",
			text: "Hello",
		});

		expect(requests).toHaveLength(1);
		expect(requests[0]?.url).toBe("https://api.resend.com/emails");
		expect(requests[0]?.init?.method).toBe("POST");
		expect(requests[0]?.init?.headers).toMatchObject({
			authorization: "Bearer re_test",
			"content-type": "application/json",
		});
		expect(JSON.parse(String(requests[0]?.init?.body))).toEqual({
			from: "Debate <debate@example.com>",
			to: "debater@example.com",
			subject: "1 new notification on Debate Platform",
			text: "Hello",
		});

		const failing = createResendEmailSender({
			apiKey: "re_test",
			from: "Debate <debate@example.com>",
			fetchImpl: async () => new Response(null, { status: 503 }),
		});

		await expect(
			failing({ to: "debater@example.com", subject: "Subject", text: "Hello" }),
		).rejects.toThrow("Resend delivery failed with status 503");
	});

	it("skips dispatch in production without a Resend key", async () => {
		const outcome = await dispatchPendingNotifications({
			databaseUrl: "postgresql://unused:unused@localhost:5432/unused",
			now: NOW,
			env: { NODE_ENV: "production" },
			log: silentLog,
		});

		expect(outcome).toEqual({
			delivered: 0,
			failed: 0,
			notifications: 0,
			skippedReason: "RESEND_API_KEY is not configured",
		});
	});
});
