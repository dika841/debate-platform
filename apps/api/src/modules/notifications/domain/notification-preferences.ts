import { NOTIFICATION_TYPE, type NotificationType } from "@app/shared";

/**
 * Canonical order used for dropdowns, API responses and persisted muted lists.
 */
export const NOTIFICATION_TYPE_ORDER: readonly NotificationType[] = [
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
];

export type NotificationPreferences = {
	readonly emailDigestEnabled: boolean;
	readonly mutedTypes: readonly NotificationType[];
	readonly updatedAt: Date | null;
};

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
	emailDigestEnabled: true,
	mutedTypes: [],
	updatedAt: null,
};

const knownTypes = new Set<string>(NOTIFICATION_TYPE_ORDER);

const isNotificationType = (value: string): value is NotificationType => knownTypes.has(value);

/**
 * Drops unknown and duplicate entries, returning a stable order so persisted
 * JSON stays diff-friendly and worker matching remains deterministic.
 */
export const normalizeMutedTypes = (types: readonly string[]): NotificationType[] => {
	const selected = new Set(types.filter(isNotificationType));

	return NOTIFICATION_TYPE_ORDER.filter((type) => selected.has(type));
};

export type EmailDeliveryDecision = {
	readonly emailDigestEnabled: boolean;
	readonly mutedTypes: readonly NotificationType[];
};

export const shouldEmailNotification = (
	preferences: EmailDeliveryDecision,
	type: NotificationType,
): boolean => preferences.emailDigestEnabled && !preferences.mutedTypes.includes(type);
