import {pool} from '@workspace/db';
type Sink=()=>void;
const subscribers=new Map<string,Set<Sink>>();
let connecting:Promise<void>|undefined;
let connected=false;
const scope=(owner:string,universe:string)=>JSON.stringify([owner,universe]);
async function connect(){
 if(connected)return;
 if(!connecting)connecting=(async()=>{
 const client=await pool.connect();
 let released=false;
 const release=()=>{if(released)return;released=true;connected=false;client.release(true);};
 client.on('error',release);
 client.on('end',release);
 client.on('notification',n=>{if(n.channel!=='echo_texts_changed'||!n.payload)return;try{const ids=JSON.parse(n.payload);if(!Array.isArray(ids)||ids.length!==2||!ids.every(x=>typeof x==='string'))return;for(const sink of subscribers.get(scope(ids[0],ids[1]))??[])sink();}catch{}});
 try{await client.query('LISTEN echo_texts_changed');connected=true;}catch(e){release();throw e;}
 })().finally(()=>{connecting=undefined;});
 await connecting;
}
export async function subscribeTextsEvents(owner:string,universe:string,sink:Sink):Promise<()=>void>{
 const key=scope(owner,universe);const set=subscribers.get(key)??new Set<Sink>();
 let total=0;for(const s of subscribers.values())total+=s.size;
 if(total>=200||set.size>=8)throw Error('TEXTS_EVENT_LIMIT');
 await connect();
 const current=subscribers.get(key)??new Set<Sink>();
 if(current.size>=8)throw Error('TEXTS_EVENT_LIMIT');
 current.add(sink);subscribers.set(key,current);
 return()=>{current.delete(sink);if(!current.size)subscribers.delete(key);};
}
