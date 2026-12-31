import type {
	NotificationPreferences as NotificationPreferencesDto,
	UnsubscribeNotificationsResult,
	UpdateNotificationPreferencesInput,
} from "@app/api-contract";
import { APPLICATION_ERROR_CODE, ApplicationError, type Clock, systemClock } from "@app/shared";
import {
	DEFAULT_NOTIFICATION_PREFERENCES,
	normalizeMutedTypes,
} from "../../domain/notification-preferences.ts";
import type { NotificationPreferencesRepository } from "../ports/notification-preferences-repository.ts";

export type NotificationPreferencesDeps = {
	readonly repository: NotificationPreferencesRepository;
	readonly clock?: Clock;
};

const toDefaults = (): NotificationPreferencesDto => ({
	emailDigestEnabled: DEFAULT_NOTIFICATION_PREFERENCES.emailDigestEnabled,
	mutedTypes: [],
	updatedAt: null,
});

export const getNotificationPreferences = async (
	deps: NotificationPreferencesDeps,
	userId: string,
): Promise<NotificationPreferencesDto> => {
	const stored = await deps.repository.findByUserId(userId);

	if (!stored) {
		return toDefaults();
	}

	return {
		emailDigestEnabled: stored.emailDigestEnabled,
		mutedTypes: normalizeMutedTypes(stored.mutedTypes),
		updatedAt: stored.updatedAt.toISOString(),
	};
};

export const updateNotificationPreferences = async (
	deps: NotificationPreferencesDeps,
	userId: string,
	input: UpdateNotificationPreferencesInput,
): Promise<NotificationPreferencesDto> => {
	const clock = deps.clock ?? systemClock;
	const saved = await deps.repository.upsert({
		userId,
		emailDigestEnabled: input.emailDigestEnabled,
		mutedTypes: normalizeMutedTypes(input.mutedTypes),
		updatedAt: clock.now(),
	});

	return {
		emailDigestEnabled: saved.emailDigestEnabled,
		mutedTypes: normalizeMutedTypes(saved.mutedTypes),
		updatedAt: saved.updatedAt.toISOString(),
	};
};

export const unsubscribeFromNotificationEmails = async (
	deps: NotificationPreferencesDeps,
	token: string,
): Promise<UnsubscribeNotificationsResult> => {
	const clock = deps.clock ?? systemClock;
	const updated = await deps.repository.unsubscribeByToken(token, clock.now());

	if (!updated) {
		throw new ApplicationError(
			APPLICATION_ERROR_CODE.RESOURCE_NOT_FOUND,
			"This unsubscribe link is invalid",
		);
	}

	return { unsubscribed: true };
};
