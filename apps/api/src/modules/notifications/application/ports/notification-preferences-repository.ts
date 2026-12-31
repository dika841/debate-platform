import type { NotificationType } from "@app/shared";

export type NotificationPreferencesRecord = {
	readonly userId: string;
	readonly emailDigestEnabled: boolean;
	readonly mutedTypes: readonly NotificationType[];
	readonly updatedAt: Date;
};

export type UpsertNotificationPreferences = {
	readonly userId: string;
	readonly emailDigestEnabled: boolean;
	readonly mutedTypes: readonly NotificationType[];
	readonly updatedAt: Date;
};

export interface NotificationPreferencesRepository {
	/**
	 * Returns the persisted row, or the default preferences when the user has
	 * never saved any. Missing rows are not inserted on read.
	 */
	findByUserId(userId: string): Promise<NotificationPreferencesRecord | null>;
	upsert(input: UpsertNotificationPreferences): Promise<NotificationPreferencesRecord>;
	/** Disables the email digest for the row owning this token. */
	unsubscribeByToken(token: string, updatedAt: Date): Promise<boolean>;
}
