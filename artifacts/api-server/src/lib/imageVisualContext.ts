export type VisualRef={mediaRef:string;room?:string;light?:string;angle?:string;note?:string};
export type VisualPlace={id:string;name:string;lore?:string;rooms?:string[];references?:VisualRef[]};
export type VisualLook={id:string;title:string;note?:string;mode:string;day:string;createdAt:string;items:{title:string;color?:string;category?:string;note?:string;photoId?:string}[]};
export type SceneVisualContext={location?:{name:string;description:string;reference?:VisualRef};outfits?:{characterId:string;name:string;look:VisualLook;referencePaths:string[]}[]};
export const isPrivateVisualPath=(x:unknown):x is string=>typeof x==='string'&&/^\/objects\/(?:uploads|r2)\/[0-9a-f-]{36}$/i.test(x);
const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const contains=(text:string,value:string)=>!!norm(value)&&(' '+norm(text)+' ').includes(' '+norm(value)+' ');
export function chooseVisualPlace(prompt:string,places:VisualPlace[],currentId?:string):VisualPlace|undefined{
 const full=places.filter(p=>contains(prompt,p.name)).sort((a,b)=>b.name.length-a.name.length);
 const alias=places.filter(p=>{const token=norm(p.name).split(' ')[0];return token.length>=4&&contains(prompt,token)&&places.filter(x=>norm(x.name).split(' ')[0]===token).length===1;});
 const matched=[...new Map([...full,...alias].map(p=>[p.id,p])).values()];
 if(matched.length===1)return matched[0];
 if(matched.length>1)return undefined;
 // Never infer an unspecified destination from another person's position.
 // A current-place reference is safe only when the request explicitly says here/current location.
 if(/\b(aqui|aca|here|current location|lugar actual|donde esta)\b/.test(norm(prompt)))return places.find(p=>p.id===currentId);
 return undefined;
}
export function choosePlaceReference(prompt:string,place:VisualPlace,room?:string):VisualRef|undefined{
 const s=norm(prompt);
 const desiredLight=/\b(noche|night|low light|oscuro|dark)\b/.test(s)?'night':/\b(atardecer|evening|sunset)\b/.test(s)?'evening':/\b(dia|daylight|day)\b/.test(s)?'day':undefined;
 const desiredRoom=place.rooms?.find(r=>contains(prompt,r))??room;
 const mirror=/\b(espejo|mirror)\b/.test(s);
 return (place.references??[]).filter(r=>isPrivateVisualPath(r.mediaRef)).map((r,i)=>({r,i,score:(desiredRoom?(r.room===desiredRoom?12:r.room?-5:1):r.room?0:2)+(desiredLight?(r.light===desiredLight?6:r.light==='any'?1:-3):0)+(mirror&&/\b(espejo|mirror)\b/.test(norm(r.angle??''))?5:0)+(r.angle&&contains(prompt,r.angle)?3:0)})).sort((a,b)=>b.score-a.score||a.i-b.i)[0]?.r;
}
export function latestWorn(looks:VisualLook[],day:string,now:number):VisualLook|undefined{
 return looks.filter(l=>l.mode==='worn'&&l.day===day&&Number.isFinite(Date.parse(l.createdAt))&&Date.parse(l.createdAt)<=now&&Array.isArray(l.items)).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)||a.id.localeCompare(b.id))[0];
}
export function requestsDifferentClothes(prompt:string):boolean{
 return /\b(wearing|wear|dressed|outfit|clothes|clothing|vestid[oa]|vestido|vestimenta|ropa|puesto|ponle|lleva|cors[eé]t|camiseta|remera|camisa|musculosa|falda|skirt|dress|top|shorts|jeans|pants|hoodie|jacket|campera|buzo|boots|botas|lenceria|lingerie|bikini|swimsuit)\b/i.test(norm(prompt))&&!/\b(mismo outfit|misma ropa|same outfit|current outfit|look actual|ropa actual|lo que lleva puesto)\b/.test(norm(prompt));
}
export function visualContextText(context:SceneVisualContext):string{
 const lines:string[]=[];
 if(context.location)lines.push('Location reference (use for setting only, never as a person): '+context.location.name+'. '+context.location.description);
 for(const o of context.outfits??[])lines.push('Current recorded outfit of '+o.name+' (only if the request does not specify different clothes): '+o.look.title+'. '+(o.look.note??'')+'; '+o.look.items.map(g=>[g.title,g.category,g.color,g.note].filter(Boolean).join(', ')).join('; '));
 return lines.length?'\nVerified visual continuity context. The requested scene and explicit clothing changes take priority. Do not invent new canonical facts.\n'+lines.join('\n').slice(0,6000):'';
}
