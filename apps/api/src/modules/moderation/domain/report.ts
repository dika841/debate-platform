import {
	DOMAIN_ERROR_CODE,
	DomainError,
	REPORT_RESOLUTION,
	REPORT_STATUS,
	type ReportResolution,
	type ReportStatus,
} from "@app/shared";

export const REPORT_DETAILS = {
	MIN: 10,
	MAX: 2000,
} as const;

export const RESOLUTION_NOTE_MAX = 1000;

export const validateReportDetails = (value: string): string => {
	const trimmed = value.trim();

	if (trimmed.length < REPORT_DETAILS.MIN) {
		throw new DomainError(
			DOMAIN_ERROR_CODE.INVALID_REPORT,
			`Details must be at least ${REPORT_DETAILS.MIN} characters`,
		);
	}

	if (trimmed.length > REPORT_DETAILS.MAX) {
		throw new DomainError(
			DOMAIN_ERROR_CODE.INVALID_REPORT,
			`Details must be at most ${REPORT_DETAILS.MAX} characters`,
		);
	}

	return trimmed;
};

export const assertReportPending = (status: ReportStatus): void => {
	if (status !== REPORT_STATUS.PENDING) {
		throw new DomainError(
			DOMAIN_ERROR_CODE.INVALID_REPORT_STATE,
			"This report has already been resolved",
		);
	}
};

export const normalizeResolutionNote = (value: string | null | undefined): string | null => {
	const trimmed = value?.trim() ?? "";

	if (trimmed.length === 0) {
		return null;
	}

	if (trimmed.length > RESOLUTION_NOTE_MAX) {
		throw new DomainError(
			DOMAIN_ERROR_CODE.INVALID_REPORT,
			`Resolution note must be at most ${RESOLUTION_NOTE_MAX} characters`,
		);
	}

	return trimmed;
};

export const assertSubmissionHidingAllowed = (input: {
	readonly status: ReportResolution;
	readonly submissionId: string | null;
	readonly note: string | null;
}): void => {
	if (input.status !== REPORT_RESOLUTION.ACTIONED) {
		throw new DomainError(
			DOMAIN_ERROR_CODE.INVALID_REPORT,
			"Only actioned reports can hide a submission",
		);
	}

	if (!input.submissionId) {
		throw new DomainError(
			DOMAIN_ERROR_CODE.INVALID_REPORT,
			"This report is not attached to a submission",
		);
	}

	if (!input.note) {
		throw new DomainError(
			DOMAIN_ERROR_CODE.INVALID_REPORT,
			"A resolution note is required when hiding a submission",
		);
	}
};

export const resolutionToStatus = (resolution: ReportResolution): ReportStatus => resolution;
