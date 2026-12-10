"use strict";
// Private-copy scaffolding only; excluded from the six-file public package.
// Configuration and transport must be supplied by a trusted server runtime,
// never a browser, state import, public action payload or public manifest.
const ID=/^[A-Za-z0-9_-]{1,160}$/;
function createPrivateTextRouter({authorize,resolveProfile,nativeText,secondaryText}){
 if([authorize,resolveProfile,nativeText,secondaryText].some(f=>typeof f!=="function"))throw Error("Missing trusted runtime dependency");
 return async function route({session,profileId,prompt,requestId,attachments=[]}){
  if(typeof profileId!=="string"||!ID.test(profileId)||typeof requestId!=="string"||!ID.test(requestId)||typeof prompt!=="string"||!prompt.trim()||prompt.length>24000||!Array.isArray(attachments))throw Error("Invalid generation request");
  // Authorization is resolved independently from caller-supplied role or provider.
  const identity=await authorize(session);
  if(!identity?.ownerId||!identity?.universeId)throw Error("Not authorized");
  const profile=await resolveProfile(identity,profileId);
  if(!profile||profile.id!==profileId||profile.ownerId!==identity.ownerId||profile.universeId!==identity.universeId)throw Error("Profile unavailable");
  const request={profileId,prompt,requestId};
  let result;
  if(profile.engine==="kindroid"&&typeof profile.nativeKinId==="string"&&ID.test(profile.nativeKinId)){
   result=await nativeText({...request,nativeKinId:profile.nativeKinId,attachments});
  }else if(profile.engine==="kyrune"&&identity.privateExtension===true){
   if(attachments.length)throw Error("Secondary media interpretation not enabled");
   // The transport is responsible for durable receipts/idempotency and scoped context.
   // No provider fallback, native slot creation, or automatic retry.
   result=await secondaryText({...request,ownerId:identity.ownerId,universeId:identity.universeId});
  }else throw Error("Provider unavailable");
  if(typeof result!=="string"||!result.trim()||result.length>24000)throw Error("Invalid generation response");
  return result;
 };
}
module.exports={createPrivateTextRouter};
