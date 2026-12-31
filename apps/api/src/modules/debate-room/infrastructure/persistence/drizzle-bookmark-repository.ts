import type { Database } from "@app/database";
import { roomBookmarks } from "@app/database/schema";
import { and, eq, inArray } from "drizzle-orm";
import type { BookmarkRepository } from "../../application/ports/bookmark-repository.ts";

export const createDrizzleBookmarkRepository = (db: Database): BookmarkRepository => ({
	async set(input, bookmarked) {
		if (!bookmarked) {
			await db
				.delete(roomBookmarks)
				.where(and(eq(roomBookmarks.roomId, input.roomId), eq(roomBookmarks.userId, input.userId)));
			return false;
		}

		await db
			.insert(roomBookmarks)
			.values({
				id: crypto.randomUUID(),
				roomId: input.roomId,
				userId: input.userId,
				createdAt: input.createdAt,
			})
			.onConflictDoNothing();
		return true;
	},

	async isBookmarked(roomId, userId) {
		const [row] = await db
			.select({ id: roomBookmarks.id })
			.from(roomBookmarks)
			.where(and(eq(roomBookmarks.roomId, roomId), eq(roomBookmarks.userId, userId)))
			.limit(1);

		return row !== undefined;
	},

	async listBookmarkedRoomIds(userId, roomIds) {
		if (roomIds.length === 0) {
			return [];
		}

		const rows = await db
			.select({ roomId: roomBookmarks.roomId })
			.from(roomBookmarks)
			.where(and(eq(roomBookmarks.userId, userId), inArray(roomBookmarks.roomId, [...roomIds])));

		return rows.map((row) => row.roomId);
	},
});
