import { Badge } from "@app/components/ui/badge";
import { Button } from "@app/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@app/components/ui/card";
import { Input } from "@app/components/ui/input";
import { Label } from "@app/components/ui/label";
import { AUDIT } from "@app/messages";
import { hasPermission, PERMISSION } from "@app/permissions";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useInfiniteAuditEvents } from "@/libs/api/queries.ts";
import { roleOf } from "@/libs/auth/role.ts";
import { useSession } from "@/libs/auth/use-session.ts";
import { formatDateTime } from "@/libs/format.ts";

export const Route = createFileRoute("/_authenticated/audit")({
	component: AuditPage,
});

function AuditPage() {
	const session = useSession();
	const role = roleOf(session?.user.role);
	const canAct = hasPermission(role, PERMISSION.MODERATION_ACTION);
	const twoFactorEnabled = session?.user.twoFactorEnabled ?? false;
	const [filterInput, setFilterInput] = useState("");
	const [appliedAction, setAppliedAction] = useState("");
	const events = useInfiniteAuditEvents(appliedAction || undefined, canAct && twoFactorEnabled);
	const items = events.data?.pages.flatMap((page) => page.items) ?? [];

	if (!canAct || !twoFactorEnabled) {
		return (
			<Card className="max-w-2xl">
				<CardHeader>
					<CardTitle>{AUDIT.title}</CardTitle>
					<CardDescription>{AUDIT.accessDenied}</CardDescription>
				</CardHeader>
				<CardContent>
					<Button variant="outline" asChild>
						<Link to="/moderation">{AUDIT.title}</Link>
					</Button>
				</CardContent>
			</Card>
		);
	}

	return (
		<div className="space-y-6">
			<div className="space-y-1">
				<h1 className="text-2xl font-semibold tracking-tight">{AUDIT.title}</h1>
				<p className="text-sm text-muted-foreground">{AUDIT.description}</p>
			</div>

			<form
				className="flex flex-wrap items-end gap-2"
				onSubmit={(event) => {
					event.preventDefault();
					setAppliedAction(filterInput.trim());
				}}
			>
				<div className="space-y-2">
					<Label htmlFor="audit-action-filter">{AUDIT.filterLabel}</Label>
					<Input
						id="audit-action-filter"
						value={filterInput}
						placeholder={AUDIT.filterPlaceholder}
						className="w-72"
						onChange={(event) => setFilterInput(event.target.value)}
					/>
				</div>
				<Button type="submit" size="sm">
					{AUDIT.filterApply}
				</Button>
				{appliedAction ? (
					<Button
						type="button"
						size="sm"
						variant="outline"
						onClick={() => {
							setFilterInput("");
							setAppliedAction("");
						}}
					>
						{AUDIT.filterClear}
					</Button>
				) : null}
			</form>

			{events.isPending ? (
				<p className="text-sm text-muted-foreground">Loading audit events…</p>
			) : null}

			{events.isError ? <p className="text-sm text-destructive">{events.error.message}</p> : null}

			{events.data && items.length === 0 ? (
				<p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
					{appliedAction ? AUDIT.emptyFilter : AUDIT.empty}
				</p>
			) : null}

			<div className="space-y-3">
				{items.map((event) => (
					<Card key={event.id}>
						<CardHeader className="space-y-2">
							<div className="flex flex-wrap items-start justify-between gap-3">
								<CardTitle className="text-base">{event.action}</CardTitle>
								<Badge variant="outline">{event.actorRole}</Badge>
							</div>
							<CardDescription>
								{AUDIT.actor}:{" "}
								{event.actor
									? `${event.actor.displayName}${event.actor.username ? ` (@${event.actor.username})` : ""}`
									: "system"}{" "}
								· {formatDateTime(event.createdAt)}
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-2 text-sm">
							<p className="text-muted-foreground">
								{AUDIT.entity}: {event.entityType}
								{event.entityId ? ` · ${event.entityId}` : ""}
							</p>
							{event.metadata ? (
								<pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
									{JSON.stringify(event.metadata, null, 2)}
								</pre>
							) : null}
						</CardContent>
					</Card>
				))}
			</div>

			{events.hasNextPage ? (
				<div className="flex justify-center">
					<Button
						variant="outline"
						disabled={events.isFetchingNextPage}
						onClick={() => void events.fetchNextPage()}
					>
						{events.isFetchingNextPage ? AUDIT.loadingMore : AUDIT.loadMore}
					</Button>
				</div>
			) : null}
		</div>
	);
}
