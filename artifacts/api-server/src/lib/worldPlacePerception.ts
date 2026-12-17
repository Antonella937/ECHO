import { db } from '@workspace/db';
import { sql } from 'drizzle-orm';
import { ownPlacePerception, perceptionText, type World } from '../autonomy/world-policy';

export async function actorPlacePerception(owner:string,universe:string,actor:string,scene?:{title:string;premise:string;canon:string;participants:string[]}){
 if(process.env.ECHO_WORLD_CONTEXT_ENABLED!=='true')return '';
 if(scene&&scene.canon!=='main')return '';
 const [row]=(await db.execute(sql`SELECT state FROM echo_phone_comms WHERE owner_id=${owner} AND universe_id=${universe}`)).rows;
 const world=(row?.state as {world?:World}|undefined)?.world;
 if(!world||!Array.isArray(world.places)||!Array.isArray(world.positions))return '';
 const now=Date.now(),p=ownPlacePerception(world,actor,now);
 if(!p)return '';
 if(scene){
  // A scene must explicitly name the actual setting. A casual mention cannot
  // move someone there; shared context requires every participant to be present.
  const norm=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const name=norm(p.place),alias=name.split(' ')[0],source=' '+norm(scene.title+' '+scene.premise)+' ';
  if(!source.includes(' '+name+' ')&&!(alias.length>=4&&world.places.filter(x=>norm(x.name).split(' ')[0]===alias).length===1&&source.includes(' '+alias+' ')))return '';
  if(!scene.participants.every(id=>ownPlacePerception(world,id,now)?.placeId===p.placeId))return '';
  // Shared group context may describe the physical environment, never individual visits.
  return perceptionText({...p,room:undefined,observations:''},false);
 }
 return perceptionText(p);
}
