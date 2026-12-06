import { and, eq, sql } from "drizzle-orm";
import { db, echoUniversesTable } from "@workspace/db";
import { SaveUniverseBody } from "@workspace/api-zod";
import { applyAutonomyDecision, canCommitKindroidOwnerReply, incomingDmFingerprint } from "../autonomy/executor";
import type { Opportunity } from "../autonomy/policy";
import { repairUniverseJson } from "./universeRepository";

type Target = { ownerId: string; universeId: string; characterId: string; messageId: string; expiresAt: string };
type Row = { id?: string | number; sender?: string; sender_type?: string; timestamp?: number | string; message?: string; content?: string; text?: string };
const time = (r: Row) => { const n = Number(r.timestamp); return r.timestamp != null && Number.isFinite(n) ? (n < 1e11 ? n * 1000 : n) : Date.parse(String(r.timestamp ?? "")); };
const rowText = (r: Row) => r.message ?? r.content ?? r.text;
const rowKey = (r: Row) => String(r.id ?? JSON.stringify([r.sender,r.sender_type,r.timestamp,rowText(r)]));
const normalize = (s: string) => s.replace(/\r\n/g, "\n").trim();
function matches(text: string, expected: string) {
  const t = normalize(text), e = normalize(expected);
  return t === e || (e.length >= 40 && ("\n"+t+"\n").includes("\n"+e+"\n"));
}
export function originalKindroidReply(rows: Row[], expected: string, kinId: string, sentAt: number) {
  const user = (r: Row) => ["user", "human"].includes(String(r.sender_type ?? r.sender).toLowerCase());
  const ai = (r: Row) => r.sender === kinId || ["ai", "kindroid", "assistant"].includes(String(r.sender_type ?? r.sender ?? "").toLowerCase());
  const ordered = rows.filter(r => Number.isFinite(time(r))).sort((a,b) => time(a)-time(b));
  const hits = ordered.map((r,i) => ({r,i})).filter(({r}) => user(r) &&
    typeof rowText(r) === "string" && Math.abs(time(r)-sentAt) <= 10*60_000 && matches(rowText(r)!,expected));
  if (hits.length !== 1) return null;
  const next = ordered[hits[0].i+1];
  if (!next || user(next) || !ai(next) || typeof rowText(next) !== "string" ||
      !rowText(next)!.trim() || /^<<(?:HTTP_)?ERROR>>/.test(rowText(next)!.trim()) ||
      time(next) < time(hits[0].r) || time(next) > sentAt+30*60_000) return null;
  return {text:rowText(next)!.trim(), timestamp:time(next), id:rowKey(next)};
}

// Explicit, short-lived operational recovery only. No generation or replay.
// Read the provider using the existing server-side credential; do not log text.
export async function recoverConfiguredKindroidDms() {
  const raw = process.env.ECHO_KINDROID_DM_RECOVERY_TARGETS;
  const key = process.env.ECHO_KINDROID_API_KEY;
  if (!raw || !key) return;
  let targets: Target[];
  try { targets = JSON.parse(raw); } catch { return; }
  if (!Array.isArray(targets) || targets.length > 5) return;
  for (const target of targets) {
    try {
      if (!target || !target.ownerId || !target.universeId || !target.characterId || !target.messageId ||
          !Number.isFinite(Date.parse(target.expiresAt)) || Date.parse(target.expiresAt) < Date.now()) continue;
      const [u] = await db.select().from(echoUniversesTable).where(and(
        eq(echoUniversesTable.ownerId,target.ownerId),eq(echoUniversesTable.universeId,target.universeId))).limit(1);
      if (!u || u.archivedAt || u.deletedAt) continue;
      const parsed = SaveUniverseBody.safeParse({state:u.state,expectedRevision:u.revision});
      if (!parsed.success) continue;
      const state = parsed.data.state;
      const incoming = state.messages.find(m=>m.id===target.messageId);
      if (!incoming || !incoming.text.trim() || incoming.recipientId!==target.characterId ||
          incoming.senderId!==state.primaryCharacterId) continue;
      const opportunity = {situation:"dm",recipientId:incoming.senderId,messageId:incoming.id} as Opportunity;
      const fingerprint = incomingDmFingerprint(incoming);
      if (!canCommitKindroidOwnerReply(state,target.characterId,opportunity,fingerprint)) continue;
      const link = await db.execute(sql`SELECT kin_id FROM echo_kindroid_character_links WHERE owner_id=${target.ownerId} AND universe_id=${target.universeId} AND character_id=${target.characterId} AND enabled=true`);
      const kinId = link.rows[0]?.kin_id;
      if (typeof kinId !== "string") continue;
      const sentAt = new Date(incoming.createdAt).getTime();
      const rows: Row[] = [];
      // Cursor uses provider timestamps; try both documented numeric representations
      // conservatively, then only accept a unique exact turn in the time window.
      for (const start of [Math.floor((sentAt-10*60_000)/1000), sentAt-10*60_000, undefined]) {
        let cursor = start;
        for (let page=0;page<3;page++) {
          const url = new URL("https://api.kindroid.ai/v1/get-chat-messages");
          url.searchParams.set("ai_id",kinId);url.searchParams.set("limit","100");
          if (cursor !== undefined) url.searchParams.set("start_after_timestamp",String(cursor));
          const response = await fetch(url,{headers:{Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(15000)});
          if (!response.ok) { await response.body?.cancel(); console.info("KINDROID_DM_RECOVERY", {characterId:target.characterId,status:"provider_error",providerStatus:response.status}); break; }
          const data = await response.json() as {messages?:Row[];pagination?:{hasMore?:boolean;lastTimestamp?:number}};
          const pageRows = Array.isArray(data) ? data as Row[] : data.messages;
          if (!Array.isArray(pageRows)) break;
          console.info("KINDROID_DM_RECOVERY_HISTORY",{characterId:target.characterId,count:pageRows.length,fields:pageRows[0]?Object.keys(pageRows[0]):[],matches:pageRows.filter(r=>typeof rowText(r)==="string"&&matches(rowText(r)!,incoming.text)).length,validTimes:pageRows.filter(r=>Number.isFinite(time(r))).length});
          rows.push(...pageRows);
          if (originalKindroidReply([...new Map(rows.map(r=>[rowKey(r),r])).values()],incoming.text,kinId,sentAt)) break;
          const next = data.pagination?.lastTimestamp;
          if (!data.pagination?.hasMore || typeof next!=="number" || (cursor !== undefined && next<=cursor)) break;
          cursor=next;
        }
        if (originalKindroidReply([...new Map(rows.map(r=>[rowKey(r),r])).values()],incoming.text,kinId,sentAt)) break;
      }
      const reply = originalKindroidReply([...new Map(rows.map(r=>[rowKey(r),r])).values()],incoming.text,kinId,sentAt);
      if (!reply) { console.info("KINDROID_DM_RECOVERY",{characterId:target.characterId,status:"no_verified_reply"}); continue; }
      const committed = await db.transaction(async tx=>{
        const [fresh] = await tx.select().from(echoUniversesTable).where(and(
          eq(echoUniversesTable.ownerId,target.ownerId),eq(echoUniversesTable.universeId,target.universeId))).for("update").limit(1);
        if (!fresh || fresh.archivedAt || fresh.deletedAt) return false;
        const check = SaveUniverseBody.safeParse({state:fresh.state,expectedRevision:fresh.revision});
        if (!check.success || !canCommitKindroidOwnerReply(check.data.state,target.characterId,opportunity,fingerprint)) return false;
        const blocked = await tx.execute(sql`SELECT 1 FROM echo_dm_request_decisions WHERE owner_id=${target.ownerId} AND universe_id=${target.universeId} AND actor_id=${incoming.senderId} AND sender_id=${target.characterId} AND status='blocked' LIMIT 1`);
        if (blocked.rows.length) return false;
        const currentLink=await tx.execute(sql`SELECT 1 FROM echo_kindroid_character_links WHERE owner_id=${target.ownerId} AND universe_id=${target.universeId} AND character_id=${target.characterId} AND kin_id=${kinId} AND enabled=true`);
        if(!currentLink.rows.length)return false;
        const result = applyAutonomyDecision(check.data.state,target.characterId,opportunity,
          {action:"draft",situation:"dm",text:reply.text,reason:"Recovered original Kindroid reply",suggestedDelayMinutes:0,contextSections:[]},
          new Date(Math.max(sentAt+1,reply.timestamp)));
        if (!result.changed) return false;
        const [saved] = await tx.update(echoUniversesTable).set({state:repairUniverseJson(result.state as unknown as Record<string,unknown>),revision:sql`${echoUniversesTable.revision}+1`,updatedAt:new Date()}).where(and(
          eq(echoUniversesTable.ownerId,target.ownerId),eq(echoUniversesTable.universeId,target.universeId),eq(echoUniversesTable.revision,fresh.revision))).returning({revision:echoUniversesTable.revision});
        return !!saved;
      });
      console.info("KINDROID_DM_RECOVERY",{characterId:target.characterId,status:committed?"recovered":"not_committed"});
    } catch (error) { console.warn("KINDROID_DM_RECOVERY",{characterId:target?.characterId,status:"failed",kind:error instanceof Error?error.name:"unknown"}); }
  }
}
