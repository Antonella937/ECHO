import {useEffect,useRef,useState,useCallback} from 'react';
import {customFetch} from '@workspace/api-client-react';
export type Collection={favorites:string[];playlists:{id:string;name:string;trackIds:string[]}[]};
export type Change={action:'favorite';trackId:string;on:boolean}|{action:'create'|'rename';id:string;name:string}|{action:'delete';id:string}|{action:'membership';id:string;trackId:string;on:boolean}|{action:'import';collection:Collection};
const empty:Collection={favorites:[],playlists:[]};
const endpoint='/api/character-phone/music-collection';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function useMusicCollection(ownerId:string,universeId:string,characterId:string,enabled=true){
 const scope=JSON.stringify([ownerId,universeId,characterId]);const [value,setValue]=useState<Collection>(empty),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const generation=useRef(0),lock=useRef(false),active=useRef(scope);active.current=scope;
 const key={universeId,characterId};
 const send=useCallback((change:Change)=>customFetch<Collection>(endpoint,{method:'POST',responseType:'json',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,characterId,change})}),[universeId,characterId]);
 const refresh=useCallback(async()=>{
 if(!enabled||!ownerId||lock.current)return;const n=generation.current;const valid=()=>n===generation.current&&active.current===scope;
 lock.current=true;
 try{let r=await customFetch<Collection>(endpoint+'?'+new URLSearchParams({universeId,characterId}),{responseType:'json'});if(!valid())return;
 const marker='echo-music-collection-import:'+scope;
 try{if(!localStorage.getItem(marker)){const phone=JSON.parse(localStorage.getItem('echo:phone:'+ownerId+':'+universeId+':'+characterId)??'{}')??{};
 const favorites=Array.isArray(phone.musicFavorites)?[...new Set<string>(phone.musicFavorites.filter((x:unknown):x is string=>typeof x==='string'&&uuid.test(x)))].slice(0,500):[];
 const playlists=Array.isArray(phone.musicPlaylists)?phone.musicPlaylists.filter((p:Collection['playlists'][number])=>p&&typeof p.id==='string'&&uuid.test(p.id)&&typeof p.name==='string'&&p.name.trim()&&Array.isArray(p.trackIds)).slice(0,100).map((p:Collection['playlists'][number])=>({id:p.id,name:p.name.trim().slice(0,80),trackIds:[...new Set(p.trackIds.filter(x=>typeof x==='string'&&uuid.test(x)))].slice(0,500)})):[];
 if(favorites.length||playlists.length)r=await send({action:'import',collection:{favorites,playlists}});if(valid())localStorage.setItem(marker,'1');
 }}catch{if(valid())setError('Legacy collection not imported yet');}
 if(valid()){setValue(r);setReady(true);}
 }catch{if(valid())setError('Music collection unavailable');}finally{if(valid())lock.current=false;}
 },[scope,enabled,ownerId,universeId,characterId,send]);
 useEffect(()=>{generation.current++;lock.current=false;setValue(empty);setReady(false);setBusy(false);setError('');void refresh();const timer=window.setInterval(()=>{if(!document.hidden)void refresh();},10000);const focus=()=>{if(!document.hidden)void refresh();};window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);return()=>{generation.current++;window.clearInterval(timer);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);};},[refresh]);
 const change=async(action:Change)=>{if(!enabled||!ready||lock.current)return false;const n=generation.current;const valid=()=>n===generation.current&&active.current===scope;lock.current=true;setBusy(true);setError('');try{const r=await send(action);if(valid())setValue(r);return valid();}catch{if(valid())setError('Music collection change failed');return false;}finally{if(valid()){lock.current=false;setBusy(false);}}};
 return {value,ready,busy,error,change,refresh};
}
