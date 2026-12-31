import { type Database, databaseCreate } from "@app/database";
import { notificationPreferences, notifications, users } from "@app/database/schema";
import { type Logger, redactError } from "@app/logger";
import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";

export const NOTIFICATION_EMAIL_GRACE_MS = 60_000;
export const NOTIFICATION_EMAIL_BATCH_PER_USER = 20;
export const NOTIFICATION_EMAIL_USER_LIMIT = 50;
export const NOTIFICATION_EMAIL_ROW_LIMIT = 500;
export const DEFAULT_EMAIL_FROM = "Debate Platform <no-reply@example.com>";
export const DEFAULT_WEB_ORIGIN = "http://localhost:5173";

export type EmailMessage = {
	readonly to: string;
	readonly subject: string;
	readonly text: string;
};

export type EmailSender = (message: EmailMessage) => Promise<void>;

export type PendingNotificationRow = {
	readonly id: string;
	readonly userId: string;
	readonly type: string;
	readonly title: string;
	readonly body: string;
	readonly roomId: string | null;
	readonly roundId: string | null;
	readonly createdAt: Date;
	readonly userEmail: string;
	readonly userName: string;
};

export type NotificationRecipient = {
	readonly userId: string;
	readonly email: string;
	readonly displayName: string;
	readonly unsubscribeToken: string;
	readonly notifications: readonly PendingNotificationRow[];
};

export type GroupedNotificationRecipient = Omit<NotificationRecipient, "unsubscribeToken">;

export type NotificationDigestLimits = {
	readonly perUser: number;
	readonly users: number;
};

export const DEFAULT_NOTIFICATION_DIGEST_LIMITS: NotificationDigestLimits = {
	perUser: NOTIFICATION_EMAIL_BATCH_PER_USER,
	users: NOTIFICATION_EMAIL_USER_LIMIT,
};

export type NotificationDigest = {
	readonly subject: string;
	readonly text: string;
};

export type NotificationDispatchEnv = {
	readonly NODE_ENV?: string;
	readonly RESEND_API_KEY?: string;
	readonly EMAIL_FROM?: string;
	readonly WEB_ORIGIN?: string;
};

export type NotificationDispatchOutcome = {
	readonly delivered: number;
	readonly failed: number;
	readonly notifications: number;
	readonly skippedReason: string | null;
};

const joinUrl = (origin: string, path: string): string =>
	`${origin.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;

/**
 * Groups pending notifications by recipient while preserving the query order
 * (oldest first). Each email is capped per user, and a single tick only emails
 * a bounded number of recipients so one noisy user cannot starve the queue.
 */
export const groupPendingNotifications = (
	rows: readonly PendingNotificationRow[],
	limits: NotificationDigestLimits = DEFAULT_NOTIFICATION_DIGEST_LIMITS,
): GroupedNotificationRecipient[] => {
	const recipients = new Map<
		string,
		{
			readonly userId: string;
			readonly email: string;
			readonly displayName: string;
			readonly notifications: PendingNotificationRow[];
		}
	>();

	for (const row of rows) {
		let recipient = recipients.get(row.userId);

		if (!recipient) {
			if (recipients.size >= limits.users) {
				continue;
			}

			recipient = {
				userId: row.userId,
				email: row.userEmail,
				displayName: row.userName,
				notifications: [],
			};
			recipients.set(row.userId, recipient);
		}

		if (recipient.notifications.length < limits.perUser) {
			recipient.notifications.push(row);
		}
	}

	return [...recipients.values()];
};

export const renderNotificationDigest = (
	recipient: NotificationRecipient,
	webOrigin: string = DEFAULT_WEB_ORIGIN,
): NotificationDigest => {
	const count = recipient.notifications.length;
	const subject =
		count === 1
			? "1 new notification on Debate Platform"
			: `${count} new notifications on Debate Platform`;
	const lines = recipient.notifications.map((notification) => {
		const link = notification.roomId
			? ` (${joinUrl(webOrigin, `/rooms/${notification.roomId}`)})`
			: "";

		return `- ${notification.title}: ${notification.body}${link}`;
	});
	const greeting = recipient.displayName.trim() || "debater";
	const unsubscribeUrl = joinUrl(
		webOrigin,
		`/unsubscribe?token=${encodeURIComponent(recipient.unsubscribeToken)}`,
	);
	const text = [
		`Hi ${greeting},`,
		"",
		"Here is what happened while you were away:",
		"",
		...lines,
		"",
		`Open your notifications: ${joinUrl(webOrigin, "/notifications")}`,
		`Unsubscribe from email digests: ${unsubscribeUrl}`,
	].join("\n");

	return { subject, text };
};

const ensureUnsubscribeTokens = async (
	db: Database,
	userIds: readonly string[],
	now: Date,
): Promise<Map<string, string>> => {
	const unique = [...new Set(userIds)];
	const tokens = new Map<string, string>();

	if (unique.length === 0) {
		return tokens;
	}

	const existing = await db
		.select({
			userId: notificationPreferences.userId,
			token: notificationPreferences.emailUnsubscribeToken,
		})
		.from(notificationPreferences)
		.where(inArray(notificationPreferences.userId, unique));

	for (const row of existing) {
		if (row.token) {
			tokens.set(row.userId, row.token);
		}
	}

	const missing = unique.filter((userId) => !tokens.has(userId));

	if (missing.length === 0) {
		return tokens;
	}

	await db
		.insert(notificationPreferences)
		.values(
			missing.map((userId) => ({
				userId,
				emailDigestEnabled: true,
				mutedTypes: [],
				emailUnsubscribeToken: crypto.randomUUID(),
				updatedAt: now,
			})),
		)
		.onConflictDoUpdate({
			target: notificationPreferences.userId,
			set: {
				emailUnsubscribeToken: sql`coalesce(${notificationPreferences.emailUnsubscribeToken}, excluded.email_unsubscribe_token)`,
			},
		});

	const ensured = await db
		.select({
			userId: notificationPreferences.userId,
			token: notificationPreferences.emailUnsubscribeToken,
		})
		.from(notificationPreferences)
		.where(inArray(notificationPreferences.userId, missing));

	for (const row of ensured) {
		if (row.token) {
			tokens.set(row.userId, row.token);
		}
	}

	return tokens;
};

export const createResendEmailSender = (options: {
	readonly apiKey: string;
	readonly from: string;
	readonly fetchImpl?: typeof fetch;
}): EmailSender => {
	const fetchImpl = options.fetchImpl ?? fetch;

	return async (message) => {
		const response = await fetchImpl("https://api.resend.com/emails", {
			method: "POST",
			headers: {
				authorization: `Bearer ${options.apiKey}`,
				"content-type": "application/json",
			},
			body: JSON.stringify({
				from: options.from,
				to: message.to,
				subject: message.subject,
				text: message.text,
			}),
		});

		if (!response.ok) {
			throw new Error(`Resend delivery failed with status ${response.status}`);
		}
	};
};

export type DigestDeliveryResult = {
	readonly delivered: number;
	readonly failed: number;
	readonly notificationIds: readonly string[];
};

export const deliverNotificationDigests = async (
	recipients: readonly NotificationRecipient[],
	options: {
		readonly sendEmail: EmailSender;
		readonly webOrigin: string;
		readonly log: Logger;
	},
): Promise<DigestDeliveryResult> => {
	let delivered = 0;
	let failed = 0;
	const notificationIds: string[] = [];

	for (const recipient of recipients) {
		if (recipient.notifications.length === 0) {
			continue;
		}

		try {
			const digest = renderNotificationDigest(recipient, options.webOrigin);
			await options.sendEmail({
				to: recipient.email,
				subject: digest.subject,
				text: digest.text,
			});
			delivered += 1;
			notificationIds.push(...recipient.notifications.map((notification) => notification.id));
		} catch (error) {
			failed += 1;
			options.log.warn(
				{ err: redactError(error), userId: recipient.userId },
				"notification.email.failed",
			);
		}
	}

	return { delivered, failed, notificationIds };
};

export const dispatchPendingNotifications = async (options: {
	readonly databaseUrl: string;
	readonly now: Date;
	readonly env: NotificationDispatchEnv;
	readonly log: Logger;
	readonly fetchImpl?: typeof fetch;
}): Promise<NotificationDispatchOutcome> => {
	const apiKey = options.env.RESEND_API_KEY?.trim();
	const production = options.env.NODE_ENV === "production";

	if (!apiKey && production) {
		return {
			delivered: 0,
			failed: 0,
			notifications: 0,
			skippedReason: "RESEND_API_KEY is not configured",
		};
	}

	const webOrigin = options.env.WEB_ORIGIN?.trim() || DEFAULT_WEB_ORIGIN;
	const handle = databaseCreate(options.databaseUrl);

	try {
		const cutoff = new Date(options.now.getTime() - NOTIFICATION_EMAIL_GRACE_MS);
		const rows = await handle.db
			.select({
				id: notifications.id,
				userId: notifications.userId,
				type: notifications.type,
				title: notifications.title,
				body: notifications.body,
				roomId: notifications.roomId,
				roundId: notifications.roundId,
				createdAt: notifications.createdAt,
				userEmail: users.email,
				userName: users.name,
			})
			.from(notifications)
			.innerJoin(users, eq(users.id, notifications.userId))
			.leftJoin(notificationPreferences, eq(notificationPreferences.userId, notifications.userId))
			.where(
				and(
					isNull(notifications.emailedAt),
					isNull(notifications.readAt),
					lte(notifications.createdAt, cutoff),
					sql`coalesce(${notificationPreferences.emailDigestEnabled}, true) = true`,
					sql`not (coalesce(${notificationPreferences.mutedTypes}, '[]'::jsonb) @> jsonb_build_array(${notifications.type}))`,
				),
			)
			.orderBy(asc(notifications.createdAt), asc(notifications.id))
			.limit(NOTIFICATION_EMAIL_ROW_LIMIT);

		const recipients = groupPendingNotifications(rows);

		if (recipients.length === 0) {
			return {
				delivered: 0,
				failed: 0,
				notifications: 0,
				skippedReason: "no pending notifications",
			};
		}

		const tokens = await ensureUnsubscribeTokens(
			handle.db,
			recipients.map((recipient) => recipient.userId),
			options.now,
		);
		const recipientsWithTokens = recipients.map((recipient) => {
			const token = tokens.get(recipient.userId);

			if (!token) {
				throw new Error("Unsubscribe token missing for recipient");
			}

			return { ...recipient, unsubscribeToken: token };
		});

		const sendEmail: EmailSender = apiKey
			? createResendEmailSender({
					apiKey,
					from: options.env.EMAIL_FROM?.trim() || DEFAULT_EMAIL_FROM,
					fetchImpl: options.fetchImpl,
				})
			: async (message) => {
					options.log.info(
						{ to: message.to, subject: message.subject, text: message.text },
						"notification.email.dev_delivery",
					);
				};

		const delivery = await deliverNotificationDigests(recipientsWithTokens, {
			sendEmail,
			webOrigin,
			log: options.log,
		});

		if (delivery.notificationIds.length > 0) {
			await handle.db
				.update(notifications)
				.set({ emailedAt: options.now })
				.where(
					and(inArray(notifications.id, delivery.notificationIds), isNull(notifications.emailedAt)),
				);
		}

		return {
			delivered: delivery.delivered,
			failed: delivery.failed,
			notifications: delivery.notificationIds.length,
			skippedReason: null,
		};
	} finally {
		await handle.close();
	}
};
