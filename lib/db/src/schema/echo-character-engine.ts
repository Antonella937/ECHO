import { pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { echoUniversesTable } from "./echo-universes";
import { foreignKey } from "drizzle-orm/pg-core";

export const echoCharacterEngineOverridesTable = pgTable("echo_character_engine_overrides", {
  ownerId: text("owner_id").notNull(),
  universeId: text("universe_id").notNull(),
  characterId: text("character_id").notNull(),
  engine: text("engine", { enum: ["kyrune"] }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.ownerId, t.universeId, t.characterId] }),
  foreignKey({ columns: [t.ownerId, t.universeId], foreignColumns: [echoUniversesTable.ownerId, echoUniversesTable.universeId] }).onDelete("cascade"),
]);
