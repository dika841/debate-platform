import { Button } from "@app/components/ui/button";
import { FieldError, hasFieldError } from "@app/components/ui/field-error";
import { Label } from "@app/components/ui/label";
import { Textarea } from "@app/components/ui/textarea";
import { EXECUTION } from "@app/messages";
import { useForm } from "@tanstack/react-form";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { useCreateSubmission } from "@/libs/api/queries.ts";
import { useSession } from "@/libs/auth/use-session.ts";
import {
	SUBMISSION_MAX,
	SUBMISSION_MIN,
	submissionSchema,
	type SubmissionInput,
} from "@/libs/execution/schema.ts";
import {
	argumentDraftKey,
	clearArgumentDraft,
	readArgumentDraft,
	writeArgumentDraft,
} from "@/libs/forms/argument-draft.ts";

const DEFAULT_VALUES: SubmissionInput = { content: "" };

export const SubmissionForm = ({
	roomId,
	roundId,
}: {
	readonly roomId: string;
	readonly roundId: string;
}) => {
	const submit = useCreateSubmission();
	const session = useSession();
	const draftKey = argumentDraftKey(roomId, roundId, session?.userId ?? "anonymous");
	const [initialDraft] = useState(() => readArgumentDraft(draftKey));
	const [restored, setRestored] = useState(initialDraft.length > 0);
	const [serverError, setServerError] = useState<string | null>(null);

	const form = useForm({
		defaultValues: initialDraft ? { content: initialDraft } : DEFAULT_VALUES,
		validators: {
			onChange: submissionSchema,
			onSubmit: submissionSchema,
		},
		onSubmit: async ({ value }) => {
			setServerError(null);

			try {
				await submit.mutateAsync({ roundId, content: value.content });
				form.reset();
				clearArgumentDraft(draftKey);
				setRestored(false);
			} catch (error) {
				setServerError(error instanceof Error ? error.message : "Unable to submit argument");
			}
		},
	});

	return (
		<form
			className="space-y-2"
			onSubmit={(event) => {
				event.preventDefault();
				void form.handleSubmit();
			}}
		>
			<form.Field name="content">
				{(field) => (
					<div className="space-y-2">
						<Label htmlFor="submission-content">{EXECUTION.yourArgument}</Label>
						<Textarea
							id="submission-content"
							name={field.name}
							placeholder={EXECUTION.argumentPlaceholder}
							rows={6}
							maxLength={SUBMISSION_MAX}
							aria-invalid={hasFieldError(field.state.meta.errorMap)}
							value={field.state.value}
							onBlur={field.handleBlur}
							onChange={(event) => {
								const next = event.target.value;
								field.handleChange(next);
								writeArgumentDraft(draftKey, next);
								if (next.length === 0) {
									setRestored(false);
								}
							}}
						/>
						{restored && field.state.value.length > 0 ? (
							<div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
								<span>{EXECUTION.draftRestored}</span>
								<Button
									type="button"
									size="sm"
									variant="ghost"
									onClick={() => {
										field.handleChange("");
										clearArgumentDraft(draftKey);
										setRestored(false);
									}}
								>
									{EXECUTION.discardDraft}
								</Button>
							</div>
						) : null}
						<FieldError errorMap={field.state.meta.errorMap} />

						<div className="flex flex-wrap items-center justify-between gap-2">
							<p className="text-xs text-muted-foreground">
								{EXECUTION.argumentHint(
									field.state.value.trim().length,
									SUBMISSION_MIN,
									SUBMISSION_MAX,
								)}
							</p>
							<form.Subscribe selector={(state) => state.isSubmitting}>
								{(isSubmitting) => (
									<Button type="submit" size="sm" disabled={isSubmitting}>
										{isSubmitting ? <Loader2 className="animate-spin" /> : null}
										{isSubmitting ? EXECUTION.submitting : EXECUTION.submit}
									</Button>
								)}
							</form.Subscribe>
						</div>
					</div>
				)}
			</form.Field>

			<FieldError errors={serverError ? [{ message: serverError }] : []} />
		</form>
	);
};
