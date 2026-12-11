import type {ChatPhotoChoice} from "../lib/chat-photo-choices";

export type CameraPermissions={galleryEnabled:boolean;generationEnabled:boolean};
export const defaultCameraPermissions:CameraPermissions={galleryEnabled:false,generationEnabled:false};
const cues:RegExp[]=[/\b(?:selfie|autorretrato)\b/i,/\b(?:mirror|espejo)\b/i,/\b(?:wink(?:ing|s|ed)?|guiñ\w*)\b/i,/\b(?:undercut|shaved sides|rapad\w*)\b/i,/\b(?:black tank|black sleeveless|top negro|musculosa negra)\b/i,/\b(?:practice room|rehearsal|ensayo)\b/i,/\b(?:backstage|dressing room|camar[ií]n)\b/i,/\b(?:airport|aeropuerto)\b/i,/\b(?:coffee|caf[eé])\b/i,/\b(?:cat|gato)\b/i,/\b(?:dog|perro)\b/i,/\b(?:sketch|dibujo|boceto)\b/i,/\b(?:outfit|look|atuendo)\b/i];
/** Existing photos must be explicitly shared as existing, never substituted
 * for a newly captured moment or a forwarded image from another person. */
export function existingPhotoIntent(reply:string):string|null{
 for(const line of reply.split(/\r?\n/)){
  const s=line.trim().replace(/^\*+|\*+$/g,"");
  if(/^[“">]/.test(s)||/[?¿]/.test(s)||/\b(?:will|would|might|could|should|if|maybe|wish|never|don't|didn't|forward|repost|reenv[ií]o)\b/i.test(s))continue;
  if(/\bi\s+(?:send|sent|attach|attached|share|shared|add|added)\b/i.test(s)&&/\b(?:photo|picture|selfie|snapshot)\b/i.test(s)&&/\b(?:earlier|old|existing|saved|from my gallery|from my camera roll|previously took|took yesterday)\b/i.test(s))return s.slice(0,500);
 }
 return null;
}
export function selectExistingChatPhoto(intent:string,choices:ChatPhotoChoice[]):ChatPhotoChoice|null{
 const wanted=cues.map((r,i)=>r.test(intent)?i:-1).filter(i=>i>=0);
 if(wanted.length<2)return null;
 const matches=choices.filter(p=>p.kind==="chat_gallery"&&!!p.scene.trim()).map(p=>{
  const visual=p.scene+" "+p.note;
  const hits=wanted.filter(i=>cues[i]!.test(visual)).length;
  return {p,hits};
 }).filter(x=>x.hits===wanted.length).sort((a,b)=>b.hits-a.hits);
 // Never guess between ambiguous matches. Do not fall back to an unrelated feed image.
 return matches.length===1?matches[0]!.p:null;
}
