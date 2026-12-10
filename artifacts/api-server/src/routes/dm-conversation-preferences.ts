import { Router, type IRouter } from "express";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, echoUniversesTable, echoMediaTable } from "@workspace/db";
import { requireAuth } from "../middlewares/requireAuth";

const identifier = z.string().min(1).max(120);
const preferences = z.object({
  style: z.enum(["natural", "narrative", "mixed"]),
  responseTiming: z.enum(["realistic", "instant"]),
  responseLength: z.enum(["short", "balanced", "detailed"]),
  autonomousInitiative: z.boolean(),
}).strict();
const scope = z.object({ universeId: identifier.default("primary"), characterId: identifier });
const defaults = { style: "natural", responseTiming: "realistic", responseLength: "balanced", autonomousInitiative: true };
export const dmConversationPreferencesRouter: IRouter = Router();
dmConversationPreferencesRouter.use("/dm/conversation-preferences", requireAuth);
dmConversationPreferencesRouter.use("/dm/appearance", requireAuth);
dmConversationPreferencesRouter.use("/dm/inbox-notes", requireAuth);

async function ownsCharacter(ownerId: string, universeId: string, characterId: string): Promise<boolean> {
  const [universe] = await db.select({ state: echoUniversesTable.state, archivedAt: echoUniversesTable.archivedAt, deletedAt: echoUniversesTable.deletedAt })
    .from(echoUniversesTable).where(and(eq(echoUniversesTable.ownerId, ownerId), eq(echoUniversesTable.universeId, universeId))).limit(1);
  if (!universe || universe.archivedAt || universe.deletedAt) return false;
  const state = universe.state as { characters?: Array<{ id: string; archived?: boolean }> } | null;
  return !!state?.characters?.some(c => c.id === characterId && !c.archived);
}

dmConversationPreferencesRouter.get("/dm/conversation-preferences", async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const parsed = scope.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "INVALID_QUERY" }); return; }
  const { universeId, characterId } = parsed.data;
  try {
    if (!await ownsCharacter(req.userId!, universeId, characterId)) { res.status(403).json({ error: "CHARACTER_NOT_ACCESSIBLE" }); return; }
    const result = await db.execute(sql`SELECT preferences FROM echo_dm_conversation_preferences WHERE owner_id = ${req.userId!} AND universe_id = ${universeId} AND character_id = ${characterId} LIMIT 1`);
    const saved = result.rows[0]?.preferences;
    const valid = preferences.safeParse(saved && typeof saved === "object" ? Object.fromEntries(Object.entries(saved).filter(([key]) => ["style","responseTiming","responseLength","autonomousInitiative"].includes(key))) : saved);
    if (valid.success) { res.json({ preferences: valid.data, inherited: false }); return; }
    res.json({ preferences: defaults, inherited: false });
  } catch (error) {
    console.error("DM preferences operation failed", error);
    res.status(503).json({ error: "DM_PREFERENCES_UNAVAILABLE" });
  }
});

dmConversationPreferencesRouter.put("/dm/conversation-preferences", async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const parsed = scope.extend({ preferences }).strict().safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "INVALID_DM_PREFERENCES" }); return; }
  const { universeId, characterId } = parsed.data;
  try {
    if (!await ownsCharacter(req.userId!, universeId, characterId)) { res.status(403).json({ error: "CHARACTER_NOT_ACCESSIBLE" }); return; }
    const payload = JSON.stringify(parsed.data.preferences);
    await db.execute(sql`INSERT INTO echo_dm_conversation_preferences (owner_id, universe_id, character_id, preferences)
      VALUES (${req.userId!}, ${universeId}, ${characterId}, ${payload}::jsonb)
      ON CONFLICT (owner_id, universe_id, character_id) DO UPDATE SET preferences = COALESCE(echo_dm_conversation_preferences.preferences,'{}'::jsonb) || EXCLUDED.preferences, updated_at = now()`);
    res.json({ preferences: parsed.data.preferences });
  } catch (error) {
    console.error("DM preferences operation failed", error);
    res.status(503).json({ error: "DM_PREFERENCES_UNAVAILABLE" });
  }
});

const dmPermissionPayload = scope.extend({
  enabled: z.boolean(),
  allowedPeerIds: z.array(identifier).max(100),
}).strict();
dmConversationPreferencesRouter.get("/dm/character-permissions", requireAuth, async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const parsed = scope.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "INVALID_QUERY" }); return; }
  const { universeId, characterId } = parsed.data;
  try {
    if (!await ownsCharacter(req.userId!, universeId, characterId)) { res.status(403).json({ error: "CHARACTER_NOT_ACCESSIBLE" }); return; }
    const rows = await db.execute(sql`SELECT enabled, allowed_peer_ids FROM echo_character_dm_permissions
      WHERE owner_id = ${req.userId!} AND universe_id = ${universeId} AND character_id = ${characterId} LIMIT 1`);
    const row = rows.rows[0];
    res.json({ enabled: row?.enabled === true, allowedPeerIds: Array.isArray(row?.allowed_peer_ids) ? row.allowed_peer_ids : [] });
  } catch { res.status(503).json({ error: "CHARACTER_PERMISSIONS_UNAVAILABLE" }); }
});
dmConversationPreferencesRouter.put("/dm/character-permissions", requireAuth, async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const parsed = dmPermissionPayload.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "INVALID_CHARACTER_PERMISSIONS" }); return; }
  const { universeId, characterId, enabled, allowedPeerIds } = parsed.data;
  try {
    if (!await ownsCharacter(req.userId!, universeId, characterId)) { res.status(403).json({ error: "CHARACTER_NOT_ACCESSIBLE" }); return; }
    const [universe] = await db.select({ state: echoUniversesTable.state }).from(echoUniversesTable)
      .where(and(eq(echoUniversesTable.ownerId, req.userId!), eq(echoUniversesTable.universeId, universeId))).limit(1);
    const state = universe?.state as { characters?: Array<{ id: string; archived?: boolean }> } | null;
    const validPeers = new Set((state?.characters ?? []).filter(peer => !peer.archived && peer.id !== characterId).map(peer => peer.id));
    if (allowedPeerIds.some(id => !validPeers.has(id)) || new Set(allowedPeerIds).size !== allowedPeerIds.length) {
      res.status(400).json({ error: "INVALID_PEER_SELECTION" }); return;
    }
    const json = JSON.stringify(allowedPeerIds);
    await db.execute(sql`INSERT INTO echo_character_dm_permissions (owner_id, universe_id, character_id, enabled, allowed_peer_ids)
      VALUES (${req.userId!}, ${universeId}, ${characterId}, ${enabled}, ${json}::jsonb)
      ON CONFLICT (owner_id, universe_id, character_id)
      DO UPDATE SET enabled = EXCLUDED.enabled, allowed_peer_ids = EXCLUDED.allowed_peer_ids, updated_at = now()`);
    res.json({ enabled, allowedPeerIds });
  } catch { res.status(503).json({ error: "CHARACTER_PERMISSIONS_UNAVAILABLE" }); }
});

const appearance = z.object({
  background:z.enum(["none","dark","rose","violet","blue","photo"]),
  opacity:z.number().int().min(0).max(100),
  layout:z.enum(["chat","narrative"]),
  image:z.string().regex(new RegExp("^/objects/(?:uploads|r2)/[0-9a-f-]{36}$","i")).optional(),
}).strict().refine(value=>value.background!=="photo" || !!value.image);
const defaultAppearance={background:"none",opacity:35,layout:"chat"};
// Identity-scoped wallpapers live alongside the legacy appearance, without changing the
// preference table's primary key or overwriting AI conversation preferences.
const appearanceScope=scope.extend({identityId:identifier});
async function validAppearancePair(ownerId:string,universeId:string,identityId:string,characterId:string){
 if(identityId===characterId)return false;
 return (await ownsCharacter(ownerId,universeId,identityId)) && (await ownsCharacter(ownerId,universeId,characterId));
}
dmConversationPreferencesRouter.get("/dm/appearance",async(req,res)=>{
 res.setHeader("Cache-Control","private, no-store");
 const parsed=appearanceScope.safeParse(req.query);
 if(!parsed.success){res.status(400).json({error:"INVALID_QUERY"});return;}
 const {universeId,characterId,identityId}=parsed.data;
 try{
  if(!await validAppearancePair(req.userId!,universeId,identityId,characterId)){res.status(403).json({error:"CHARACTER_NOT_ACCESSIBLE"});return;}
  const result=await db.execute(sql`SELECT preferences->'appearanceByIdentity'->${identityId} AS appearance FROM echo_dm_conversation_preferences WHERE owner_id=${req.userId!} AND universe_id=${universeId} AND character_id=${characterId} LIMIT 1`);
  const validated=appearance.safeParse(result.rows[0]?.appearance);
  if(validated.success){res.json({appearance:validated.data});return;}
  // Read-only migration fallback: only the universe's original persona sees old wallpapers.
  // Other identities must never inherit a legacy conversation background.
  const [universe]=await db.select({state:echoUniversesTable.state}).from(echoUniversesTable)
   .where(and(eq(echoUniversesTable.ownerId,req.userId!),eq(echoUniversesTable.universeId,universeId))).limit(1);
  const originalId=(universe?.state as {characters?:Array<{id:string}>}|null)?.characters?.[0]?.id;
  if(identityId===originalId){
   const legacy=await db.execute(sql`SELECT preferences->'appearance' AS appearance FROM echo_dm_conversation_preferences WHERE owner_id=${req.userId!} AND universe_id=${universeId} AND character_id=${characterId} LIMIT 1`);
   const previous=appearance.safeParse(legacy.rows[0]?.appearance);
   if(previous.success){res.json({appearance:previous.data,inherited:true});return;}
  }
  res.json({appearance:defaultAppearance});
 }catch(error){console.error("[dm-appearance] read failed",error);res.status(503).json({error:"DM_APPEARANCE_UNAVAILABLE"});}
});
dmConversationPreferencesRouter.put("/dm/appearance",async(req,res)=>{
 res.setHeader("Cache-Control","private, no-store");
 const parsed=appearanceScope.extend({appearance}).strict().safeParse(req.body);
 if(!parsed.success){res.status(400).json({error:"INVALID_DM_APPEARANCE"});return;}
 const {universeId,characterId,identityId}=parsed.data;
 try{
  if(!await validAppearancePair(req.userId!,universeId,identityId,characterId)){res.status(403).json({error:"CHARACTER_NOT_ACCESSIBLE"});return;}
  if(parsed.data.appearance.image){
   const [owned]=await db.select({objectPath:echoMediaTable.objectPath}).from(echoMediaTable)
    .where(and(eq(echoMediaTable.ownerId,req.userId!),eq(echoMediaTable.objectPath,parsed.data.appearance.image))).limit(1);
   if(!owned){res.status(403).json({error:"WALLPAPER_NOT_OWNED"});return;}
  }
  const payload=JSON.stringify(parsed.data.appearance);
  await db.execute(sql`INSERT INTO echo_dm_conversation_preferences(owner_id,universe_id,character_id,preferences)
   VALUES(${req.userId!},${universeId},${characterId},jsonb_build_object('appearanceByIdentity',jsonb_build_object(${identityId}::text,${payload}::jsonb)))
   ON CONFLICT(owner_id,universe_id,character_id) DO UPDATE SET
   preferences=jsonb_set(COALESCE(echo_dm_conversation_preferences.preferences,'{}'::jsonb),'{appearanceByIdentity}',COALESCE(echo_dm_conversation_preferences.preferences->'appearanceByIdentity','{}'::jsonb) || jsonb_build_object(${identityId}::text,${payload}::jsonb),true),updated_at=now()`);
  res.json({appearance:parsed.data.appearance});
 }catch(error){console.error("[dm-appearance] save failed",error);res.status(503).json({error:"DM_APPEARANCE_UNAVAILABLE"});}
});

const noteScope=z.object({universeId:identifier.default("primary"),actorId:identifier}).strict();
async function noteState(ownerId:string,universeId:string,actorId:string){
 const [u]=await db.select({state:echoUniversesTable.state,archivedAt:echoUniversesTable.archivedAt,deletedAt:echoUniversesTable.deletedAt}).from(echoUniversesTable).where(and(eq(echoUniversesTable.ownerId,ownerId),eq(echoUniversesTable.universeId,universeId))).limit(1);
 const s=u?.state as {characters?:Array<{id:string;archived?:boolean}>;follows?:Record<string,string[]>}|undefined;
 if(!u||u.archivedAt||u.deletedAt||!s?.characters?.some(c=>c.id===actorId&&!c.archived))return null;
 const peers=new Set(s.follows?.[actorId]??[]);
 return s.characters.filter(c=>!c.archived&&(c.id===actorId||(peers.has(c.id)&&(s.follows?.[c.id]??[]).includes(actorId)))).map(c=>c.id);
}
dmConversationPreferencesRouter.get("/dm/inbox-notes",async(req,res)=>{
 res.setHeader("Cache-Control","private, no-store");
 const p=noteScope.safeParse(req.query);if(!p.success){res.status(400).json({error:"INVALID_NOTE_SCOPE"});return;}
 try{
  const {universeId,actorId}=p.data;const allowed=await noteState(req.userId!,universeId,actorId);
  if(!allowed){res.status(403).json({error:"CHARACTER_NOT_ACCESSIBLE"});return;}
  const r=await db.execute(sql`SELECT character_id,preferences->'inboxNote' AS note FROM echo_dm_conversation_preferences WHERE owner_id=${req.userId!} AND universe_id=${universeId} AND preferences ? 'inboxNote'`);
  const notes=r.rows.flatMap(row=>{
   if(typeof row.character_id!=="string"||!allowed.includes(row.character_id))return [];
   const n=z.object({text:z.string().min(1).max(60),at:z.number().int()}).safeParse(row.note);
   return n.success&&n.data.at>Date.now()-86400000&&n.data.at<=Date.now()? [{actorId:row.character_id,...n.data}]:[];
  }).sort((a,b)=>b.at-a.at);
  res.json({notes});
 }catch{res.status(503).json({error:"INBOX_NOTES_UNAVAILABLE"});}
});
dmConversationPreferencesRouter.put("/dm/inbox-notes",async(req,res)=>{
 res.setHeader("Cache-Control","private, no-store");
 const p=noteScope.extend({text:z.string().trim().max(60)}).strict().safeParse(req.body);
 if(!p.success){res.status(400).json({error:"INVALID_NOTE"});return;}
 try{
  const {universeId,actorId,text}=p.data;
  if(!await noteState(req.userId!,universeId,actorId)){res.status(403).json({error:"CHARACTER_NOT_ACCESSIBLE"});return;}
  const note=text?{text,at:Date.now()}:null;
  await db.execute(sql`INSERT INTO echo_dm_conversation_preferences(owner_id,universe_id,character_id,preferences) VALUES(${req.userId!},${universeId},${actorId},jsonb_build_object('inboxNote',${JSON.stringify(note)}::jsonb)) ON CONFLICT(owner_id,universe_id,character_id) DO UPDATE SET preferences=jsonb_set(COALESCE(echo_dm_conversation_preferences.preferences,'{}'::jsonb),'{inboxNote}',${JSON.stringify(note)}::jsonb,true),updated_at=now()`);
  res.json({note});
 }catch{res.status(503).json({error:"INBOX_NOTE_SAVE_FAILED"});}
});

dmConversationPreferencesRouter.get("/dm/inbox-notes/autonomy",async(req,res)=>{
 const p=noteScope.safeParse(req.query);res.setHeader("Cache-Control","private, no-store");
 if(!p.success){res.status(400).json({error:"INVALID_NOTE_SCOPE"});return;}
 const {universeId,actorId}=p.data;
 try{
 const allowed=await db.execute(sql`SELECT 1 FROM echo_universes WHERE owner_id=${req.userId!} AND universe_id=${universeId} AND archived_at IS NULL AND deleted_at IS NULL AND state->>'currentCharacterId'=${actorId} AND state->>'primaryCharacterId'<>${actorId}`);
 if(!allowed.rows.length||!await ownsCharacter(req.userId!,universeId,actorId)){res.status(403).json({error:"CHARACTER_NOT_ACCESSIBLE"});return;}
 const r=await db.execute(sql`SELECT preferences->'inboxNoteAuto' AS enabled FROM echo_dm_conversation_preferences WHERE owner_id=${req.userId!} AND universe_id=${universeId} AND character_id=${actorId}`);
 res.json({enabled:r.rows[0]?.enabled===true,available:universeId==="primary"&&process.env.ECHO_INBOX_NOTES_AUTONOMY_ENABLED==="true"&&req.userId===process.env.ECHO_BRIDGE_DM_OWNER_ID});
 }catch{res.status(503).json({error:"NOTE_AUTONOMY_UNAVAILABLE"});}
});
dmConversationPreferencesRouter.put("/dm/inbox-notes/autonomy",async(req,res)=>{
 const p=noteScope.extend({enabled:z.boolean()}).strict().safeParse(req.body);
 if(!p.success){res.status(400).json({error:"INVALID_NOTE_AUTONOMY"});return;}
 const {universeId,actorId,enabled}=p.data;
 try{
 const allowed=await db.execute(sql`SELECT 1 FROM echo_universes WHERE owner_id=${req.userId!} AND universe_id=${universeId} AND archived_at IS NULL AND deleted_at IS NULL AND state->>'currentCharacterId'=${actorId} AND state->>'primaryCharacterId'<>${actorId}`);
 if(!allowed.rows.length||!await ownsCharacter(req.userId!,universeId,actorId)){res.status(403).json({error:"CHARACTER_NOT_ACCESSIBLE"});return;}
 await db.execute(sql`INSERT INTO echo_dm_conversation_preferences(owner_id,universe_id,character_id,preferences) VALUES(${req.userId!},${universeId},${actorId},jsonb_build_object('inboxNoteAuto',${enabled}::boolean)) ON CONFLICT(owner_id,universe_id,character_id) DO UPDATE SET preferences=COALESCE(echo_dm_conversation_preferences.preferences,'{}'::jsonb)||EXCLUDED.preferences,updated_at=now()`);
 res.json({enabled,available:universeId==="primary"&&process.env.ECHO_INBOX_NOTES_AUTONOMY_ENABLED==="true"&&req.userId===process.env.ECHO_BRIDGE_DM_OWNER_ID});
 }catch{res.status(503).json({error:"NOTE_AUTONOMY_SAVE_FAILED"});}
});
