import {useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ChevronDown,Check,X,MoreHorizontal,Rewind,Star,Pencil,GitBranch,Copy,Pin,Trash2,Headphones,Mic,Sparkles,CornerUpLeft,Volume2,Camera,RefreshCw} from 'lucide-react';
import {useSocial} from '@/store/social-store';
import {useLanguage} from '@/lib/i18n';
import {CharacterAvatar} from './avatar';
import {SocialText} from './social-text';

export function ChatIdentity({allowed,excluded,disabled=false,hasDraft=false}:{allowed?:string[];excluded?:string;disabled?:boolean;hasDraft?:boolean}){
 const {me,state,actions,syncing}=useSocial();const es=useLanguage()==='es';const [open,setOpen]=useState(false);const [search,setSearch]=useState('');
 const choices=state.characters.filter(c=>!c.archived&&c.id!==excluded&&(!allowed||allowed.includes(c.id)));
 return <div className="w-full min-w-0"><button type="button" disabled={disabled||syncing} onClick={()=>{setSearch('');setOpen(true);}} className="echo-chat-identity flex max-w-full items-center gap-2 px-1 py-1 text-xs text-muted-foreground disabled:opacity-50" aria-expanded={open}><CharacterAvatar character={me} size={22}/><span>{es?'Escribiendo como':'Chatting as'}</span><strong className="truncate text-primary">{me.name}</strong><ChevronDown size={14}/></button>
 {open&&createPortal(<div className="echo-chat-context" role="dialog" aria-modal="true" aria-label={es?'Elegir identidad':'Choose identity'} onClick={()=>setOpen(false)}><section className="echo-chat-context-panel" onClick={e=>e.stopPropagation()}><header className="flex items-center justify-between"><strong>{es?'Escribiendo como':'Chatting as'}</strong><button type="button" aria-label={es?'Cerrar':'Close'} onClick={()=>setOpen(false)}><X size={20}/></button></header><p className="text-xs text-muted-foreground">{es?'Cambia la identidad activa de ECHO. Cada cuenta conserva su propio historial.':'Switch the active ECHO identity. Each account keeps its own history.'}</p><input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder={es?'Buscar identidad':'Find identity'} className="rounded-xl border border-border bg-background/60 p-2 text-sm"/><div className="max-h-[42dvh] overflow-auto">{choices.filter(c=>(c.name+' '+c.handle).toLowerCase().includes(search.toLowerCase())).map(c=><button key={c.id} type="button" disabled={disabled||syncing} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-secondary/50" onClick={()=>{if(c.id!==me.id){if(hasDraft&&!window.confirm(es?'¿Cambiar identidad y descartar este borrador?':'Switch identity and discard this draft?'))return;actions.switchIdentity(c.id);void actions.retrySync().catch(()=>{});}setOpen(false);}}><CharacterAvatar character={c} size={36}/><span className="min-w-0 flex-1"><strong className="block truncate text-sm">{c.name}</strong><small className="block truncate text-muted-foreground">@{c.handle}</small></span>{c.id===me.id&&<Check size={18} className="text-primary"/>}</button>)}</div></section></div>,document.body)}</div>;
}
export const CHAT_REACTIONS = ['❤️','😂','😮','😢','🔥','👍','🖤'] as const;
const actionIcons={rewind:Rewind,favorite:Star,edit:Pencil,scene:GitBranch,copy:Copy,pin:Pin,delete:Trash2,listen:Volume2,voice:Mic,tweak:Sparkles,reply:CornerUpLeft,selfie:Camera,regenerate:RefreshCw};
export type ChatMenuAction={id:keyof typeof actionIcons;label:string;run?:()=>void;disabled?:boolean;wide?:boolean;selected?:boolean};
export function ChatActionMenu({actions}:{actions:ChatMenuAction[]}){
 return <>{actions.map(action=>{const Icon=actionIcons[action.id];return <button key={action.id} type="button" data-action={action.id} disabled={action.disabled||!action.run} onClick={action.run} className={action.wide?'echo-chat-action-wide':undefined} aria-pressed={action.id==='favorite'?!!action.selected:undefined}><Icon size={26} strokeWidth={1.8} fill={action.selected?'currentColor':'none'}/><span>{action.label}</span></button>})}</>;
}
export function OwnMessageActions({rewind,favorite,edit,scene,copy,favorited=false,es=false}:{rewind?:()=>void;favorite?:()=>void;edit?:()=>void;scene?:()=>void;copy?:()=>void;favorited?:boolean;es?:boolean}){
 return <ChatActionMenu actions={[
  {id:'rewind',label:'Rewind',run:rewind},
  {id:'favorite',label:es?'Favorito':'Favorite',run:favorite,selected:favorited},
  {id:'edit',label:es?'Editar':'Edit',run:edit},
  {id:'scene',label:es?'Crear escena':'Create scene',run:scene,wide:true},
  {id:'copy',label:es?'Copiar':'Copy',run:copy},
 ]}/>;
}
export function ReceivedMessageActions({kind,es=false,rewind,favorite,edit,listen,voice,selfie,scene,regenerate,copy,favorited=false}:{kind:'dm'|'group'|'scene';es?:boolean;rewind?:()=>void;favorite?:()=>void;edit?:()=>void;listen?:()=>void;voice?:()=>void;selfie?:()=>void;scene?:()=>void;regenerate?:()=>void;copy?:()=>void;favorited?:boolean}){
 const common:ChatMenuAction[]=[{id:'rewind',label:'Rewind',run:rewind}];
 const editAction:ChatMenuAction={id:'edit',label:es?'Editar':'Edit',run:edit};
 const copyAction:ChatMenuAction={id:'copy',label:es?'Copiar':'Copy',run:copy};
 if(kind==='scene')return <ChatActionMenu actions={[...common,editAction,copyAction]}/>;
 return <ChatActionMenu actions={[
 ...common,{id:'favorite',label:es?'Favorito':'Favorite',run:favorite,selected:favorited},editAction,
 {id:'listen',label:es?'Generar voz':'Generate voice',run:listen},
 {id:'voice',label:es?'Respuesta de voz':'Voice reply',run:voice},
 {id:'selfie',label:'AutoSelfie',run:selfie},
 {id:'scene',label:es?'Crear escena':'Create scene',run:scene},
 {id:'regenerate',label:es?'Regenerar':'Regenerate',run:regenerate},copyAction]}/>;
}
export function ChatContext({text,mine=false,children,onClose,onReact,reaction}:{text:string;mine?:boolean;children:ReactNode;onClose:()=>void;onReact?:(value:string)=>void;reaction?:string}){
 const es=useLanguage()==='es';
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[onClose]);
 return createPortal(<div className="echo-chat-context echo-message-context" role="dialog" aria-modal="true" aria-label={es?'Opciones del mensaje':'Message options'} onClick={onClose}><section className={'echo-message-context-stack '+(mine?'is-own':'is-peer')} onClick={e=>e.stopPropagation()}><div className={'echo-chat-context-preview '+(mine?'echo-chat-own':'echo-chat-peer')} onContextMenu={e=>e.preventDefault()}><SocialText text={text||'…'}/></div>{onReact&&<div className="echo-message-reactions" aria-label={es?'Reacciones':'Reactions'}>{CHAT_REACTIONS.map(value=><button key={value} type="button" aria-label={value} aria-pressed={reaction===value} onClick={()=>{onReact(value);onClose();}}>{value}</button>)}</div>}<div className="echo-chat-context-actions echo-message-actions">{children}</div></section></div>,document.body);
}
export function HeldMessage({children,actions,text,mine=false,showTrigger=true,onReact,reaction}:{children:ReactNode;actions:(close:()=>void)=>ReactNode;text:string;mine?:boolean;showTrigger?:boolean;onReact?:(value:string)=>void;reaction?:string}){
 const [open,setOpen]=useState(false);const timer=useRef<ReturnType<typeof setTimeout>|null>(null);const start=useRef<{x:number;y:number}|null>(null);
 const clear=()=>{if(timer.current)clearTimeout(timer.current);timer.current=null;start.current=null;};
 useEffect(()=>()=>clear(),[]);
 return <div className="echo-held-message min-w-0 w-full" onContextMenu={e=>{if((e.target as HTMLElement).closest('button,a,input,textarea,audio,video'))return;e.preventDefault();clear();setOpen(true);}} onTouchStart={e=>{if((e.target as HTMLElement).closest('button,a,input,textarea,audio,video')||e.touches.length!==1)return;clear();const p=e.touches[0];start.current={x:p.clientX,y:p.clientY};timer.current=setTimeout(()=>setOpen(true),550);}} onTouchMove={e=>{const p=e.touches[0];if(start.current&&p&&Math.hypot(p.clientX-start.current.x,p.clientY-start.current.y)>12)clear();}} onTouchEnd={clear} onTouchCancel={clear}>
 {children}{showTrigger&&<div className={'flex '+(mine?'justify-end':'justify-start')}><button type="button" onClick={()=>setOpen(true)} aria-label="Opciones del mensaje" className="grid size-7 place-items-center text-muted-foreground"><MoreHorizontal size={16}/></button></div>}{open&&<ChatContext text={text} mine={mine} onClose={()=>setOpen(false)} onReact={onReact} reaction={reaction}>{actions(()=>setOpen(false))}</ChatContext>}</div>;
}
