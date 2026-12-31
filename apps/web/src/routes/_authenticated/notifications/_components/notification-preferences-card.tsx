import { NOTIFICATION_TYPES, type NotificationTypeValue } from "@app/api-contract";
import { Button } from "@app/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@app/components/ui/card";
import { Checkbox } from "@app/components/ui/checkbox";
import { Label } from "@app/components/ui/label";
import { Switch } from "@app/components/ui/switch";
import { NOTIFICATION } from "@app/messages";
import { useEffect, useState } from "react";
import {
	useNotificationPreferences,
	useUpdateNotificationPreferences,
} from "@/libs/api/queries.ts";

type Feedback = {
	readonly message: string;
	readonly error: boolean;
};

export const NotificationPreferencesCard = () => {
	const preferences = useNotificationPreferences();
	const update = useUpdateNotificationPreferences();
	const [emailDigestEnabled, setEmailDigestEnabled] = useState(true);
	const [mutedTypes, setMutedTypes] = useState<readonly NotificationTypeValue[]>([]);
	const [feedback, setFeedback] = useState<Feedback | null>(null);

	useEffect(() => {
		if (!preferences.data) {
			return;
		}

		setEmailDigestEnabled(preferences.data.emailDigestEnabled);
		setMutedTypes(preferences.data.mutedTypes);
	}, [preferences.data]);

	const toggleIncluded = (type: NotificationTypeValue, included: boolean): void => {
		setFeedback(null);
		setMutedTypes((current) => {
			if (included) {
				return current.filter((item) => item !== type);
			}

			return current.includes(type) ? current : [...current, type];
		});
	};

	const handleSave = async (): Promise<void> => {
		setFeedback(null);

		try {
			await update.mutateAsync({
				emailDigestEnabled,
				mutedTypes: NOTIFICATION_TYPES.filter((type) => mutedTypes.includes(type)),
			});
			setFeedback({ message: NOTIFICATION.preferencesSaved, error: false });
		} catch (error) {
			setFeedback({
				message: error instanceof Error ? error.message : "Unable to save email preferences",
				error: true,
			});
		}
	};

	return (
		<Card>
			<CardHeader>
				<CardTitle>{NOTIFICATION.preferencesTitle}</CardTitle>
				<CardDescription>{NOTIFICATION.preferencesDescription}</CardDescription>
			</CardHeader>
			<CardContent className="space-y-4">
				{preferences.isPending ? (
					<p className="text-sm text-muted-foreground">Loading email preferences…</p>
				) : null}

				{preferences.isError ? (
					<div className="flex flex-wrap items-center gap-3 text-sm">
						<p className="text-destructive">{NOTIFICATION.preferencesLoadError}</p>
						<Button size="sm" variant="outline" onClick={() => void preferences.refetch()}>
							Try again
						</Button>
					</div>
				) : null}

				{preferences.data ? (
					<>
						<div className="flex items-start justify-between gap-4">
							<div className="space-y-1">
								<Label htmlFor="notification-email-digest">{NOTIFICATION.emailDigest}</Label>
								<p className="text-xs text-muted-foreground">
									{NOTIFICATION.emailDigestDescription}
								</p>
							</div>
							<Switch
								id="notification-email-digest"
								checked={emailDigestEnabled}
								onCheckedChange={(checked) => {
									setFeedback(null);
									setEmailDigestEnabled(checked);
								}}
							/>
						</div>

						<div className="space-y-2 border-t pt-4">
							<p className="text-sm text-muted-foreground">{NOTIFICATION.mutedHint}</p>
							<div className="grid gap-2 sm:grid-cols-2">
								{NOTIFICATION_TYPES.map((type) => {
									const included = !mutedTypes.includes(type);

									return (
										<div key={type} className="flex items-center gap-2">
											<Checkbox
												id={`notification-type-${type}`}
												checked={included}
												disabled={!emailDigestEnabled}
												onCheckedChange={(checked) => toggleIncluded(type, checked === true)}
											/>
											<Label
												htmlFor={`notification-type-${type}`}
												className="font-normal data-[disabled=true]:opacity-50"
												data-disabled={!emailDigestEnabled}
											>
												{NOTIFICATION.preferencesType[type]}
											</Label>
										</div>
									);
								})}
							</div>
						</div>

						<div className="flex flex-wrap items-center gap-3 border-t pt-4">
							<Button size="sm" disabled={update.isPending} onClick={() => void handleSave()}>
								{update.isPending ? NOTIFICATION.preferencesSaving : NOTIFICATION.preferencesSave}
							</Button>
							{feedback ? (
								<p
									className={
										feedback.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"
									}
								>
									{feedback.message}
								</p>
							) : null}
						</div>
					</>
				) : null}
			</CardContent>
		</Card>
	);
};
