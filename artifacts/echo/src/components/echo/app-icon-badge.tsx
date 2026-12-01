import { useEffect } from 'react';
import { useUser } from '@clerk/react';
import { customFetch } from '@workspace/api-client-react';
import { useSocial } from '@/store/social-store';

/** Server-authoritative count of unread DMs and groups across active universes. */
export function AppIconBadge() {
  const { state, universeId } = useSocial();
  const { user }=useUser();
  const ownerId=user?.id;
  useEffect(() => {
    if(!ownerId)return;
    const nav=navigator as Navigator & {setAppBadge?:(count?:number)=>Promise<void>;clearAppBadge?:()=>Promise<void>};
    if(!nav.setAppBadge)return;
    let disposed=false,busy=false;
    const update=async()=>{
      if(disposed||busy||document.visibilityState==='hidden')return;
      busy=true;
      try{
        const result=await customFetch<{count:number;asOf:number}>('/api/universe/push-badge?universeId='+encodeURIComponent(universeId),{method:'GET',responseType:'json'});
        if(disposed||!Number.isSafeInteger(result.count)||result.count<0)return;
        if(result.count===0&&nav.clearAppBadge)await nav.clearAppBadge();else await nav.setAppBadge?.(result.count);
        const registration=await navigator.serviceWorker?.getRegistration('/onesignal/');
        await registration?.update().catch(()=>{});
        registration?.active?.postMessage({type:'ECHO_BADGE_SYNC',count:result.count,asOf:result.asOf,universeId});
      }catch{/* Retain last known count during offline or authorization failures. */}
      finally{busy=false;}
    };
    void update();
    const timer=window.setInterval(update,15000);
    document.addEventListener('visibilitychange',update);
    return()=>{disposed=true;window.clearInterval(timer);document.removeEventListener('visibilitychange',update);};
  },[ownerId,universeId,state.messages]);
  return null;
}
