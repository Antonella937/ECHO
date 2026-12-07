import { createHash } from "node:crypto";
import { db } from "@workspace/db";
import { SaveUniverseBody } from "@workspace/api-zod";
import { sql } from "drizzle-orm";
import { readUniverse, writeUniverse } from "../lib/universeRepository";

type HistoryMessage = { id?: string | number; sender?: string; sender_type?: string; message?: string; timestamp?: number };
export type RecoveryMatch = { reply: HistoryMessage; text: string };
const role = (m: HistoryMessage, kinId: string) =>
  m.sender === kinId || m.sender_type?.toLowerCase() === "ai" || m.sender?.toLowerCase() === "ai" ? "ai" :
    ["user", "human"].includes(m.sender_type?.toLowerCase() ?? "") ||
    ["user", "human"].includes(m.sender?.toLowerCase() ?? "") ? "user" : "unknown";
const timeMs = (m: HistoryMessage) => typeof m.timestamp === "number" && Number.isFinite(m.timestamp)
  ? (m.timestamp > 1e12 ? m.timestamp : m.timestamp * 1000) : NaN;

// Fail closed on repeated text, uncertain attribution or missing timestamps.
// Do not mistake a technical story prompt for the owner's private message.
export function findVerifiedKindroidReply(history: HistoryMessage[], kinId: string, text: string, sentAt: number): RecoveryMatch | null {
  const expected = text.trim();
  if (!expected || !Number.isFinite(sentAt)) return null;
  const ordered = [...history].sort((a,b) => timeMs(a) - timeMs(b));
  const matches = ordered.map((m,i) => ({ m,i })).filter(({m}) =>
    role(m,kinId) === "user" && m.message?.trim() === expected &&
    timeMs(m) >= sentAt - 5000);
  if (matches.length !== 1) return null;
  const {m,i} = matches[0]!;
  const reply = ordered[i+1];
  if (!reply || role(reply,kinId) !== "ai" || !Number.isFinite(timeMs(reply)) ||
      timeMs(reply) < timeMs(m) || (!reply.id && !reply.timestamp)) return null;
  const answer = reply.message?.trim().split("\n")
    .filter(line => !/^\s*(?:(?:<<|\[|<)\s*)?(?:start|end)[ _-]*message\s*(?:(?:>>|\]|>))?\s*:?\s*$/i.test(line))
    .join("\n").trim();
  if (!answer || answer.length > 8000 || /^<<(?:HTTP_)?ERROR>>/.test(answer)) return null;
  return {reply, text: answer};
}

/** History-only recovery. Never writes to Kindroid or asks it to generate. */
export async function recoverKindroidDmFromHistory(ownerId: string, universeId: string, characterId: string, messageId: string): Promise<"recovered"|"not_verified"|"unavailable"> {
  const snapshot = await readUniverse(ownerId, universeId);
  const parsed = SaveUniverseBody.shape.state.safeParse(snapshot.state);
  if (!parsed.success) return "not_verified";
  const incoming = parsed.data.messages.find(m => m.id === messageId && m.recipientId === characterId &&
    m.senderId === parsed.data.primaryCharacterId && m.origin === "user" && !m.storyId && !m.hiddenForIds?.includes(characterId));
  if (!incoming || !incoming.text.trim()) return "not_verified";
  const sentAt = new Date(incoming.createdAt).getTime();
  const hasAdvanced = (state: typeof parsed.data) => state.messages.some(m => m.id !== incoming.id &&
    m.threadId === incoming.threadId && !m.storyId &&
    ((m.senderId === characterId && m.recipientId === incoming.senderId) ||
     (m.senderId === incoming.senderId && m.recipientId === characterId)) &&
    new Date(m.createdAt).getTime() >= sentAt);
  if (hasAdvanced(parsed.data)) return "not_verified";
  const link = await db.execute(sql`SELECT kin_id FROM echo_kindroid_character_links WHERE owner_id=${ownerId}
    AND universe_id=${universeId} AND character_id=${characterId} AND enabled=true LIMIT 1`);
  const kinId = link.rows[0]?.kin_id;
  const key = process.env.ECHO_KINDROID_API_KEY;
  if (typeof kinId !== "string" || !key) return "unavailable";
  let cursor = Math.floor(sentAt / 1000) - 300;
  const history: HistoryMessage[] = [];
  for (let page=0; page<5; page++) {
    const url = new URL("https://api.kindroid.ai/v1/get-chat-messages");
    url.searchParams.set("ai_id",kinId);
    url.searchParams.set("limit","100");
    url.searchParams.set("start_after_timestamp",String(cursor));
    let data: {messages?:HistoryMessage[];pagination?:{hasMore?:boolean;lastTimestamp?:number}};
    try {
      const response = await fetch(url,{headers:{Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(15000)});
      if (!response.ok) return "unavailable";
      data = await response.json() as typeof data;
    } catch { return "unavailable"; }
    if (!Array.isArray(data.messages)) return "unavailable";
    history.push(...data.messages);
    if (!data.pagination?.hasMore) break;
    const next = data.pagination.lastTimestamp;
    if (typeof next !== "number" || next <= cursor || page === 4) return "unavailable";
    cursor = next;
  }
  const match = findVerifiedKindroidReply(history,kinId,incoming.text,sentAt);
  if (!match) return "not_verified";
  const replyId = "kindroid_recovered_" + createHash("sha256").update(JSON.stringify([characterId,messageId,match.reply.id ?? match.reply.timestamp])).digest("hex").slice(0,40);
  // Re-read and compare-and-swap: unrelated conversation activity is harmless.
  for (let attempt=0; attempt<4; attempt++) {
    const fresh = await readUniverse(ownerId,universeId);
    const current = SaveUniverseBody.shape.state.safeParse(fresh.state);
    if (!current.success) return "not_verified";
    if (current.data.messages.some(m=>m.id===replyId)) return "recovered";
    const target = current.data.messages.find(m=>m.id===messageId);
    if (!target || target.text!==incoming.text || target.threadId!==incoming.threadId ||
        target.senderId!==incoming.senderId || target.recipientId!==characterId ||
        target.hiddenForIds?.includes(characterId) || hasAdvanced(current.data)) return "not_verified";
    const controls = await db.execute(sql`SELECT 1 FROM echo_ai_autonomy_owners o JOIN echo_kindroid_character_links k
      ON k.owner_id=o.owner_id WHERE o.owner_id=${ownerId} AND o.kill_switch_engaged=false
      AND k.universe_id=${universeId} AND k.character_id=${characterId} AND k.enabled=true AND k.kin_id=${kinId}`);
    if (!controls.rows.length) return "not_verified";
    const createdAt = new Date().toISOString();
    const candidate = {...current.data, messages:[...current.data.messages,{
      id:replyId,threadId:incoming.threadId,senderId:characterId,recipientId:incoming.senderId,
      text:match.text,createdAt,storyId:null,postId:null,readBy:[characterId],origin:"autonomy" as const,
    }],notifications:[...current.data.notifications,{
      id:replyId+"_notification",recipientId:incoming.senderId,actorId:characterId,kind:"message",
      excerpt:match.text.slice(0,180),postId:null,commentId:null,storyId:null,createdAt,read:false,
    }]};
    if (!SaveUniverseBody.shape.state.safeParse(candidate).success) return "not_verified";
    if (await writeUniverse(ownerId,candidate,fresh.revision,universeId)) return "recovered";
  }
  return "unavailable";
}
