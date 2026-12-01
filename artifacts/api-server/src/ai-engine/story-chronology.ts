import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

// Only explicitly established story/event associations, not similarity or timestamp guesses.
const welcomeNightStories = new Set(['s_mx41os0r5dqy0','s_mx42crfu3ndf4','s_mx43vd891qrj2','s_mx4b9wymeiz2d','s_mx4bbss5574k1']);
export const storyChronologyRule = "STORY CHRONOLOGY: publication time is not necessarily capture time. Treat the image as a recorded moment, not a live view. If the linked event is finished, it has ALREADY happened; use retrospective language (last night, earlier, at the party), never anticipate its arrival or repeat pre-event plans. Current event status overrides stale profile plans or old dialogue. A still photo is not a video. Do not infer a capture date for unlinked photos.";
export function isWelcomeNightStory(storyId:string){return welcomeNightStories.has(storyId);}
export async function loadStoryChronology(ownerId: string, universeId: string, storyId: string, publishedAt: Date, now = new Date()) {
  const base = { now: now.toISOString(), publishedAt: publishedAt.toISOString(), captureTimeKnown: false };
  if (!welcomeNightStories.has(storyId)) return base;
  const r = await db.execute(sql`SELECT title,status,updated_at FROM echo_scenes WHERE owner_id=${ownerId} AND universe_id=${universeId} AND scene_id='eb2630f9-f20a-45b2-bd9d-9a198fcc298c' AND canon='main' LIMIT 1`);
  const row = r.rows[0];
  if (row?.status !== 'finished') return base;
  return { ...base, linkedEvent: { title: row.title, status: 'finished', endedAt: row.updated_at, narrativeTime: 'The previous night’s Welcome Week party is over. The group returned home in the early morning. This is a retrospective photo from that night, not an upcoming event.' } };
}
