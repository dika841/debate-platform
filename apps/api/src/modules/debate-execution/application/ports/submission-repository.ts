import type { TeamSide } from "@app/shared";

export type SubmissionAuthor = {
	readonly id: string;
	readonly displayName: string;
	readonly username: string | null;
};

export type SubmissionRecord = {
	readonly id: string;
	readonly roundId: string;
	readonly roomId: string;
	readonly authorId: string;
	readonly team: TeamSide;
	readonly content: string;
	readonly submittedAt: Date;
	readonly hiddenAt: Date | null;
	readonly hiddenReason: string | null;
};

export type ListSubmissionsOptions = {
	readonly authorId?: string | null;
	readonly includeHidden?: boolean;
};

export type SubmissionWithAuthor = {
	readonly submission: SubmissionRecord;
	readonly author: SubmissionAuthor;
};

export type NewSubmission = {
	readonly id: string;
	readonly roundId: string;
	readonly roomId: string;
	readonly authorId: string;
	readonly team: TeamSide;
	readonly content: string;
	readonly submittedAt: Date;
};

export interface SubmissionRepository {
	create(input: NewSubmission): Promise<SubmissionWithAuthor>;
	findById(id: string): Promise<SubmissionWithAuthor | null>;
	findByRoundAndAuthor(roundId: string, authorId: string): Promise<SubmissionWithAuthor | null>;
	listByRound(
		roundId: string,
		options?: ListSubmissionsOptions,
	): Promise<readonly SubmissionWithAuthor[]>;
	countByRound(roundId: string): Promise<number>;
}
