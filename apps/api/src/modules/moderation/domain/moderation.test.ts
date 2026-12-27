import { DomainError, REPORT_STATUS } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
	assertCanModerate,
	assertCanTakeModerationAction,
	canModerate,
	canTakeModerationAction,
} from "./permissions.ts";
import {
	assertReportPending,
	assertSubmissionHidingAllowed,
	normalizeResolutionNote,
	resolutionToStatus,
	validateReportDetails,
} from "./report.ts";

describe("moderation domain", () => {
	it("validates report details", () => {
		expect(validateReportDetails(`  ${"x".repeat(20)}  `)).toHaveLength(20);
		expect(() => validateReportDetails("short")).toThrowError(DomainError);
	});

	it("only resolves pending reports", () => {
		expect(() => assertReportPending(REPORT_STATUS.PENDING)).not.toThrow();
		expect(() => assertReportPending(REPORT_STATUS.ACTIONED)).toThrowError(DomainError);
		expect(resolutionToStatus("DISMISSED")).toBe(REPORT_STATUS.DISMISSED);
	});

	it("normalizes resolution notes and validates submission hiding", () => {
		expect(normalizeResolutionNote("  Handled  ")).toBe("Handled");
		expect(normalizeResolutionNote("   ")).toBeNull();
		expect(() => normalizeResolutionNote("x".repeat(1001))).toThrowError(DomainError);

		expect(() =>
			assertSubmissionHidingAllowed({ status: "ACTIONED", submissionId: "sub-1", note: "Spam" }),
		).not.toThrow();
		expect(() =>
			assertSubmissionHidingAllowed({ status: "DISMISSED", submissionId: "sub-1", note: "Spam" }),
		).toThrowError(DomainError);
		expect(() =>
			assertSubmissionHidingAllowed({ status: "ACTIONED", submissionId: null, note: "Spam" }),
		).toThrowError(DomainError);
		expect(() =>
			assertSubmissionHidingAllowed({ status: "ACTIONED", submissionId: "sub-1", note: null }),
		).toThrowError(DomainError);
	});

	it("separates review from action permissions", () => {
		expect(canModerate("MODERATOR")).toBe(true);
		expect(canModerate("USER")).toBe(false);
		expect(canTakeModerationAction("MODERATOR")).toBe(false);
		expect(canTakeModerationAction("ADMIN")).toBe(true);

		expect(() => assertCanModerate("USER")).toThrow();
		expect(() => assertCanModerate("MODERATOR")).not.toThrow();
		expect(() => assertCanTakeModerationAction("ADMIN")).not.toThrow();
	});
});
