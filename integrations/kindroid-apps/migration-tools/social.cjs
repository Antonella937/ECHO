"use strict";
// Offline projection only. Originals, including unsupported fields, remain in source-archive.json.
const core=require("../echo-edition/core.js");
function prepareSocial(src,s,{local,date,ids,media,issue,omitUnavailableStories=false}){
 const arr=v=>Array.isArray(v)?v:[],own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 const posts=new Map(),stories=new Map(),commentIds=new Set(),highlightIds=new Set();
 const author=(kind,id,source)=>{if(!ids.has(source))throw Error("Unknown "+kind+" author: "+id);return ids.get(source);};
 function list(values,kind,id,field,exclude){
  const out=new Set();for(const v of arr(values)){if(!ids.has(v)){issue(kind,id,field+" references unmapped account");continue;}const a=ids.get(v);if(a===exclude){issue(kind,id,field+" contains unsupported self reference");continue;}out.add(a);}return [...out];
 }
 function visual(url,kind,id){
  if(typeof url!=="string"||!url){issue(kind,id,"Missing source media URL");return null;}
  const ref=own(media,url)?media[url]:null;
  if(!core.visualOk(ref)||/^(?:clip-(?:wav|mp3)-|data:audio\/)/.test(ref)){issue(kind,id,"Visual asset pending conversion");return null;}
  return ref;
 }
 function still(url,kind,id){const ref=visual(url,kind,id);if(ref&&!/^(?:media-|data:image\/jpeg;)/.test(ref)){issue(kind,id,"Cover must be a still photo");return null;}return ref;}
 function base(kind,e){return {id:local(kind,e.id),author:author(kind,e.id,e.authorId),text:e.caption||"",at:date(e.createdAt),source:"manual"};}
 function metrics(kind,e){if(e.displayMetrics&&Object.keys(e.displayMetrics).length)issue(kind,e.id,"Historical display metrics preserved in source archive; UI mapping pending");}
 function music(kind,e,target){
  if(e.music?.title&&typeof e.music.artist==="string")target.music={song:e.music.title,artist:e.music.artist};
  if(e.musicClip){issue(kind,e.id,"Original music excerpt and track mapping pending");}
 }
 for(const e of arr(src.posts)){
  if(!e.id||posts.has(e.id))throw Error("Missing or duplicate post");
  const p=base("post",e),urls=arr(e.media).length?e.media.map(m=>typeof m==="string"?m:m?.url):e.image?[e.image]:[];
  p.images=urls.slice(0,4).map(url=>visual(url,"post",e.id)).filter(Boolean);
  if(urls.length>4)issue("post",e.id,"Carousel exceeds supported image count");
  p.likes=list(e.likes,"post",e.id,"likes");p.savedBy=list(e.savedBy,"post",e.id,"savedBy");
  p.tags=list(e.taggedAccountIds,"post",e.id,"tags",p.author);p.comments=[];if(typeof e.commentsEnabled==="boolean")p.commentsEnabled=e.commentsEnabled;if(e.location)p.location=e.location;
  if(!p.images.length)delete p.images;
  metrics("post",e);music("post",e,p);posts.set(e.id,p);s.posts.push(p);
 }
 let guestComments=0;
 for(const e of arr(src.comments)){
  if(!e.id||commentIds.has(e.id))throw Error("Missing or duplicate comment");commentIds.add(e.id);
  const p=posts.get(e.postId);if(!p){issue("comment",e.id,"Original post missing");continue;}
  if(e.guestHandle){if(typeof e.guestHandle!=="string"||e.guestHandle.length>100||!e.guestHandle.trim()){guestComments++;issue("comment",e.id,"Unsupported guest handle; retained in archive");continue;}p.comments.push({id:local("comment",e.id),guestHandle:e.guestHandle,text:e.text||"",at:date(e.createdAt)});if(e.parentId||e.replyToAuthorId||arr(e.likes).length)issue("comment",e.id,"Guest comment thread and likes retained in archive");continue;}
  const c={id:local("comment",e.id),author:author("comment",e.id,e.authorId),text:e.text||"",at:date(e.createdAt)};
  if(e.parentId||e.replyToAuthorId||arr(e.likes).length)issue("comment",e.id,"Thread and comment likes retained in archive; UI mapping pending");
  p.comments.push(c);
 }
 for(const p of s.posts)p.comments.sort((a,b)=>a.at-b.at);
 for(const e of arr(src.stories)){
  if(!e.id||stories.has(e.id))throw Error("Missing or duplicate story");
  const st=base("story",e);st.audience="all";
  // The source collection has no separate audience field in the inspected schema. Never widen explicit restrictions.
  if(e.audience!==undefined&&e.audience!=="all"){issue("story",e.id,"Restricted audience needs explicit mapping; story deferred");continue;}
  if(e.repostOfPostId){
   const original=posts.get(e.repostOfPostId);
   if(original)st.sharedPostId=original.id;else issue("story",e.id,"Original shared post missing");
  }
  if(e.image&&!st.sharedPostId){const ref=visual(e.image,"story",e.id);if(ref)st.images=[ref];else if(omitUnavailableStories){issue("story",e.id,"Unavailable visual story omitted by owner; original retained in archive");continue;}}
  if(e.image&&st.sharedPostId)issue("story",e.id,"Original repost preview retained in source archive");
  st.views=list(e.seenBy,"story",e.id,"views",st.author);st.storyLikes=list(e.likes,"story",e.id,"likes",st.author);st.mentions=list(e.mentionedAccountIds,"story",e.id,"mentions",st.author);
  if(arr(e.reactions).length)issue("story",e.id,"Historical emoji reactions retained in archive; UI mapping pending");
  metrics("story",e);music("story",e,st);stories.set(e.id,st);s.stories.push(st);
 }
 for(const e of [...arr(src.highlights)].sort((a,b)=>(a.order??0)-(b.order??0))){
  if(!e.id||highlightIds.has(e.id))throw Error("Missing or duplicate highlight");highlightIds.add(e.id);
  const id=author("highlight",e.id,e.authorId),p=s.profiles.find(p=>p.id===id),h={id:local("highlight",e.id),title:e.title,storyIds:[]};
  for(const source of arr(e.storyIds)){const st=stories.get(source);if(!st||st.author!==id){issue("highlight",e.id,"Missing or foreign story");continue;}if(!h.storyIds.includes(st.id))h.storyIds.push(st.id);}
  if(e.coverImage){const ref=still(e.coverImage,"highlight",e.id);if(ref)h.cover=ref;}
  if(!h.cover&&e.coverStoryId){const st=stories.get(e.coverStoryId);if(st&&h.storyIds.includes(st.id))h.coverStory=st.id;else issue("highlight",e.id,"Cover story unavailable");}
  if(omitUnavailableStories&&!h.storyIds.length&&(!h.cover||arr(e.storyIds).length)){issue("highlight",e.id,"No available stories; retained only in archive");continue;}if(!h.cover&&!h.coverStory&&omitUnavailableStories){const fallback=h.storyIds.find(id=>s.stories.find(st=>st.id===id)?.images?.some(ref=>core.visualFormat(ref)==="jpg"));if(fallback)h.coverStory=fallback;}if(!p.highlights)p.highlights=[];p.highlights.push(h);
 }
 return {postsSource:arr(src.posts).length,postsPrepared:s.posts.length,storiesSource:arr(src.stories).length,storiesPrepared:s.stories.length,commentsSource:arr(src.comments).length,commentsPrepared:s.posts.reduce((n,p)=>n+p.comments.length,0),guestCommentsDeferred:guestComments,guestCommentsPrepared:s.posts.reduce((n,p)=>n+p.comments.filter(c=>c.guestHandle!==undefined).length,0),highlightsSource:arr(src.highlights).length,highlightsPrepared:s.profiles.reduce((n,p)=>n+(p.highlights||[]).length,0),postLikesPrepared:s.posts.reduce((n,p)=>n+p.likes.length,0),storyViewsPrepared:s.stories.reduce((n,p)=>n+p.views.length,0),sharedStoriesPrepared:s.stories.filter(st=>st.sharedPostId).length};
}
module.exports={prepareSocial};
