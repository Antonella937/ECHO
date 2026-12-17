import { db, echoCharacterGalleryTable, echoMediaTable } from '@workspace/db';
import { sql, and, eq, inArray } from 'drizzle-orm';
import { prepareImageScene } from './imageScenePreparation';
import { chooseVisualPlace,choosePlaceReference,latestWorn,requestsDifferentClothes,isPrivateVisualPath,type VisualPlace,type VisualLook,type SceneVisualContext } from './imageVisualContext';
type Active=Parameters<typeof prepareImageScene>[1];
type Available=Parameters<typeof prepareImageScene>[2];
type Style=Parameters<typeof prepareImageScene>[3];
const localDay=(zone:unknown,now:number)=>{try{const parts=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:typeof zone==='string'&&zone?zone:'America/Argentina/Buenos_Aires'}).formatToParts(now);return ['year','month','day'].map(k=>parts.find(x=>x.type===k)?.value).join('-');}catch{return new Date(now).toISOString().slice(0,10);}};
async function readContext(ownerId:string,universeId:string,prompt:string,active:Active,people:{id:string;name:string}[],available:Available):Promise<SceneVisualContext>{
 const now=Date.now(),context:SceneVisualContext={outfits:[]};
 const [worldRow]= (await db.execute(sql`SELECT state FROM echo_phone_comms WHERE owner_id=${ownerId} AND universe_id=${universeId}`)).rows;
 const world=(worldRow?.state as {world?:{places?:VisualPlace[];positions?:{character:string;to:string;end:number;activity?:{room?:string;until?:number}}[]}}|undefined)?.world;
 const pos=world?.positions?.find(p=>p.character===active.id&&p.end<=now);
 const place=chooseVisualPlace(prompt,Array.isArray(world?.places)?world!.places!:[],pos?.to);
 if(place){
  const room=pos?.to===place.id&&(pos.activity?.until??0)>now?pos.activity?.room:undefined;
  context.location={name:place.name,description:[place.lore,room?'Current room: '+room:''].filter(Boolean).join('. '),reference:choosePlaceReference(prompt,place,room)};
 }
 if(!requestsDifferentClothes(prompt)){
  for(const person of people){
   const c=available.find(x=>x.id===person.id) as (Active&{configuration?:{routine?:{timezone?:string}}})|undefined;
   const [row]=(await db.execute(sql`SELECT state FROM echo_phone_hub WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${person.id}`)).rows;
   const looks=(row?.state as {closet?:{looks?:VisualLook[]}}|undefined)?.closet?.looks;
   const look=latestWorn(Array.isArray(looks)?looks:[],localDay(c?.configuration?.routine?.timezone,now),now);
   if(!look)continue;
   const ids=[...new Set(look.items.map(g=>g.photoId).filter((id):id is string=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))].slice(0,20);
   const gallery=ids.length?await db.select({id:echoCharacterGalleryTable.id,mediaRef:echoCharacterGalleryTable.mediaRef}).from(echoCharacterGalleryTable).where(and(eq(echoCharacterGalleryTable.ownerId,ownerId),eq(echoCharacterGalleryTable.universeId,universeId),eq(echoCharacterGalleryTable.characterId,person.id),inArray(echoCharacterGalleryTable.id,ids))):[];
   const referencePaths=ids.flatMap(id=>{const path=gallery.find(g=>g.id===id)?.mediaRef;return isPrivateVisualPath(path)?[path]:[];});
   context.outfits!.push({characterId:person.id,name:person.name,look,referencePaths});
  }
 }
 // Never expose or condition on unowned media even if old JSON records were forged.
 const paths=[...new Set([context.location?.reference?.mediaRef,...context.outfits!.flatMap(x=>x.referencePaths)].filter(isPrivateVisualPath))];
 if(paths.length){
  const owned=await db.select({path:echoMediaTable.objectPath}).from(echoMediaTable).where(and(eq(echoMediaTable.ownerId,ownerId),inArray(echoMediaTable.objectPath,paths)));
  const allowed=new Set(owned.map(x=>x.path));
  if(context.location?.reference&&!allowed.has(context.location.reference.mediaRef))delete context.location.reference;
  for(const outfit of context.outfits!)outfit.referencePaths=outfit.referencePaths.filter(p=>allowed.has(p));
 }
 return context;
}
export async function prepareImageSceneWithContext(ownerId:string,universeId:string,scene:string,active:Active,available:Available,style:Style,selectedCharacterIds?:string[],selectedReferencePaths?:Record<string,string>,useContext=true){
 const original=prepareImageScene(scene,active,available,style,selectedCharacterIds,selectedReferencePaths);
 if(!useContext)return original;
 const context=await readContext(ownerId,universeId,scene,active,original.people,available);
 return prepareImageScene(scene,active,available,style,selectedCharacterIds,selectedReferencePaths,context);
}
