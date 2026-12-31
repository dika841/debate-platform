import type { Report, ResolveReportInput } from "@app/api-contract";
import { Badge } from "@app/components/ui/badge";
import { Button } from "@app/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@app/components/ui/card";
import { Checkbox } from "@app/components/ui/checkbox";
import { Label } from "@app/components/ui/label";
import { Textarea } from "@app/components/ui/textarea";
import { AUTH, MODERATION } from "@app/messages";
import { hasPermission, PERMISSION } from "@app/permissions";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useInfiniteReports, useResolveReport } from "@/libs/api/queries.ts";
import { roleOf } from "@/libs/auth/role.ts";
import { useSession } from "@/libs/auth/use-session.ts";
import { formatDateTime } from "@/libs/format.ts";
import { UserLink } from "@/routes/_components/user-link.tsx";

export const Route = createFileRoute("/_authenticated/moderation")({
	component: ModerationPage,
});

type ReportStatusFilter = "PENDING" | "ACTIONED" | "DISMISSED";

const STATUS_FILTERS: ReportStatusFilter[] = ["PENDING", "ACTIONED", "DISMISSED"];

type ReportCardProps = {
	readonly report: Report;
	readonly canAct: boolean;
	readonly pending: boolean;
	readonly onResolve: (input: ResolveReportInput) => Promise<void>;
};

function ReportCard({ report, canAct, pending, onResolve }: ReportCardProps) {
	const [note, setNote] = useState("");
	const [hideSubmission, setHideSubmission] = useState(false);
	const [localError, setLocalError] = useState<string | null>(null);
	const submission = report.submission;
	const alreadyHidden = submission?.hiddenAt !== null && submission?.hiddenAt !== undefined;

	const resolve = async (status: "ACTIONED" | "DISMISSED") => {
		const trimmed = note.trim();

		if (status === "ACTIONED" && hideSubmission && !alreadyHidden && trimmed.length === 0) {
			setLocalError(MODERATION.noteRequired);
			return;
		}

		setLocalError(null);

		try {
			await onResolve({
				reportId: report.id,
				status,
				note: trimmed.length > 0 ? trimmed : undefined,
				hideSubmission: status === "ACTIONED" && hideSubmission && !alreadyHidden,
			});
		} catch (error) {
			setLocalError(error instanceof Error ? error.message : "Unable to resolve report");
		}
	};

	return (
		<Card data-testid="report-card" data-report-status={report.status}>
			<CardHeader className="space-y-2">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<CardTitle className="text-base">
						<Link
							to="/rooms/$roomId"
							params={{ roomId: report.room.id }}
							className="hover:underline"
						>
							{report.room.title}
						</Link>
					</CardTitle>
					<Badge
						variant={
							report.status === "PENDING"
								? "default"
								: report.status === "ACTIONED"
									? "secondary"
									: "outline"
						}
					>
						{MODERATION.filter[report.status]}
					</Badge>
				</div>
				<CardDescription>
					{report.category} · {MODERATION.reporter}:{" "}
					<UserLink username={report.reporter.username} displayName={report.reporter.displayName} />
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-4 text-sm">
				<p className="whitespace-pre-line">{report.details}</p>

				{submission ? (
					<div
						className="space-y-2 rounded-md border border-border/70 bg-muted/30 p-3"
						data-testid="report-submission"
					>
						<div className="flex flex-wrap items-center gap-2">
							<Badge variant="outline">{MODERATION.reportedSubmission}</Badge>
							<Badge variant={submission.team === "PRO" ? "default" : "secondary"}>
								{submission.team}
							</Badge>
							<span className="text-xs text-muted-foreground">
								{MODERATION.submissionRound(submission.roundNumber)}
							</span>
							{submission.hiddenAt ? (
								<Badge variant="destructive">{MODERATION.submissionHidden}</Badge>
							) : null}
						</div>
						<p className="text-xs text-muted-foreground">
							{MODERATION.author}:{" "}
							<UserLink
								username={submission.author.username}
								displayName={submission.author.displayName}
							/>
						</p>
						{submission.hiddenAt && submission.hiddenReason ? (
							<p className="text-xs text-muted-foreground">
								{MODERATION.hiddenReason}: {submission.hiddenReason}
							</p>
						) : null}
						<p className="whitespace-pre-line">{submission.content}</p>
					</div>
				) : report.submissionId ? (
					<p className="text-xs text-muted-foreground">{MODERATION.submissionMissing}</p>
				) : null}

				<p className="text-xs text-muted-foreground">
					{formatDateTime(report.createdAt)}
					{report.resolvedAt
						? ` · ${MODERATION.resolved}: ${formatDateTime(report.resolvedAt)}`
						: ""}
				</p>
				{report.resolutionNote ? (
					<p className="text-xs text-muted-foreground">
						{MODERATION.note}: {report.resolutionNote}
					</p>
				) : null}

				{canAct && report.status === "PENDING" ? (
					<div className="space-y-3 border-t border-border/60 pt-3">
						<div className="space-y-2">
							<Label htmlFor={`resolution-note-${report.id}`}>{MODERATION.note}</Label>
							<Textarea
								id={`resolution-note-${report.id}`}
								placeholder={MODERATION.notePlaceholder}
								rows={2}
								value={note}
								onChange={(event) => setNote(event.target.value)}
							/>
						</div>

						{submission ? (
							<div className="space-y-1">
								<div className="flex items-center gap-2">
									<Checkbox
										id={`hide-submission-${report.id}`}
										checked={alreadyHidden || hideSubmission}
										disabled={alreadyHidden}
										onCheckedChange={(checked) => setHideSubmission(checked === true)}
									/>
									<Label htmlFor={`hide-submission-${report.id}`}>
										{MODERATION.hideSubmission}
									</Label>
								</div>
								<p className="text-xs text-muted-foreground">{MODERATION.hideSubmissionHint}</p>
							</div>
						) : null}

						{localError ? <p className="text-sm text-destructive">{localError}</p> : null}

						<div className="flex flex-wrap gap-2">
							<Button size="sm" disabled={pending} onClick={() => void resolve("ACTIONED")}>
								{pending
									? MODERATION.resolving
									: hideSubmission && !alreadyHidden
										? MODERATION.actionAndHide
										: MODERATION.action}
							</Button>
							<Button
								size="sm"
								variant="outline"
								disabled={pending}
								onClick={() => void resolve("DISMISSED")}
							>
								{pending ? MODERATION.resolving : MODERATION.dismiss}
							</Button>
						</div>
					</div>
				) : null}
			</CardContent>
		</Card>
	);
}

function ModerationPage() {
	const session = useSession();
	const [status, setStatus] = useState<ReportStatusFilter>("PENDING");
	const role = roleOf(session?.user.role);
	const canReview = hasPermission(role, PERMISSION.MODERATION_REVIEW);
	const canAct = hasPermission(role, PERMISSION.MODERATION_ACTION);
	const twoFactorEnabled = session?.user.twoFactorEnabled ?? false;
	const reports = useInfiniteReports(status, canReview && twoFactorEnabled);
	const resolve = useResolveReport();
	const items = reports.data?.pages.flatMap((page) => page.items) ?? [];

	if (!canReview) {
		return (
			<Card className="max-w-2xl">
				<CardHeader>
					<CardTitle>{MODERATION.title}</CardTitle>
					<CardDescription>{MODERATION.accessDenied}</CardDescription>
				</CardHeader>
			</Card>
		);
	}

	if (!twoFactorEnabled) {
		return (
			<Card className="max-w-2xl">
				<CardHeader>
					<CardTitle>{MODERATION.title}</CardTitle>
					<CardDescription>{MODERATION.mfaRequired}</CardDescription>
				</CardHeader>
				<CardContent>
					<Button asChild>
						<Link to="/profile">{AUTH.enableTwoFactor}</Link>
					</Button>
				</CardContent>
			</Card>
		);
	}

	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div className="space-y-1">
					<h1 className="text-2xl font-semibold tracking-tight">{MODERATION.title}</h1>
					<p className="text-sm text-muted-foreground">{MODERATION.description}</p>
				</div>
				{canAct ? (
					<Button variant="outline" asChild>
						<Link to="/audit">{MODERATION.auditLink}</Link>
					</Button>
				) : null}
			</div>

			<div className="flex flex-wrap gap-2">
				{STATUS_FILTERS.map((value) => (
					<Button
						key={value}
						size="sm"
						variant={value === status ? "default" : "outline"}
						onClick={() => setStatus(value)}
					>
						{MODERATION.filter[value]}
					</Button>
				))}
			</div>

			{reports.isPending ? <p className="text-sm text-muted-foreground">Loading reports…</p> : null}

			{reports.isError ? <p className="text-sm text-destructive">{reports.error.message}</p> : null}

			{reports.data && items.length === 0 ? (
				<p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
					{MODERATION.empty}
				</p>
			) : null}

			<div className="space-y-4">
				{items.map((report) => (
					<ReportCard
						key={report.id}
						report={report}
						canAct={canAct}
						pending={resolve.isPending}
						onResolve={async (input) => {
							await resolve.mutateAsync(input);
						}}
					/>
				))}
			</div>

			{reports.hasNextPage ? (
				<div className="flex justify-center">
					<Button
						variant="outline"
						disabled={reports.isFetchingNextPage}
						onClick={() => void reports.fetchNextPage()}
					>
						{reports.isFetchingNextPage ? MODERATION.loadingMore : MODERATION.loadMore}
					</Button>
				</div>
			) : null}
		</div>
	);
}
