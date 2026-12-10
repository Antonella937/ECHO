import type { Comment, SocialState } from './types';

/** Community guests are not character accounts. The old autonomy scheduler
 * mistook their placeholder author ID for the owner of a real reply target. */
export function normalizePostComment(comment: Comment, parent?: Comment, postAuthorId?: string): Comment {
  if(comment.origin==='autonomy' && parent?.guestHandle && parent.postId===comment.postId &&
    parent.authorId===postAuthorId && comment.replyToAuthorId===postAuthorId)
    return {...comment,parentId:null,replyToAuthorId:null};
  return comment;
}
export function postCommentThreads(state: Pick<SocialState,'posts'|'comments'>,postId:string){
 const post=state.posts.find(p=>p.id===postId);
 const all=state.comments.filter(c=>c.postId===postId).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
 const byId=new Map(all.map(c=>[c.id,c]));
 const roots:Comment[]=[],replies=new Map<string,Comment[]>();
 for(const raw of all){
  const c=normalizePostComment(raw,raw.parentId?byId.get(raw.parentId):undefined,post?.authorId);
  // Resolve valid reply ancestry, keeping every real descendant at one indentation.
  let parent=c.parentId?byId.get(c.parentId):undefined;
  if(!parent||parent.id===c.id||parent.guestHandle){roots.push(parent?.guestHandle?{...c,parentId:null,replyToAuthorId:null}:c);continue;}
  const seen=new Set([c.id]);let valid=true;
  while(parent){
   if(seen.has(parent.id)){valid=false;break;}
   seen.add(parent.id);
   const normalized=normalizePostComment(parent,parent.parentId?byId.get(parent.parentId):undefined,post?.authorId);
   if(!normalized.parentId||!byId.has(normalized.parentId))break;
   const next=byId.get(normalized.parentId)!;
   if(next.guestHandle)break;
   parent=next;
  }
  if(!valid||!parent){roots.push(c);continue;}
  const list=replies.get(parent.id)??[];list.push(c);replies.set(parent.id,list);
 }
 return {roots,replies};
}
export function canEditPostComment(state:Pick<SocialState,'posts'>,comment:Comment,actor:string){
 const post=state.posts.find(p=>p.id===comment.postId);
 return !!post && (post.authorId===actor || (!comment.guestHandle&&comment.authorId===actor));
}
export function editPostComment(state:SocialState,id:string,actor:string,text:string):SocialState{
 const comment=state.comments.find(c=>c.id===id);
 if(!comment||!canEditPostComment(state,comment,actor))throw Error('No podés editar este comentario.');
 const clean=text.trim();
 if(!clean||clean.length>(comment.guestHandle?500:2000))throw Error('El comentario está vacío o supera el límite de caracteres.');
 return {...state,comments:state.comments.map(c=>c.id===id?{...c,text:clean}:c),notifications:state.notifications.map(n=>n.commentId===id&&(n.kind==='comment'||n.kind==='reply')?{...n,excerpt:clean.slice(0,180)}:n)};
}
