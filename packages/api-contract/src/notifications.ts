import { NOTIFICATION_TYPE } from "@app/shared";
import { z } from "zod";

export const NOTIFICATION_TYPES = [
	NOTIFICATION_TYPE.MEMBER_JOINED,
	NOTIFICATION_TYPE.MEMBER_REMOVED,
	NOTIFICATION_TYPE.ASSIGNMENT_FINALIZED,
	NOTIFICATION_TYPE.DEBATE_STARTED,
	NOTIFICATION_TYPE.ROUND_OPENED,
	NOTIFICATION_TYPE.ROUND_VOTING,
	NOTIFICATION_TYPE.DEADLINE_REMINDER,
	NOTIFICATION_TYPE.ROUND_RESULT,
	NOTIFICATION_TYPE.ROOM_RESULT,
	NOTIFICATION_TYPE.REPORT_CREATED,
	NOTIFICATION_TYPE.REPORT_RESOLVED,
] as const;

export const notificationTypeSchema = z.enum(NOTIFICATION_TYPES);

export const notificationSchema = z.object({
	id: z.string(),
	type: notificationTypeSchema,
	title: z.string(),
	body: z.string(),
	roomId: z.string().nullable(),
	roundId: z.string().nullable(),
	readAt: z.string().nullable(),
	emailedAt: z.string().nullable(),
	createdAt: z.string(),
});

export const listNotificationsInputSchema = z.object({
	cursor: z.string().min(1).optional(),
	limit: z.number().int().min(1).max(50).optional(),
	unreadOnly: z.boolean().optional(),
	type: notificationTypeSchema.optional(),
});

export const listNotificationsOutputSchema = z.object({
	items: z.array(notificationSchema),
	nextCursor: z.string().nullable(),
	unreadCount: z.number().int().nonnegative(),
});

export const markNotificationReadInputSchema = z.object({
	id: z.string().min(1),
});

export const markAllNotificationsReadOutputSchema = z.object({
	updated: z.number().int().nonnegative(),
});

export const notificationPreferencesSchema = z.object({
	emailDigestEnabled: z.boolean(),
	mutedTypes: z.array(notificationTypeSchema),
	updatedAt: z.string().nullable(),
});

export const updateNotificationPreferencesInputSchema = z.object({
	emailDigestEnabled: z.boolean(),
	mutedTypes: z
		.array(notificationTypeSchema)
		.refine((types) => new Set(types).size === types.length, "Duplicate notification types"),
});

export const unsubscribeNotificationsInputSchema = z.object({
	token: z.string().trim().min(16).max(128),
});

export const unsubscribeNotificationsOutputSchema = z.object({
	unsubscribed: z.boolean(),
});

export type Notification = z.infer<typeof notificationSchema>;
export type ListNotificationsResult = z.infer<typeof listNotificationsOutputSchema>;
export type NotificationTypeValue = z.infer<typeof notificationTypeSchema>;
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;
export type UpdateNotificationPreferencesInput = z.infer<
	typeof updateNotificationPreferencesInputSchema
>;
export type UnsubscribeNotificationsInput = z.infer<typeof unsubscribeNotificationsInputSchema>;
export type UnsubscribeNotificationsResult = z.infer<typeof unsubscribeNotificationsOutputSchema>;
