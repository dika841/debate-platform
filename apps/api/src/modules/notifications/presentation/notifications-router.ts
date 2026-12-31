import { contract } from "@app/api-contract";
import { implement } from "@orpc/server";
import { requireUserId, toOrpcError } from "#/platform/orpc/errors.ts";
import type { OrpcContext } from "#/platform/orpc/context.ts";
import {
	listNotifications,
	markAllNotificationsRead,
	markNotificationRead,
} from "../application/use-cases/notifications.ts";
import {
	getNotificationPreferences,
	unsubscribeFromNotificationEmails,
	updateNotificationPreferences,
} from "../application/use-cases/notification-preferences.ts";
import { createDrizzleNotificationPreferencesRepository } from "../infrastructure/persistence/drizzle-notification-preferences-repository.ts";
import { createDrizzleNotificationRepository } from "../infrastructure/persistence/drizzle-notification-repository.ts";

const os = implement(contract).$context<OrpcContext>();

const depsFrom = (context: OrpcContext) => ({
	repository: createDrizzleNotificationRepository(context.db),
});

const preferencesDepsFrom = (context: OrpcContext) => ({
	repository: createDrizzleNotificationPreferencesRepository(context.db),
});

export const notificationsRouter = {
	list: os.notifications.list.handler(async ({ context, input }) => {
		const userId = requireUserId(context);

		try {
			return await listNotifications(depsFrom(context), userId, input);
		} catch (error) {
			return toOrpcError(error);
		}
	}),

	markRead: os.notifications.markRead.handler(async ({ context, input }) => {
		const userId = requireUserId(context);

		try {
			return await markNotificationRead(depsFrom(context), userId, input.id);
		} catch (error) {
			return toOrpcError(error);
		}
	}),

	markAllRead: os.notifications.markAllRead.handler(async ({ context }) => {
		const userId = requireUserId(context);

		try {
			return await markAllNotificationsRead(depsFrom(context), userId);
		} catch (error) {
			return toOrpcError(error);
		}
	}),

	getPreferences: os.notifications.getPreferences.handler(async ({ context }) => {
		const userId = requireUserId(context);

		try {
			return await getNotificationPreferences(preferencesDepsFrom(context), userId);
		} catch (error) {
			return toOrpcError(error);
		}
	}),

	updatePreferences: os.notifications.updatePreferences.handler(async ({ context, input }) => {
		const userId = requireUserId(context);

		try {
			return await updateNotificationPreferences(preferencesDepsFrom(context), userId, input);
		} catch (error) {
			return toOrpcError(error);
		}
	}),

	unsubscribe: os.notifications.unsubscribe.handler(async ({ context, input }) => {
		try {
			return await unsubscribeFromNotificationEmails(preferencesDepsFrom(context), input.token);
		} catch (error) {
			return toOrpcError(error);
		}
	}),
};
