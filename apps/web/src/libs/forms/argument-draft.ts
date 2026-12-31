const PREFIX = "debate-platform:argument-draft";

export const argumentDraftKey = (roomId: string, roundId: string, userId: string): string =>
	`${PREFIX}:${roomId}:${roundId}:${userId}`;

export const readArgumentDraft = (key: string): string => {
	if (typeof window === "undefined") {
		return "";
	}

	try {
		return window.localStorage.getItem(key) ?? "";
	} catch {
		return "";
	}
};

export const writeArgumentDraft = (key: string, content: string): void => {
	if (typeof window === "undefined") {
		return;
	}

	try {
		if (content.length === 0) {
			window.localStorage.removeItem(key);
			return;
		}

		window.localStorage.setItem(key, content);
	} catch {
		// Storage can be unavailable (private mode/quota); composing still works.
	}
};

export const clearArgumentDraft = (key: string): void => {
	if (typeof window === "undefined") {
		return;
	}

	try {
		window.localStorage.removeItem(key);
	} catch {
		// Ignore unavailable storage.
	}
};
