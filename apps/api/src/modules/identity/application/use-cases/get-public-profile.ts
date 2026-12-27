import type { PublicProfile } from "@app/api-contract";
import { APPLICATION_ERROR_CODE, ApplicationError } from "@app/shared";
import { normalizeUsername, validateUsername } from "../../domain/profile.ts";
import { PUBLIC_PROFILE_LIMITS, type PublicProfileLimits } from "../../domain/public-profile.ts";
import { toPublicProfileDto } from "../mappers/public-profile-mapper.ts";
import type { PublicProfileRepository } from "../ports/public-profile-repository.ts";

export type GetPublicProfileDeps = {
	readonly repository: PublicProfileRepository;
	readonly limits?: PublicProfileLimits;
};

export const getPublicProfile = async (
	deps: GetPublicProfileDeps,
	username: string,
): Promise<PublicProfile> => {
	const validated = validateUsername(normalizeUsername(username));

	if (!validated.ok) {
		throw validated.error;
	}

	const snapshot = await deps.repository.findByUsername(
		validated.value,
		deps.limits ?? PUBLIC_PROFILE_LIMITS,
	);

	if (!snapshot) {
		throw new ApplicationError(APPLICATION_ERROR_CODE.RESOURCE_NOT_FOUND, "Profile not found");
	}

	return toPublicProfileDto(snapshot);
};
