import type { Database } from "@app/database";
import { notificationPreferences } from "@app/database/schema";
import type { NotificationType } from "@app/shared";
import { eq } from "drizzle-orm";
import type {
	NotificationPreferencesRecord,
	NotificationPreferencesRepository,
	UpsertNotificationPreferences,
} from "../../application/ports/notification-preferences-repository.ts";

const rowToRecord = (
	row: typeof notificationPreferences.$inferSelect,
): NotificationPreferencesRecord => ({
	userId: row.userId,
	emailDigestEnabled: row.emailDigestEnabled,
	mutedTypes: row.mutedTypes as NotificationType[],
	updatedAt: row.updatedAt,
});

export const createDrizzleNotificationPreferencesRepository = (
	db: Database,
): NotificationPreferencesRepository => {
	return {
		async findByUserId(userId: string) {
			const [row] = await db
				.select()
				.from(notificationPreferences)
				.where(eq(notificationPreferences.userId, userId))
				.limit(1);

			return row ? rowToRecord(row) : null;
		},

		async upsert(input: UpsertNotificationPreferences) {
			const [row] = await db
				.insert(notificationPreferences)
				.values({
					userId: input.userId,
					emailDigestEnabled: input.emailDigestEnabled,
					mutedTypes: [...input.mutedTypes],
					updatedAt: input.updatedAt,
				})
				.onConflictDoUpdate({
					target: notificationPreferences.userId,
					set: {
						emailDigestEnabled: input.emailDigestEnabled,
						mutedTypes: [...input.mutedTypes],
						updatedAt: input.updatedAt,
					},
				})
				.returning();

			if (!row) {
				throw new Error("Notification preferences upsert failed");
			}

			return rowToRecord(row);
		},

		async unsubscribeByToken(token: string, updatedAt: Date) {
			const updated = await db
				.update(notificationPreferences)
				.set({ emailDigestEnabled: false, updatedAt })
				.where(eq(notificationPreferences.emailUnsubscribeToken, token))
				.returning({ userId: notificationPreferences.userId });

			return updated.length > 0;
		},
	};
};
