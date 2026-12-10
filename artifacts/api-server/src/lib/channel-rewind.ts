/** Exact suffix only: the server refuses a stale or partially visible confirmation. */
export function confirmedRewindTail<T extends {id:string}>(ordered:T[],anchorId:string,expectedIds:string[]){
 const index=ordered.findIndex(row=>row.id===anchorId);
 if(index<0)return null;
 const tail=ordered.slice(index+1).map(row=>row.id);
 return tail.length>0&&tail.length===expectedIds.length&&tail.every((id,i)=>id===expectedIds[i])?tail:null;
}

/** Notes may reuse public AI captions, never private or annotated context. */
export function noteFromCaption(value:unknown){
 if(typeof value!=="string")return null;
 const line=value.trim().replace(/\s+/g," ");
 if(!line||line.length>60||/https?:\/\/|\[|\]|@|#|\*/u.test(line))return null;
 return line;
}
