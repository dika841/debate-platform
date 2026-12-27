import { ROOM_STATUS } from "@app/shared";
import { describe, expect, it } from "vitest";
import { PUBLIC_PROFILE_LIMITS, PUBLIC_PROFILE_ROOM_STATUSES } from "./public-profile.ts";

describe("public profile policy", () => {
	it("only exposes published, in-progress and completed rooms", () => {
		expect(PUBLIC_PROFILE_ROOM_STATUSES).toEqual([
			ROOM_STATUS.PUBLISHED,
			ROOM_STATUS.IN_PROGRESS,
			ROOM_STATUS.COMPLETED,
		]);
		expect(PUBLIC_PROFILE_ROOM_STATUSES).not.toContain(ROOM_STATUS.DRAFT);
		expect(PUBLIC_PROFILE_ROOM_STATUSES).not.toContain(ROOM_STATUS.CANCELLED);
	});

	it("uses bounded profile preview lists", () => {
		expect(PUBLIC_PROFILE_LIMITS.hostedRooms).toBeGreaterThan(0);
		expect(PUBLIC_PROFILE_LIMITS.joinedRooms).toBeGreaterThan(0);
		expect(PUBLIC_PROFILE_LIMITS.arguments).toBeGreaterThan(0);
	});
});
