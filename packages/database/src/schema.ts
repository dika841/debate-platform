import { relations } from "drizzle-orm";
import {
	boolean,
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	varchar,
} from "drizzle-orm/pg-core";

/**
 * Authentication tables are owned by Better Auth.
 * Application profile data is stored separately in `user_profiles`.
 */
export const users = pgTable("users", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	email: text("email").notNull().unique(),
	emailVerified: boolean("email_verified").notNull().default(false),
	image: text("image"),
	role: text("role").notNull().default("USER"),
	twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
	createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable(
	"sessions",
	{
		id: text("id").primaryKey(),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
		token: text("token").notNull().unique(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
		ipAddress: text("ip_address"),
		userAgent: text("user_agent"),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
	},
	(table) => [index("idx_sessions_user").on(table.userId)],
);

export const accounts = pgTable(
	"accounts",
	{
		id: text("id").primaryKey(),
		accountId: text("account_id").notNull(),
		providerId: text("provider_id").notNull(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		accessToken: text("access_token"),
		refreshToken: text("refresh_token"),
		idToken: text("id_token"),
		accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
		refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
		scope: text("scope"),
		password: text("password"),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [index("idx_accounts_user").on(table.userId)],
);

export const verifications = pgTable(
	"verifications",
	{
		id: text("id").primaryKey(),
		identifier: text("identifier").notNull(),
		value: text("value").notNull(),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [index("idx_verifications_identifier").on(table.identifier)],
);

export const userProfiles = pgTable(
	"user_profiles",
	{
		userId: text("user_id")
			.primaryKey()
			.references(() => users.id, { onDelete: "cascade" }),
		username: varchar("username", { length: 40 }).unique(),
		displayName: varchar("display_name", { length: 80 }).notNull(),
		avatarUrl: text("avatar_url"),
		bio: varchar("bio", { length: 500 }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [index("idx_user_profiles_username").on(table.username)],
);

export const debateRooms = pgTable(
	"debate_rooms",
	{
		id: text("id").primaryKey(),
		hostId: text("host_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		title: varchar("title", { length: 120 }).notNull(),
		motion: varchar("motion", { length: 300 }).notNull(),
		description: varchar("description", { length: 2000 }),
		status: text("status").notNull().default("DRAFT"),
		teamSize: integer("team_size").notNull().default(3),
		roundCount: integer("round_count").notNull().default(3),
		submissionDurationMinutes: integer("submission_duration_minutes").notNull().default(30),
		votingDurationMinutes: integer("voting_duration_minutes").notNull().default(30),
		spectatorVotingEnabled: boolean("spectator_voting_enabled").notNull().default(true),
		publishedAt: timestamp("published_at", { withTimezone: true }),
		cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
		assignmentFinalizedAt: timestamp("assignment_finalized_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("idx_debate_rooms_host").on(table.hostId),
		index("idx_debate_rooms_status_created").on(table.status, table.createdAt),
	],
);

export const roomMemberships = pgTable(
	"room_memberships",
	{
		id: text("id").primaryKey(),
		roomId: text("room_id")
			.notNull()
			.references(() => debateRooms.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		role: text("role").notNull(),
		team: text("team"),
		joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("uq_room_memberships_room_user").on(table.roomId, table.userId),
		index("idx_room_memberships_room_role").on(table.roomId, table.role),
		index("idx_room_memberships_user").on(table.userId),
	],
);

export const roomBookmarks = pgTable(
	"room_bookmarks",
	{
		id: text("id").primaryKey(),
		roomId: text("room_id")
			.notNull()
			.references(() => debateRooms.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("uq_room_bookmarks_room_user").on(table.roomId, table.userId),
		index("idx_room_bookmarks_user").on(table.userId),
	],
);

export const usersRelations = relations(users, ({ one, many }) => ({
	profile: one(userProfiles, {
		fields: [users.id],
		references: [userProfiles.userId],
	}),
	sessions: many(sessions),
	accounts: many(accounts),
	hostedRooms: many(debateRooms),
	memberships: many(roomMemberships),
	submissions: many(roundSubmissions),
	votes: many(roundVotes),
}));

export const userProfilesRelations = relations(userProfiles, ({ one }) => ({
	user: one(users, {
		fields: [userProfiles.userId],
		references: [users.id],
	}),
}));

export const debateRounds = pgTable(
	"debate_rounds",
	{
		id: text("id").primaryKey(),
		roomId: text("room_id")
			.notNull()
			.references(() => debateRooms.id, { onDelete: "cascade" }),
		roundNumber: integer("round_number").notNull(),
		status: text("status").notNull().default("PENDING"),
		opensAt: timestamp("opens_at", { withTimezone: true }),
		submissionDeadline: timestamp("submission_deadline", { withTimezone: true }),
		votingDeadline: timestamp("voting_deadline", { withTimezone: true }),
		submissionReminderSentAt: timestamp("submission_reminder_sent_at", { withTimezone: true }),
		votingReminderSentAt: timestamp("voting_reminder_sent_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("uq_debate_rounds_room_number").on(table.roomId, table.roundNumber),
		index("idx_debate_rounds_room_status").on(table.roomId, table.status),
	],
);

export const roundSubmissions = pgTable(
	"round_submissions",
	{
		id: text("id").primaryKey(),
		roundId: text("round_id")
			.notNull()
			.references(() => debateRounds.id, { onDelete: "cascade" }),
		roomId: text("room_id")
			.notNull()
			.references(() => debateRooms.id, { onDelete: "cascade" }),
		authorId: text("author_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		team: text("team").notNull(),
		content: text("content").notNull(),
		submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
		hiddenAt: timestamp("hidden_at", { withTimezone: true }),
		hiddenById: text("hidden_by_id").references(() => users.id, { onDelete: "set null" }),
		hiddenReason: varchar("hidden_reason", { length: 1000 }),
	},
	(table) => [
		uniqueIndex("uq_round_submissions_round_author").on(table.roundId, table.authorId),
		index("idx_round_submissions_round").on(table.roundId),
		index("idx_round_submissions_room").on(table.roomId),
		index("idx_round_submissions_author_submitted").on(table.authorId, table.submittedAt),
	],
);

export const debateRoomsRelations = relations(debateRooms, ({ one, many }) => ({
	host: one(users, {
		fields: [debateRooms.hostId],
		references: [users.id],
	}),
	memberships: many(roomMemberships),
	rounds: many(debateRounds),
}));

export const debateRoundsRelations = relations(debateRounds, ({ one, many }) => ({
	room: one(debateRooms, {
		fields: [debateRounds.roomId],
		references: [debateRooms.id],
	}),
	submissions: many(roundSubmissions),
	votes: many(roundVotes),
}));

export const roundSubmissionsRelations = relations(roundSubmissions, ({ one }) => ({
	round: one(debateRounds, {
		fields: [roundSubmissions.roundId],
		references: [debateRounds.id],
	}),
	room: one(debateRooms, {
		fields: [roundSubmissions.roomId],
		references: [debateRooms.id],
	}),
	author: one(users, {
		fields: [roundSubmissions.authorId],
		references: [users.id],
	}),
}));

export const roundVotes = pgTable(
	"round_votes",
	{
		id: text("id").primaryKey(),
		roundId: text("round_id")
			.notNull()
			.references(() => debateRounds.id, { onDelete: "cascade" }),
		roomId: text("room_id")
			.notNull()
			.references(() => debateRooms.id, { onDelete: "cascade" }),
		voterId: text("voter_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		team: text("team").notNull(),
		castAt: timestamp("cast_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("uq_round_votes_round_voter").on(table.roundId, table.voterId),
		index("idx_round_votes_round_team").on(table.roundId, table.team),
	],
);

export const roundVotesRelations = relations(roundVotes, ({ one }) => ({
	round: one(debateRounds, {
		fields: [roundVotes.roundId],
		references: [debateRounds.id],
	}),
	room: one(debateRooms, {
		fields: [roundVotes.roomId],
		references: [debateRooms.id],
	}),
	voter: one(users, {
		fields: [roundVotes.voterId],
		references: [users.id],
	}),
}));

export const roundResults = pgTable(
	"round_results",
	{
		id: text("id").primaryKey(),
		roundId: text("round_id")
			.notNull()
			.references(() => debateRounds.id, { onDelete: "cascade" }),
		roomId: text("room_id")
			.notNull()
			.references(() => debateRooms.id, { onDelete: "cascade" }),
		outcome: text("outcome").notNull(),
		proCount: integer("pro_count").notNull(),
		contraCount: integer("contra_count").notNull(),
		totalVotes: integer("total_votes").notNull(),
		finalizedById: text("finalized_by_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		finalizedAt: timestamp("finalized_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("uq_round_results_round").on(table.roundId),
		index("idx_round_results_room").on(table.roomId),
	],
);

export const roomResults = pgTable(
	"room_results",
	{
		id: text("id").primaryKey(),
		roomId: text("room_id")
			.notNull()
			.references(() => debateRooms.id, { onDelete: "cascade" }),
		outcome: text("outcome").notNull(),
		proWins: integer("pro_wins").notNull(),
		contraWins: integer("contra_wins").notNull(),
		draws: integer("draws").notNull(),
		finalizedById: text("finalized_by_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		finalizedAt: timestamp("finalized_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [uniqueIndex("uq_room_results_room").on(table.roomId)],
);

export const contentReports = pgTable(
	"content_reports",
	{
		id: text("id").primaryKey(),
		roomId: text("room_id")
			.notNull()
			.references(() => debateRooms.id, { onDelete: "cascade" }),
		submissionId: text("submission_id").references(() => roundSubmissions.id, {
			onDelete: "set null",
		}),
		reporterId: text("reporter_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		category: text("category").notNull(),
		details: varchar("details", { length: 2000 }).notNull(),
		status: text("status").notNull().default("PENDING"),
		resolutionNote: varchar("resolution_note", { length: 1000 }),
		resolvedById: text("resolved_by_id").references(() => users.id, {
			onDelete: "set null",
		}),
		resolvedAt: timestamp("resolved_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("idx_content_reports_status_created").on(table.status, table.createdAt),
		index("idx_content_reports_room").on(table.roomId),
	],
);

export const roundResultsRelations = relations(roundResults, ({ one }) => ({
	round: one(debateRounds, {
		fields: [roundResults.roundId],
		references: [debateRounds.id],
	}),
	room: one(debateRooms, {
		fields: [roundResults.roomId],
		references: [debateRooms.id],
	}),
	finalizedBy: one(users, {
		fields: [roundResults.finalizedById],
		references: [users.id],
	}),
}));

export const roomResultsRelations = relations(roomResults, ({ one }) => ({
	room: one(debateRooms, {
		fields: [roomResults.roomId],
		references: [debateRooms.id],
	}),
	finalizedBy: one(users, {
		fields: [roomResults.finalizedById],
		references: [users.id],
	}),
}));

export const contentReportsRelations = relations(contentReports, ({ one }) => ({
	room: one(debateRooms, {
		fields: [contentReports.roomId],
		references: [debateRooms.id],
	}),
	submission: one(roundSubmissions, {
		fields: [contentReports.submissionId],
		references: [roundSubmissions.id],
	}),
	reporter: one(users, {
		fields: [contentReports.reporterId],
		references: [users.id],
	}),
	resolvedBy: one(users, {
		fields: [contentReports.resolvedById],
		references: [users.id],
	}),
}));

export const notifications = pgTable(
	"notifications",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		type: text("type").notNull(),
		title: varchar("title", { length: 160 }).notNull(),
		body: varchar("body", { length: 500 }).notNull(),
		roomId: text("room_id").references(() => debateRooms.id, { onDelete: "set null" }),
		roundId: text("round_id").references(() => debateRounds.id, {
			onDelete: "set null",
		}),
		readAt: timestamp("read_at", { withTimezone: true }),
		emailedAt: timestamp("emailed_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("idx_notifications_user_created").on(table.userId, table.createdAt),
		index("idx_notifications_user_read").on(table.userId, table.readAt),
		index("idx_notifications_email_pending").on(table.emailedAt, table.createdAt),
	],
);

export const notificationPreferences = pgTable(
	"notification_preferences",
	{
		userId: text("user_id")
			.primaryKey()
			.references(() => users.id, { onDelete: "cascade" }),
		emailDigestEnabled: boolean("email_digest_enabled").notNull().default(true),
		mutedTypes: jsonb("muted_types").$type<string[]>().notNull().default([]),
		emailUnsubscribeToken: text("email_unsubscribe_token"),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("uq_notification_preferences_unsubscribe_token").on(table.emailUnsubscribeToken),
	],
);

export const notificationsRelations = relations(notifications, ({ one }) => ({
	user: one(users, {
		fields: [notifications.userId],
		references: [users.id],
	}),
	room: one(debateRooms, {
		fields: [notifications.roomId],
		references: [debateRooms.id],
	}),
	round: one(debateRounds, {
		fields: [notifications.roundId],
		references: [debateRounds.id],
	}),
}));

export const notificationPreferencesRelations = relations(notificationPreferences, ({ one }) => ({
	user: one(users, {
		fields: [notificationPreferences.userId],
		references: [users.id],
	}),
}));

export const auditEvents = pgTable(
	"audit_events",
	{
		id: text("id").primaryKey(),
		actorId: text("actor_id").references(() => users.id, { onDelete: "set null" }),
		actorRole: text("actor_role").notNull(),
		action: text("action").notNull(),
		entityType: text("entity_type").notNull(),
		entityId: text("entity_id"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("idx_audit_events_actor_created").on(table.actorId, table.createdAt),
		index("idx_audit_events_action_created").on(table.action, table.createdAt),
	],
);

export const auditEventsRelations = relations(auditEvents, ({ one }) => ({
	actor: one(users, {
		fields: [auditEvents.actorId],
		references: [users.id],
	}),
}));

export const twoFactors = pgTable(
	"two_factor",
	{
		id: text("id").primaryKey(),
		secret: text("secret").notNull(),
		backupCodes: text("backup_codes").notNull(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		verified: boolean("verified").notNull().default(true),
		failedVerificationCount: integer("failed_verification_count").notNull().default(0),
		lockedUntil: timestamp("locked_until", { withTimezone: true }),
	},
	(table) => [
		index("idx_two_factor_secret").on(table.secret),
		index("idx_two_factor_user").on(table.userId),
	],
);

export const twoFactorsRelations = relations(twoFactors, ({ one }) => ({
	user: one(users, {
		fields: [twoFactors.userId],
		references: [users.id],
	}),
}));

export const roomMembershipsRelations = relations(roomMemberships, ({ one }) => ({
	room: one(debateRooms, {
		fields: [roomMemberships.roomId],
		references: [debateRooms.id],
	}),
	user: one(users, {
		fields: [roomMemberships.userId],
		references: [users.id],
	}),
}));
