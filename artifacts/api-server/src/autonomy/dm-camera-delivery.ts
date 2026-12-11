import { and, eq, sql } from "drizzle-orm";
import { db, echoUniversesTable } from "@workspace/db";
import { SaveUniverseBody } from "@workspace/api-zod";
import { spendCredits, refundCredits } from "../lib/creditWallet";
import { canGenerateImages } from "../lib/imageGenerationAccess";
import { paidImageGenerationActivated } from "../lib/imageGenerationActivation";
import { generateCharacterImage } from "../lib/imageGenerationService";
import { buildCharacterImagePrompt } from "../lib/imagePromptBuilder";
import { cameraScene } from "./dm-camera-policy";
import { existingPhotoIntent,selectExistingChatPhoto } from "./dm-gallery-selection";
import { loadChatPhotoChoices,claimChatPhoto } from "../lib/chat-photo-choices";
import { isAutonomyLiveExecutionEnabled,isAutonomyOwnerAuthorized } from "./constants";
import { orderedBridgeKinId } from "../ai-engine/echo-bridge-dm";
import { createHash } from "node:crypto";

export async function deliverNarratedDmPhoto(input: {
  ownerId: string; universeId: string; characterId: string; messageId: string;
}) {
  if (process.env.ECHO_NARRATED_DM_PHOTOS_OWNER_ID !== input.ownerId || !isAutonomyLiveExecutionEnabled() || !isAutonomyOwnerAuthorized(input.ownerId)) return;
  const { ownerId, universeId, characterId, messageId } = input;
  const scope = and(eq(echoUniversesTable.ownerId, ownerId), eq(echoUniversesTable.universeId, universeId));
  const [universe] = await db.select().from(echoUniversesTable).where(scope).limit(1);
  if (!universe || universe.archivedAt || universe.deletedAt || (universe.state as {settings?:{autonomyPaused?:boolean}})?.settings?.autonomyPaused) return;
  const parsed = SaveUniverseBody.shape.state.safeParse(universe.state);
  if (!parsed.success) return;
  const sender = parsed.data.characters.find(character => character.id === characterId && !character.archived);
  const message = parsed.data.messages.find(item => item.id === messageId && item.senderId === characterId &&
    item.recipientId === parsed.data.primaryCharacterId && item.origin === "autonomy");
  if (!sender || !message || message.storyId || message.historyOnly || message.hiddenForIds?.includes(message.recipientId) || message.attachments?.some(item => item.type === "image")) return;
  const existing = existingPhotoIntent(message.text);
  const scene = existing ? null : cameraScene(message.text);
  if (!existing && !scene) return;
  const linked = await db.execute(sql`SELECT 1 FROM echo_kindroid_character_links k JOIN echo_ai_autonomy_owners o ON o.owner_id=k.owner_id
    JOIN echo_ai_autonomy_characters c ON c.owner_id=k.owner_id AND c.universe_id=k.universe_id AND c.character_id=k.character_id
    WHERE k.owner_id=${ownerId} AND k.universe_id=${universeId} AND k.character_id=${characterId} AND k.enabled=true
    AND o.kill_switch_engaged=false AND c.direct_reply_enabled=true
    AND NOT EXISTS(SELECT 1 FROM echo_dm_request_decisions d WHERE d.owner_id=k.owner_id AND d.universe_id=k.universe_id AND d.actor_id=${message.recipientId} AND d.sender_id=k.character_id AND d.status='blocked')
    AND NOT EXISTS(SELECT 1 FROM echo_character_blocks b WHERE b.blocker_owner_id=k.owner_id AND b.blocked_owner_id=k.owner_id AND b.blocker_universe_id=k.universe_id AND b.blocked_universe_id=k.universe_id AND ((b.blocker_character_id=k.character_id AND b.blocked_character_id=${message.recipientId}) OR (b.blocker_character_id=${message.recipientId} AND b.blocked_character_id=k.character_id))) LIMIT 1`);
  if (!linked.rows.length) return;
  const preferences=await db.execute(sql`SELECT gallery_enabled,generation_enabled FROM echo_character_camera_preferences WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId}`);
  if(existing){
    if(preferences.rows[0]?.gallery_enabled!==true)return;
    const used=new Set(parsed.data.messages.filter(m=>m.senderId===characterId&&m.recipientId===message.recipientId).flatMap(m=>(m.attachments??[]).filter(a=>a.type==="image").map(a=>a.url)));
    const selected=selectExistingChatPhoto(existing,await loadChatPhotoChoices(ownerId,universeId,characterId,parsed.data,[message.recipientId],used));
    if(!selected)return;
    await db.transaction(async tx=>{
      const [fresh]=await tx.select().from(echoUniversesTable).where(scope).for("update").limit(1);
      if(!fresh||fresh.archivedAt||fresh.deletedAt||(fresh.state as {settings?:{autonomyPaused?:boolean}})?.settings?.autonomyPaused)return;
      const current=SaveUniverseBody.shape.state.safeParse(fresh.state);if(!current.success)return;
      const target=current.data.messages.find(m=>m.id===messageId&&m.senderId===characterId&&m.recipientId===current.data.primaryCharacterId&&m.origin==="autonomy");
      if(!target||target.text!==message.text||target.storyId||target.historyOnly||target.hiddenForIds?.includes(target.recipientId)||target.attachments?.some(a=>a.type==="image"))return;
      const permission=await tx.execute(sql`SELECT 1 FROM echo_character_camera_preferences p JOIN echo_kindroid_character_links k ON k.owner_id=p.owner_id AND k.universe_id=p.universe_id AND k.character_id=p.character_id JOIN echo_ai_autonomy_owners o ON o.owner_id=p.owner_id JOIN echo_ai_autonomy_characters c ON c.owner_id=p.owner_id AND c.universe_id=p.universe_id AND c.character_id=p.character_id WHERE p.owner_id=${ownerId} AND p.universe_id=${universeId} AND p.character_id=${characterId} AND p.gallery_enabled=true AND k.enabled=true AND o.kill_switch_engaged=false AND c.direct_reply_enabled=true AND NOT EXISTS(SELECT 1 FROM echo_dm_request_decisions d WHERE d.owner_id=p.owner_id AND d.universe_id=p.universe_id AND d.actor_id=${target.recipientId} AND d.sender_id=p.character_id AND d.status='blocked') FOR SHARE OF p,k,o,c`);
      if(!permission.rows.length)return;
      const usedNow=new Set(current.data.messages.filter(m=>m.senderId===characterId&&m.recipientId===target.recipientId).flatMap(m=>(m.attachments??[]).filter(a=>a.type==="image").map(a=>a.url)));
      const candidate=selectExistingChatPhoto(existing,await loadChatPhotoChoices(ownerId,universeId,characterId,current.data,[target.recipientId],usedNow,tx));
      if(candidate?.id!==selected.id)return;
      const photo=await claimChatPhoto(tx,ownerId,universeId,characterId,current.data,selected.id,[target.recipientId],usedNow);
      if(!photo)return;
      const raw=fresh.state as Record<string,unknown>,messages=raw.messages as Array<Record<string,unknown>>;
      await tx.update(echoUniversesTable).set({state:{...raw,messages:messages.map(m=>m.id===messageId?{...m,attachments:[...(Array.isArray(m.attachments)?m.attachments:[]),{...photo,id:"camera-"+messageId}]}:m)},revision:sql`${echoUniversesTable.revision}+1`,updatedAt:new Date()}).where(scope);
    });
    return;
  }
  if(!scene||preferences.rows[0]?.generation_enabled!==true||!canGenerateImages(ownerId)||!paidImageGenerationActivated()||!process.env.FAL_KEY)return;
  const reserved = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${ownerId}), 482906)`);
    const count = await tx.execute(sql`SELECT count(*)::int AS attempts FROM echo_dm_camera_attempts
      WHERE owner_id=${ownerId} AND created_at >= now() - interval '24 hours'`);
    if (Number(count.rows[0]?.attempts) >= 1) return false;
    const attempt = await tx.execute(sql`INSERT INTO echo_dm_camera_attempts(owner_id, universe_id, message_id)
      VALUES (${ownerId}, ${universeId}, ${messageId}) ON CONFLICT DO NOTHING RETURNING message_id`);
    return attempt.rows.length === 1;
  });
  if (!reserved) return;

  const selfie = /\bselfie\b/i.test(scene);
  const reference = selfie ? [sender.avatar, ...(sender.identity?.referenceImages ?? [])]
    .find(path => typeof path === "string" && /^\/objects\/(?:uploads|r2)\/[0-9a-f-]{36}$/i.test(path)) : undefined;
  const instruction = selfie
    ? "Create the actual candid phone selfie narrated by the sender. Show the resulting photograph, not a phone UI."
    : "Create the resulting candid photograph, from the photographer's point of view. Keep the photographer out of frame.";
  const prompt = selfie
    ? buildCharacterImagePrompt({ name: sender.name, scene: instruction + "\n" + scene, style: "phone", identity: sender.identity ?? {} })
    : instruction + "\n" + scene;

  if(selfie&&!reference)return; // No identity-free selfie generation.
  const operationKey="dm-camera:"+createHash("sha256").update(JSON.stringify([ownerId,universeId,messageId])).digest("hex");
  const charge = await spendCredits(ownerId, "photo", 1, operationKey);
  if (!charge.charged) return;
  let delivered = false;
  try {
    const generated = await generateCharacterImage({ ownerId, universeId, characterId,
      preparedPrompt: prompt, style: "phone", referencePaths: reference ? [reference] : [] });
    delivered = await db.transaction(async tx => {
      const [fresh] = await tx.select().from(echoUniversesTable).where(scope).for("update").limit(1);
      if (!fresh || fresh.archivedAt || fresh.deletedAt || (fresh.state as {settings?:{autonomyPaused?:boolean}})?.settings?.autonomyPaused) return false;
      const current = SaveUniverseBody.shape.state.safeParse(fresh.state);
      if (!current.success) return false;
      const target = current.data.messages.find(item => item.id === messageId && item.senderId === characterId &&
        item.recipientId === message.recipientId && item.origin === "autonomy");
      if (!target || target.text!==message.text || target.storyId || target.historyOnly || target.hiddenForIds?.includes(target.recipientId) || target.attachments?.some(item => item.type === "image") ||
        !current.data.characters.some(c=>c.id===characterId&&!c.archived)) return false;
      const permission=await tx.execute(sql`SELECT 1 FROM echo_kindroid_character_links k JOIN echo_ai_autonomy_owners o ON o.owner_id=k.owner_id JOIN echo_ai_autonomy_characters c ON c.owner_id=k.owner_id AND c.universe_id=k.universe_id AND c.character_id=k.character_id WHERE k.owner_id=${ownerId} AND k.universe_id=${universeId} AND k.character_id=${characterId} AND k.enabled=true AND o.kill_switch_engaged=false AND c.direct_reply_enabled=true AND NOT EXISTS(SELECT 1 FROM echo_dm_request_decisions d WHERE d.owner_id=k.owner_id AND d.universe_id=k.universe_id AND d.actor_id=${target.recipientId} AND d.sender_id=k.character_id AND d.status='blocked') AND NOT EXISTS(SELECT 1 FROM echo_character_blocks b WHERE b.blocker_owner_id=k.owner_id AND b.blocked_owner_id=k.owner_id AND b.blocker_universe_id=k.universe_id AND b.blocked_universe_id=k.universe_id AND ((b.blocker_character_id=k.character_id AND b.blocked_character_id=${target.recipientId}) OR (b.blocker_character_id=${target.recipientId} AND b.blocked_character_id=k.character_id))) LIMIT 1`);
      if(!permission.rows.length)return false;
      const optIn=await tx.execute(sql`SELECT 1 FROM echo_character_camera_preferences WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND generation_enabled=true FOR SHARE`);
      if(!optIn.rows.length)return false;
      const attachment = { id: `camera-${messageId}`, type: "image" as const, url: generated.objectPath, mimeType: generated.mimeType };
      const raw=fresh.state as Record<string,unknown>;
      const messages=raw.messages as Array<Record<string,unknown>>;
      const state = { ...raw, messages: messages.map(item => item.id === messageId ? { ...item, attachments: [...(Array.isArray(item.attachments)?item.attachments:[]), attachment] } : item) };
      await tx.update(echoUniversesTable).set({ state, revision: sql`${echoUniversesTable.revision} + 1`, updatedAt: new Date() }).where(scope);
      await tx.execute(sql`INSERT INTO echo_character_gallery(owner_id,universe_id,character_id,media_ref,description,placement,reserved,reusable,used_count,last_used_at,vision_status) VALUES(${ownerId},${universeId},${characterId},${generated.objectPath},${scene.slice(0,500)},'chat',false,false,1,now(),'pending')`);
      return true;
    });
  } finally {
    if (!delivered) await refundCredits(ownerId, operationKey).catch(() => undefined);
  }
}

/** Independent worker: only fresh, actually committed native replies in the
 * explicit owner/cutover scope. A persisted attempt is never automatically
 * replayed after an ambiguous paid request or process restart. */
export async function scanNarratedNativeDmPhotos(){
 const ownerId=process.env.ECHO_NARRATED_DM_PHOTOS_OWNER_ID;
 const cutover=Date.parse(process.env.ECHO_NARRATED_NATIVE_PHOTOS_CUTOVER_AT??"");
 if(!ownerId||!Number.isFinite(cutover)||!isAutonomyLiveExecutionEnabled()||!isAutonomyOwnerAuthorized(ownerId))return;
 const rows=await db.execute(sql`SELECT u.universe_id,m->>'id' AS message_id,m->>'senderId' AS character_id,m->>'text' AS body
 FROM echo_universes u CROSS JOIN LATERAL jsonb_array_elements(u.state->'messages') m
 JOIN echo_character_camera_preferences p ON p.owner_id=u.owner_id AND p.universe_id=u.universe_id AND p.character_id=m->>'senderId' AND (p.gallery_enabled OR p.generation_enabled)
 WHERE u.owner_id=${ownerId} AND u.universe_id='primary' AND u.archived_at IS NULL AND u.deleted_at IS NULL
 AND coalesce(u.state->'settings'->>'autonomyPaused','false')<>'true'
 AND m->>'origin'='autonomy' AND m->>'recipientId'=u.state->>'primaryCharacterId'
 AND m->>'id' LIKE 'bridge_reply_%' AND m->>'storyId' IS NULL
 AND (m->>'createdAt')::timestamptz >= greatest(${new Date(cutover).toISOString()}::timestamptz,now()-interval '30 minutes')
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(m->'attachments','[]'::jsonb)) a WHERE a->>'type'='image')
 AND NOT EXISTS(SELECT 1 FROM echo_dm_camera_attempts a WHERE a.owner_id=u.owner_id AND a.universe_id=u.universe_id AND a.message_id=m->>'id')
 ORDER BY (m->>'createdAt')::timestamptz DESC LIMIT 30`);
 for(const r of rows.rows){
  const characterId=String(r.character_id),universeId=String(r.universe_id);
  if(!orderedBridgeKinId({ownerId,universeId,characterId})||typeof r.body!=="string"||(!cameraScene(r.body)&&!existingPhotoIntent(r.body)))continue;
  await deliverNarratedDmPhoto({ownerId,universeId,characterId,messageId:String(r.message_id)});
  break;
 }
}
