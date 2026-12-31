import { NOTIFICATION_TYPE } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
	DEFAULT_NOTIFICATION_PREFERENCES,
	normalizeMutedTypes,
	shouldEmailNotification,
} from "./notification-preferences.ts";

describe("notification preferences policy", () => {
	it("defaults to emailing every notification type", () => {
		expect(DEFAULT_NOTIFICATION_PREFERENCES).toEqual({
			emailDigestEnabled: true,
			mutedTypes: [],
			updatedAt: null,
		});
	});

	it("normalizes muted types into canonical order without duplicates", () => {
		expect(
			normalizeMutedTypes([
				NOTIFICATION_TYPE.ROUND_VOTING,
				"UNKNOWN",
				NOTIFICATION_TYPE.MEMBER_JOINED,
				NOTIFICATION_TYPE.ROUND_VOTING,
			]),
		).toEqual([NOTIFICATION_TYPE.MEMBER_JOINED, NOTIFICATION_TYPE.ROUND_VOTING]);
	});

	it("decides delivery from the digest flag and muted list", () => {
		const muted = {
			emailDigestEnabled: true,
			mutedTypes: [NOTIFICATION_TYPE.REPORT_CREATED],
		};

		expect(shouldEmailNotification(muted, NOTIFICATION_TYPE.ROUND_OPENED)).toBe(true);
		expect(shouldEmailNotification(muted, NOTIFICATION_TYPE.REPORT_CREATED)).toBe(false);
		expect(
			shouldEmailNotification(
				{ emailDigestEnabled: false, mutedTypes: [] },
				NOTIFICATION_TYPE.ROUND_OPENED,
			),
		).toBe(false);
	});
});
