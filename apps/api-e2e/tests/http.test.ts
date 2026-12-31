import type {
	AssignmentSummary,
	GetSessionOutput,
	ListMembersResult,
	ListNotificationsResult,
	ListReportsResult,
	ListRoomsResult,
	ListRoundsResult,
	Notification,
	NotificationPreferences,
	PublicArgumentsResult,
	PublicHostedRoomsResult,
	PublicJoinedRoomsResult,
	PublicProfile,
	Report,
	Room,
	RoomDetail,
	RoomResult,
	RoomResults,
	RoundResult,
	Submission,
	UserProfile,
	VoteSummary,
} from "@app/api-contract";
import { afterAll, describe, expect, inject, it } from "vitest";
import { closeDatabase, execute } from "./support/db.ts";
import {
	Agent,
	emailFor,
	type RpcErrorBody,
	roomInput,
	submissionContent,
	usernameFor,
} from "./support/http.ts";

const databaseUrl = process.env.DATABASE_URL;
const apiBaseUrl = inject("apiBaseUrl");
const runId = inject("runId");

const agent = (): Agent => new Agent(apiBaseUrl);

const errorOf = (body: unknown): RpcErrorBody => body as RpcErrorBody;

const first = <T>(items: readonly T[], label: string): T => {
	const item = items[0];

	if (!item) {
		throw new Error(`Expected at least one ${label}`);
	}

	return item;
};

describe.skipIf(!databaseUrl)("HTTP API integration", () => {
	afterAll(async () => {
		await closeDatabase();
	});

	it("serves health, guards RPC and manages profiles and sessions", async () => {
		const anonymous = agent();
		const health = await anonymous.json<{ readonly status: string; readonly database: string }>(
			"/health",
		);

		expect(health.status).toBe(200);
		expect(health.body).toMatchObject({ status: "ok", database: "up" });
		expect(health.headers.get("x-request-id")).toBeTruthy();

		const session = await anonymous.rpcData<GetSessionOutput>("auth/getSession");
		expect(session.session).toBeNull();

		const unauthorized = await anonymous.rpc("users/getProfile");
		expect(unauthorized.status).toBe(401);
		expect(errorOf(unauthorized.body.json)).toMatchObject({
			code: "UNAUTHORIZED",
			status: 401,
		});

		const blockedOrigin = await anonymous.json<{ readonly error: string }>("/rpc/auth/getSession", {
			method: "POST",
			headers: { origin: "https://evil.example" },
			body: JSON.stringify({ json: {} }),
		});
		expect(blockedOrigin.status).toBe(403);
		expect(blockedOrigin.body).toMatchObject({ error: "INVALID_ORIGIN" });

		const alice = agent();
		const aliceEmail = emailFor(runId, "alice");
		const aliceUser = await alice.signUp("Alice Integration", aliceEmail);

		const profile = await alice.rpcData<UserProfile>("users/getProfile");
		expect(profile).toMatchObject({
			id: aliceUser.id,
			email: aliceEmail,
			role: "USER",
			twoFactorEnabled: false,
		});
		expect(profile.profile.displayName).toBe("Alice Integration");
		expect(profile.profile.username).toBeTruthy();

		const username = usernameFor(runId, "alice");
		const updated = await alice.rpcData<UserProfile>("users/updateProfile", {
			displayName: "Alice Updated",
			username,
			bio: "Integration profile",
		});
		expect(updated.name).toBe("Alice Updated");
		expect(updated.profile).toMatchObject({
			displayName: "Alice Updated",
			username,
			bio: "Integration profile",
		});

		const refreshedSession = await alice.rpcData<GetSessionOutput>("auth/getSession");
		expect(refreshedSession.session?.user.name).toBe("Alice Updated");

		const bob = agent();
		await bob.signUp("Bob Integration", emailFor(runId, "bob"));
		const conflict = await bob.rpc("users/updateProfile", { username });
		expect(conflict.status).toBe(409);
		expect(errorOf(conflict.body.json)).toMatchObject({ code: "CONFLICT", status: 409 });

		await alice.signOut();
		const signedOut = await alice.rpcData<GetSessionOutput>("auth/getSession");
		expect(signedOut.session).toBeNull();

		await alice.signIn(aliceEmail);
		const signedIn = await alice.rpcData<GetSessionOutput>("auth/getSession");
		expect(signedIn.session?.user.email).toBe(aliceEmail);

		const invalidLogin = await agent().json("/api/auth/sign-in/email", {
			method: "POST",
			body: JSON.stringify({ email: aliceEmail, password: "WrongPassword123!" }),
		});
		expect(invalidLogin.status).toBe(401);
	});

	it("creates, edits, publishes, searches and cancels a room", async () => {
		const anonymous = agent();
		const unauthorizedCreate = await anonymous.rpc("rooms/create", roomInput("Unauthorized"));
		expect(unauthorizedCreate.status).toBe(401);

		const host = agent();
		await host.signUp("Room Host", emailFor(runId, "crud-host"));

		const created = await host.rpcData<Room>("rooms/create", roomInput("CRUD"));
		expect(created).toMatchObject({
			status: "DRAFT",
			isHost: true,
			teamSize: 1,
			roundCount: 1,
		});
		expect(created.publishedAt).toBeNull();

		const mine = await host.rpcData<ListRoomsResult>("rooms/list", { scope: "mine" });
		expect(mine.items.map((room) => room.id)).toContain(created.id);

		const hiddenDraft = await anonymous.rpc("rooms/get", { id: created.id });
		expect(hiddenDraft.status).toBe(404);

		const publicDraftSearch = await anonymous.rpcData<ListRoomsResult>("rooms/list", {
			scope: "public",
			search: created.title,
		});
		expect(publicDraftSearch.items).toHaveLength(0);

		const publicDraftStatus = await anonymous.rpcData<ListRoomsResult>("rooms/list", {
			scope: "public",
			status: "DRAFT",
			search: created.title,
		});
		expect(publicDraftStatus.items).toHaveLength(0);

		const updatedTitle = `${created.title} updated`;
		const updated = await host.rpcData<Room>("rooms/update", {
			id: created.id,
			title: updatedTitle,
			motion: "This house would update a debate room over HTTP",
		});
		expect(updated.title).toBe(updatedTitle);

		const published = await host.rpcData<Room>("rooms/publish", { id: created.id });
		expect(published.status).toBe("PUBLISHED");
		expect(published.publishedAt).not.toBeNull();

		const search = await anonymous.rpcData<ListRoomsResult>("rooms/list", {
			scope: "public",
			search: updatedTitle,
		});
		expect(search.items.map((room) => room.id)).toContain(created.id);
		expect(search.items[0]).toMatchObject({ participantCount: 0, spectatorCount: 0 });

		const openSearch = await anonymous.rpcData<ListRoomsResult>("rooms/list", {
			scope: "public",
			availability: "open",
			sort: "oldest",
			search: updatedTitle,
		});
		expect(openSearch.items.map((room) => room.id)).toContain(created.id);

		const completedSearch = await anonymous.rpcData<ListRoomsResult>("rooms/list", {
			scope: "public",
			status: "COMPLETED",
			search: updatedTitle,
		});
		expect(completedSearch.items).toHaveLength(0);

		const detail = await anonymous.rpcData<RoomDetail>("rooms/get", { id: created.id });
		expect(detail).toMatchObject({
			status: "PUBLISHED",
			viewerRole: null,
			participantCount: 0,
			spectatorCount: 0,
		});

		const editAfterPublish = await host.rpc("rooms/update", {
			id: created.id,
			title: "Cannot edit after publish",
		});
		expect(editAfterPublish.status).toBe(409);

		const cancelled = await host.rpcData<Room>("rooms/cancel", { id: created.id });
		expect(cancelled.status).toBe("CANCELLED");
		expect(cancelled.cancelledAt).not.toBeNull();

		const afterCancel = await anonymous.rpcData<ListRoomsResult>("rooms/list", {
			scope: "public",
			search: updatedTitle,
		});
		expect(afterCancel.items).toHaveLength(0);
	});

	it("bookmarks public rooms, exposes saved state and lists saved debates", async () => {
		const host = agent();
		const reader = agent();
		await host.signUp("Bookmark Host", emailFor(runId, "bookmark-host"));
		await reader.signUp("Bookmark Reader", emailFor(runId, "bookmark-reader"));

		const draft = await host.rpcData<Room>("rooms/create", roomInput("Bookmark draft"));
		const anonymousBookmark = await agent().rpc("rooms/setBookmark", {
			roomId: draft.id,
			bookmarked: true,
		});
		expect(anonymousBookmark.status).toBe(401);
		const draftBookmark = await reader.rpc("rooms/setBookmark", {
			roomId: draft.id,
			bookmarked: true,
		});
		expect(draftBookmark.status).toBe(404);

		const room = await host.rpcData<Room>("rooms/create", roomInput("Bookmark public"));
		await host.rpcData("rooms/publish", { id: room.id });

		const saved = await reader.rpcData<{ readonly bookmarked: boolean }>("rooms/setBookmark", {
			roomId: room.id,
			bookmarked: true,
		});
		expect(saved).toEqual({ bookmarked: true });
		const repeated = await reader.rpcData<{ readonly bookmarked: boolean }>("rooms/setBookmark", {
			roomId: room.id,
			bookmarked: true,
		});
		expect(repeated).toEqual({ bookmarked: true });

		const readerDetail = await reader.rpcData<RoomDetail>("rooms/get", { id: room.id });
		expect(readerDetail.isSaved).toBe(true);
		const anonymousDetail = await agent().rpcData<RoomDetail>("rooms/get", { id: room.id });
		expect(anonymousDetail.isSaved).toBe(false);

		const savedList = await reader.rpcData<ListRoomsResult>("rooms/list", {
			scope: "saved",
			search: room.title,
		});
		expect(savedList.items.map((item) => item.id)).toEqual([room.id]);
		expect(savedList.items[0]?.isSaved).toBe(true);

		const publicList = await reader.rpcData<ListRoomsResult>("rooms/list", {
			scope: "public",
			search: room.title,
		});
		expect(publicList.items[0]?.isSaved).toBe(true);
		const hostPublicList = await host.rpcData<ListRoomsResult>("rooms/list", {
			scope: "public",
			search: room.title,
		});
		expect(hostPublicList.items[0]?.isSaved).toBe(false);

		const removed = await reader.rpcData<{ readonly bookmarked: boolean }>("rooms/setBookmark", {
			roomId: room.id,
			bookmarked: false,
		});
		expect(removed).toEqual({ bookmarked: false });
		const afterRemove = await reader.rpcData<ListRoomsResult>("rooms/list", {
			scope: "saved",
			search: room.title,
		});
		expect(afterRemove.items).toHaveLength(0);

		const unsavedList = await reader.rpcData<ListRoomsResult>("rooms/list", {
			scope: "public",
			search: room.title,
		});
		expect(unsavedList.items[0]?.isSaved).toBe(false);
	});

	it("runs the full membership, assignment, execution, voting and results flow", async () => {
		const host = agent();
		const pro = agent();
		const contra = agent();
		const spectator = agent();
		const late = agent();

		await host.signUp("Lifecycle Host", emailFor(runId, "host"));
		const proUser = await pro.signUp("Pro Speaker", emailFor(runId, "pro"));
		const contraUser = await contra.signUp("Contra Speaker", emailFor(runId, "contra"));
		const spectatorUser = await spectator.signUp("Spectator", emailFor(runId, "spectator"));
		const lateUser = await late.signUp("Late Joiner", emailFor(runId, "late"));

		const created = await host.rpcData<Room>("rooms/create", roomInput("Lifecycle"));
		const roomId = created.id;

		await host.rpcData<Room>("rooms/publish", { id: roomId });

		const hostJoin = await host.rpc("memberships/join", { roomId, role: "PARTICIPANT" });
		expect(hostJoin.status).toBe(409);

		await pro.rpcData("memberships/join", { roomId, role: "PARTICIPANT" });
		await contra.rpcData("memberships/join", { roomId, role: "PARTICIPANT" });
		await spectator.rpcData("memberships/join", { roomId, role: "SPECTATOR" });

		const rooms = await host.rpcData<RoomDetail>("rooms/get", { id: roomId });
		expect(rooms).toMatchObject({
			status: "PUBLISHED",
			viewerRole: "HOST",
			participantCount: 2,
			spectatorCount: 1,
			teamCounts: { pro: 0, contra: 0 },
		});

		const roster = await agent().rpcData<ListMembersResult>("memberships/list", { roomId });
		expect(roster.items).toHaveLength(3);
		expect(new Set(roster.items.map((member) => member.userId))).toEqual(
			new Set([proUser.id, contraUser.id, spectatorUser.id]),
		);

		const spectatorMembership = roster.items.find((member) => member.userId === spectatorUser.id);

		if (!spectatorMembership) {
			throw new Error("Spectator membership was not found");
		}

		const forbiddenRemove = await pro.rpc("memberships/remove", {
			roomId,
			membershipId: spectatorMembership.id,
		});
		expect(forbiddenRemove.status).toBe(403);

		const removedMember = await host.rpcData<{ readonly removed: boolean }>("memberships/remove", {
			roomId,
			membershipId: spectatorMembership.id,
		});
		expect(removedMember.removed).toBe(true);

		const rosterAfterRemove = await agent().rpcData<ListMembersResult>("memberships/list", {
			roomId,
		});
		expect(rosterAfterRemove.items).toHaveLength(2);
		expect(rosterAfterRemove.items.some((member) => member.userId === spectatorUser.id)).toBe(
			false,
		);

		const spectatorNotifications = await spectator.rpcData<ListNotificationsResult>(
			"notifications/list",
			{ limit: 50 },
		);
		expect(spectatorNotifications.items.some((item) => item.type === "MEMBER_REMOVED")).toBe(true);

		const missingRemove = await host.rpc("memberships/remove", {
			roomId,
			membershipId: crypto.randomUUID(),
		});
		expect(missingRemove.status).toBe(404);

		await spectator.rpcData("memberships/join", { roomId, role: "SPECTATOR" });

		const assigned = await host.rpcData<AssignmentSummary>("assignments/autoAssign", { roomId });
		expect(assigned).toMatchObject({ assigned: 2, proCount: 1, contraCount: 1 });

		const proMembership = roster.items.find((member) => member.userId === proUser.id);

		if (!proMembership) {
			throw new Error("PRO membership was not found");
		}

		const cleared = await host.rpcData<{ readonly team: string | null }>("assignments/setTeam", {
			roomId,
			membershipId: proMembership.id,
			team: null,
		});
		expect(cleared.team).toBeNull();

		const reassigned = await host.rpcData<{ readonly team: string | null }>("assignments/setTeam", {
			roomId,
			membershipId: proMembership.id,
			team: "PRO",
		});
		expect(reassigned.team).toBe("PRO");

		const finalized = await host.rpcData<AssignmentSummary>("assignments/finalize", { roomId });
		expect(finalized.finalizedAt).not.toBeNull();
		expect(finalized).toMatchObject({ proCount: 1, contraCount: 1 });

		const lockedRemove = await host.rpc("memberships/remove", {
			roomId,
			membershipId: proMembership.id,
		});
		expect(lockedRemove.status).toBe(409);

		const openAfterFinalize = await agent().rpcData<ListRoomsResult>("rooms/list", {
			scope: "public",
			availability: "open",
			search: created.title,
			limit: 50,
		});
		expect(openAfterFinalize.items.some((room) => room.id === roomId)).toBe(false);

		const lateJoin = await late.rpc("memberships/join", { roomId, role: "PARTICIPANT" });
		expect(lateJoin.status).toBe(409);
		expect(errorOf(lateJoin.body.json)).toMatchObject({ code: "CONFLICT", status: 409 });
		expect(lateUser.id).toBeTruthy();

		const rounds = await host.rpcData<ListRoundsResult>("rounds/start", { roomId });
		const round = first(rounds.items, "round");
		expect(round.status).toBe("OPEN");

		const inProgress = await host.rpcData<RoomDetail>("rooms/get", { id: roomId });
		expect(inProgress.status).toBe("IN_PROGRESS");

		await pro.rpcData("submissions/create", {
			roundId: round.id,
			content: submissionContent("PRO"),
		});
		await contra.rpcData("submissions/create", {
			roundId: round.id,
			content: submissionContent("CONTRA"),
		});

		const duplicateSubmission = await pro.rpc("submissions/create", {
			roundId: round.id,
			content: submissionContent("PRO duplicate"),
		});
		expect(duplicateSubmission.status).toBe(409);

		const hiddenSubmissions = await spectator.rpcData<{ readonly items: readonly unknown[] }>(
			"submissions/list",
			{ roundId: round.id },
		);
		expect(hiddenSubmissions.items).toHaveLength(0);

		const hostSubmissions = await host.rpcData<{ readonly items: readonly unknown[] }>(
			"submissions/list",
			{ roundId: round.id },
		);
		expect(hostSubmissions.items).toHaveLength(2);

		const votingRounds = await host.rpcData<ListRoundsResult>("rounds/advance", { roomId });
		expect(first(votingRounds.items, "voting round").status).toBe("VOTING");

		const hostVote = await host.rpcData<VoteSummary>("votes/cast", {
			roundId: round.id,
			team: "PRO",
		});
		expect(hostVote).toMatchObject({ revealed: true, proCount: 1, totalCount: 1 });

		const duplicateVote = await host.rpc("votes/cast", { roundId: round.id, team: "PRO" });
		expect(duplicateVote.status).toBe(409);

		const participantVote = await pro.rpc("votes/cast", { roundId: round.id, team: "PRO" });
		expect(participantVote.status).toBe(403);

		const spectatorVote = await spectator.rpcData<VoteSummary>("votes/cast", {
			roundId: round.id,
			team: "PRO",
		});
		expect(spectatorVote).toMatchObject({
			revealed: false,
			proCount: 0,
			totalCount: 0,
			viewerVote: "PRO",
		});

		const hostSummary = await host.rpcData<VoteSummary>("votes/summary", { roundId: round.id });
		expect(hostSummary).toMatchObject({
			revealed: true,
			proCount: 2,
			contraCount: 0,
			totalCount: 2,
		});

		const closedRounds = await host.rpcData<ListRoundsResult>("rounds/advance", { roomId });
		expect(first(closedRounds.items, "closed round").status).toBe("CLOSED");

		const revealed = await spectator.rpcData<VoteSummary>("votes/summary", { roundId: round.id });
		expect(revealed).toMatchObject({
			revealed: true,
			proCount: 2,
			contraCount: 0,
			totalCount: 2,
			viewerVote: "PRO",
		});

		const closedSubmissions = await spectator.rpcData<{ readonly items: readonly unknown[] }>(
			"submissions/list",
			{ roundId: round.id },
		);
		expect(closedSubmissions.items).toHaveLength(2);

		const roundResult = await host.rpcData<RoundResult>("results/finalizeRound", {
			roundId: round.id,
		});
		expect(roundResult).toMatchObject({
			roundNumber: 1,
			outcome: "PRO",
			proCount: 2,
			contraCount: 0,
			totalVotes: 2,
		});

		const roomResult = await host.rpcData<RoomResult>("results/finalizeRoom", { roomId });
		expect(roomResult).toMatchObject({
			roomId,
			outcome: "PRO",
			proWins: 1,
			contraWins: 0,
			draws: 0,
		});

		const duplicateFinalize = await host.rpc("results/finalizeRoom", { roomId });
		expect(duplicateFinalize.status).toBe(409);

		const results = await host.rpcData<RoomResults>("results/getRoom", { roomId });
		expect(results.roomResult?.outcome).toBe("PRO");
		expect(results.rounds).toHaveLength(1);
		expect(results.rounds[0]?.result?.outcome).toBe("PRO");

		const completed = await host.rpcData<RoomDetail>("rooms/get", { id: roomId });
		expect(completed.status).toBe("COMPLETED");

		const notifications = await host.rpcData<ListNotificationsResult>("notifications/list", {
			limit: 50,
		});
		expect(notifications.unreadCount).toBeGreaterThan(0);
		expect(notifications.items.length).toBeGreaterThan(0);

		const notification = first(notifications.items, "notification");
		const unreadNotifications = await host.rpcData<ListNotificationsResult>("notifications/list", {
			unreadOnly: true,
			limit: 50,
		});
		expect(unreadNotifications.items.length).toBeGreaterThan(0);
		expect(unreadNotifications.items.every((item) => item.readAt === null)).toBe(true);

		const sampleType = notification.type;
		const typedNotifications = await host.rpcData<ListNotificationsResult>("notifications/list", {
			type: sampleType,
			limit: 50,
		});
		expect(typedNotifications.items.length).toBeGreaterThan(0);
		expect(typedNotifications.items.every((item) => item.type === sampleType)).toBe(true);

		const combinedNotifications = await host.rpcData<ListNotificationsResult>(
			"notifications/list",
			{ type: sampleType, unreadOnly: true, limit: 50 },
		);
		expect(combinedNotifications.items).toHaveLength(typedNotifications.items.length);

		const invalidTypeFilter = await host.rpc("notifications/list", { type: "UNKNOWN" });
		expect(invalidTypeFilter.status).toBe(400);

		const read = await host.rpcData<Notification>("notifications/markRead", {
			id: notification.id,
		});
		expect(read.readAt).not.toBeNull();

		await host.rpcData<{ readonly updated: number }>("notifications/markAllRead");
		const afterRead = await host.rpcData<ListNotificationsResult>("notifications/list", {
			limit: 1,
		});
		expect(afterRead.unreadCount).toBe(0);
		const afterUnread = await host.rpcData<ListNotificationsResult>("notifications/list", {
			unreadOnly: true,
		});
		expect(afterUnread.items).toHaveLength(0);

		const defaultPreferences = await host.rpcData<NotificationPreferences>(
			"notifications/getPreferences",
		);
		expect(defaultPreferences).toEqual({
			emailDigestEnabled: true,
			mutedTypes: [],
			updatedAt: null,
		});

		const savedPreferences = await host.rpcData<NotificationPreferences>(
			"notifications/updatePreferences",
			{
				emailDigestEnabled: false,
				mutedTypes: ["ROUND_VOTING", "ROUND_OPENED"],
			},
		);
		expect(savedPreferences.emailDigestEnabled).toBe(false);
		expect(savedPreferences.mutedTypes).toEqual(["ROUND_OPENED", "ROUND_VOTING"]);
		expect(savedPreferences.updatedAt).not.toBeNull();

		const persistedPreferences = await host.rpcData<NotificationPreferences>(
			"notifications/getPreferences",
		);
		expect(persistedPreferences).toEqual(savedPreferences);

		const invalidPreferences = await host.rpc("notifications/updatePreferences", {
			emailDigestEnabled: true,
			mutedTypes: ["UNKNOWN"],
		});
		expect(invalidPreferences.status).toBe(400);

		const anonymousPreferences = await agent().rpc("notifications/getPreferences");
		expect(anonymousPreferences.status).toBe(401);
	});

	it("supports reports, role separation, MFA-gated moderation and the audit log", async () => {
		const host = agent();
		const reporter = agent();
		const moderator = agent();
		const admin = agent();

		await host.signUp("Moderation Host", emailFor(runId, "mod-host"));
		await reporter.signUp("Report Reporter", emailFor(runId, "reporter"));
		const moderatorUser = await moderator.signUp("Moderator User", emailFor(runId, "moderator"));
		const adminUser = await admin.signUp("Admin User", emailFor(runId, "admin"));

		const room = await host.rpcData<Room>("rooms/create", roomInput("Moderation"));
		await host.rpcData<Room>("rooms/publish", { id: room.id });

		const report = await reporter.rpcData<Report>("reports/create", {
			roomId: room.id,
			category: "SPAM",
			details: "This room contains repeated spam content that needs moderator review.",
		});
		expect(report).toMatchObject({
			room: { id: room.id },
			category: "SPAM",
			status: "PENDING",
		});

		const hostList = await host.rpc("reports/list", {});
		expect(hostList.status).toBe(403);

		await execute("update users set role = 'MODERATOR', two_factor_enabled = true where id = $1", [
			moderatorUser.id,
		]);

		const moderatorList = await moderator.rpcData<ListReportsResult>("reports/list", {});
		expect(moderatorList.items.map((item) => item.id)).toContain(report.id);

		const moderatorResolve = await moderator.rpc("reports/resolve", {
			reportId: report.id,
			status: "ACTIONED",
		});
		expect(moderatorResolve.status).toBe(403);

		await execute("update users set role = 'ADMIN', two_factor_enabled = true where id = $1", [
			adminUser.id,
		]);

		const adminList = await admin.rpcData<ListReportsResult>("reports/list", {
			status: "PENDING",
		});
		expect(adminList.items.map((item) => item.id)).toContain(report.id);

		const secondReport = await reporter.rpcData<Report>("reports/create", {
			roomId: room.id,
			category: "OTHER",
			details: "A second pending report used to verify cursor pagination.",
		});
		const firstPage = await admin.rpcData<ListReportsResult>("reports/list", {
			status: "PENDING",
			limit: 1,
		});
		expect(firstPage.items).toHaveLength(1);
		expect(firstPage.nextCursor).not.toBeNull();
		const secondPage = await admin.rpcData<ListReportsResult>("reports/list", {
			status: "PENDING",
			limit: 1,
			cursor: firstPage.nextCursor ?? undefined,
		});
		expect(secondPage.items).toHaveLength(1);
		expect(
			new Set([...(firstPage.items ?? []), ...secondPage.items].map((item) => item.id)),
		).toEqual(new Set([report.id, secondReport.id]));

		const resolved = await admin.rpcData<Report>("reports/resolve", {
			reportId: report.id,
			status: "ACTIONED",
			note: "Confirmed spam and removed the content.",
		});
		expect(resolved).toMatchObject({
			id: report.id,
			status: "ACTIONED",
			resolutionNote: "Confirmed spam and removed the content.",
		});
		expect(resolved.resolvedAt).not.toBeNull();

		const resolvedList = await admin.rpcData<ListReportsResult>("reports/list", {
			status: "ACTIONED",
		});
		expect(resolvedList.items.map((item) => item.id)).toContain(report.id);

		const reporterNotifications = await reporter.rpcData<ListNotificationsResult>(
			"notifications/list",
			{ limit: 50 },
		);
		expect(reporterNotifications.items.some((item) => item.type === "REPORT_RESOLVED")).toBe(true);

		const audit = await admin.rpcData<{
			readonly items: readonly { readonly action: string; readonly entityId: string | null }[];
		}>("audit/list", { limit: 100 });
		expect(
			audit.items.some(
				(event) => event.action === "report.resolve" && event.entityId === report.id,
			),
		).toBe(true);

		const filteredAudit = await admin.rpcData<{
			readonly items: readonly { readonly action: string }[];
		}>("audit/list", { action: "report.res", limit: 100 });
		expect(filteredAudit.items.length).toBeGreaterThan(0);
		expect(filteredAudit.items.every((event) => event.action.includes("report.res"))).toBe(true);
	});

	it("hides a reported submission when an admin actions the report", async () => {
		const host = agent();
		const pro = agent();
		const contra = agent();
		const moderator = agent();
		const admin = agent();

		await host.signUp("Hide Host", emailFor(runId, "hide-host"));
		await pro.signUp("Hide Pro", emailFor(runId, "hide-pro"));
		await contra.signUp("Hide Contra", emailFor(runId, "hide-contra"));
		const moderatorUser = await moderator.signUp(
			"Hide Moderator",
			emailFor(runId, "hide-moderator"),
		);
		const adminUser = await admin.signUp("Hide Admin", emailFor(runId, "hide-admin"));

		await execute("update users set role = 'MODERATOR', two_factor_enabled = true where id = $1", [
			moderatorUser.id,
		]);
		await execute("update users set role = 'ADMIN', two_factor_enabled = true where id = $1", [
			adminUser.id,
		]);

		const room = await host.rpcData<Room>("rooms/create", roomInput("Moderation hide"));
		await host.rpcData<Room>("rooms/publish", { id: room.id });
		await pro.rpcData("memberships/join", { roomId: room.id, role: "PARTICIPANT" });
		await contra.rpcData("memberships/join", { roomId: room.id, role: "PARTICIPANT" });
		await host.rpcData("assignments/autoAssign", { roomId: room.id });
		await host.rpcData("assignments/finalize", { roomId: room.id });
		const rounds = await host.rpcData<ListRoundsResult>("rounds/start", { roomId: room.id });
		const round = first(rounds.items, "round");

		const proSubmission = await pro.rpcData<Submission>("submissions/create", {
			roundId: round.id,
			content: submissionContent("Reported PRO"),
		});
		await contra.rpcData("submissions/create", {
			roundId: round.id,
			content: submissionContent("CONTRA"),
		});

		const created = await contra.rpcData<Report>("reports/create", {
			roomId: room.id,
			submissionId: proSubmission.id,
			category: "OFF_TOPIC",
			details: "This argument does not respond to the motion at all.",
		});
		expect(created.submission).toMatchObject({
			id: proSubmission.id,
			team: "PRO",
			roundNumber: 1,
			hiddenAt: null,
			author: { displayName: "Hide Pro" },
		});

		const moderatorNotifications = await moderator.rpcData<ListNotificationsResult>(
			"notifications/list",
			{ limit: 50 },
		);
		expect(
			moderatorNotifications.items.some(
				(item) => item.type === "REPORT_CREATED" && item.roomId === room.id,
			),
		).toBe(true);

		const missingNote = await admin.rpc("reports/resolve", {
			reportId: created.id,
			status: "ACTIONED",
			hideSubmission: true,
		});
		expect(missingNote.status).toBe(400);
		expect(errorOf(missingNote.body.json)).toMatchObject({ code: "BAD_REQUEST", status: 400 });

		const resolved = await admin.rpcData<Report>("reports/resolve", {
			reportId: created.id,
			status: "ACTIONED",
			note: "Off-topic argument hidden from the round.",
			hideSubmission: true,
		});
		expect(resolved.submission?.hiddenAt).not.toBeNull();
		expect(resolved.resolutionNote).toBe("Off-topic argument hidden from the round.");

		await host.rpcData<ListRoundsResult>("rounds/advance", { roomId: room.id });
		await host.rpcData<ListRoundsResult>("rounds/advance", { roomId: room.id });

		const publicSubmissions = await agent().rpcData<{
			readonly items: readonly Submission[];
		}>("submissions/list", { roundId: round.id });
		expect(publicSubmissions.items).toHaveLength(1);
		expect(publicSubmissions.items[0]?.id).not.toBe(proSubmission.id);

		const hostSubmissions = await host.rpcData<{ readonly items: readonly Submission[] }>(
			"submissions/list",
			{ roundId: round.id },
		);
		expect(hostSubmissions.items).toHaveLength(2);
		expect(
			hostSubmissions.items.find((item) => item.id === proSubmission.id)?.hiddenAt,
		).not.toBeNull();

		const authorSubmissions = await pro.rpcData<{ readonly items: readonly Submission[] }>(
			"submissions/list",
			{ roundId: round.id },
		);
		expect(authorSubmissions.items.find((item) => item.id === proSubmission.id)).toMatchObject({
			hiddenReason: "Off-topic argument hidden from the round.",
		});

		const moderatorSubmissions = await moderator.rpcData<{
			readonly items: readonly Submission[];
		}>("submissions/list", { roundId: round.id });
		expect(moderatorSubmissions.items.some((item) => item.id === proSubmission.id)).toBe(true);

		const audit = await admin.rpcData<{
			readonly items: readonly {
				readonly action: string;
				readonly entityId: string | null;
				readonly metadata: Record<string, unknown> | null;
			}[];
		}>("audit/list", { limit: 100 });
		const resolvedEvent = audit.items.find(
			(event) => event.action === "report.resolve" && event.entityId === created.id,
		);
		expect(resolvedEvent?.metadata).toMatchObject({
			submissionId: proSubmission.id,
			hideSubmission: true,
		});

		const proUsername = usernameFor(runId, "hide-pro");
		await pro.rpcData<UserProfile>("users/updateProfile", { username: proUsername });
		const proProfile = await agent().rpcData<PublicProfile>("users/getPublicProfile", {
			username: proUsername,
		});
		expect(proProfile.stats).toMatchObject({ joined: 1, arguments: 0 });
		expect(proProfile.arguments).toHaveLength(0);
	});

	it("exposes public profiles with hosted, joined and argument activity", async () => {
		const host = agent();
		const pro = agent();
		const contra = agent();

		await host.signUp("Public Host", emailFor(runId, "pub-host"));
		const proUser = await pro.signUp("Public Pro", emailFor(runId, "pub-pro"));
		await contra.signUp("Public Contra", emailFor(runId, "pub-contra"));

		const hostUsername = usernameFor(runId, "pub-host");
		const proUsername = usernameFor(runId, "pub-pro");
		await host.rpcData<UserProfile>("users/updateProfile", {
			displayName: "Public Host",
			username: hostUsername,
			bio: "Hosts policy debates.",
		});
		await pro.rpcData<UserProfile>("users/updateProfile", {
			displayName: "Public Pro Speaker",
			username: proUsername,
			bio: "Argues about climate policy.",
		});

		await host.rpcData<Room>("rooms/create", roomInput("Profile draft"));
		const room = await host.rpcData<Room>("rooms/create", roomInput("Profile public"));
		await host.rpcData<Room>("rooms/publish", { id: room.id });
		await pro.rpcData("memberships/join", { roomId: room.id, role: "PARTICIPANT" });
		await contra.rpcData("memberships/join", { roomId: room.id, role: "PARTICIPANT" });
		await host.rpcData("assignments/autoAssign", { roomId: room.id });
		await host.rpcData("assignments/finalize", { roomId: room.id });

		const roster = await agent().rpcData<ListMembersResult>("memberships/list", {
			roomId: room.id,
		});
		const proMembership = roster.items.find((member) => member.userId === proUser.id);
		if (!proMembership?.team) {
			throw new Error("Expected the PRO participant to be assigned to a team");
		}

		const rounds = await host.rpcData<ListRoundsResult>("rounds/start", { roomId: room.id });
		const round = first(rounds.items, "round");
		const proContent = submissionContent("Profile PRO");
		await pro.rpcData<Submission>("submissions/create", {
			roundId: round.id,
			content: proContent,
		});
		await contra.rpcData<Submission>("submissions/create", {
			roundId: round.id,
			content: submissionContent("Profile CONTRA"),
		});

		const beforeClose = await agent().rpcData<PublicProfile>("users/getPublicProfile", {
			username: proUsername,
		});
		expect(beforeClose.stats).toMatchObject({ hosted: 0, joined: 1, arguments: 0 });
		expect(beforeClose.joinedRooms).toEqual([
			expect.objectContaining({
				id: room.id,
				title: room.title,
				motion: room.motion,
				role: "PARTICIPANT",
				team: proMembership.team,
			}),
		]);
		expect(beforeClose.arguments).toHaveLength(0);

		await host.rpcData<ListRoundsResult>("rounds/advance", { roomId: room.id });
		await host.rpcData<ListRoundsResult>("rounds/advance", { roomId: room.id });

		const profile = await agent().rpcData<PublicProfile>("users/getPublicProfile", {
			username: proUsername.toUpperCase(),
		});
		expect(profile).toMatchObject({
			displayName: "Public Pro Speaker",
			bio: "Argues about climate policy.",
			username: proUsername,
			stats: { hosted: 0, joined: 1, arguments: 1 },
		});
		expect(profile.arguments).toEqual([
			expect.objectContaining({
				room: { id: room.id, title: room.title },
				roundNumber: 1,
				team: proMembership.team,
				content: proContent,
			}),
		]);

		const hostProfile = await agent().rpcData<PublicProfile>("users/getPublicProfile", {
			username: hostUsername,
		});
		expect(hostProfile.stats).toMatchObject({ hosted: 1, joined: 0, arguments: 0 });
		expect(hostProfile.hostedRooms).toEqual([
			expect.objectContaining({
				id: room.id,
				title: room.title,
				motion: room.motion,
			}),
		]);
		expect(hostProfile.joinedRooms).toHaveLength(0);
		expect(hostProfile.cursors).toEqual({
			hostedRooms: null,
			joinedRooms: null,
			arguments: null,
		});

		const hostedList = await agent().rpcData<PublicHostedRoomsResult>(
			"users/listPublicHostedRooms",
			{ username: hostUsername },
		);
		expect(hostedList.items.map((item) => item.id)).toEqual([room.id]);
		expect(hostedList.nextCursor).toBeNull();

		const joinedList = await agent().rpcData<PublicJoinedRoomsResult>(
			"users/listPublicJoinedRooms",
			{ username: proUsername },
		);
		expect(joinedList.items).toEqual([
			expect.objectContaining({
				id: room.id,
				role: "PARTICIPANT",
				team: proMembership.team,
			}),
		]);
		expect(joinedList.nextCursor).toBeNull();

		const argumentsList = await agent().rpcData<PublicArgumentsResult>(
			"users/listPublicArguments",
			{ username: proUsername },
		);
		expect(argumentsList.items).toEqual([
			expect.objectContaining({
				room: { id: room.id, title: room.title },
				content: proContent,
			}),
		]);
		expect(argumentsList.nextCursor).toBeNull();

		const missing = await agent().rpc("users/getPublicProfile", {
			username: usernameFor(runId, "missing"),
		});
		expect(missing.status).toBe(404);
		expect(errorOf(missing.body.json)).toMatchObject({
			code: "NOT_FOUND",
			status: 404,
		});

		const invalid = await agent().rpc("users/getPublicProfile", { username: "bad name" });
		expect(invalid.status).toBe(400);

		const missingActivity = await agent().rpc("users/listPublicHostedRooms", {
			username: usernameFor(runId, "missing"),
		});
		expect(missingActivity.status).toBe(404);
		const invalidActivity = await agent().rpc("users/listPublicArguments", {
			username: "bad name",
		});
		expect(invalidActivity.status).toBe(400);
	});

	it("paginates public profile hosted rooms beyond the preview limit", async () => {
		const host = agent();
		await host.signUp("Paged Host", emailFor(runId, "paged-host"));
		const username = usernameFor(runId, "paged-host");
		await host.rpcData<UserProfile>("users/updateProfile", { username });

		const titles = Array.from({ length: 7 }, (_, index) => `Paged public room ${index + 1}`);
		for (const title of titles) {
			const created = await host.rpcData<Room>("rooms/create", {
				...roomInput("Paged"),
				title,
			});
			await host.rpcData("rooms/publish", { id: created.id });
		}

		const preview = await agent().rpcData<PublicProfile>("users/getPublicProfile", {
			username,
		});
		expect(preview.stats.hosted).toBe(7);
		expect(preview.hostedRooms).toHaveLength(6);
		expect(preview.cursors.hostedRooms).not.toBeNull();

		const rest = await agent().rpcData<PublicHostedRoomsResult>("users/listPublicHostedRooms", {
			username,
			cursor: preview.cursors.hostedRooms ?? undefined,
		});
		expect(rest.items).toHaveLength(1);
		expect(rest.nextCursor).toBeNull();

		const allIds = new Set([
			...preview.hostedRooms.map((room) => room.id),
			...rest.items.map((room) => room.id),
		]);
		expect(allIds.size).toBe(7);

		const firstPage = await agent().rpcData<PublicHostedRoomsResult>(
			"users/listPublicHostedRooms",
			{ username, limit: 2 },
		);
		expect(firstPage.items).toHaveLength(2);
		expect(firstPage.nextCursor).not.toBeNull();
		const secondPage = await agent().rpcData<PublicHostedRoomsResult>(
			"users/listPublicHostedRooms",
			{ username, limit: 2, cursor: firstPage.nextCursor ?? undefined },
		);
		expect(secondPage.items).toHaveLength(2);
		expect(secondPage.items[0]?.id).not.toBe(firstPage.items[0]?.id);
	});

	it("unsubscribes from notification emails with a link token", async () => {
		const user = agent();
		const account = await user.signUp("Unsubscribe User", emailFor(runId, "unsubscribe"));
		const token = `unsub-${crypto.randomUUID()}`;

		await user.rpcData<NotificationPreferences>("notifications/updatePreferences", {
			emailDigestEnabled: true,
			mutedTypes: ["ROUND_OPENED"],
		});
		await execute(
			`update notification_preferences set email_unsubscribe_token = $1 where user_id = $2`,
			[token, account.id],
		);

		const result = await agent().rpcData<{ readonly unsubscribed: boolean }>(
			"notifications/unsubscribe",
			{ token },
		);
		expect(result.unsubscribed).toBe(true);

		const preferences = await user.rpcData<NotificationPreferences>("notifications/getPreferences");
		expect(preferences).toMatchObject({
			emailDigestEnabled: false,
			mutedTypes: ["ROUND_OPENED"],
		});

		const invalid = await agent().rpc("notifications/unsubscribe", {
			token: "missing-unsubscribe-token-123456",
		});
		expect(invalid.status).toBe(404);

		const shortToken = await agent().rpc("notifications/unsubscribe", { token: "short" });
		expect(shortToken.status).toBe(400);
	});

	it("exports the authenticated user's data and rejects anonymous exports", async () => {
		const user = agent();
		const email = emailFor(runId, "export");
		await user.signUp("Export User", email);
		await user.rpcData("notifications/updatePreferences", {
			emailDigestEnabled: false,
			mutedTypes: ["REPORT_CREATED"],
		});

		const exported = await user.json<{
			readonly user: { readonly email: string };
			readonly profile: { readonly displayName: string | null };
			readonly memberships: readonly unknown[];
			readonly submissions: readonly unknown[];
			readonly votes: readonly unknown[];
			readonly reports: readonly unknown[];
			readonly notifications: readonly unknown[];
			readonly bookmarkedRooms: readonly unknown[];
			readonly notificationPreferences: {
				readonly emailDigestEnabled: boolean;
				readonly mutedTypes: readonly string[];
				readonly updatedAt: string;
			} | null;
		}>("/api/me/export");

		expect(exported.status).toBe(200);
		expect(exported.body.user.email).toBe(email);
		expect(exported.body.profile).toBeDefined();
		expect(exported.body.memberships).toEqual([]);
		expect(exported.body.submissions).toEqual([]);
		expect(exported.body.votes).toEqual([]);
		expect(exported.body.reports).toEqual([]);
		expect(exported.body.notifications).toEqual([]);
		expect(exported.body.bookmarkedRooms).toEqual([]);
		expect(exported.body.notificationPreferences).toEqual({
			emailDigestEnabled: false,
			mutedTypes: ["REPORT_CREATED"],
			updatedAt: expect.any(String),
		});

		const anonymous = await agent().json("/api/me/export");
		expect(anonymous.status).toBe(401);
	});
});
