"use strict";
const arr=v=>Array.isArray(v)?v:[];
function prepareSettings(bundle,s,{ids,issue}){
 const profiles=new Map(s.profiles.map(p=>[p.id,p])),bySource=id=>profiles.get(ids.get(id)),privacy=new Map(),links=new Map();
 for(const r of arr(bundle.privacy)){if(privacy.has(r.character_id))throw Error("Duplicate source privacy");privacy.set(r.character_id,r.visibility);}
 for(const r of arr(bundle.links))if(r.enabled)links.set(r.character_id,r);
 let settingsPrepared=0,restrictedSocial=0;
 for(const c of arr(bundle.state.characters)){
  const p=bySource(c.id),cfg=c.configuration,visibility=privacy.get(c.id);
  if(!p)continue;
  // Account privacy and character visibility are separate in the original. Never loosen either.
  if(visibility!==undefined&&visibility!=="public"){p.privacy="private";issue("privacy",c.id,"Additional visibility restrictions preserved; review before enabling access");}
  const link=links.get(c.id);if(link?.social_context_enabled===false){p.importedSocialContext=false;restrictedSocial++;}
  if(!cfg||typeof cfg!=="object"||Array.isArray(cfg))continue;
  const voice=cfg.voice||{},basic=cfg.basic||{},personality=cfg.personality||{};
  const style={};for(const [k,v] of Object.entries({language:voice.outputLanguage,length:voice.messageLength,sociability:personality.sociability})){if(typeof v==="string"&&v.length<=16&&/^[a-zA-Z-]*$/.test(v)&&v)style[k]=v;}
  if(Object.keys(style).length)p.importedStyle=style;
  // Rich free text can contain private relationship information. Keep it in the owner-only source archive for review.
  // Do not send it to a provider or reinterpret it as executable instructions.
  settingsPrepared++;
  if(cfg.basic||cfg.personality||cfg.voice||cfg.memory||cfg.routine||cfg.social)issue("settings",c.id,"Full persona, routine, boundaries and memory configuration retained in source archive; only bounded style fields activated");
 }
 if(arr(bundle.autonomyCharacters).length||arr(bundle.autonomyOwners).length)issue("autonomy","all","Original settings retained for explicit review; all destination autonomy disabled");
 return {settingsPrepared,restrictedSocial,privacySource:arr(bundle.privacy).length,autonomySource:arr(bundle.autonomyCharacters).length};
}
module.exports={prepareSettings};
