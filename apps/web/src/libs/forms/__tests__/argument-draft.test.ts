import { afterEach, describe, expect, it } from "vitest";
import {
	argumentDraftKey,
	clearArgumentDraft,
	readArgumentDraft,
	writeArgumentDraft,
} from "@/libs/forms/argument-draft.ts";

const KEY = argumentDraftKey("room-1", "round-1", "user-1");

afterEach(() => {
	clearArgumentDraft(KEY);
});

describe("argument draft storage", () => {
	it("scopes drafts per room, round and user", () => {
		expect(argumentDraftKey("room-1", "round-1", "user-1")).toBe(
			"debate-platform:argument-draft:room-1:round-1:user-1",
		);
		expect(argumentDraftKey("room-1", "round-2", "user-1")).not.toBe(KEY);
		expect(argumentDraftKey("room-1", "round-1", "user-2")).not.toBe(KEY);
	});

	it("round-trips draft content", () => {
		expect(readArgumentDraft(KEY)).toBe("");
		writeArgumentDraft(KEY, "Opening draft argument");
		expect(readArgumentDraft(KEY)).toBe("Opening draft argument");
	});

	it("removes storage when writing empty content and on clear", () => {
		writeArgumentDraft(KEY, "Draft");
		writeArgumentDraft(KEY, "");
		expect(readArgumentDraft(KEY)).toBe("");

		writeArgumentDraft(KEY, "Draft again");
		clearArgumentDraft(KEY);
		expect(readArgumentDraft(KEY)).toBe("");
	});
});
