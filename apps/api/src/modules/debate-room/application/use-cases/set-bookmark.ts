import type { SetBookmarkInput, SetBookmarkResult } from "@app/api-contract";
import { APPLICATION_ERROR_CODE, ApplicationError, isPublicRoomStatus } from "@app/shared";
import type { BookmarkRepository } from "../ports/bookmark-repository.ts";
import type { RoomRepository } from "../ports/room-repository.ts";
import { loadRoom } from "../room-access.ts";

export type SetBookmarkDeps = {
	readonly rooms: RoomRepository;
	readonly bookmarks: BookmarkRepository;
	readonly now?: () => Date;
};

export const setRoomBookmark = async (
	deps: SetBookmarkDeps,
	userId: string,
	input: SetBookmarkInput,
): Promise<SetBookmarkResult> => {
	if (!userId) {
		throw new ApplicationError(
			APPLICATION_ERROR_CODE.AUTHENTICATION_REQUIRED,
			"Authentication required",
		);
	}

	const found = await loadRoom(deps.rooms, input.roomId);

	if (!isPublicRoomStatus(found.room.status)) {
		throw new ApplicationError(APPLICATION_ERROR_CODE.RESOURCE_NOT_FOUND, "Room not found");
	}

	const now = deps.now ?? (() => new Date());
	const bookmarked = await deps.bookmarks.set(
		{ roomId: input.roomId, userId, createdAt: now() },
		input.bookmarked,
	);

	return { bookmarked };
};
