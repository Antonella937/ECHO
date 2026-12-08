"use strict";
const {createHash}=require("node:crypto");
// No screen-supplied file paths. Call only with media selected from the
// already authorized channel or publication in validated server state.
function prepareMedia(refs,{core,get,enabled,audioEnabled=false}){
 const visual=refs.filter(x=>typeof x==="string"&&(!core.audioMedia(x)||audioEnabled));
 if(!visual.length)return {media:undefined,note:refs.length?"Audio interpretation unavailable; do not infer speech or sound.":""};
 if(!enabled)return {media:undefined,note:"Visual interpretation disabled. Use text only; do not claim to see attachments."};
 const indexes=core.visualAttachmentIndexes(visual);
 const index=indexes.at(-1),ref=visual[index];
 try{
  const body=core.storedMediaOk(ref)?get(ref):ref;
  if(!core.inlineVisualOk(body)||core.storedMediaOk(ref)&&(body.length!==core.mediaLength(ref)||ref!==core.mediaKey(body,createHash("sha256").update(body).digest("hex"))))throw Error("Invalid media");
  const match=/^data:(image\/jpeg|image\/gif|video\/mp4|audio\/wav|audio\/mpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(body);
  if(!match||match[2].length>4000000)throw Error("Unsupported media");
  return {media:{mimeType:match[1],base64:match[2]},note:"Evidence corresponds only to selected attachment "+(index+1)+" of "+visual.length+". Other attachments are not analyzed; use sound only if the backend supplies actual audio evidence."};
 }catch{return {media:undefined,note:"Attachment unavailable or exceeds analysis limit. Do not invent its contents."};}
}
module.exports={prepareMedia};
