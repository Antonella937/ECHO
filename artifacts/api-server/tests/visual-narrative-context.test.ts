import assert from "node:assert/strict";
import { test } from "node:test";
import type { SocialState } from "@workspace/api-zod";
import { resolveMediaCast, mediaPerspective } from "../src/ai-engine/visual-narrative-context";
const base = {characters:[{id:"nela",name:"Nicole Kane"},{id:"jules-vega",name:"Jules"},{id:"owen-park",name:"Owen"}],stories:[],posts:[],follows:{}} as unknown as SocialState;
const photo = {id:"new",image:"/objects/uploads/example",authorId:"nela",depictedCharacterIds:["nela","jules-vega"]} as SocialState["stories"][number];
test("pictured publisher and speaker are distinct and Nix has canonical alias",()=>{const cast=resolveMediaCast(base,"jules-vega",photo);const p=mediaPerspective(base,"jules-vega","nela",cast);assert.equal(p.publisherDepicted,true);assert.equal(p.speakerDepicted,true);assert.match(p.depicted[0],/Nix/);});
test("identical public photo inherits declared cast; conflicting and private copies do not",()=>{const copy={...photo,id:"copy",depictedCharacterIds:undefined};assert.equal(resolveMediaCast({...base,stories:[photo]},"owen-park",copy).castComplete,true);assert.equal(resolveMediaCast({...base,stories:[{...photo,closeFriendsOnly:true} as SocialState['stories'][number]]},"owen-park",copy).castComplete,false);assert.equal(resolveMediaCast({...base,stories:[photo,{...photo,id:"other",depictedCharacterIds:["owen-park"]}]},"owen-park",copy).castComplete,false);});
