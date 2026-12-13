import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/** Owner-level controls are separate from the social universe and default to paused. */
export const echoAutonomyOwnersTable = pgTable("echo_ai_autonomy_owners", {
  ownerId: text("owner_id").primaryKey(),
  killSwitchEngaged: boolean("kill_switch_engaged").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Explicit opt-in is required for each character; no account is opted in by default. */
export const echoAutonomyCharactersTable = pgTable("echo_ai_autonomy_characters", {
  ownerId: text("owner_id").notNull(),
  universeId: text("universe_id").notNull().default("primary"),
  characterId: text("character_id").notNull(),
  enabled: boolean("enabled").notNull().default(false),
  socialPermissions: jsonb("social_permissions").$type<Record<string, boolean>>().notNull().default({}),
  dmEnabled: boolean("dm_enabled").notNull().default(false),
  directReplyEnabled: boolean("direct_reply_enabled").notNull().default(false),
  storyReplyEnabled: boolean("story_reply_enabled").notNull().default(false),
  dmFrequency: text("dm_frequency").notNull().default("sometimes"),
  dmMediaPreference: text("dm_media_preference").notNull().default("text"),
  dmInstructions: text("dm_instructions").notNull().default(""),
  maxActionsPerDay: integer("max_actions_per_day").notNull().default(2),
  minCooldownMinutes: integer("min_cooldown_minutes").notNull().default(360),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.ownerId, table.universeId, table.characterId] }),
  index("echo_ai_autonomy_characters_owner_universe_idx").on(table.ownerId, table.universeId),
]);

/**
 * Minimal private run ledger: no prompts, private messages, generated text, or secrets.
 * `executed` is reserved for a future reviewed executor; this stage never writes it.
 */
export const echoAutonomyRunsTable = pgTable("echo_ai_autonomy_runs", {
  id: serial("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  universeId: text("universe_id").notNull().default("primary"),
  characterId: text("character_id").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  status: text("status").notNull(),
  action: text("action"),
  situation: text("situation"),
  targetId: text("target_id"),
  sourceRevision: integer("source_revision").notNull(),
  contextHash: text("context_hash"),
  model: text("model"),
  attemptCount: integer("attempt_count").notNull().default(0),
  lastErrorCode: text("last_error_code"),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("echo_ai_autonomy_runs_owner_universe_idem_idx").on(table.ownerId, table.universeId, table.idempotencyKey),
  index("echo_ai_autonomy_runs_owner_universe_character_time_idx").on(table.ownerId, table.universeId, table.characterId, table.createdAt),
]);

/** Singleton lease prevents two API instances from running the same background tick. */
export const echoAutonomyWorkerLeasesTable = pgTable("echo_ai_autonomy_worker_leases", {
  name: text("name").primaryKey(),
  token: text("token").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type EchoAutonomyOwner = typeof echoAutonomyOwnersTable.$inferSelect;
export type EchoAutonomyCharacter = typeof echoAutonomyCharactersTable.$inferSelect;
export type EchoAutonomyRun = typeof echoAutonomyRunsTable.$inferSelect;
