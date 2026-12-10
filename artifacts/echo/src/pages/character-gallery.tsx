import { useParams } from 'wouter';
import { useUser } from '@clerk/react';
import { useSocial } from '@/store/social-store';
import { TopBar, useBack } from '@/components/echo/top-bar';
import { PhoneGallery } from './phone-hub';
import { useLanguage } from '@/lib/i18n';
import { galleryLabels } from '@/lib/gallery-translations';
export default function CharacterGalleryPage(){
 const {id}=useParams<{id:string}>();const {state,universeId,me,actions}=useSocial();const {user}=useUser();const back=useBack();
 const language=useLanguage();const character=state.characters.find(c=>c.id===id&&!c.archived);const labels=galleryLabels[language];
 if(!character)return <main className="mx-auto max-w-2xl px-4 pb-28"><TopBar title={labels.title} onBack={back}/><p className="mt-6 text-sm text-muted-foreground">{labels.missing}</p></main>;
 const key='echo:phone:'+ (user?.id??'local')+':'+universeId+':'+character.id;
 function update(field:'wallpaper'|'widgetPhoto',ref:string){try{const prior=JSON.parse(localStorage.getItem(key)??'{}');localStorage.setItem(key,JSON.stringify({...prior,[field]:ref}));}catch{window.alert(language==='es'?'No se pudo guardar la foto del teléfono.':'Could not save phone photo.');}}
 return <div className="echo-phone"><PhoneGallery key={key} account={character} universeId={universeId} es={language==='es'} isActive={me.id===character.id} onExit={back} onWallpaper={ref=>update('wallpaper',ref)} onWidget={ref=>update('widgetPhoto',ref)} onActivate={()=>actions.switchIdentity(character.id)}/></div>;
}
