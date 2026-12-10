/** Exact suffix only: the server refuses a stale or partially visible confirmation. */
export function confirmedRewindTail<T extends {id:string}>(ordered:T[],anchorId:string,expectedIds:string[]){
 const index=ordered.findIndex(row=>row.id===anchorId);
 if(index<0)return null;
 const tail=ordered.slice(index+1).map(row=>row.id);
 return tail.length>0&&tail.length===expectedIds.length&&tail.every((id,i)=>id===expectedIds[i])?tail:null;
}
