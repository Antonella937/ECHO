"use strict";
// Private narrative projection: do not turn restricted scene events into shared chat messages.
function prepareContinuity(bundle,s,{local,date,ids,issue}){
 const arr=v=>Array.isArray(v)?v:[],src=bundle.state,scenes=new Map(),events=new Set(),memoryKeys=new Set(),pairs=new Set();
 let sceneEventsPrepared=0,memoriesPrepared=0,verifiedDmMemorySources=0,relationsPrepared=0;
 for(const e of arr(bundle.scenes)){
  if(!e.scene_id||scenes.has(e.scene_id))throw Error("Missing or duplicate scene");
  if(!["active","paused","finished"].includes(e.status)){issue("scene",e.scene_id,"Unknown scene status; deferred");continue;}
  const members=arr(e.participant_ids);if(members.length<2||members.length>12||new Set(members).size!==members.length||members.some(id=>!ids.has(id))){issue("scene",e.scene_id,"Unmapped or unsupported scene participants; deferred");continue;}
  if(typeof e.premise!=="string"||e.premise.length>1600||typeof e.title!=="string"||e.title.length>100){issue("scene",e.scene_id,"Title or premise exceeds current format; deferred");continue;}
  const c={id:local("scene",e.scene_id),kind:"scene",title:e.title,context:e.premise,members:members.map(id=>ids.get(id)),ended:e.status!=="active",importedScene:{status:e.status,canon:e.canon||"",createdAt:date(e.created_at),updatedAt:date(e.updated_at)},messages:[]};
  scenes.set(e.scene_id,{c,members});s.chats.push(c);
  if(e.turn_settings&&Object.keys(e.turn_settings).length)issue("scene",e.scene_id,"Turn settings retained in archive; autonomous turns disabled");
 }
 for(const e of arr(bundle.sceneEvents)){
  const key=JSON.stringify([e.scene_id,e.event_id]);if(!e.event_id||events.has(key))throw Error("Missing or duplicate scene event");events.add(key);
  const scene=scenes.get(e.scene_id);
  // Never map targeted/private/unknown visibility, even if the actor is a participant.
  if(!scene||e.visibility!=="participants"||arr(e.audience_ids).length||!scene.members.includes(e.actor_id)){issue("scene-event",e.event_id,"Event scope cannot be represented safely; retained in source archive");continue;}
  if(e.photo_path){issue("scene-event",e.event_id,"Scene photo needs explicit media mapping; event deferred");continue;}
  if(typeof e.text!=="string"||!e.text.trim()||e.text.length>4000){issue("scene-event",e.event_id,"Unsupported or empty event text; deferred");continue;}
  scene.c.messages.push({id:local("scene-event",key),author:ids.get(e.actor_id),text:e.text,at:date(e.created_at),source:"manual"});sceneEventsPrepared++;
 }
 for(const {c} of scenes.values())c.messages.sort((a,b)=>a.at-b.at);
 const dmSources=new Map(arr(src.messages).map(m=>[m.id,m]));
 for(const m of arr(bundle.memories)){
  const key=JSON.stringify([m.character_id,m.memory_id]);if(!m.memory_id||memoryKeys.has(key))throw Error("Missing or duplicate memory");memoryKeys.add(key);
  if(!ids.has(m.character_id)||typeof m.content!=="string"||!m.content.trim()||m.content.length>1900){issue("memory",m.memory_id,"Unmapped owner or unsupported content; retained in archive");continue;}
  const source=dmSources.get(m.source_id);
  const scoped=m.kind==="conversation"&&source&&((source.senderId===m.character_id&&source.recipientId===m.target_id)||(source.recipientId===m.character_id&&source.senderId===m.target_id))&&!arr(source.hiddenForIds).includes(m.character_id);
  if(scoped)verifiedDmMemorySources++;
  // Owner-only memory collection. Do NOT feed summaries automatically into any prompt.
  // The source/archive dates and source/target links remain in the private source archive.
  s.phone.push({id:local("archived-memory",key),author:ids.get(m.character_id),kind:"memories",text:m.content,at:date(m.occurred_at)});
  memoriesPrepared++;
 }
 for(const c of arr(src.characters))for(const r of arr(c.configuration?.relationships)){
  const from=ids.get(c.id),to=ids.get(r.targetId),key=JSON.stringify([from,to]),label=r.customLabel||r.preset||"",note=r.description||"";
  if(!from||!to||from===to||pairs.has(key)||typeof label!=="string"||!label.trim()||label.length>80||typeof note!=="string"||note.length>3000){issue("relationship",r.id,"Unmapped, duplicate or unsupported relationship; retained in archive");continue;}
  pairs.add(key);s.relationships.push({from,to,label,note});relationsPrepared++;
 }
 if(arr(bundle.sceneMemories).length)issue("scene-memory","all","Character-specific scene summaries retained in archive; not shared");
 if(arr(bundle.scenePresence).length)issue("scene-presence","all","Presence retained in archive; not reactivated");
 if(arr(bundle.relationshipLedger).length)issue("relationship-ledger","all","Original ledger retained in archive; not replayed");
 return {scenesSource:arr(bundle.scenes).length,scenesPrepared:scenes.size,sceneEventsSource:arr(bundle.sceneEvents).length,sceneEventsPrepared,memoriesSource:arr(bundle.memories).length,memoriesPrepared,verifiedDmMemorySources,relationshipsSource:arr(src.characters).reduce((n,c)=>n+arr(c.configuration?.relationships).length,0),relationsPrepared};
}
module.exports={prepareContinuity};
