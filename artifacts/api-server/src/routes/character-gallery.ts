import { Router, type IRouter } from "express";
import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { db, echoCharacterGalleryTable, echoUniversesTable, echoMediaTable } from "@workspace/db";
import { requireAuth } from "../middlewares/requireAuth";
import { visionService } from "../vision/service";
import { fetchStored } from "./supabase-storage";
import { validMediaHeader } from "../lib/mediaSafety";

const id = z.string().min(1).max(120);
const scope = z.object({ universeId: id, characterId: id });
const placement = z.enum(["both", "feed", "story", "chat"]);
const create = scope.extend({ placement: placement.default("both"), mediaRef: z.string().min(1).max(2048), reusable: z.boolean().default(false), reserved: z.boolean().default(true), description: z.string().max(500).default("") }).strict();
const change = z.object({ placement: placement.optional(), reusable: z.boolean().optional(), reserved: z.boolean().optional(), description: z.string().max(500).optional() }).strict().refine(v => v.placement !== undefined || v.reusable !== undefined || v.reserved !== undefined || v.description !== undefined);
const router: IRouter = Router();
router.use("/character-gallery", requireAuth);
async function belongs(ownerId: string, universeId: string, characterId: string) {
  const rows = await db.select({ state: echoUniversesTable.state }).from(echoUniversesTable).where(and(eq(echoUniversesTable.ownerId, ownerId),eq(echoUniversesTable.universeId, universeId))).limit(1);
  return Array.isArray(rows[0]?.state?.characters) && (rows[0].state.characters as Array<{id?:string;archived?:boolean}>).some(c => c.id === characterId && !c.archived);
}
const cameraSettings=scope.extend({galleryEnabled:z.boolean(),generationEnabled:z.boolean()}).strict();
router.get("/character-gallery/camera-settings",async(req,res):Promise<void>=>{
 const p=scope.safeParse(req.query);if(!p.success){res.status(400).json({error:"INVALID_CAMERA_SCOPE"});return;}
 try{
  const {universeId,characterId}=p.data,ownerId=req.userId!;
  if(!await belongs(ownerId,universeId,characterId)){res.status(404).json({error:"CHARACTER_NOT_FOUND"});return;}
  const r=await db.execute(sql`SELECT gallery_enabled,generation_enabled FROM echo_character_camera_preferences WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId}`);
  res.setHeader("Cache-Control","private, no-store");res.json({galleryEnabled:r.rows[0]?.gallery_enabled===true,generationEnabled:r.rows[0]?.generation_enabled===true});
 }catch{res.status(503).json({error:"CAMERA_SETTINGS_UNAVAILABLE"});}
});
router.put("/character-gallery/camera-settings",async(req,res):Promise<void>=>{
 const p=cameraSettings.safeParse(req.body);if(!p.success){res.status(400).json({error:"INVALID_CAMERA_SETTINGS"});return;}
 try{
  const {universeId,characterId,galleryEnabled,generationEnabled}=p.data,ownerId=req.userId!;
  if(!await belongs(ownerId,universeId,characterId)){res.status(404).json({error:"CHARACTER_NOT_FOUND"});return;}
  await db.execute(sql`INSERT INTO echo_character_camera_preferences(owner_id,universe_id,character_id,gallery_enabled,generation_enabled) VALUES(${ownerId},${universeId},${characterId},${galleryEnabled},${generationEnabled}) ON CONFLICT(owner_id,universe_id,character_id) DO UPDATE SET gallery_enabled=excluded.gallery_enabled,generation_enabled=excluded.generation_enabled,updated_at=now()`);
  res.json({galleryEnabled,generationEnabled});
 }catch{res.status(503).json({error:"CAMERA_SETTINGS_UNAVAILABLE"});}
});
router.get("/character-gallery", async (req,res):Promise<void> => {
  const parsed=scope.safeParse(req.query);
  if(!parsed.success){res.status(400).json({error:"INVALID_GALLERY_SCOPE"});return;}
  try {
    if(!await belongs(req.userId!,parsed.data.universeId,parsed.data.characterId)){res.status(404).json({error:"CHARACTER_NOT_FOUND"});return;}
    const photos=await db.select().from(echoCharacterGalleryTable).where(and(eq(echoCharacterGalleryTable.ownerId,req.userId!),eq(echoCharacterGalleryTable.universeId,parsed.data.universeId),eq(echoCharacterGalleryTable.characterId,parsed.data.characterId)));
    res.setHeader("Cache-Control","private, no-store");res.json({photos});
  }catch{res.status(503).json({error:"GALLERY_UNAVAILABLE"});}
});
router.post("/character-gallery", async (req,res):Promise<void> => {
  const parsed=create.safeParse(req.body);
  if(!parsed.success || !/^\/objects\/(?:uploads|r2)\/[0-9a-f-]{36}$/i.test(parsed.data.mediaRef)){res.status(400).json({error:"INVALID_GALLERY_PHOTO"});return;}
  try{
    if(!await belongs(req.userId!,parsed.data.universeId,parsed.data.characterId)){res.status(404).json({error:"CHARACTER_NOT_FOUND"});return;}
    const [media]=await db.select({path:echoMediaTable.objectPath}).from(echoMediaTable).where(and(eq(echoMediaTable.ownerId,req.userId!),eq(echoMediaTable.objectPath,parsed.data.mediaRef))).limit(1);
    if(!media){res.status(403).json({error:'GALLERY_MEDIA_NOT_OWNED'});return;}
    const stored=await fetchStored(media.path);const mime=(stored.headers.get('content-type')??'').split(';')[0].toLowerCase();const length=Number(stored.headers.get('content-length')??0);
    if(!stored.ok||!['image/jpeg','image/png','image/webp'].includes(mime)||length>15*1024*1024){await stored.body?.cancel();res.status(400).json({error:'INVALID_GALLERY_IMAGE'});return;}
    const reader=stored.body?.getReader();if(!reader){res.status(400).json({error:'INVALID_GALLERY_IMAGE'});return;}let prefix=Buffer.alloc(0);try{while(prefix.length<64){const part=await reader.read();if(part.done)break;prefix=Buffer.concat([prefix,Buffer.from(part.value.subarray(0,64-prefix.length))]);}}finally{await reader.cancel().catch(()=>{});}if(!validMediaHeader(prefix,mime)){res.status(400).json({error:'INVALID_GALLERY_IMAGE'});return;}
    const [photo]=await db.insert(echoCharacterGalleryTable).values({...parsed.data,ownerId:req.userId!}).returning();res.status(201).json({photo});
  }catch{res.status(503).json({error:"GALLERY_UNAVAILABLE"});}
});
router.post("/character-gallery/:photoId/analyze", async(req,res):Promise<void> => {
  const ownerId=req.userId!;
  try {
    const [photo]=await db.select().from(echoCharacterGalleryTable).where(and(
      eq(echoCharacterGalleryTable.id,req.params.photoId as string),
      eq(echoCharacterGalleryTable.ownerId,ownerId),
    )).limit(1);
    if(!photo){res.status(404).json({error:"PHOTO_NOT_FOUND"});return;}
    if(photo.visionStatus==="complete" && photo.visionAnalysis){res.json({photo});return;}
    const analysis=await visionService.analyzeGalleryPhoto(ownerId,photo.universeId,photo.id,photo.mediaRef);
    const [updated]=await db.update(echoCharacterGalleryTable).set({visionAnalysis:analysis,visionStatus:"complete"})
      .where(and(eq(echoCharacterGalleryTable.id,photo.id),eq(echoCharacterGalleryTable.ownerId,ownerId))).returning();
    res.json({photo:updated});
  }catch(error){
    const code=error instanceof Error && error.name==="VisionError" ? error.message : "GALLERY_VISION_UNAVAILABLE";
    res.status(503).json({error:code});
  }
});
router.patch("/character-gallery/:photoId", async(req,res):Promise<void> => {
  const parsed=change.safeParse(req.body);
  if(!parsed.success){res.status(400).json({error:"INVALID_GALLERY_CHANGE"});return;}
  try{
    const [photo]=await db.update(echoCharacterGalleryTable).set(parsed.data).where(and(eq(echoCharacterGalleryTable.id,req.params.photoId as string),eq(echoCharacterGalleryTable.ownerId,req.userId!))).returning();
    if(!photo){res.status(404).json({error:"PHOTO_NOT_FOUND"});return;}res.json({photo});
  }catch{res.status(503).json({error:"GALLERY_UNAVAILABLE"});}
});
router.delete("/character-gallery/:photoId", async(req,res):Promise<void> => {
  try{
    const [photo]=await db.delete(echoCharacterGalleryTable).where(and(eq(echoCharacterGalleryTable.id,req.params.photoId as string),eq(echoCharacterGalleryTable.ownerId,req.userId!))).returning({id:echoCharacterGalleryTable.id});
    if(!photo){res.status(404).json({error:"PHOTO_NOT_FOUND"});return;}res.json({deleted:true});
  }catch{res.status(503).json({error:"GALLERY_UNAVAILABLE"});}
});
export { router as characterGalleryRouter };
