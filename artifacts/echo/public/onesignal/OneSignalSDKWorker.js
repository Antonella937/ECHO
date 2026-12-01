// OneSignal is the only OS notification renderer. Badge follows the last open universe.
let queue=Promise.resolve();
function syncBadge(data,foreground=false){
  queue=queue.catch(()=>{}).then(async()=>{
    const count=data?.badge_count??data?.count,asOf=data?.badge_as_of??data?.asOf,universe=data?.badge_universe??data?.universeId;
    if(!Number.isSafeInteger(count)||count<0||!Number.isFinite(asOf)||typeof universe!=='string')return;
    const cache=await caches.open('echo-push-badge-v2');
    const key=new URL('/__echo_badge_state',self.location.origin).href;
    const previous=await cache.match(key);
    const stored=previous?await previous.json():null;
    if(!foreground&&(!stored||stored.universe!==universe))return;
    if(stored&&asOf<stored.asOf)return;
    if(count===0&&typeof self.navigator.clearAppBadge==='function')await self.navigator.clearAppBadge();
    else if(typeof self.navigator.setAppBadge==='function')await self.navigator.setAppBadge(count);
    await cache.put(key,new Response(JSON.stringify({universe,asOf})));
  });
  return queue;
}
self.addEventListener('push',event=>{
  try{
    const raw=event.data?.json()??{};
    let custom=raw.custom;if(typeof custom==='string'){try{custom=JSON.parse(custom)}catch{custom={}}}
    const data=custom?.a??raw.data??raw.additionalData??raw;
    event.waitUntil(syncBadge(data).catch(()=>{}));
  }catch{}
});
self.addEventListener('message',event=>{
  if(event.data?.type==='ECHO_BADGE_SYNC')event.waitUntil(syncBadge(event.data,true).catch(()=>{}));
});
importScripts('https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js');
