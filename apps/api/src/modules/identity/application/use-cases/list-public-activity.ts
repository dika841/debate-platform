import type {
	PublicActivityInput,
	PublicArgumentsResult,
	PublicHostedRoomsResult,
	PublicJoinedRoomsResult,
} from "@app/api-contract";
import { APPLICATION_ERROR_CODE, ApplicationError, pageRequest } from "@app/shared";
import { normalizeUsername, validateUsername } from "../../domain/profile.ts";
import {
	toPublicProfileArgumentDto,
	toPublicProfileJoinedRoomDto,
	toPublicProfileRoomDto,
} from "../mappers/public-profile-mapper.ts";
import type { PublicProfileRepository } from "../ports/public-profile-repository.ts";

export type ListPublicActivityDeps = {
	readonly repository: PublicProfileRepository;
};

const resolvePublicUserId = async (
	deps: ListPublicActivityDeps,
	username: string,
): Promise<string> => {
	const validated = validateUsername(normalizeUsername(username));

	if (!validated.ok) {
		throw validated.error;
	}

	const userId = await deps.repository.findPublicUserId(validated.value);

	if (!userId) {
		throw new ApplicationError(APPLICATION_ERROR_CODE.RESOURCE_NOT_FOUND, "Profile not found");
	}

	return userId;
};

export const listPublicHostedRooms = async (
	deps: ListPublicActivityDeps,
	input: PublicActivityInput,
): Promise<PublicHostedRoomsResult> => {
	const userId = await resolvePublicUserId(deps, input.username);
	const page = pageRequest({ cursor: input.cursor, limit: input.limit });
	const result = await deps.repository.listPublicHostedRooms(userId, page.cursor, page.limit);

	return {
		items: result.items.map(toPublicProfileRoomDto),
		nextCursor: result.nextCursor,
	};
};

export const listPublicJoinedRooms = async (
	deps: ListPublicActivityDeps,
	input: PublicActivityInput,
): Promise<PublicJoinedRoomsResult> => {
	const userId = await resolvePublicUserId(deps, input.username);
	const page = pageRequest({ cursor: input.cursor, limit: input.limit });
	const result = await deps.repository.listPublicJoinedRooms(userId, page.cursor, page.limit);

	return {
		items: result.items.map(toPublicProfileJoinedRoomDto),
		nextCursor: result.nextCursor,
	};
};

export const listPublicArguments = async (
	deps: ListPublicActivityDeps,
	input: PublicActivityInput,
): Promise<PublicArgumentsResult> => {
	const userId = await resolvePublicUserId(deps, input.username);
	const page = pageRequest({ cursor: input.cursor, limit: input.limit });
	const result = await deps.repository.listPublicArguments(userId, page.cursor, page.limit);

	return {
		items: result.items.map(toPublicProfileArgumentDto),
		nextCursor: result.nextCursor,
	};
};
