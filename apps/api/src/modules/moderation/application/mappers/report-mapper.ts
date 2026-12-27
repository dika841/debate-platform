import type { Report } from "@app/api-contract";
import type { ReportWithRelations } from "../ports/report-repository.ts";

export const toReportDto = ({
	report,
	room,
	reporter,
	submission,
}: ReportWithRelations): Report => ({
	id: report.id,
	room: { id: room.id, title: room.title },
	submissionId: report.submissionId,
	submission: submission
		? {
				id: submission.id,
				content: submission.content,
				team: submission.team,
				roundNumber: submission.roundNumber,
				submittedAt: submission.submittedAt.toISOString(),
				hiddenAt: submission.hiddenAt?.toISOString() ?? null,
				hiddenReason: submission.hiddenReason,
				author: {
					id: submission.author.id,
					displayName: submission.author.displayName,
					username: submission.author.username,
				},
			}
		: null,
	category: report.category,
	details: report.details,
	status: report.status,
	resolutionNote: report.resolutionNote,
	reporter: {
		id: reporter.id,
		displayName: reporter.displayName,
		username: reporter.username,
	},
	createdAt: report.createdAt.toISOString(),
	resolvedAt: report.resolvedAt?.toISOString() ?? null,
});
