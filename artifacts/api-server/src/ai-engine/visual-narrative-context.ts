import type { SocialState } from "@workspace/api-zod";
import { canCharacterViewCloseFriendsStory } from "../lib/storySharePolicy";
import { confirmedFictionalPhotoCast } from "./fictional-photo-canon";

type Story = SocialState["stories"][number];
type Post = SocialState["posts"][number];
export function fictionalDisplayName(state: SocialState, id: string) {
  return id === "nela" ? "Nix (Nicole Kane)" : state.characters.find(c=>c.id===id)?.name ?? id;
}
/** Resolve creator-supplied narrative metadata, never identify faces or infer names
 * from appearance, wardrobe, tags or account ownership. Exact single-media copies
 * can inherit a consistent declared cast from a visible source. */
export function resolveMediaCast(state: SocialState, speakerId: string, target: Story | Post | undefined) {
  const allowed = new Set(state.characters.filter(c=>!c.archived && c.accountType!=="business").map(c=>c.id));
  if (!target) return confirmedFictionalPhotoCast(undefined,speakerId,undefined,allowed);
  const direct = confirmedFictionalPhotoCast(target.id,speakerId,target.depictedCharacterIds,allowed);
  if (direct.castComplete || direct.depictedCharacterIds.length) return direct;
  if ("media" in target && (target.media?.length ?? 0)>1) return direct;
  return resolveExactPublicMediaCast(state,speakerId,target.image,target.id);
}
/** Exact shared asset reference, not appearance similarity. Only public sources may contribute attribution across channels. */
export function resolveExactPublicMediaCast(state: SocialState,speakerId:string,path:string,excludeId?:string) {
  const allowed=new Set(state.characters.filter(c=>!c.archived && c.accountType!=="business").map(c=>c.id));
  const direct=confirmedFictionalPhotoCast(undefined,speakerId,undefined,allowed);
  if(!path?.startsWith("/objects/"))return direct;
  const publicAuthors = new Set(state.characters.filter(c=>!c.archived && !c.privateAccount).map(c=>c.id));
  const candidates = [
    ...state.stories.filter(st=>st.id!==excludeId && st.image===path && publicAuthors.has(st.authorId) && !(st as Story & {closeFriendsOnly?: boolean}).closeFriendsOnly && canCharacterViewCloseFriendsStory(state,st,speakerId)),
    ...state.posts.filter(p=>p.id!==excludeId && (p.media?.[0]?.url ?? p.image)===path && (p.media?.length??0)<=1 && publicAuthors.has(p.authorId)),
  ].map(item=>confirmedFictionalPhotoCast(item.id,speakerId,item.depictedCharacterIds,allowed)).filter(c=>c.castComplete);
  if (!candidates.length) return direct;
  const signature = (ids:string[])=>[...ids].sort().join("|");
  if (candidates.some(c=>signature(c.depictedCharacterIds)!==signature(candidates[0].depictedCharacterIds))) return direct;
  return {...candidates[0],source:"creator-declared cast of identical public media"};
}
export function sharedPhotoAttribution(state:SocialState,speakerId:string,path:string){
  const cast=resolveExactPublicMediaCast(state,speakerId,path);
  return cast.castComplete ? {depictedCharacters:cast.depictedCharacterIds.map(id=>({id,name:fictionalDisplayName(state,id)})),speakerDepicted:cast.speakerDepicted,source:cast.source} : null;
}
export function mediaPerspective(state: SocialState,speakerId:string,authorId:string|undefined,cast: ReturnType<typeof resolveMediaCast>) {
  const names=cast.depictedCharacterIds.map(id=>fictionalDisplayName(state,id));
  return {speaker:fictionalDisplayName(state,speakerId),publisher:authorId?fictionalDisplayName(state,authorId):null,
    depicted:names,speakerDepicted:cast.speakerDepicted,
    publisherDepicted:authorId?(cast.depictedCharacterIds.includes(authorId)?true:cast.castComplete?false:null):null,
    guidance:cast.castComplete ? "The named cast is authoritative for the fictional media. Use I/we if you are pictured; use you for the pictured recipient, and confirmed names for other characters. Do not replace a confirmed person with 'the other girl' or 'someone'. Do not assign a name to a specific visible position without explicit attribution." : "Only explicitly confirmed cast members may be named as pictured. Unknown participants remain unnamed; never infer identity from appearance or a tag."};
}
