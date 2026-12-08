"use strict";
// Pure shared rules mirrored from screen/app.js; parity checked in test.cjs.
const MAX=300, DAY=86400000;
const empty=()=>({version:1,revision:0,world:"My universe",profiles:[],posts:[],stories:[],journal:[],places:[],positions:[],relationships:[],phone:[]});
const string=(v,n)=>typeof v==="string"&&v.length<=n;
const idOk=v=>string(v,200)&&v.length>0;
const soundOptions=["off","soft","chime","pop"];
const uiLanguages=["en","es"];
const autoTextKinds=["gallery_post","gallery_story","pulse","comment","like","story_view","story_like","story_reply","journal","thought","dream","phone_note","mood","collab","memory","idea","unsent","search"];const defaultsAuto=()=>({enabled:false,background:false,limit:5,interval:15,characters:[],channels:[],posts:false,stories:false,pulse:false,comment:false,like:false,story_view:false,story_like:false,story_reply:false,journal:false,thought:false,dream:false,phone_note:false,mood:false});
const defaultAppearance={theme:"dark",accent:"#e4a0b4"};
const accentOk=v=>typeof v==="string"&&/^#[0-9a-fA-F]{6}$/.test(v);
const extraWidgets=["location","mood","event","countdown"];
const optionalApps=["pulse","note","lock","calendar","call","clock","compass","pin","mic","bell","contacts","gift","shirt","smile","heart"];
const pinRecordOk=v=>v===undefined||(v&&typeof v==="object"&&/^[a-f0-9]{32}$/.test(v.salt)&&/^[a-f0-9]{64}$/.test(v.digest));
const imageOk=v=>typeof v==="string"&&v.length<=300000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
function canSeeProfile(s,author,viewer){const p=s.profiles.find(x=>x.id===author);return !!p&&(p.privacy!=="private"||author===viewer||!!viewer&&(p.followersIds||[]).includes(viewer));}
function canSeeStory(s,entry,viewer){return canSeeProfile(s,entry.author,viewer)&&(entry.audience!=="close"||viewer===entry.author||!!viewer&&entry.audienceIds?.includes(viewer));}
function validate(s){
 if(!s||s.version!==1||!Number.isSafeInteger(s.revision)||s.revision<0||!string(s.world,80))throw Error("Unsupported universe format. Nothing was overwritten.");
 for(const key of ["profiles","posts","stories","journal"])if(!Array.isArray(s[key])||s[key].length>MAX)throw Error("Invalid saved universe.");
 if(s.profiles.some(p=>!p||!idOk(p.id)||!string(p.name,80)||!string(p.bio,500)||!["kin","npc","user"].includes(p.type)))throw Error("Invalid profiles.");
 for(const p of s.profiles){const q=p.phonePrefs;if(q!==undefined&&(!q||!pinRecordOk(q.phonePin)||!pinRecordOk(q.secretPin)||typeof q!=="object"||Array.isArray(q)||!["wallpaper","photo"].every(k=>q[k]===undefined||imageOk(q[k]))||!["clock","showPhoto","showMusic","pulse"].every(k=>q[k]===undefined||typeof q[k]==="boolean")||(q.widgetOrder!==undefined&&!(Array.isArray(q.widgetOrder)&&q.widgetOrder.length===2&&q.widgetOrder.includes("photo")&&q.widgetOrder.includes("music")))))throw Error("Invalid phone preferences.");}
 for(const p of s.profiles){const q=p.phonePrefs||{};if(q.extraWidgets!==undefined&&(!Array.isArray(q.extraWidgets)||new Set(q.extraWidgets).size!==q.extraWidgets.length||q.extraWidgets.some(k=>!extraWidgets.includes(k))))throw Error("Invalid extra widgets.");if(q.hiddenApps!==undefined&&(!Array.isArray(q.hiddenApps)||new Set(q.hiddenApps).size!==q.hiddenApps.length||q.hiddenApps.some(k=>!optionalApps.includes(k))))throw Error("Invalid hidden apps.");}
 const ids=new Set(s.profiles.map(p=>p.id));if(ids.size!==s.profiles.length)throw Error("Duplicate profiles.");
 for(const p of s.profiles){
 if((p.handle!==undefined&&!/^[a-zA-Z0-9_.]{1,30}$/.test(p.handle))||["category","location"].some(k=>p[k]!==undefined&&!string(p[k],100))||["followers","following"].some(k=>p[k]!==undefined&&(!Number.isSafeInteger(p[k])||p[k]<0||p[k]>10000000000))||(p.verified!==undefined&&typeof p.verified!=="boolean")||(p.privacy!==undefined&&!["public","private"].includes(p.privacy))||(p.avatar!==undefined&&!imageOk(p.avatar))||(p.followersIds!==undefined&&(!Array.isArray(p.followersIds)||new Set(p.followersIds).size!==p.followersIds.length||p.followersIds.some(id=>!ids.has(id)||id===p.id))))throw Error("Invalid social profile.");
 if(p.galleryAlbums!==undefined&&(!Array.isArray(p.galleryAlbums)||p.galleryAlbums.length>50||new Set(p.galleryAlbums.map(a=>a?.id)).size!==p.galleryAlbums.length||p.galleryAlbums.some(a=>!a||!idOk(a.id)||!string(a.name,60)||!a.name.trim())||new Set(p.galleryAlbums.map(a=>a.name.trim().toLowerCase())).size!==p.galleryAlbums.length))throw Error("Invalid gallery albums.");
 if(p.highlights!==undefined&&(!Array.isArray(p.highlights)||p.highlights.length>30||new Set(p.highlights.map(h=>h?.id)).size!==p.highlights.length||p.highlights.some(h=>!h||!idOk(h.id)||!string(h.title,40)||!Array.isArray(h.storyIds)||h.storyIds.length>100||new Set(h.storyIds).size!==h.storyIds.length||h.storyIds.some(id=>!s.stories.some(st=>st.id===id&&st.author===p.id))||(h.cover!==undefined&&!imageOk(h.cover))||(h.coverStory!==undefined&&!h.storyIds.includes(h.coverStory))||(h.cover!==undefined&&h.coverStory!==undefined))))throw Error("Invalid highlights.");
 }
 if(s.chats===undefined)s.chats=[];
 for(const p of s.profiles)if(p.readNotices!==undefined&&(!Array.isArray(p.readNotices)||p.readNotices.length>1000||new Set(p.readNotices).size!==p.readNotices.length||p.readNotices.some(x=>!string(x,700))))throw Error("Invalid notification preferences.");if(s.receipts===undefined)s.receipts=[];if(s.autonomy===undefined)s.autonomy=defaultsAuto();if(s.preferences===undefined)s.preferences={language:"en",sound:"off"};
 if(!uiLanguages.includes(s.preferences?.language)||!soundOptions.includes(s.preferences?.sound))throw Error("Invalid interface preferences.");
 if(!Array.isArray(s.chats)||s.chats.length>100||new Set(s.chats.map(c=>c?.id)).size!==s.chats.length)throw Error("Invalid conversations.");
 for(const c of s.chats){if(!c||!idOk(c.id)||!string(c.title,100)||!["dm","group","scene"].includes(c.kind)||!Array.isArray(c.members)||c.members.length<2||c.members.length>12||new Set(c.members).size!==c.members.length||c.members.some(id=>!ids.has(id))||(c.kind==="dm"&&c.members.length!==2)||!string(c.context,1600)||typeof c.ended!=="boolean"||!Array.isArray(c.messages)||c.messages.length>MAX||new Set(c.messages.map(m=>m?.id)).size!==c.messages.length||(c.pinnedBy!==undefined&&(!Array.isArray(c.pinnedBy)||new Set(c.pinnedBy).size!==c.pinnedBy.length||c.pinnedBy.some(id=>!ids.has(id))))||(c.readBy!==undefined&&(!Array.isArray(c.readBy)||new Set(c.readBy.map(r=>r?.id)).size!==c.readBy.length||c.readBy.some(r=>!r||!c.members.includes(r.id)||!c.messages.some(m=>m?.id===r.messageId))))||(c.avatar!==undefined&&!imageOk(c.avatar))||(c.background!==undefined&&!imageOk(c.background))||(c.sound!==undefined&&!soundOptions.includes(c.sound)))throw Error("Invalid conversation.");
 for(const m of c.messages)if(!m||!idOk(m.id)||!c.members.includes(m.author)||!string(m.text,1900)||!m.text.trim()||!Number.isFinite(m.at)||!["manual","kin","auto"].includes(m.source)||(m.receipt!==undefined&&!idOk(m.receipt)))throw Error("Invalid conversation message.");}
 const a=s.autonomy;if(a){if(a.rules===undefined)a.rules=[];if(a.channelRules===undefined)a.channelRules=[];if(a.background===undefined)a.background=false;for(const k of autoTextKinds)if(a[k]===undefined)a[k]=false;a.posts=false;a.stories=false;}if(!a||autoTextKinds.some(k=>typeof a[k]!=="boolean")||typeof a.enabled!=="boolean"||typeof a.background!=="boolean"||!Number.isInteger(a.limit)||a.limit<1||a.limit>20||!Number.isInteger(a.interval)||a.interval<5||a.interval>1440||!Array.isArray(a.characters)||new Set(a.characters).size!==a.characters.length||a.characters.some(id=>!s.profiles.some(p=>p.id===id&&p.type==="kin"))||!Array.isArray(a.channels)||new Set(a.channels).size!==a.channels.length||a.channels.some(id=>!s.chats.some(c=>c.id===id))||typeof a.posts!=="boolean"||typeof a.stories!=="boolean")throw Error("Invalid autonomy settings.");
 if(!Array.isArray(a.rules)||new Set(a.rules.map(r=>r?.id)).size!==a.rules.length||a.rules.some(r=>!r||!s.profiles.some(p=>p.id===r.id&&p.type==="kin")||!Array.isArray(r.disabled)||new Set(r.disabled).size!==r.disabled.length||r.disabled.some(k=>!["chat",...autoTextKinds].includes(k))||!Array.isArray(r.blockedPeers)||new Set(r.blockedPeers).size!==r.blockedPeers.length||r.blockedPeers.some(id=>!ids.has(id)||id===r.id)))throw Error("Invalid character autonomy rules.");
 if(!Array.isArray(a.channelRules)||new Set(a.channelRules.map(r=>r?.id)).size!==a.channelRules.length||a.channelRules.some(r=>!r||!s.chats.some(c=>c.id===r.id)||!Number.isInteger(r.maxTurns)||r.maxTurns<1||r.maxTurns>10||typeof r.spontaneous!=="boolean"))throw Error("Invalid channel autonomy rules.");
 if(!Array.isArray(s.receipts)||s.receipts.length>1000||new Set(s.receipts.map(r=>r?.id)).size!==s.receipts.length||s.receipts.some(r=>!r||!idOk(r.id)||!ids.has(r.author)||!["chat","post","story",...autoTextKinds].includes(r.kind)||!["pending","done","failed"].includes(r.status)||!Number.isFinite(r.at)||typeof r.auto!=="boolean"||(r.kind==="chat"&&(!s.chats.some(c=>c.id===r.channel&&c.members.includes(r.author))||!string(r.anchor,200)))))throw Error("Invalid generation receipts.");
 if(s.appearance===undefined)s.appearance={...defaultAppearance};
 if(!s.appearance||!["dark","light","system"].includes(s.appearance.theme)||!accentOk(s.appearance.accent))throw Error("Invalid appearance.");
 for(const p of s.profiles)if(p.closeFriends!==undefined&&(!Array.isArray(p.closeFriends)||new Set(p.closeFriends).size!==p.closeFriends.length||p.closeFriends.some(id=>!ids.has(id)||id===p.id)))throw Error("Invalid close friends.");

 for(const key of ["places","positions","relationships","phone"]){if(s[key]===undefined)s[key]=[];if(!Array.isArray(s[key])||s[key].length>MAX)throw Error("Invalid world data.");}
 const coord=v=>Number.isFinite(v)&&v>=0&&v<=100;
 if(s.places.length>60||s.places.some(p=>!p||!idOk(p.id)||!string(p.name,80)||!coord(p.x)||!coord(p.y)))throw Error("Invalid places.");
 const places=new Set(s.places.map(p=>p.id));if(places.size!==s.places.length)throw Error("Duplicate places.");
 if(s.positions.some(p=>!p||!ids.has(p.character)||!places.has(p.to)||!(p.from===null||places.has(p.from))||!Number.isFinite(p.start)||!Number.isFinite(p.end)||p.end<p.start)||new Set(s.positions.map(p=>p.character)).size!==s.positions.length)throw Error("Invalid positions.");
 if(s.relationships.some(r=>!r||!ids.has(r.from)||!ids.has(r.to)||r.from===r.to||!string(r.label,80)||!string(r.note,300))||new Set(s.relationships.map(r=>JSON.stringify([r.from,r.to]))).size!==s.relationships.length)throw Error("Invalid relationships.");
 if(s.phone.some(p=>!p||!idOk(p.id)||!ids.has(p.author)||!["notes","thoughts","searches","unsent","dreams","memories","ideas","calendar","pulse","keepsake","closet","outfit","mood","countdown","gallery"].includes(p.kind)||!string(p.text,1900)||!Number.isFinite(p.at)))throw Error("Invalid phone entries.");
 for(const p of s.phone){if(p.image!==undefined&&!imageOk(p.image))throw Error("Invalid phone photo.");if(p.kind==="gallery"&&(!imageOk(p.image)||!["private","feed","story","either"].includes(p.share)||!["all","close"].includes(p.storyAudience)||p.text.length>600||(p.published!==undefined&&!["gallery_post","gallery_story"].includes(p.published))))throw Error("Invalid gallery photo.");if(p.kind==="gallery"&&((p.favorite!==undefined&&typeof p.favorite!=="boolean")||(p.albumIds!==undefined&&(!Array.isArray(p.albumIds)||new Set(p.albumIds).size!==p.albumIds.length||p.albumIds.some(id=>!(s.profiles.find(x=>x.id===p.author).galleryAlbums||[]).some(a=>a.id===id))))))throw Error("Invalid gallery organization.");if(p.title!==undefined&&!string(p.title,120))throw Error("Invalid phone title.");if(p.giver!==undefined&&!ids.has(p.giver))throw Error("Invalid gift giver.");if(p.date!==undefined&&(!string(p.date,40)||!Number.isFinite(Date.parse(p.date))))throw Error("Invalid phone date.");if(p.active!==undefined&&typeof p.active!=="boolean")throw Error("Invalid outfit state.");}
 for(const key of ["posts","stories","journal"])for(const p of s[key]){
  if(!p||!idOk(p.id)||!ids.has(p.author)||!string(p.text,key==="journal"?1900:5000)||!Number.isFinite(p.at)||!["manual","kin-draft"].includes(p.source))throw Error("Invalid saved entry.");
  if(key==="stories"&&(p.audience!==undefined||p.audienceIds!==undefined)&&(!["all","close"].includes(p.audience)||(p.audience==="close"?(!Array.isArray(p.audienceIds)||new Set(p.audienceIds).size!==p.audienceIds.length||p.audienceIds.some(id=>!ids.has(id)||id===p.author)):p.audienceIds!==undefined)))throw Error("Invalid story audience.");
  if(p.images!==undefined&&(!Array.isArray(p.images)||p.images.length>(key==="posts"?4:key==="stories"?1:0)||p.images.some(v=>!imageOk(v))))throw Error("Invalid photos.");
  if(key!=="journal"&&((p.music!==undefined&&(!p.music||!string(p.music.song,120)||!string(p.music.artist,120)||!p.music.song.trim()))||(p.location!==undefined&&!string(p.location,100))||(p.mentions!==undefined&&(!Array.isArray(p.mentions)||new Set(p.mentions).size!==p.mentions.length||p.mentions.some(id=>!ids.has(id)||id===p.author)))))throw Error("Invalid publication metadata.");
  if(key==="posts"&&((p.commentsEnabled!==undefined&&typeof p.commentsEnabled!=="boolean")||(p.collaborators!==undefined&&(!Array.isArray(p.collaborators)||new Set(p.collaborators.map(c=>c?.id)).size!==p.collaborators.length||p.collaborators.some(c=>!c||!ids.has(c.id)||c.id===p.author||!["pending","accepted","declined"].includes(c.status))))||(p.poll!==undefined&&(!p.poll||!string(p.poll.question,160)||!p.poll.question.trim()||!Array.isArray(p.poll.options)||p.poll.options.length<2||p.poll.options.length>4||p.poll.options.some(o=>!string(o,80)||!o.trim())||new Set(p.poll.options).size!==p.poll.options.length||!Array.isArray(p.poll.votes)||new Set(p.poll.votes.map(v=>v?.id)).size!==p.poll.votes.length||p.poll.votes.some(v=>!v||!ids.has(v.id)||!Number.isInteger(v.option)||v.option<0||v.option>=p.poll.options.length)))))throw Error("Invalid post options.");
  if(key==="posts"&&p.tags!==undefined&&(!Array.isArray(p.tags)||new Set(p.tags).size!==p.tags.length||p.tags.some(id=>!ids.has(id)||id===p.author)))throw Error("Invalid post tags.");
  if(key==="stories"&&["views","storyLikes"].some(k=>p[k]!==undefined&&(!Array.isArray(p[k])||new Set(p[k]).size!==p[k].length||p[k].some(id=>!ids.has(id)||id===p.author))))throw Error("Invalid story interactions.");
  if(key==="posts"&&(!Array.isArray(p.likes)||p.likes.some(id=>!ids.has(id))||!Array.isArray(p.comments)||p.comments.length>60||p.comments.some(c=>!c||!idOk(c.id)||!ids.has(c.author)||!string(c.text,500)||!Number.isFinite(c.at))))throw Error("Invalid reactions.");
 }
 return s;
}
function conversationContext(s,c,id){
 if(!c.members.includes(id))throw Error("Character is not a participant.");
 const p=s.profiles.find(p=>p.id===id),names=new Map(s.profiles.map(p=>[p.id,p.name]));
 const roster=c.members.map(x=>names.get(x)).join(", ");
 const ownRelations=s.relationships.filter(r=>r.from===id&&c.members.includes(r.to)).map(r=>names.get(r.to)+": "+r.label+" "+r.note).join("\n").slice(0,600);
 const tail=c.messages.slice(-12).map(m=>names.get(m.author)+": "+m.text.slice(0,350)).join("\n").slice(-3800);
 return ("You are "+p.name+". Participants: "+roster+"\nChannel type: "+c.kind+"\nShared situation: "+c.context.slice(0,900)+"\nYour relationships with these participants: "+ownRelations+"\nConversation history (only this channel):\n"+tail+"\nRespond as "+p.name+" only. Do not mention other private conversations, diaries or unseen events.").slice(0,6000);
}
function chatAnchor(c){return c.messages.at(-1)?.id||"start";}
function peerAllowed(s,id,peer){return !(s.autonomy.rules||[]).find(r=>r.id===id)?.blockedPeers.includes(peer);}
function autoAllowed(s,id,c,kind="chat"){const rule=(s.autonomy.rules||[]).find(r=>r.id===id);if(!s.autonomy.enabled||!s.autonomy.characters.includes(id)||rule?.disabled.includes(kind))return false;if(autoTextKinds.includes(kind))return s.autonomy[kind]===true;if(kind!=="chat"||!c||c.ended||!s.autonomy.channels.includes(c.id)||!c.members.includes(id)||c.members.some(peer=>peer!==id&&!peerAllowed(s,id,peer)))return false;const cfg=(s.autonomy.channelRules||[]).find(r=>r.id===c.id)||{maxTurns:3,spontaneous:true};let count=0;for(let i=c.messages.length-1;i>=0&&c.messages[i].source==="auto";i--)count++;return count<cfg.maxTurns&&(cfg.spontaneous||c.messages.length>0&&c.messages.at(-1).source==="manual");}
function autoBudget(s,now=Date.now()){const day=new Date(now).toISOString().slice(0,10);return s.receipts.filter(r=>r.auto&&new Date(r.at).toISOString().slice(0,10)===day).length<s.autonomy.limit;}
function textTaskEligible(s,id,kind,target,now=Date.now()){
 if(!autoAllowed(s,id,null,kind))return false;
 if(kind==="gallery_post"||kind==="gallery_story"){const e=s.phone.find(x=>x.kind==="gallery"&&x.id===target&&x.author===id),dest=kind==="gallery_post"?"feed":"story";return !!e&&!e.published&&(e.share===dest||e.share==="either")&&s[kind==="gallery_post"?"posts":"stories"].length<MAX&&!s.receipts.some(r=>r.author===id&&["gallery_post","gallery_story"].includes(r.kind)&&(r.anchor===target||r.kind===kind&&now-r.at<DAY))&&!([...s.posts,...s.stories].some(p=>p.author===id&&p.images?.includes(e.image)))&&new TextEncoder().encode(JSON.stringify(s)).length+e.image.length+12000<2000000;}
 if(["pulse","journal","thought","dream","phone_note","mood","memory","idea","unsent","search"].includes(kind))return (kind==="journal"?s.journal:s.phone).length<MAX&&!s.receipts.some(r=>r.author===id&&r.kind===kind&&now-r.at<DAY);
 if(!target)return false;
 if(["comment","like","collab"].includes(kind)){const p=s.posts.find(x=>x.id===target);return !!p&&p.author!==id&&peerAllowed(s,id,p.author)&&canSeeProfile(s,p.author,id)&&(kind==="collab"?p.collaborators?.some(c=>c.id===id&&c.status==="pending"):kind==="like"?!p.likes.includes(id):p.commentsEnabled!==false&&p.comments.length<60&&!p.comments.some(c=>c.author===id));}
 const st=s.stories.find(x=>x.id===target);if(!st||st.author===id||!peerAllowed(s,id,st.author)||st.at>now||now-st.at>=DAY||!canSeeStory(s,st,id))return false;
 if(kind==="story_reply"){const c=s.chats.find(c=>c.kind==="dm"&&c.members.includes(id)&&c.members.includes(st.author));return !!c&&!c.ended&&c.messages.length<MAX&&s.autonomy.channels.includes(c.id)&&autoAllowed(s,id,c);}
 return kind==="story_view"?!st.views?.includes(id):kind==="story_like"?!st.storyLikes?.includes(id):true;
}
function textTasks(s,id,now=Date.now()){
 const out=[];for(const kind of autoTextKinds){const targets=["gallery_post","gallery_story"].includes(kind)?s.phone.filter(e=>e.kind==="gallery"&&e.author===id).map(e=>e.id):["comment","like","collab"].includes(kind)?s.posts.map(p=>p.id):["story_view","story_like","story_reply"].includes(kind)?s.stories.map(p=>p.id):[null];for(const target of targets){if(textTaskEligible(s,id,kind,target,now)&&!s.receipts.some(r=>r.author===id&&r.kind===kind&&target&&r.anchor===target))out.push({id,kind,target});}}return out;
}
function textTaskContext(s,id,kind,target){const p=s.profiles.find(p=>p.id===id),feed=s.posts.filter(x=>canSeeProfile(s,x.author,id)).slice(0,3).map(x=>s.profiles.find(p=>p.id===x.author).name+": "+x.text.slice(0,200)).join("\n");let context="Fictional identity: "+p.name+" · "+p.bio+"\nVisible feed: "+feed;
 if(kind==="gallery_post"||kind==="gallery_story"){const e=s.phone.find(x=>x.kind==="gallery"&&x.id===target&&x.author===id);if(!e)throw Error("Gallery photo unavailable");return "Fictional identity: "+p.name+" · "+p.bio+"\nWrite a natural "+(kind==="gallery_post"?"feed":"story")+" caption for an approved saved photo. Owner-provided description (not direct visual analysis): "+(e.text||"No description supplied. Keep caption neutral; do not invent visual details or events.")+"\nDo not disclose private context. Return caption only.";}
 if(kind==="collab"){const x=s.posts.find(x=>x.id===target);const author=s.profiles.find(p=>p.id===x.author);const relation=s.relationships.find(r=>r.from===id&&r.to===author.id);return "Invitation from "+author.name+" to collaborate on this visible fictional post: "+x.text.slice(0,1000)+"\nYour relationship: "+(relation?relation.label+" "+relation.note:"Not established")+". Reply with exactly ACCEPT or DECLINE based on your character; do not invent an agreement.";} 
 if(kind==="comment"){const x=s.posts.find(x=>x.id===target);return "Comment only on this visible fictional post by "+s.profiles.find(p=>p.id===x.author).name+": "+x.text.slice(0,1000);}
 if(kind==="story_reply"){const x=s.stories.find(x=>x.id===target);return "Privately reply only to this visible fictional story by "+s.profiles.find(p=>p.id===x.author).name+": "+x.text.slice(0,1000);}
 if(kind==="memory"){const known=s.chats.filter(c=>c.members.includes(id)).flatMap(c=>c.messages.filter(m=>m.author===id).slice(-2)).sort((a,b)=>b.at-a.at).slice(0,3).map(m=>m.text.slice(0,200));context+="\nYour own recent words: "+known.join("\n")+"\nRecall only established events, or reflect on uncertainty.";} 
 return (context+"\nWrite only your own "+kind+". Do not invent major story events or disclose private chats.").slice(0,1800);
}
function validateVisualTransition(current,next){
 // Historical text-only entries remain readable, but new visual publications must contain media.
 for(const key of ["posts","stories"]){
  const existing=new Map(current[key].map(e=>[e.id,e]));
  const seen=new Set();
  for(const e of next[key]){
   if(seen.has(e.id))throw Error("Duplicate publication");
   seen.add(e.id);
   if(e.images?.length)continue;
   const old=existing.get(e.id);
   if(!old||old.images?.length||old.author!==e.author||old.at!==e.at||old.text!==e.text)
    throw Error("Visual publications require a photo. Use Pulse for text.");
  }
 }
}
module.exports={empty,validate,validateVisualTransition,conversationContext,chatAnchor,autoAllowed,autoBudget,textTaskEligible,textTasks,textTaskContext,MAX,DAY};
