/** Lock-screen copy only. Do not include private text unless the owner opted in. */
export function pushText(value: unknown, max = 160): string {
  if (typeof value !== "string") return "";
  const clean=value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g," ").replace(/\s+/g," ").trim();
  const chars=Array.from(clean);
  return chars.length>max?chars.slice(0,max-1).join("")+"…":clean;
}
export function privateMessageCopy(name: unknown, excerpt: unknown, preview: boolean) {
  return {title:pushText(name,64)||"ECHO",body:(preview?pushText(excerpt):"")||"Te envió un mensaje"};
}
export function groupMessageCopy(group:unknown,sender:unknown,excerpt:unknown,preview:boolean){
  const title=pushText(group,64)||"ECHO",name=pushText(sender,48)||"Alguien";
  const message=preview?pushText(excerpt,110):"";
  return {title,body:message?name+": "+message:name+" envió un mensaje al grupo"};
}
export function pushDestination(path:string,universeId?:string){
  const url=new URL(path,"https://echo-3o2.pages.dev");
  if(url.origin!=="https://echo-3o2.pages.dev")throw Error("invalid push destination");
  if(universeId)url.searchParams.set("pushUniverse",universeId);
  return url.toString();
}
export type LikeNotice={id:string;kind:string;postId?:string|null;actorId:string};
export function batchLikes<T extends LikeNotice>(notices:T[]):T[][]{
  const groups:T[][]=[],byPost=new Map<string,T[]>();
  for(const n of notices){
    if(n.kind!=="like"||!n.postId){groups.push([n]);continue;}
    const old=byPost.get(n.postId);if(old)old.push(n);else{const group=[n];byPost.set(n.postId,group);groups.push(group);}
  }
  return groups;
}
