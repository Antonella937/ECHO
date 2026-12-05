import { basicVoiceProviderReady, synthesizeBasicVoiceAudio } from "../lib/basicVoiceProvider";
import { Router, type IRouter } from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { reserveCharacterAudioCredit, refundFailedCharacterAudio } from "../lib/audioCredits";
import { ECHO_AUDIO_POLICY } from "../lib/entitlements";
import { requireAuth } from "../middlewares/requireAuth";
import { canUseBasicVoices } from "../lib/entitlements";
import { reserveVoiceNarration, completeVoiceNarration, narrateSceneTurn } from "../autonomy/voice-adapter";
import { readUniverse } from "../lib/universeRepository";
import { db, echoMediaTable, echoUniversesTable } from "@workspace/db";
import { and, eq, isNull, sql } from "drizzle-orm";
import { SaveUniverseBody } from "@workspace/api-zod";

/** Free voice IDs are fixed; the client cannot choose an arbitrary provider voice. */
const voices: Record<string, string> = {
  "echo-f-01": "af_heart", "echo-f-02": "af_bella", "echo-f-03": "af_nicole",
  "echo-f-04": "bf_emma", "echo-f-05": "bf_alice",
  "echo-m-01": "am_adam", "echo-m-02": "am_eric", "echo-m-03": "am_liam",
  "echo-m-04": "bm_daniel", "echo-m-05": "bm_george",
};
const router: IRouter = Router();
const recentRequests = new Map<string, number[]>();
/** WAV RIFF byte rate is at offset 28; reject any audio longer than the plan limit. */
function wavDurationSeconds(data: Buffer): number {
  if (data.length < 44 || data.toString("ascii",0,4)!=="RIFF" || data.toString("ascii",8,12)!=="WAVE") return Infinity;
  const byteRate=data.readUInt32LE(28);
  if (!byteRate) return Infinity;
  let offset=12;
  while(offset+8<=data.length) {
    const chunkSize=data.readUInt32LE(offset+4);
    if(data.toString("ascii",offset,offset+4)==="data") return chunkSize/byteRate;
    offset+=8+chunkSize+(chunkSize%2);
  }
  return Infinity;
}


/** Synthesizes a new phrase, not a static sample. No provider means no charge and no fake audio. */
router.post("/voices/basic/synthesize", requireAuth, async (req, res) => {
  const { universeId = "primary", characterId, text } = req.body ?? {};
  if (typeof universeId !== "string" || !universeId || universeId.length > 128 ||
      typeof characterId !== "string" || !characterId || characterId.length > 128 ||
      typeof text !== "string" || !text.trim() || text.length > 500) {
    res.status(400).json({ error: "INVALID_VOICE_REQUEST" }); return;
  }
  try {
    if (!await canUseBasicVoices(req.userId!)) { res.status(403).json({ error: "ECHO_PLUS_REQUIRED" }); return; }
    const snapshot = await readUniverse(req.userId!, universeId);
    const parsed = SaveUniverseBody.shape.state.safeParse(snapshot.state);
    if (!parsed.success) { res.status(404).json({ error: "UNIVERSE_NOT_FOUND" }); return; }
    const character = parsed.data.characters.find(c => c.id === characterId && !c.archived);
    if (!character) { res.status(404).json({ error: "CHARACTER_NOT_FOUND" }); return; }
    const voiceId = character.configuration?.voice?.basicVoiceId ?? "";
    const voice = voices[voiceId];
    if (!voice) { res.status(409).json({ error: "CHARACTER_VOICE_NOT_SELECTED" }); return; }
    if (!basicVoiceProviderReady()) { res.status(503).json({ error: "VOICE_ENGINE_NOT_CONFIGURED" }); return; }
    const now = Date.now();
    const recent = (recentRequests.get(req.userId!) ?? []).filter(time => now - time < 60_000);
    if (recent.length >= 5) { res.status(429).json({ error: "VOICE_RATE_LIMITED" }); return; }
    recent.push(now); recentRequests.set(req.userId!, recent);
    const reservation = await reserveVoiceNarration(req.userId!, characterId, text.trim());
    if (!reservation) { res.status(429).json({ error: "VOICE_BUDGET_EXHAUSTED_OR_DISABLED" }); return; }
    const audioRequestKey = randomUUID();
    const audioCredit = await reserveCharacterAudioCredit({ ownerId:req.userId!,characterId,requestKey:audioRequestKey,engine:"kokoro",requestedSeconds:ECHO_AUDIO_POLICY.maxGeneratedAudioSeconds });
    if (!audioCredit.allowed) {
      await completeVoiceNarration(req.userId!,reservation,false);
      res.status(429).json({error:audioCredit.reason,remainingCredits:audioCredit.remaining});return;
    }
    try {
    const audio = await synthesizeBasicVoiceAudio({ text: text.trim(), voice, requestId: audioRequestKey });
    if (!Number.isFinite(audio.seconds) || audio.seconds <= 0 || audio.seconds > ECHO_AUDIO_POLICY.maxGeneratedAudioSeconds) {
      await refundFailedCharacterAudio(req.userId!,audioRequestKey);
      await completeVoiceNarration(req.userId!,reservation,false);
      res.status(502).json({error:"VOICE_AUDIO_EXCEEDS_30_SECONDS"});return;
    }
    const data = audio.bytes;
    await completeVoiceNarration(req.userId!, reservation, true);
    res.setHeader("Content-Type", audio.mimeType);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(data);
    } catch (error) {
      await refundFailedCharacterAudio(req.userId!,audioRequestKey);
      await completeVoiceNarration(req.userId!,reservation,false).catch(()=>{});
      throw error;
    }
  } catch (error) {
    req.log.warn({ err: error instanceof Error ? error.name : "unknown" }, "Basic voice synthesis unavailable");
    res.status(503).json({ error: "VOICE_SYNTHESIS_UNAVAILABLE" });
  }
});


router.post("/voices/call/synthesize", requireAuth, async (req, res) => {
  const { universeId, characterId, text } = req.body ?? {};
  if ([universeId, characterId].some(value => typeof value !== "string" || !value || value.length > 128) ||
      typeof text !== "string" || !text.trim() || text.length > 500) {
    res.status(400).json({ error: "INVALID_VOICE_REQUEST" }); return;
  }
  try {
    const ownerId = req.userId!;
    if (!await canUseBasicVoices(ownerId)) { res.sendStatus(403); return; }
    const snapshot = await readUniverse(ownerId, universeId);
    const parsed = SaveUniverseBody.shape.state.safeParse(snapshot.state);
    const character = parsed.success ? parsed.data.characters.find(item => item.id === characterId && !item.archived) : undefined;
    if (!character) { res.sendStatus(404); return; }
    const audio = await narrateSceneTurn({ ownerId, universeId, characterId,
      basicVoiceId: character.configuration?.voice?.basicVoiceId, text: text.trim(), source: "call" });
    if (!audio) { res.status(409).json({ error: "CHARACTER_VOICE_NOT_SELECTED" }); return; }
    res.set({ "Content-Type": audio.mimeType, "Cache-Control": "private, no-store" }).send(audio.bytes);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "UNKNOWN";
    if (reason === "VOICE_CREDITS_EXHAUSTED") { res.status(402).json({ error: reason }); return; }
    req.log.warn({ reason: /^[A-Z_]+$/.test(reason) ? reason : "UNKNOWN" }, "Call voice generation failed");
    res.status(503).json({ error: "CALL_VOICE_UNAVAILABLE" });
  }
});

/** On-demand listening: synthesize only the saved character's own DM text. */
router.post("/voices/basic/listen", requireAuth, async (req, res) => {
  const { universeId = "primary", characterId, messageId } = req.body ?? {};
  if ([universeId, characterId, messageId].some(v => typeof v !== "string" || !v || v.length > 128)) {
    res.status(400).json({ error: "INVALID_LISTEN_REQUEST" }); return;
  }
  try {
    if (!await canUseBasicVoices(req.userId!)) { res.status(403).json({ error: "ECHO_PLUS_REQUIRED" }); return; }
    const snapshot = await readUniverse(req.userId!, universeId);
    const parsed = SaveUniverseBody.shape.state.safeParse(snapshot.state);
    if (!parsed.success) { res.status(404).json({ error: "UNIVERSE_NOT_FOUND" }); return; }
    const character = parsed.data.characters.find(c => c.id === characterId && !c.archived);
    const voiceId = character?.configuration?.voice?.basicVoiceId ?? "";
    const voice = voices[voiceId];
    if (!voice) { res.status(409).json({ error: "CHARACTER_VOICE_NOT_SELECTED" }); return; }
    const message = parsed.data.messages.find(m => m.id === messageId && m.senderId === characterId &&
      !m.hiddenForIds?.includes(req.userId!) && !m.hiddenForIds?.includes(characterId));
    if (!message) { res.status(404).json({ error: "MESSAGE_NOT_FOUND" }); return; }
    const text = message.text.replace(/\\[Transcripción de nota de voz\\]:/g, "").trim();
    if (!text || text.length > 500) { res.status(422).json({ error: "MESSAGE_NOT_SPEAKABLE" }); return; }
    if (!basicVoiceProviderReady()) { res.status(503).json({ error: "VOICE_ENGINE_NOT_CONFIGURED" }); return; }
    const now = Date.now();
    const recent = (recentRequests.get(req.userId!) ?? []).filter(time => now - time < 60_000);
    if (recent.length >= 5) { res.status(429).json({ error: "VOICE_RATE_LIMITED" }); return; }
    recent.push(now); recentRequests.set(req.userId!, recent);
    const reservation = await reserveVoiceNarration(req.userId!, characterId, text);
    if (!reservation) { res.status(429).json({ error: "VOICE_BUDGET_EXHAUSTED_OR_DISABLED" }); return; }
    const audioRequestKey = randomUUID();
    const audioCredit = await reserveCharacterAudioCredit({ ownerId:req.userId!,characterId,requestKey:audioRequestKey,engine:"kokoro",requestedSeconds:ECHO_AUDIO_POLICY.maxGeneratedAudioSeconds });
    if (!audioCredit.allowed) {
      await completeVoiceNarration(req.userId!,reservation,false);
      res.status(429).json({error:audioCredit.reason,remainingCredits:audioCredit.remaining});return;
    }
    try {
    const audio = await synthesizeBasicVoiceAudio({ text: text, voice, requestId: audioRequestKey });
    if (!Number.isFinite(audio.seconds) || audio.seconds <= 0 || audio.seconds > ECHO_AUDIO_POLICY.maxGeneratedAudioSeconds) {
      await refundFailedCharacterAudio(req.userId!,audioRequestKey);
      await completeVoiceNarration(req.userId!,reservation,false);
      res.status(502).json({error:"VOICE_AUDIO_EXCEEDS_30_SECONDS"});return;
    }
    const data = audio.bytes;
    await completeVoiceNarration(req.userId!, reservation, true);
    res.setHeader("Content-Type", audio.mimeType);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(data);
    } catch (error) {
      await refundFailedCharacterAudio(req.userId!,audioRequestKey);
      await completeVoiceNarration(req.userId!,reservation,false).catch(()=>{});
      throw error;
    }
  } catch (error) {
    req.log.warn({ err: error instanceof Error ? error.name : "unknown" }, "Voice listening unavailable");
    res.status(503).json({ error: "VOICE_LISTEN_UNAVAILABLE" });
  }
});

/** Attach a privately uploaded WAV to the existing character-authored DM.
 * The message text remains untouched and is the canonical conversational memory.
 */
router.post("/voices/basic/attach-to-dm", requireAuth, async (req, res) => {
  const { universeId = "primary", characterId, messageId, objectPath } = req.body ?? {};
  if ([universeId, characterId, messageId, objectPath].some(v => typeof v !== "string") ||
      universeId.length > 128 || characterId.length > 128 || messageId.length > 128 ||
      !objectPath.startsWith("/objects/") || objectPath.includes("..")) {
    res.status(400).json({ error: "INVALID_VOICE_ATTACHMENT" }); return;
  }
  try {
    if (!await canUseBasicVoices(req.userId!)) { res.status(403).json({ error: "ECHO_PLUS_REQUIRED" }); return; }
    const [owned] = await db.select({ objectPath: echoMediaTable.objectPath }).from(echoMediaTable)
      .where(and(eq(echoMediaTable.ownerId, req.userId!), eq(echoMediaTable.objectPath, objectPath))).limit(1);
    if (!owned) { res.status(404).json({ error: "AUDIO_NOT_OWNED" }); return; }
    const result = await db.transaction(async tx => {
      const [universe] = await tx.select().from(echoUniversesTable).where(and(
        eq(echoUniversesTable.ownerId, req.userId!), eq(echoUniversesTable.universeId, universeId),
        isNull(echoUniversesTable.archivedAt), isNull(echoUniversesTable.deletedAt),
      )).for("update").limit(1);
      if (!universe) return "UNIVERSE_NOT_FOUND";
      const parsed = SaveUniverseBody.shape.state.safeParse(universe.state);
      if (!parsed.success) return "INVALID_UNIVERSE";
      const character = parsed.data.characters.find(c => c.id === characterId && !c.archived);
      if (!character?.configuration?.voice?.basicVoiceId || !voices[character.configuration.voice.basicVoiceId]) return "VOICE_NOT_SELECTED";
      const message = parsed.data.messages.find(m => m.id === messageId && m.senderId === characterId &&
        m.text.trim() && m.text.length <= 500 && !m.hiddenForIds?.includes(characterId));
      if (!message) return "CHARACTER_MESSAGE_NOT_FOUND";
      if (message.attachments?.some(a => a.type === "audio")) return "ALREADY_HAS_AUDIO";
      const attachment = { id: `voice-${messageId}`, type: "audio" as const, url: objectPath, mimeType: "audio/wav" };
      const state = { ...parsed.data, messages: parsed.data.messages.map(m => m.id === messageId
        ? { ...m, attachments: [...(m.attachments ?? []), attachment] } : m) };
      const updated = await tx.update(echoUniversesTable).set({
        state, revision: sql`${echoUniversesTable.revision} + 1`, updatedAt: new Date(),
      }).where(and(eq(echoUniversesTable.ownerId, req.userId!), eq(echoUniversesTable.universeId, universeId)))
        .returning({ revision: echoUniversesTable.revision });
      return updated.length ? "OK" : "WRITE_FAILED";
    });
    if (result !== "OK") { res.status(result === "ALREADY_HAS_AUDIO" ? 409 : 422).json({ error: result }); return; }
    res.json({ ok: true, messageId, objectPath });
  } catch (error) {
    req.log.warn({ err: error instanceof Error ? error.name : "unknown" }, "Voice attachment failed");
    res.status(503).json({ error: "VOICE_ATTACHMENT_UNAVAILABLE" });
  }
});

const memoKey = z.object({universeId:z.string().min(1).max(128),characterId:z.string().min(1).max(128)});
async function memoCharacter(ownerId:string,universeId:string,characterId:string){
 const snapshot=await readUniverse(ownerId,universeId);
 const parsed=SaveUniverseBody.shape.state.safeParse(snapshot.state);
 return parsed.success?parsed.data.characters.find(c=>c.id===characterId&&!c.archived):undefined;
}
router.get("/character-phone/memos",requireAuth,async(req,res)=>{
 const q=memoKey.safeParse(req.query);if(!q.success){res.sendStatus(400);return;}
 try{const ownerId=req.userId!,{universeId,characterId}=q.data;
 if(!await memoCharacter(ownerId,universeId,characterId)){res.sendStatus(404);return;}
 const r=await db.execute(sql`SELECT id,title,text,created_at AS "createdAt" FROM echo_phone_memos WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND audio IS NOT NULL ORDER BY created_at DESC LIMIT 50`);
 res.setHeader("Cache-Control","private, no-store");res.json({items:r.rows});
 }catch{res.sendStatus(503);}
});
router.post("/character-phone/memos",requireAuth,async(req,res)=>{
 const q=memoKey.extend({title:z.string().trim().min(1).max(100),text:z.string().trim().min(1).max(500)}).strict().safeParse(req.body);if(!q.success){res.sendStatus(400);return;}
 try{const ownerId=req.userId!,{universeId,characterId,title,text}=q.data;
 if(!await canUseBasicVoices(ownerId)){res.sendStatus(403);return;}
 const c=await memoCharacter(ownerId,universeId,characterId);if(!c){res.sendStatus(404);return;}
 const id=randomUUID();
 const reserved=await db.transaction(async tx=>{
 await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${ownerId}),hashtext(${universeId+":"+characterId+":memos"}))`);
 const r=await tx.execute(sql`SELECT count(*)::int AS n FROM echo_phone_memos WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId}`);
 if(Number(r.rows[0]?.n)>=50)return false;
 await tx.execute(sql`INSERT INTO echo_phone_memos(id,owner_id,universe_id,character_id,title,text,mime,audio) VALUES(${id},${ownerId},${universeId},${characterId},${title},${text},NULL,NULL)`);return true;});
 if(!reserved){res.status(409).json({error:"MEMO_LIMIT"});return;}
 try{
 const audio=await narrateSceneTurn({ownerId,universeId,characterId,basicVoiceId:c.configuration?.voice?.basicVoiceId,text,source:"call"});
 if(!audio)throw Error("CHARACTER_VOICE_NOT_SELECTED");
 const r=await db.execute(sql`UPDATE echo_phone_memos SET mime=${audio.mimeType},audio=decode(${audio.bytes.toString("base64")},'base64') WHERE id=${id} AND owner_id=${ownerId} RETURNING id,title,text,created_at AS "createdAt"`);
 res.setHeader("Cache-Control","private, no-store");res.json(r.rows[0]);
 }catch(e){await db.execute(sql`DELETE FROM echo_phone_memos WHERE id=${id} AND owner_id=${ownerId} AND audio IS NULL`).catch(()=>{});const reason=e instanceof Error?e.message:"MEMO_UNAVAILABLE";res.status(reason==="VOICE_CREDITS_EXHAUSTED"?402:reason==="CHARACTER_VOICE_NOT_SELECTED"?409:503).json({error:reason});}
 }catch{res.sendStatus(503);}
});
router.get("/character-phone/memos/:id/audio",requireAuth,async(req,res)=>{
 const q=memoKey.safeParse(req.query);if(!q.success){res.sendStatus(400);return;}
 try{const ownerId=req.userId!,{universeId,characterId}=q.data;if(!await memoCharacter(ownerId,universeId,characterId)){res.sendStatus(404);return;}
 const r=await db.execute(sql`SELECT mime,encode(audio,'base64') AS data FROM echo_phone_memos WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND id=${req.params.id}`);
 const a=r.rows[0];if(typeof a?.data!=="string"||typeof a.mime!=="string"){res.sendStatus(404);return;}res.set({"Content-Type":a.mime,"Cache-Control":"private, no-store"}).send(Buffer.from(a.data,"base64"));
 }catch{res.sendStatus(503);}
});
router.delete("/character-phone/memos/:id",requireAuth,async(req,res)=>{
 const q=memoKey.safeParse(req.query);if(!q.success){res.sendStatus(400);return;}
 try{const ownerId=req.userId!,{universeId,characterId}=q.data;if(!await memoCharacter(ownerId,universeId,characterId)){res.sendStatus(404);return;}
 await db.execute(sql`DELETE FROM echo_phone_memos WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND id=${req.params.id}`);res.json({ok:true});
 }catch{res.sendStatus(503);}
});

export default router;
