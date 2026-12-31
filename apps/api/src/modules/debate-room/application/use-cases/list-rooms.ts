import type { ListRoomsInput, ListRoomsResult } from "@app/api-contract";
import {
	APPLICATION_ERROR_CODE,
	ApplicationError,
	pageRequest,
	PUBLIC_ROOM_STATUSES,
} from "@app/shared";
import { toRoomListItemDto } from "../mappers/room-mapper.ts";
import type { RoomRepository } from "../ports/room-repository.ts";

export type ListRoomsDeps = {
	readonly repository: RoomRepository;
};

export const listRooms = async (
	deps: ListRoomsDeps,
	actorId: string | null,
	input: ListRoomsInput,
): Promise<ListRoomsResult> => {
	const scope = input.scope ?? "public";

	if (scope !== "public" && !actorId) {
		throw new ApplicationError(
			APPLICATION_ERROR_CODE.AUTHENTICATION_REQUIRED,
			"Authentication required",
		);
	}

	// Public discovery must never expose drafts or cancelled rooms, even when a
	// caller explicitly asks for a non-public status filter.
	if (
		scope === "public" &&
		input.status !== undefined &&
		!PUBLIC_ROOM_STATUSES.includes(input.status)
	) {
		return { items: [], nextCursor: null };
	}

	const page = pageRequest({ cursor: input.cursor, limit: input.limit });

	const result = await deps.repository.list({
		hostId: scope === "mine" ? (actorId ?? undefined) : undefined,
		memberId: scope === "joined" ? (actorId ?? undefined) : undefined,
		status: input.status,
		statuses: scope === "public" && !input.status ? PUBLIC_ROOM_STATUSES : undefined,
		openOnly: input.availability === "open",
		sort: input.sort ?? "newest",
		search: input.search,
		cursor: page.cursor,
		limit: page.limit,
	});

	return {
		items: result.items.map((item) => toRoomListItemDto(item, actorId)),
		nextCursor: result.nextCursor,
	};
};
