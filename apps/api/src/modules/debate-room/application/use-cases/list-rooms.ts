import type { ListRoomsInput, ListRoomsResult } from "@app/api-contract";
import {
	APPLICATION_ERROR_CODE,
	ApplicationError,
	pageRequest,
	PUBLIC_ROOM_STATUSES,
} from "@app/shared";
import { toRoomListItemDto } from "../mappers/room-mapper.ts";
import type { BookmarkRepository } from "../ports/bookmark-repository.ts";
import type { RoomRepository } from "../ports/room-repository.ts";

export type ListRoomsDeps = {
	readonly repository: RoomRepository;
	readonly bookmarks?: BookmarkRepository;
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

	const publicScoped = scope === "public" || scope === "saved";

	// Public discovery and saved lists must never expose drafts or cancelled
	// rooms, even when a caller explicitly asks for a non-public status filter.
	if (publicScoped && input.status !== undefined && !PUBLIC_ROOM_STATUSES.includes(input.status)) {
		return { items: [], nextCursor: null };
	}

	const page = pageRequest({ cursor: input.cursor, limit: input.limit });

	const result = await deps.repository.list({
		hostId: scope === "mine" ? (actorId ?? undefined) : undefined,
		memberId: scope === "joined" ? (actorId ?? undefined) : undefined,
		savedByUserId: scope === "saved" ? (actorId ?? undefined) : undefined,
		status: input.status,
		statuses: publicScoped && !input.status ? PUBLIC_ROOM_STATUSES : undefined,
		openOnly: input.availability === "open",
		sort: input.sort ?? "newest",
		search: input.search,
		cursor: page.cursor,
		limit: page.limit,
	});

	const savedIds =
		actorId !== null && deps.bookmarks && result.items.length > 0
			? new Set(
					await deps.bookmarks.listBookmarkedRoomIds(
						actorId,
						result.items.map((item) => item.room.id),
					),
				)
			: new Set<string>();

	return {
		items: result.items.map((item) => toRoomListItemDto(item, actorId, savedIds.has(item.room.id))),
		nextCursor: result.nextCursor,
	};
};
