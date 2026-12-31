export interface BookmarkRepository {
	set(
		input: { readonly roomId: string; readonly userId: string; readonly createdAt: Date },
		bookmarked: boolean,
	): Promise<boolean>;
	isBookmarked(roomId: string, userId: string): Promise<boolean>;
	listBookmarkedRoomIds(userId: string, roomIds: readonly string[]): Promise<readonly string[]>;
}
