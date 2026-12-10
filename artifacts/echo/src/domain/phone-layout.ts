export const phoneRegions=['first','second','dock'] as const;
export type PhoneRegion=typeof phoneRegions[number];
export type PhoneLayout<T extends string>=Record<PhoneRegion,T[]>;
export function movePhoneItem<T extends string>(layout:PhoneLayout<T>,item:T,destination:PhoneRegion,target:T|undefined,isWidget:(item:T)=>boolean):PhoneLayout<T>|null{
 const source=phoneRegions.find(r=>layout[r].includes(item));
 if(!source||item===target||(destination==='dock'&&isWidget(item)))return null;
 const next={first:[...layout.first],second:[...layout.second],dock:[...layout.dock]};
 const from=next[source].indexOf(item);
 const to=target?next[destination].indexOf(target):next[destination].length;
 if(to<0)return null;
 if(source!==destination&&destination==='dock'&&next.dock.length>=4){
  if(!target||isWidget(target))return null;
  next[source][from]=target;next.dock[to]=item;
 }else{
  next[source].splice(from,1);
  next[destination].splice(Math.min(to,next[destination].length),0,item);
 }
 return next;
}
