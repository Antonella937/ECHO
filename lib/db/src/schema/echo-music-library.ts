import { pgTable, text, integer, timestamp, primaryKey, jsonb } from "drizzle-orm/pg-core";

/** Owner-scoped music metadata. Audio objects remain private in echo_media. */
export const echoMusicLibraryTable = pgTable("echo_music_library", {
  ownerId: text("owner_id").notNull(),
  id: text("id").notNull(),
  characterId: text("character_id").notNull(),
  title: text("title").notNull(),
  prompt: text("prompt").notNull().default(""),
  durationSeconds: integer("duration_seconds").notNull().default(0),
  status: text("status").$type<"draft" | "saved_audio">().notNull(),
  audioPath: text("audio_path"),
  audioAnalysis: jsonb("audio_analysis"),
  dnaPortraits: jsonb("dna_portraits").$type<Record<string,string>>(),
  trackDetails: jsonb("track_details").$type<{ lyrics: string; about: string; artistBio: string; credits: string; trivia: string }>(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [primaryKey({ columns: [t.ownerId, t.id] })]);

export const echoMusicArtistProfilesTable = pgTable("echo_music_artist_profiles", {
  ownerId: text("owner_id").notNull(), artistKey: text("artist_key").notNull(),
  bio: text("bio").notNull().default(""), logoPath: text("logo_path"),
}, t => [primaryKey({columns:[t.ownerId,t.artistKey]})]);
