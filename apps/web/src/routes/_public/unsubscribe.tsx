import { Button } from "@app/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@app/components/ui/card";
import { NOTIFICATION } from "@app/messages";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useUnsubscribeEmails } from "@/libs/api/queries.ts";

export const Route = createFileRoute("/_public/unsubscribe")({
	validateSearch: (search: Record<string, unknown>) => ({
		token: typeof search.token === "string" ? search.token : "",
	}),
	component: UnsubscribePage,
});

function UnsubscribePage() {
	const { token } = Route.useSearch();
	const unsubscribe = useUnsubscribeEmails();
	const trimmedToken = token.trim();

	return (
		<div className="mx-auto max-w-xl">
			<Card>
				<CardHeader>
					<CardTitle>{NOTIFICATION.unsubscribeTitle}</CardTitle>
					<CardDescription>{NOTIFICATION.unsubscribeDescription}</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					{!trimmedToken ? (
						<p className="text-sm text-destructive">{NOTIFICATION.unsubscribeInvalid}</p>
					) : null}

					{trimmedToken && unsubscribe.isSuccess ? (
						<p className="text-sm" role="status">
							{NOTIFICATION.unsubscribeSuccess}
						</p>
					) : null}

					{trimmedToken && !unsubscribe.isSuccess ? (
						<>
							{unsubscribe.isError ? (
								<p className="text-sm text-destructive" role="alert">
									{unsubscribe.error.message || NOTIFICATION.unsubscribeInvalid}
								</p>
							) : null}
							<Button
								disabled={unsubscribe.isPending}
								onClick={() => unsubscribe.mutate({ token: trimmedToken })}
							>
								{unsubscribe.isPending
									? NOTIFICATION.unsubscribing
									: NOTIFICATION.unsubscribeButton}
							</Button>
						</>
					) : null}

					<div>
						<Button variant="outline" asChild>
							<Link to="/">{NOTIFICATION.unsubscribeBack}</Link>
						</Button>
					</div>
				</CardContent>
			</Card>
		</div>
	);
}
