// OneSignal renders the notification. This listener only updates the iOS web-app badge.
let lastBadge=0;
async function updateBadge(data){
  const count=data?.badge_count??data?.count,asOf=data?.badge_as_of??data?.asOf;
  if(!Number.isSafeInteger(count)||count<0||!Number.isFinite(asOf))return;
  const cache=await caches.open('echo-push-badge-v1');
  const key=new URL('/__echo_badge_version',self.location.origin).href;
  const previous=await cache.match(key);
  const stored=previous?Number(await previous.text()):0;
  if(asOf<Math.max(lastBadge,stored))return;
  lastBadge=asOf;
  if(typeof self.navigator.setAppBadge==='function')await self.navigator.setAppBadge(count);
  await cache.put(key,new Response(String(asOf)));
}
self.addEventListener('push',event=>{
  try{
    const raw=event.data?.json()??{};
    let custom=raw.custom;if(typeof custom==='string'){try{custom=JSON.parse(custom)}catch{custom={}}}
    const data=custom?.a??raw.data??raw.additionalData??raw;
    event.waitUntil(updateBadge(data).catch(()=>{}));
  }catch{}
});
self.addEventListener('message',event=>{
  if(event.data?.type==='ECHO_BADGE_SYNC')event.waitUntil(updateBadge(event.data).catch(()=>{}));
});
importScripts('https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js');
