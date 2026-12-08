"use strict";
const $=id=>document.getElementById(id), view=$("view"), dialog=$("composer"), content=$("compose-content"), status=$("status");
const PATH="universe.json", MAX=300, DAY=86400000;
let state=null, kins=[], tab="feed", busy=false, attachedReady=false, avatarCache=new Map(), serial=0;
const pending=new Map();
function host(type,fields={},timeout=10000){
 return new Promise((resolve,reject)=>{
  if(parent===window){reject(Error("Open ECHO in Kindroid Apps."));return;}
  const id="echo-"+Date.now()+"-"+(++serial);
  const timer=setTimeout(()=>{pending.delete(id);reject(Error("Kindroid did not respond. Refresh before retrying."));},timeout);
  pending.set(id,{type,resolve,reject,timer});
  parent.postMessage({kin:type,id,...fields},"*");
 });
}
window.addEventListener("message",event=>{
 if(event.source!==parent||!event.data||typeof event.data!=="object")return;
 const m=event.data,p=pending.get(m.id);
 if(p&&p.type===m.kin){clearTimeout(p.timer);pending.delete(m.id);if(m.ok===true)p.resolve(m);else p.reject(Error(typeof m.summary==="string"?m.summary:"Kindroid request failed."));}
 if(m.kin==="kins"&&m.ok===true&&Array.isArray(m.kins)){
  kins=m.kins.filter(k=>k&&typeof k.id==="string"&&typeof k.name==="string").slice(0,100);attachedReady=true;
  if(!busy&&!dialog.open)render();
 }
});
const empty=()=>({version:1,revision:0,world:"My universe",profiles:[],posts:[],stories:[],journal:[],places:[],positions:[],relationships:[],phone:[]});
const string=(v,n)=>typeof v==="string"&&v.length<=n;
const idOk=v=>string(v,200)&&v.length>0;
const defaultAppearance={theme:"dark",accent:"#e4a0b4"};
const accentPresets=[["Rose","#e4a0b4"],["Peach","#e9a780"],["Gold","#d7c076"],["Mint","#9fcbb4"],["Sky","#91bce0"],["Lavender","#b4a1dc"],["Coral","#e7798c"]];
const accentOk=v=>typeof v==="string"&&/^#[0-9a-fA-F]{6}$/.test(v);
let storyViewer=null;
function applyAppearance(){const a=state?.appearance||defaultAppearance;const light=a.theme==="light"||(a.theme==="system"&&window.matchMedia?.("(prefers-color-scheme: light)").matches);const root=document.documentElement;root.dataset.theme=light?"light":"dark";root.style.setProperty("--chosen-accent",a.accent);const rgb=[1,3,5].map(i=>parseInt(a.accent.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);const l=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];root.style.setProperty("--accent-ink",l>.179?"#111115":"#ffffff");}
function storyVisible(entry,viewer,now=Date.now()){return entry.at<=now&&now-entry.at<DAY&&(entry.audience!=="close"||viewer===entry.author||(!!viewer&&entry.audienceIds?.includes(viewer)));}
const extraWidgets=["location","mood","event","countdown"];
const optionalApps=["pulse","note","lock","calendar","call","clock","compass","pin","mic","bell","contacts","gift","shirt","smile","heart"];
const pinRecordOk=v=>v===undefined||(v&&typeof v==="object"&&/^[a-f0-9]{32}$/.test(v.salt)&&/^[a-f0-9]{64}$/.test(v.digest));
const pinFormat=v=>typeof v==="string"&&/^\d{4,6}$/.test(v);
const unlockedPhone=new Set(),unlockedSecret=new Set();
const pinAttempts=new Map();
function resetLocks(){unlockedPhone.clear();unlockedSecret.clear();}
async function digestPin(pin,salt){if(!globalThis.crypto?.subtle)throw Error("PIN hashing is unavailable in this browser.");const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("echo-fictional-pin:"+salt+":"+pin));return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");}
async function makePin(pin){if(!pinFormat(pin))throw Error("Choose a 4–6 digit fictional PIN.");const salt=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");return {salt,digest:await digestPin(pin,salt)};}
async function matchPin(pin,record){return pinFormat(pin)&&await digestPin(pin,record.salt)===record.digest;}

function validate(s){
 if(!s||s.version!==1||!Number.isSafeInteger(s.revision)||s.revision<0||!string(s.world,80))throw Error("Unsupported universe format. Nothing was overwritten.");
 for(const key of ["profiles","posts","stories","journal"])if(!Array.isArray(s[key])||s[key].length>MAX)throw Error("Invalid saved universe.");
 if(s.profiles.some(p=>!p||!idOk(p.id)||!string(p.name,80)||!string(p.bio,500)||!["kin","npc","user"].includes(p.type)))throw Error("Invalid profiles.");
 for(const p of s.profiles){const q=p.phonePrefs;if(q!==undefined&&(!q||!pinRecordOk(q.phonePin)||!pinRecordOk(q.secretPin)||typeof q!=="object"||Array.isArray(q)||!["wallpaper","photo"].every(k=>q[k]===undefined||imageOk(q[k]))||!["clock","showPhoto","showMusic","pulse"].every(k=>q[k]===undefined||typeof q[k]==="boolean")||(q.widgetOrder!==undefined&&!(Array.isArray(q.widgetOrder)&&q.widgetOrder.length===2&&q.widgetOrder.includes("photo")&&q.widgetOrder.includes("music")))))throw Error("Invalid phone preferences.");}
 for(const p of s.profiles){const q=p.phonePrefs||{};if(q.extraWidgets!==undefined&&(!Array.isArray(q.extraWidgets)||new Set(q.extraWidgets).size!==q.extraWidgets.length||q.extraWidgets.some(k=>!extraWidgets.includes(k))))throw Error("Invalid extra widgets.");if(q.hiddenApps!==undefined&&(!Array.isArray(q.hiddenApps)||new Set(q.hiddenApps).size!==q.hiddenApps.length||q.hiddenApps.some(k=>!optionalApps.includes(k))))throw Error("Invalid hidden apps.");}
 const ids=new Set(s.profiles.map(p=>p.id));if(ids.size!==s.profiles.length)throw Error("Duplicate profiles.");
 if(s.appearance===undefined)s.appearance={...defaultAppearance};
 if(!s.appearance||!["dark","light","system"].includes(s.appearance.theme)||!accentOk(s.appearance.accent))throw Error("Invalid appearance.");
 for(const p of s.profiles)if(p.closeFriends!==undefined&&(!Array.isArray(p.closeFriends)||new Set(p.closeFriends).size!==p.closeFriends.length||p.closeFriends.some(id=>!ids.has(id)||id===p.id)))throw Error("Invalid close friends.");

 for(const key of ["places","positions","relationships","phone"]){if(s[key]===undefined)s[key]=[];if(!Array.isArray(s[key])||s[key].length>MAX)throw Error("Invalid world data.");}
 const coord=v=>Number.isFinite(v)&&v>=0&&v<=100;
 if(s.places.length>60||s.places.some(p=>!p||!idOk(p.id)||!string(p.name,80)||!coord(p.x)||!coord(p.y)))throw Error("Invalid places.");
 const places=new Set(s.places.map(p=>p.id));if(places.size!==s.places.length)throw Error("Duplicate places.");
 if(s.positions.some(p=>!p||!ids.has(p.character)||!places.has(p.to)||!(p.from===null||places.has(p.from))||!Number.isFinite(p.start)||!Number.isFinite(p.end)||p.end<p.start)||new Set(s.positions.map(p=>p.character)).size!==s.positions.length)throw Error("Invalid positions.");
 if(s.relationships.some(r=>!r||!ids.has(r.from)||!ids.has(r.to)||r.from===r.to||!string(r.label,80)||!string(r.note,300))||new Set(s.relationships.map(r=>JSON.stringify([r.from,r.to]))).size!==s.relationships.length)throw Error("Invalid relationships.");
 if(s.phone.some(p=>!p||!idOk(p.id)||!ids.has(p.author)||!["notes","thoughts","searches","unsent","dreams","memories","ideas","calendar","pulse","keepsake","closet","outfit","mood","countdown"].includes(p.kind)||!string(p.text,1900)||!Number.isFinite(p.at)))throw Error("Invalid phone entries.");
 for(const p of s.phone){if(p.image!==undefined&&!imageOk(p.image))throw Error("Invalid phone photo.");if(p.title!==undefined&&!string(p.title,120))throw Error("Invalid phone title.");if(p.giver!==undefined&&!ids.has(p.giver))throw Error("Invalid gift giver.");if(p.date!==undefined&&(!string(p.date,40)||!Number.isFinite(Date.parse(p.date))))throw Error("Invalid phone date.");if(p.active!==undefined&&typeof p.active!=="boolean")throw Error("Invalid outfit state.");}
 for(const key of ["posts","stories","journal"])for(const p of s[key]){
  if(!p||!idOk(p.id)||!ids.has(p.author)||!string(p.text,1900)||!Number.isFinite(p.at)||!["manual","kin-draft"].includes(p.source))throw Error("Invalid saved entry.");
  if(key==="stories"&&(p.audience!==undefined||p.audienceIds!==undefined)&&(!["all","close"].includes(p.audience)||(p.audience==="close"?(!Array.isArray(p.audienceIds)||new Set(p.audienceIds).size!==p.audienceIds.length||p.audienceIds.some(id=>!ids.has(id)||id===p.author)):p.audienceIds!==undefined)))throw Error("Invalid story audience.");
  if(p.images!==undefined&&(!Array.isArray(p.images)||p.images.length>(key==="posts"?4:key==="stories"?1:0)||p.images.some(v=>!imageOk(v))))throw Error("Invalid photos.");
  if(key==="posts"&&(!Array.isArray(p.likes)||p.likes.some(id=>!ids.has(id))||!Array.isArray(p.comments)||p.comments.length>60||p.comments.some(c=>!c||!idOk(c.id)||!ids.has(c.author)||!string(c.text,500)||!Number.isFinite(c.at))))throw Error("Invalid reactions.");
 }
 return s;
}
async function read(){const r=await host("files.read",{path:PATH});return r.body===null?empty():validate(JSON.parse(r.body));}
function el(tag,text,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;}
function button(text,fn,cls){const b=el("button",text,cls);b.type="button";b.addEventListener("click",fn);return b;}
function field(parent,label,value="",max=500,multi=false){const l=el("label",label),f=el(multi?"textarea":"input");f.value=value;f.maxLength=max;l.append(f);parent.append(l);return f;}
function pick(parent,label,profiles){const l=el("label",label),s=el("select");for(const p of profiles){const o=el("option",p.name);o.value=p.id;s.append(o);}l.append(s);parent.append(l);return s;}
function profile(id){return state?.profiles.find(p=>p.id===id)||{id,name:"Unknown character",type:"npc"};}
function ava(p){
 const a=el("span",p.name.slice(0,1).toUpperCase(),"avatar");
 if(p.type==="kin"&&attachedReady&&kins.some(k=>k.id===p.id)){
  if(!avatarCache.has(p.id))avatarCache.set(p.id,host("avatar",{kin_id:p.id}).then(r=>r.body instanceof Blob?URL.createObjectURL(r.body):null).catch(()=>null));
  avatarCache.get(p.id).then(url=>{if(url){const img=el("img");img.src=url;img.alt="";a.replaceChildren(img);}});
 }
 return a;
}
const iconPaths={home:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',search:'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',send:'M22 2 2 9l8 4 4 9 8-20zM22 2 10 13',bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',user:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-2a8 8 0 0 1 16 0v2',plus:'M12 4v16M4 12h16',heart:'M20.8 4.6a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z',comment:'M21 11a9 9 0 0 1-9 9 9 9 0 0 1-4-.9L3 21l1.9-5A9 9 0 1 1 21 11z',more:'M4 12h.1M12 12h.1M20 12h.1',chevronLeft:'M15 5l-7 7 7 7',chevronRight:'M9 5l7 7-7 7',map:'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2'};
function glyph(name){const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("class","glyph");path.setAttribute("d",iconPaths[name]||iconPaths.more);svg.append(path);return svg;}
function iconButton(name,label,fn,count){const b=button("",fn,"icon-button");b.setAttribute("aria-label",label);b.title=label;b.append(glyph(name));if(count!==undefined)b.append(el("span",String(count),"count"));return b;}
function go(next){if(!busy){tab=next;render();window.scrollTo(0,0);}}
function line(p,detail){const row=el("div",undefined,"row");const d=el("div");d.append(el("strong",p.name),el("div",detail,"muted"));row.append(ava(p),d);return row;}
const stamp=at=>new Date(at).toLocaleString();
const uid=()=>crypto.randomUUID?crypto.randomUUID():Date.now()+"-"+Math.random().toString(36).slice(2);
function showError(e){status.textContent=e instanceof Error?e.message:"Something went wrong.";}
function open(title){dialog.classList.remove("phone-shell");content.replaceChildren(el("h2",title));if(!dialog.open)dialog.showModal();}
function close(){if(!busy){resetLocks();dialog.close();}}
$("close").onclick=close;dialog.addEventListener("cancel",e=>{if(busy)e.preventDefault();else resetLocks();});dialog.addEventListener("close",()=>{if(!dialog.open)resetLocks();});
async function change(fn){
 if(busy||!state)return;
 busy=true;status.textContent="Saving…";
 try{
  const current=await read();
  if(current.revision!==state.revision){state=current;throw Error("Another view changed this universe. Review the latest data and try again.");}
  const next=structuredClone(current);fn(next);next.revision++;validate(next);
  const body=JSON.stringify(next);if(new TextEncoder().encode(body).length>2000000)throw Error("Universe storage limit reached. Export or remove entries first.");
  await host("files.write",{path:PATH,body});state=next;status.textContent="Saved privately.";resetLocks();dialog.close();
 }catch(e){showError(e);}finally{busy=false;render();}
}
function requireProfiles(){if(!state.profiles.length){status.textContent="Add a profile or import your attached Kins first.";tab="profiles";render();return false;}return true;}
const imageOk=v=>typeof v==="string"&&v.length<=300000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
async function prepareImage(file){
 if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>12000000)throw Error("Choose a JPEG, PNG or WebP under 12 MB.");
 const url=URL.createObjectURL(file);try{const img=new Image();img.src=url;await img.decode();if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>40000000)throw Error("Image dimensions are too large.");
 const ratio=Math.min(1,1080/Math.max(img.naturalWidth,img.naturalHeight)),canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));const ctx=canvas.getContext("2d");ctx.fillStyle="#0d0d0e";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
 for(const quality of [.82,.65,.48,.32]){const data=canvas.toDataURL("image/jpeg",quality);if(imageOk(data))return data;}throw Error("Image too large after compression. Choose a smaller photo.");
 }finally{URL.revokeObjectURL(url);}
}
function photoCarousel(images){const frame=el("div",undefined,"photo-frame"),img=el("img");img.alt="Fictional post photo";frame.append(img);let i=0;const counter=el("span",undefined,"photo-counter"),dots=el("div",undefined,"carousel-dots");
 function display(){img.src=images[i];counter.textContent=(i+1)+"/"+images.length;dots.replaceChildren(...images.map((_,j)=>{const d=button("",()=>{i=j;display();},"carousel-dot"+(i===j?" selected":""));d.setAttribute("aria-label","Photo "+(j+1));return d;}));}
 if(images.length>1){const prev=iconButton("chevronLeft","Previous photo",()=>{i=(i+images.length-1)%images.length;display();}),next=iconButton("chevronRight","Next photo",()=>{i=(i+1)%images.length;display();});prev.classList.add("photo-prev");next.classList.add("photo-next");frame.append(counter,prev,next);let touch=null;frame.addEventListener("touchstart",e=>{touch=e.touches[0].clientX;},{passive:true});frame.addEventListener("touchend",e=>{if(touch!==null){const delta=e.changedTouches[0].clientX-touch;if(Math.abs(delta)>45){i=(i+(delta<0?1:images.length-1))%images.length;display();}touch=null;}},{passive:true});}
 display();const wrap=el("div");wrap.append(frame);if(images.length>1)wrap.append(dots);return wrap;
}
function compose(kind,target,fixedAuthor){
 if(busy||!requireProfiles())return;
 open({post:"New post",story:"New story · 24 hours",comment:"New comment",journal:"Private journal entry"}[kind]);
 const author=pick(content,"Write as",fixedAuthor?state.profiles.filter(p=>p.id===fixedAuthor):state.profiles);
 const text=field(content,"Text","",kind==="comment"?500:1900,true);
 let audience=null;if(kind==="story"){audience=pick(content,"Story audience",[{id:"all",name:"All characters"},{id:"close",name:"Close friends only"}]);const info=el("p","","muted");const describe=()=>{const count=profile(author.value).closeFriends?.length||0;info.textContent=audience.value==="close"?count+" close friends · audience saved when published.":"Visible to all fictional profiles.";};audience.addEventListener("change",describe);author.addEventListener("change",describe);content.append(info);describe();}

 const media=kind==="post"||kind==="story"?el("input"):null;
 if(media){media.type="file";media.accept="image/jpeg,image/png,image/webp";media.multiple=kind==="post";const l=el("label","Photos (optional)");l.append(media);content.append(l,el("p","Up to four photos per post; one per story. Stored privately, compressed to fit app storage.","muted"));}
 const hint=el("p","Optional: ask an attached Kin for a draft. Uses app credits. Review the result before saving.","muted");content.append(hint);
 const context=field(content,"Fictional context for the draft","",1400,true);
 const draft=button("Ask this Kin for a draft",async()=>{
  if(busy)return;const p=profile(author.value);
  if(p.type!=="kin"||!attachedReady||!kins.some(k=>k.id===p.id)){hint.textContent="Choose a currently attached Kin.";return;}
  busy=true;draft.disabled=true;save.disabled=true;author.disabled=true;status.textContent="Generating draft…";
  try{const base=kind==="comment"?"Post being commented on: "+(state.posts.find(x=>x.id===target)?.text||"").slice(0,300)+"\n":"";
   const pos=positionOf(p.id);const location=pos?"Fictional current location: "+pos.label+"\n":"";const outfit=state.phone.filter(e=>e.author===p.id&&e.kind==="closet"&&e.active).map(e=>e.title+(e.text?": "+e.text:"")).join("; ").slice(0,300);const wardrobe=outfit?"Character's selected fictional outfit: "+outfit+"\n":"";
   const r=await host("action",{name:"draft_post",input:{kinId:p.id,kind,context:(base+location+wardrobe+context.value).slice(0,1800)}},120000);
   if(typeof r.summary!=="string"||!r.summary.trim())throw Error("No draft returned.");
   text.value=r.summary.slice(0,text.maxLength);text.dataset.draftAuthor=p.id;hint.textContent="Generated draft — edit it if you like. Not published yet.";status.textContent="Draft ready.";
  }catch(e){showError(e);hint.textContent="Draft failed; nothing was saved.";}finally{busy=false;draft.disabled=false;save.disabled=false;author.disabled=false;}
 });
 const save=button("Save "+kind,async()=>{if(busy)return;const value=text.value.trim(),files=media?Array.from(media.files||[]):[];if(!value&&!files.length){hint.textContent="Enter text or choose a photo first.";return;}
 if(files.length>(kind==="story"?1:4)){hint.textContent="Too many photos.";return;}
 const id=author.value,visibility=audience?.value;let images=[];busy=true;save.disabled=true;draft.disabled=true;author.disabled=true;if(media)media.disabled=true;
 try{for(const file of files)images.push(await prepareImage(file));}catch(e){showError(e);hint.textContent=e.message;return;}finally{busy=false;save.disabled=false;draft.disabled=false;author.disabled=false;if(media)media.disabled=false;}
 change(s=>{const entry={id:uid(),author:id,text:value,at:Date.now(),source:text.dataset.draftAuthor===id?"kin-draft":"manual"};if(images.length)entry.images=images;if(kind==="story"){entry.audience=visibility;if(visibility==="close")entry.audienceIds=[...(s.profiles.find(p=>p.id===id)?.closeFriends||[])];}
 if(kind==="comment"){const post=s.posts.find(x=>x.id===target);if(!post||post.comments.length>=60)throw Error("Comment limit reached or post removed.");post.comments.push({id:entry.id,author:id,text:value,at:entry.at});}
 else{const key=kind==="post"?"posts":kind==="story"?"stories":"journal";if(s[key].length>=MAX)throw Error("Entry limit reached. Remove old entries first.");s[key].unshift(kind==="post"?{...entry,likes:[],comments:[]}:entry);}
 });});
 const actions=el("div",undefined,"actions");actions.append(draft,save);content.append(actions);
}
function remove(key,id){if(busy)return;open("Remove this entry?");content.append(el("p","This removes the entry from your private ECHO copy."),button("Remove",()=>change(s=>{s[key]=s[key].filter(x=>x.id!==id);}),"danger"));}
function reactions(post){open("React to this post");const a=pick(content,"React as",state.profiles);content.append(button("Toggle like",()=>change(s=>{const p=s.posts.find(x=>x.id===post.id);if(!p)throw Error("Post not found.");p.likes=p.likes.includes(a.value)?p.likes.filter(x=>x!==a.value):[...p.likes,a.value];})));}
function ownProfile(){return state.profiles.find(p=>p.type==="user");}
function storyBubble(p,label,fn,add=false,closeOnly=false){const b=button("",fn,"story-bubble"),ring=el("span",undefined,"story-ring"+(add?" own-story":closeOnly?" close-story":""));ring.append(p?ava(p):el("span","＋","avatar"));if(add){const badge=el("span","+", "story-plus");ring.append(badge);}b.append(ring,el("span",label,"story-label"));return b;}
function renderFeed(){
 const stories=el("div",undefined,"stories");const me=ownProfile();stories.append(storyBubble(me,"Your story",()=>compose("story",null,me?.id),true));
 const viewer=state.profiles.find(p=>p.id===storyViewer)||me;const v=viewer?.id||null;
 if(state.profiles.length){const row=el("div",undefined,"story-viewer");const choice=pick(row,"View stories as",state.profiles);choice.value=v||"";if(!v){const option=el("option","Choose fictional viewer");option.value="";choice.prepend(option);choice.value="";}choice.addEventListener("change",()=>{storyViewer=choice.value||null;render();});view.append(row);}
 const recent=state.stories.filter(s=>storyVisible(s,v));for(const id of new Set(recent.map(s=>s.author))){const entries=recent.filter(s=>s.author===id);let i=0;const show=()=>{const entry=entries[i];open(profile(id).name+" · Story "+(i+1)+"/"+entries.length);content.append(line(profile(id),stamp(entry.at)));if(entry.audience==="close")content.append(el("p","★ Close friends","close-label"));if(entry.images?.length)content.append(photoCarousel(entry.images));content.append(el("p",entry.text));if(entries.length>1)content.append(button("Next story",()=>{i=(i+1)%entries.length;show();},"quiet"));content.append(button("Remove",()=>remove("stories",entry.id),"danger"));};stories.append(storyBubble(profile(id),profile(id).name,show,false,entries.some(e=>e.audience==="close")));}
 view.append(stories);
 if(!state.posts.length){const empty=el("div",undefined,"feed-empty");empty.append(el("h2","Your world starts here"),el("p","Import your Kins or create a profile, then share a photo or a moment.","muted"),button("Create a post",()=>compose("post")),button("Explore profiles",()=>go("profiles"),"quiet"));view.append(empty);}
 for(const p of state.posts){const a=el("article",undefined,"feed-post"),top=el("div",undefined,"post-header row spread");top.append(line(profile(p.author),stamp(p.at)),iconButton("more","Post options",()=>{open("Post options");content.append(button("Remove post",()=>remove("posts",p.id),"danger"));}));a.append(top);
 if(p.images?.length)a.append(photoCarousel(p.images));
 const actions=el("div",undefined,"post-actions");actions.append(iconButton("heart","Like or unlike",()=>reactions(p),p.likes.length),iconButton("comment","Write comment",()=>compose("comment",p.id),p.comments.length));a.append(actions);
 if(p.text){const caption=el("p",undefined,"post-caption");caption.append(el("strong",profile(p.author).name+" "),document.createTextNode(p.text));a.append(caption);}
 for(const c of p.comments){const t=el("div",undefined,"comment");t.append(el("strong",profile(c.author).name+" "),document.createTextNode(c.text));a.append(t);}view.append(a);}
}
function renderActivity(){view.append(el("h1","Activity"));const events=[];for(const p of state.posts){for(const id of p.likes)events.push({id,text:"Liked a post by "+profile(p.author).name,at:p.at});for(const c of p.comments)events.push({id:c.author,text:"Commented: "+c.text,at:c.at});}events.sort((a,b)=>b.at-a.at);if(!events.length)view.append(el("p","No activity yet.","muted"));for(const e of events.slice(0,100)){const a=el("article");a.append(line(profile(e.id),e.text));view.append(a);}}
function renderMessages(){view.append(el("h1","Messages"),el("p","Fictional private and group chats are not available in this build yet.","muted"),button("Back to feed",()=>go("feed"),"quiet"));}
function renderMe(){const me=ownProfile();view.append(el("h1","Your profile"));if(me){const a=el("article");a.append(line(me,me.bio||"Your fictional persona"),button("Edit profile",()=>editProfile(me),"quiet"),button("Phone",()=>phone(me.id),"quiet"));view.append(a);}else view.append(button("Create a profile",()=>editProfile()));const actions=el("div",undefined,"actions");actions.append(button("World",()=>go("world")),button("All profiles",()=>go("profiles"),"quiet"),button("Journal",()=>go("journal"),"quiet"),button("Settings",()=>go("settings"),"quiet"));view.append(actions);}
function editProfile(p){
 open(p?"Edit profile":"Create fictional profile");const n=field(content,"Name",p?.name||"",80);const bio=field(content,"Bio",p?.bio||"",500,true);
 let type=null;if(!p)type=pick(content,"Profile type",[{id:"user",name:"My persona"},{id:"npc",name:"Original NPC"}]);
 content.append(el("p","Use fictional identities, not profiles impersonating real people.","muted"),button("Save profile",()=>{if(!n.value.trim())return;change(s=>{if(p){const old=s.profiles.find(x=>x.id===p.id);old.name=n.value.trim();old.bio=bio.value;}else{if(s.profiles.length>=100)throw Error("Profile limit reached.");s.profiles.push({id:"local-"+uid(),name:n.value.trim(),bio:bio.value,type:type.value});}});}));
}
function renderProfiles(){
 view.append(el("h1","Explore"));const search=field(view,"Search profiles","",80);search.type="search";search.placeholder="Search characters";const actions=el("div",undefined,"actions");actions.append(button("+ Profile",()=>editProfile()),button("Import attached Kins",()=>{if(!attachedReady){status.textContent="Refresh to load attached Kins.";return;}change(s=>{for(const k of kins)if(!s.profiles.some(p=>p.id===k.id)){if(s.profiles.length>=100)throw Error("Profile limit reached.");s.profiles.push({id:k.id,name:k.name.slice(0,80),bio:"",type:"kin"});}});},"quiet"));view.append(actions);
 view.append(el("p",attachedReady?kins.length+" attached Kins. Import only into your private fictional world.":"Attached Kins unavailable until Kindroid responds.","muted"));
 const results=el("div");view.append(results);const populate=()=>{results.replaceChildren();for(const p of state.profiles.filter(p=>p.name.toLowerCase().includes(search.value.toLowerCase()))){const a=el("article");a.append(line(p,p.type==="kin"?(kins.some(k=>k.id===p.id)?"Attached Kin":"Kin · not attached"):p.type==="user"?"Your fictional persona":"Original fictional NPC"),el("p",p.bio||"No biography yet."),button("Edit",()=>editProfile(p),"quiet"),button("Phone",()=>phone(p.id),"quiet"),button("Relationships",()=>relationships(p.id),"quiet"),button("Close friends",()=>closeFriends(p.id),"quiet"));if(p.phonePrefs?.phonePin||p.phonePrefs?.secretPin)a.append(button("Reset fictional PINs",()=>resetFictionalPins(p.id),"quiet"));results.append(a);}};search.addEventListener("input",populate);populate();
}
function positionOf(character,now=Date.now()){
 const p=state.positions.find(x=>x.character===character);if(!p)return null;
 const to=state.places.find(x=>x.id===p.to),from=state.places.find(x=>x.id===p.from);
 if(!to)return null;
 if(!from||now>=p.end||p.end===p.start)return {x:to.x,y:to.y,label:to.name,moving:false};
 const t=Math.max(0,Math.min(1,(now-p.start)/(p.end-p.start)));
 return {x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t,label:"On the way to "+to.name+" · "+Math.ceil((p.end-now)/60000)+" min",moving:true};
}
function addPlace(){
 open("Add a fictional place");const name=field(content,"Place name","",80),x=field(content,"Map X (0–100)","50",3),y=field(content,"Map Y (0–100)","50",3);
 content.append(el("p","Choose a position on your imaginary map. No real-world coordinates are used.","muted"),button("Save place",()=>{if(!name.value.trim()||!x.value.trim()||!y.value.trim())return;change(s=>{if(s.places.length>=60)throw Error("Place limit reached.");s.places.push({id:uid(),name:name.value.trim(),x:Number(x.value),y:Number(y.value)});});}));
}
function moveCharacter(){
 if(!state.profiles.length||!state.places.length){status.textContent="Add profiles and at least one fictional place first.";return;}
 open("Move a character");const who=pick(content,"Character",state.profiles),to=pick(content,"Destination",state.places),duration=field(content,"Travel time in minutes (0–1440)","0",4);
 content.append(el("p","Time advances using the app clock. No device location or GPS is read.","muted"),button("Start movement",()=>change(s=>{
 const mins=Number(duration.value);if(!duration.value.trim()||!Number.isInteger(mins)||mins<0||mins>1440)throw Error("Enter 0–1440 minutes.");
 const old=s.positions.find(p=>p.character===who.value),now=Date.now();if(old&&old.end>now)throw Error("This character is already travelling. Wait for arrival before moving again.");
 const from=old?.to??null,start=now,end=from&&from!==to.value?now+mins*60000:now;
 s.positions=s.positions.filter(p=>p.character!==who.value);s.positions.push({character:who.value,from,to:to.value,start,end});
 })));
}
function renderWorld(){
 view.append(el("h1","World · Live location"),el("p","A fictional map shared by your characters. Their locations are story state, not real-world tracking.","muted"));
 const actions=el("div",undefined,"actions");actions.append(button("+ Place",addPlace),button("Move character",moveCharacter,"quiet"));view.append(actions);
 const map=el("div",undefined,"world-map");map.setAttribute("aria-label","Fictional world map");
 for(const p of state.places){const mark=el("span",p.name,"world-place");mark.style.left=(8+p.x*.84)+"%";mark.style.top=(8+p.y*.84)+"%";map.append(mark);}
 const now=Date.now();for(const p of state.profiles){const pos=positionOf(p.id,now);if(!pos)continue;const mark=el("span",undefined,"world-person");mark.title=p.name+" · "+pos.label;mark.style.left=(8+pos.x*.84)+"%";mark.style.top=(8+pos.y*.84)+"%";mark.append(ava(p));map.append(mark);}
 view.append(map);
 for(const p of state.profiles){const pos=positionOf(p.id,now);const a=el("article");a.append(line(p,pos?.label||"Location not set"));view.append(a);}
}
function relationships(id){
 open(profile(id).name+" · Relationships");
 const others=state.profiles.filter(p=>p.id!==id);
 if(!others.length){content.append(el("p","Add another character first."));return;}
 for(const r of state.relationships.filter(r=>r.from===id))content.append(el("p",profile(r.to).name+" · "+r.label+(r.note?"\n"+r.note:"")));
 const target=pick(content,"Character",others),label=field(content,"Relationship","",80),note=field(content,"What this character knows / feels","",300,true);
 content.append(button("Save relationship",()=>{if(!label.value.trim())return;change(s=>{s.relationships=s.relationships.filter(r=>!(r.from===id&&r.to===target.value));s.relationships.push({from:id,to:target.value,label:label.value.trim(),note:note.value});});}));
}
const phoneIcons={mail:"M3 5h18v14H3zM3 6l9 7 9-7",photo:"M3 3h18v18H3zM3 17l6-6 4 4 3-3 5 5M15 7h.1",music:"M9 18V4l11 3v3L9 7M9 18a3 3 0 1 0-6 0 3 3 0 0 0 6 0",note:"M5 3h9l5 5v13H5zM14 3v6h5",lock:"M6 10h12v11H6zM8 10V7a4 4 0 0 1 8 0v3M12 14v3",calendar:"M3 6h18v15H3zM7 3v6M17 3v6M3 11h18M7 15h.1M12 15h.1M17 15h.1M7 18h.1M12 18h.1",call:"M5 3h4l2 5-3 2c1 4 3 6 7 7l2-3 4 2v4c-10 4-21-7-16-17z",clock:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 6v6l4 2",compass:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M8 16l3-6 5-2-3 6z",pin:"M12 22s8-7 8-13a8 8 0 1 0-16 0c0 6 8 13 8 13zM12 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6",mic:"M9 5a3 3 0 0 1 6 0v8a3 3 0 0 1-6 0zM5 12a7 7 0 0 0 14 0M12 19v3",contacts:"M5 4h15v17H5zM3 8h4M3 13h4M3 18h4M12 8a3 3 0 1 0 0 6 3 3 0 0 0 0-6M8 19a4 4 0 0 1 8 0",grid:"M5 5h.1M12 5h.1M19 5h.1M5 12h.1M12 12h.1M19 12h.1M5 19h.1M12 19h.1M19 19h.1"};
Object.assign(iconPaths,phoneIcons,{gift:"M3 8h18v4H3zM5 12h14v9H5zM12 8v13M12 8C3 8 5 1 9 4l3 4c9 0 7-7 3-4z",shirt:"M8 3l4 3 4-3 6 4-3 5-3-2v11H8V10l-3 2-3-5z",smile:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M8 10h.1M16 10h.1M8 15c2 3 6 3 8 0"});
function phoneTile(label,icon,fn,dock=false){const b=button("",fn,"phone-tile"),square=el("span",undefined,"phone-icon");if(icon==="pulse"||icon==="echo")square.append(el("span",icon==="pulse"?"p":"e","phone-letter"));else square.append(glyph(icon));b.append(square);if(!dock)b.append(el("span",label,"phone-label"));b.setAttribute("aria-label",label);return b;}
function requirePhoneUnlock(id,next){const record=profile(id).phonePrefs?.phonePin;if(!record||unlockedPhone.has(id))return true;lockScreen(id,"phonePin",next);return false;}
function requireSecretUnlock(id,next){const record=profile(id).phonePrefs?.secretPin;if(!record||unlockedSecret.has(id))return true;lockScreen(id,"secretPin",next);return false;}
function lockScreen(id,kind,next){const p=profile(id),record=p.phonePrefs?.[kind];if(!record){next();return;}open("");dialog.classList.add("phone-shell");content.replaceChildren();const shell=el("div",undefined,"phone-home pin-home");
 if(p.phonePrefs?.wallpaper){const img=el("img",undefined,"phone-wallpaper");img.src=p.phonePrefs.wallpaper;img.alt="";shell.append(img);}
 const top=el("div",undefined,"pin-top");top.append(iconButton("chevronLeft","Cancel",()=>{if(busy)return;if(kind==="secretPin")phone(id,1);else close();}),el("span",p.name));shell.append(top);
 const central=el("div",undefined,"pin-central");central.append(glyph("lock"),el("h2",kind==="secretPin"?"Secret Space":"Enter passcode"),el("p","Fictional lock · not device security","muted"));
 let value="",working=false;const dots=el("div",undefined,"pin-dots"),notice=el("p","","pin-error"),keys=el("div",undefined,"pin-keypad");
 function paint(){dots.replaceChildren(...Array.from({length:6},(_,i)=>el("span",undefined,i<value.length?"filled":"")));}paint();central.append(dots,notice);
 const attemptKey=id+":"+kind;
 async function submit(){if(working||busy||!pinFormat(value))return;const previous=pinAttempts.get(attemptKey)||{count:0,until:0};if(previous.until>Date.now()){notice.textContent="Try again in "+Math.ceil((previous.until-Date.now())/1000)+"s.";return;}working=true;busy=true;try{if(await matchPin(value,record)){pinAttempts.delete(attemptKey);(kind==="phonePin"?unlockedPhone:unlockedSecret).add(id);busy=false;working=false;next();return;}const count=previous.count+1;pinAttempts.set(attemptKey,{count:count>=5?0:count,until:count>=5?Date.now()+30000:0});notice.textContent=count>=5?"Too many attempts. Try again in 30 seconds.":"Incorrect passcode.";value="";paint();}catch(e){notice.textContent=e.message;}finally{working=false;busy=false;}}
 function append(n){if(!working&&value.length<6){value+=n;paint();notice.textContent="";}}
 for(const n of ["1","2","3","4","5","6","7","8","9"])keys.append(button(n,()=>append(n),"pin-key"));keys.append(button("Delete",()=>{if(!working){value=value.slice(0,-1);paint();}},"pin-key pin-small"),button("0",()=>append("0"),"pin-key"),button("OK",submit,"pin-key pin-small"));central.append(keys);shell.append(central);content.append(shell);}
function pinSettings(id){if(!requirePhoneUnlock(id,()=>pinSettings(id)))return;open(profile(id).name+" · Passcodes");content.append(el("p","Optional, independent 4–6 digit fictional locks. Do not use your actual device PIN or a real password. These are roleplay gates, not encryption or a security boundary.","muted"));
 const q=profile(id).phonePrefs||{};
 for(const [key,label] of [["phonePin","Phone"],["secretPin","Secret Space"]]){const panel=el("section",undefined,"panel");panel.append(el("h2",label),el("p",q[key]?"PIN enabled":"PIN disabled","muted"));const old=q[key]?field(panel,"Current PIN","",6):null;if(old){old.type="password";old.inputMode="numeric";old.autocomplete="off";}const fresh=field(panel,"New fictional PIN","",6),again=field(panel,"Confirm new PIN","",6);for(const x of [fresh,again]){x.type="password";x.inputMode="numeric";x.autocomplete="off";}
 const feedback=el("p","","muted");panel.append(feedback);
 async function update(remove){if(busy)return;busy=true;try{if(q[key]&&!(await matchPin(old.value,q[key])))throw Error("Current PIN is incorrect.");if(!remove&&(!pinFormat(fresh.value)||fresh.value!==again.value))throw Error("Use matching 4–6 digit PINs.");const record=remove?null:await makePin(fresh.value);busy=false;await change(s=>{const p=s.profiles.find(p=>p.id===id),prefs={...p.phonePrefs};if(record)prefs[key]=record;else delete prefs[key];p.phonePrefs=prefs;});}catch(e){feedback.textContent=e.message;}finally{busy=false;}}
 panel.append(button(q[key]?"Change PIN":"Enable PIN",()=>update(false)));if(q[key])panel.append(button("Disable PIN",()=>update(true),"quiet"));content.append(panel);}
 content.append(button("Back to phone",()=>phone(id,1),"quiet"));}
function resetFictionalPins(id){open("Reset fictional passcodes");content.append(el("p","As the owner of this private universe you can reset forgotten roleplay locks. This disables both PINs for this character without removing any entries or photos. It is not a real security system."),button("Reset both PINs",()=>change(s=>{const p=s.profiles.find(p=>p.id===id);const prefs={...p.phonePrefs};delete prefs.phonePin;delete prefs.secretPin;p.phonePrefs=prefs;}),"danger"));}
function phoneInfo(id,title,message){open(profile(id).name+" · "+title);content.append(el("p",message,"muted"),button("Back to phone",()=>phone(id),"quiet"));}
function secretSpace(id){if(!requirePhoneUnlock(id,()=>secretSpace(id)))return;if(!requireSecretUnlock(id,()=>secretSpace(id)))return;open(profile(id).name+" · Secret Space");content.append(el("p","Private fictional pages, not actual thoughts extracted from a Kin.","muted"));for(const [kind,label] of [["diary","Private Diary"],["thoughts","Inner Thoughts"],["memories","Memories"],["ideas","Unfinished Ideas"],["unsent","Unsent Letters"],["dreams","Dream Journal"]]){content.append(button(label,()=>{if(kind==="diary"){open(profile(id).name+" · Private Diary");for(const j of state.journal.filter(j=>j.author===id))content.append(el("p",stamp(j.at)+"\\n"+j.text));content.append(button("+ Entry",()=>compose("journal",null,id)),button("Back",()=>secretSpace(id),"quiet"));}else phoneEntries(id,kind,label);},"quiet"));}content.append(button("Back to phone",()=>phone(id),"quiet"));}
function phonePhotos(id){open(profile(id).name+" · Gallery");const photos=[...state.posts,...state.stories].filter(p=>p.author===id).flatMap(p=>p.images||[]);if(!photos.length)content.append(el("p","No uploaded post or story photos yet.","muted"));const grid=el("div",undefined,"phone-gallery");for(const src of [...new Set(photos)]){const b=button("",()=>{open("Photo");content.append(photoCarousel([src]),button("Set wallpaper",()=>change(s=>{const p=s.profiles.find(p=>p.id===id);p.phonePrefs={...p.phonePrefs,wallpaper:src};})),button("Set widget photo",()=>change(s=>{const p=s.profiles.find(p=>p.id===id);p.phonePrefs={...p.phonePrefs,photo:src};})),button("Back to gallery",()=>phonePhotos(id),"quiet"));},"quiet");const img=el("img");img.src=src;img.alt="Fictional gallery photo";b.append(img);grid.append(b);}content.append(grid,button("Back to phone",()=>phone(id),"quiet"));}
function latestPhone(id,kind){return state.phone.filter(p=>p.author===id&&p.kind===kind).sort((a,b)=>b.at-a.at)[0];}
function upcomingPhone(id,kind,now=Date.now()){return state.phone.filter(p=>p.author===id&&p.kind===kind&&p.date&&Date.parse(p.date)>=now).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date))[0];}
function countdownLabel(date,now=Date.now()){const ms=Date.parse(date)-now;if(!Number.isFinite(ms))return "Not set";if(ms<=0)return "Today / arrived";const hours=Math.ceil(ms/3600000);const days=Math.ceil(ms/86400000);return ms>=86400000?days+(days===1?" day":" days"):hours+" h";}
function phoneCollection(id,kind,title){if(!requirePhoneUnlock(id,()=>phoneCollection(id,kind,title)))return;open(profile(id).name+" · "+title);
 const entries=state.phone.filter(p=>p.author===id&&p.kind===kind).sort((a,b)=>b.at-a.at);
 const desc={keepsake:"Fictional gifts and sentimental belongings.",closet:"Clothes, accessories and saved outfits.",mood:"Fictional character mood, not a measurement of a real person's mental health.",calendar:"Fictional plans and appointments.",countdown:"Countdowns to fictional events."};
 content.append(el("p",desc[kind]||"Fictional entries.","muted"),button("+ Add",()=>phoneCollectionEdit(id,kind,title)),button("Back to phone",()=>phone(id,1),"quiet"));
 if(!entries.length)content.append(el("p","Nothing saved yet.","muted"));
 for(const e of entries){const panel=el("section",undefined,"panel");panel.append(el("h2",e.title||title),el("p",e.text));if(e.giver)panel.append(el("p","From "+profile(e.giver).name,"muted"));if(e.date)panel.append(el("p",new Date(e.date).toLocaleString(),"muted"));if(e.image){const img=el("img",undefined,"collection-photo");img.src=e.image;img.alt=e.title||"Fictional item";panel.append(img);}if(kind==="closet"){panel.append(el("p",e.active?"Current look":"Saved item","muted"),button(e.active?"Remove from current look":"Wear / select",()=>change(s=>{const item=s.phone.find(p=>p.id===e.id&&p.author===id&&p.kind===kind);if(item)item.active=!item.active;}),"quiet"));}panel.append(button("Edit",()=>phoneCollectionEdit(id,kind,title,e),"quiet"),button("Remove",()=>{open("Remove "+(e.title||title)+"?");content.append(button("Confirm removal",()=>change(s=>{s.phone=s.phone.filter(p=>p.id!==e.id||p.author!==id);}),"danger"),button("Cancel",()=>phoneCollection(id,kind,title),"quiet"));},"danger"));content.append(panel);}
}
function phoneCollectionEdit(id,kind,title,entry){if(!requirePhoneUnlock(id,()=>phoneCollectionEdit(id,kind,title,entry)))return;open((entry?"Edit ":"New ")+title);const name=field(content,"Title",entry?.title||"",120);const note=field(content,"Description / story",entry?.text||"",1900,true);let giver=null,date=null,file=null,clear=null;
 if(kind==="keepsake"){giver=pick(content,"Gift from",[{id:"",name:"Not specified"},...state.profiles]);giver.value=entry?.giver||"";}
 if(["calendar","countdown","keepsake"].includes(kind)){const l=el("label",kind==="keepsake"?"Date received (optional)":"Event date and time");date=el("input");date.type="datetime-local";if(entry?.date){const d=new Date(entry.date);date.value=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}l.append(date);content.append(l);}
 if(["keepsake","closet"].includes(kind)){const l=el("label","Photo (optional)");file=el("input");file.type="file";file.accept="image/jpeg,image/png,image/webp";l.append(file);content.append(l);if(entry?.image){const c=el("label","Remove saved photo");clear=el("input");clear.type="checkbox";c.className="phone-toggle";c.append(clear);content.append(c);}}
 const feedback=el("p","","muted");content.append(feedback);
 const save=button("Save",async()=>{if(busy)return;const n=name.value.trim();if(!n){feedback.textContent="Enter a title.";return;}const value={id:entry?.id||uid(),author:id,kind,title:n,text:note.value.trim(),at:Date.now()};if(kind==="closet")value.active=entry?.active===true;if(giver?.value)value.giver=giver.value;if(date?.value){const d=new Date(date.value);if(!Number.isFinite(d.getTime())){feedback.textContent="Invalid date.";return;}value.date=d.toISOString();}else if(kind==="calendar"||kind==="countdown"){feedback.textContent="Choose an event date.";return;}if(entry?.image&&!clear?.checked)value.image=entry.image;
 busy=true;save.disabled=true;try{if(file?.files?.[0])value.image=await prepareImage(file.files[0]);}catch(e){feedback.textContent=e.message;return;}finally{busy=false;save.disabled=false;}await change(s=>{s.phone=s.phone.filter(p=>p.id!==value.id||p.author!==id);s.phone.unshift(value);});});content.append(save,button("Cancel",()=>phoneCollection(id,kind,title),"quiet"));}
function widgetCard(icon,title,subtitle,action,live){const w=button("",action,"phone-widget music-widget");if(live)w.dataset.live=live;w.append(glyph(icon),el("div",title,"widget-title"),el("small",subtitle));return w;}
function phoneSettings(id){if(!requirePhoneUnlock(id,()=>phoneSettings(id)))return;open(profile(id).name+" · Personalize");const q=profile(id).phonePrefs||{};const options={};for(const [key,label] of [["clock","Clock widget"],["showPhoto","Photo widget"],["showMusic","Music widget"]]){const l=el("label",label),input=el("input");input.type="checkbox";input.checked=q[key]!==false;l.className="phone-toggle";l.append(input);content.append(l);options[key]=input;}
 const order=pick(content,"Widget order",[{id:"photo",name:"Photo · Music"},{id:"music",name:"Music · Photo"}]);order.value=q.widgetOrder?.[0]||"photo";
 const widgets={},hidden={};for(const [key,label] of [["location","Live fictional location"],["mood","Mood"],["event","Next calendar event"],["countdown","Countdown"]]){const l=el("label",label),c=el("input");c.type="checkbox";c.checked=(q.extraWidgets||[]).includes(key);l.className="phone-toggle";l.append(c);content.append(l);widgets[key]=c;}content.append(el("h2","Visible apps"));for(const key of optionalApps){const l=el("label",({note:"Notes",lock:"Secret Space",call:"Calls",clock:"Screen time",compass:"Browser",pin:"Places",mic:"Voice Memos",bell:"Notifications",gift:"Keepsakes",shirt:"Closet",smile:"Mood",heart:"Countdown"})[key]||key),c=el("input");c.type="checkbox";c.checked=!(q.hiddenApps||[]).includes(key)&&(key!=="pulse"||q.pulse!==false);l.className="phone-toggle";l.append(c);content.append(l);hidden[key]=c;}
 const files={},clears={};for(const [key,label] of [["wallpaper","Custom wallpaper"],["photo","Widget photo"]]){const l=el("label",label),input=el("input");input.type="file";input.accept="image/jpeg,image/png,image/webp";l.append(input);content.append(l);files[key]=input;const row=el("label","Remove saved "+label.toLowerCase()),check=el("input");check.type="checkbox";row.className="phone-toggle";row.append(check);content.append(row);clears[key]=check;}
 content.append(button("Change phone or Secret Space PIN",()=>pinSettings(id),"quiet"));
 const save=button("Save customization",async()=>{if(busy)return;busy=true;save.disabled=true;const next={...q};try{for(const key of Object.keys(options))next[key]=options[key].checked;next.widgetOrder=order.value==="music"?["music","photo"]:["photo","music"];next.extraWidgets=extraWidgets.filter(k=>widgets[k].checked);next.hiddenApps=optionalApps.filter(k=>!hidden[k].checked);next.pulse=hidden.pulse.checked;for(const key of ["wallpaper","photo"]){if(clears[key].checked)delete next[key];if(files[key].files?.[0])next[key]=await prepareImage(files[key].files[0]);}}catch(e){showError(e);content.append(el("p",e.message,"muted"));return;}finally{busy=false;save.disabled=false;}await change(s=>{s.profiles.find(p=>p.id===id).phonePrefs=next;});});content.append(save,button("Back to phone",()=>phone(id),"quiet"));}
function phone(id,page=0){if(busy)return;if(!requirePhoneUnlock(id,()=>phone(id,page)))return;const p=profile(id),q=p.phonePrefs||{};open("");dialog.classList.add("phone-shell");content.replaceChildren();const shell=el("div",undefined,"phone-home");shell.dataset.character=id;
 if(q.wallpaper){const img=el("img",undefined,"phone-wallpaper");img.src=q.wallpaper;img.alt="";shell.append(img);}
 const top=el("div",undefined,"phone-header");top.append(iconButton("chevronLeft","Back to profile",close),el("span",p.name),iconButton("grid","Switch phone screen",()=>phone(id,page?0:1)),iconButton("settings","Personalize",()=>phoneSettings(id)));shell.append(top);
 const body=el("div",undefined,"phone-page");
 const unavailable=(title,reason)=>()=>phoneInfo(id,title,reason);
 const music=unavailable("ECHO Music","Music library and playback are not implemented in this edition yet.");
 if(page===0){if(q.clock!==false){const clock=el("div",undefined,"phone-clock");clock.append(el("div",new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",hour12:false}),"phone-time"),el("div",new Date().toLocaleDateString([], {weekday:"long",month:"long",day:"numeric"}),"phone-date"));body.append(clock);}
 const widgets=el("div",undefined,"phone-widgets");for(const k of q.widgetOrder||["photo","music"]){if(k==="photo"&&q.showPhoto!==false){const w=button("",()=>q.photo?phonePhotos(id):phoneSettings(id),"phone-widget");if(q.photo){const img=el("img");img.src=q.photo;img.alt="Custom widget photo";w.append(img);}else w.append(glyph("photo"));w.setAttribute("aria-label","Photo widget");widgets.append(w);}if(k==="music"&&q.showMusic!==false){const w=button("",music,"phone-widget music-widget");w.append(glyph("music"),el("div","ECHO Music","widget-title"),el("small","Library · coming later"));widgets.append(w);}}for(const k of q.extraWidgets||[]){if(k==="location"){const pos=positionOf(id);widgets.append(widgetCard("pin",pos?.label||"Not placed","Fictional location",()=>{close();go("world");},"location"));}if(k==="mood"){const m=latestPhone(id,"mood");widgets.append(widgetCard("smile",m?.title||"Mood not set","Character mood",()=>phoneCollection(id,"mood","Mood")));}if(k==="event"){const e=upcomingPhone(id,"calendar");widgets.append(widgetCard("calendar",e?.title||"No upcoming event",e?.date?new Date(e.date).toLocaleString():"Calendar",()=>phoneCollection(id,"calendar","Calendar")));}if(k==="countdown"){const e=upcomingPhone(id,"countdown")||latestPhone(id,"countdown");widgets.append(widgetCard("heart",e?.date?countdownLabel(e.date):"Not set",e?.title||"Countdown",()=>phoneCollection(id,"countdown","Countdown"),"countdown"));}}body.append(widgets);
 }else{const apps=el("div",undefined,"phone-app-grid");const tiles=[
 ["Pulse","pulse",()=>phoneEntries(id,"pulse","Pulse · private drafts")],["Notes","note",()=>phoneEntries(id,"notes","Notes")],["Secret Space","lock",()=>secretSpace(id)],["Calendar","calendar",()=>phoneCollection(id,"calendar","Calendar")],["Personalize","settings",()=>phoneSettings(id)],["Calls","call",unavailable("Calls","Fictional calling and audio are not connected yet.")],["Screen time","clock",unavailable("Screen time","Fictional usage metrics are not implemented; no real device usage is collected.")],["Browser","compass",()=>phoneEntries(id,"searches","Fictional search history")],["Places","pin",()=>{close();go("world");}],["Voice Memos","mic",unavailable("Voice Memos","Voice generation and recording are not connected yet.")],["Notifications","bell",()=>{close();go("activity");}],["Contacts","contacts",()=>relationships(id)],["Keepsakes","gift",()=>phoneCollection(id,"keepsake","Keepsakes")],["Closet","shirt",()=>phoneCollection(id,"closet","Closet")],["Mood","smile",()=>phoneCollection(id,"mood","Mood")],["Countdown","heart",()=>phoneCollection(id,"countdown","Countdown")]];
 for(const [label,icon,fn] of tiles)if(!(q.hiddenApps||[]).includes(icon)&&(icon!=="pulse"||q.pulse!==false))apps.append(phoneTile(label,icon,fn));body.append(apps);}
 shell.append(body);const dots=el("div",undefined,"phone-dots");for(let i=0;i<2;i++){const b=button("",()=>phone(id,i),"carousel-dot"+(page===i?" selected":""));b.setAttribute("aria-label","Phone screen "+(i+1));dots.append(b);}shell.append(dots);
 const dock=el("div",undefined,"phone-dock");for(const [label,icon,fn] of [["Messages","mail",()=>{close();go("messages");}],["Echo","echo",()=>{close();go("feed");}],["Gallery","photo",()=>phonePhotos(id)],["Music","music",music]])dock.append(phoneTile(label,icon,fn,true));shell.append(dock);
 let x=null;body.addEventListener("touchstart",e=>{x=e.touches[0].clientX;},{passive:true});body.addEventListener("touchend",e=>{if(x===null)return;const dx=e.changedTouches[0].clientX-x;x=null;if(Math.abs(dx)>55)phone(id,dx<0?1:0);},{passive:true});content.append(shell);}
function phoneEntries(id,kind,title){
 open(profile(id).name+" · "+title);for(const p of state.phone.filter(p=>p.author===id&&p.kind===kind))content.append(el("p",stamp(p.at)+"\n"+p.text),button("Remove",()=>change(s=>{s.phone=s.phone.filter(e=>e.id!==p.id);}),"danger"));
 const text=field(content,"New fictional entry","",1900,true);content.append(button("Back to phone",()=>phone(id,1),"quiet"));content.append(button("Save entry",()=>{if(!text.value.trim())return;change(s=>{s.phone.unshift({id:uid(),author:id,kind,text:text.value.trim(),at:Date.now()});});}));
}
setInterval(()=>{if(tab==="world"&&state&&!busy&&!dialog.open)render();const clock=content.querySelector?.(".phone-time");if(clock&&dialog.open)clock.textContent=new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",hour12:false});const shell=content.querySelector?.(".phone-home[data-character]");if(shell&&dialog.open&&state){const id=shell.dataset.character;const loc=shell.querySelector("[data-live=location] .widget-title");if(loc)loc.textContent=positionOf(id)?.label||"Not placed";const count=shell.querySelector("[data-live=countdown] .widget-title");if(count){const e=upcomingPhone(id,"countdown")||latestPhone(id,"countdown");count.textContent=e?.date?countdownLabel(e.date):"Not set";}}},15000);
function renderJournal(){view.append(el("h1","Private journal"),button("+ Entry",()=>compose("journal")),el("p","Entries are fictional drafts saved to this app. They are not automatically shared with other Kins.","muted"));for(const j of state.journal){const a=el("article");a.append(line(profile(j.author),stamp(j.at)),el("p",j.text),button("Remove",()=>remove("journal",j.id),"danger"));view.append(a);}}
function closeFriends(id){open(profile(id).name+" · Close friends");const selected=new Set(profile(id).closeFriends||[]);content.append(el("p","Only selected fictional profiles may view future close-friends stories. Existing stories keep their audience at publication. The universe owner can edit any character's list.","muted"));for(const p of state.profiles.filter(p=>p.id!==id)){const l=el("label",p.name),c=el("input");c.type="checkbox";c.checked=selected.has(p.id);c.addEventListener("change",()=>{if(c.checked)selected.add(p.id);else selected.delete(p.id);});l.className="phone-toggle";l.append(c);content.append(l);}content.append(button("Save close friends",()=>change(s=>{s.profiles.find(p=>p.id===id).closeFriends=[...selected];}))); }
function appearancePanel(){const a=state.appearance||defaultAppearance;const box=el("section",undefined,"panel appearance-panel");box.append(el("h2","Appearance"));let theme=a.theme,accent=a.accent;const modes=el("div",undefined,"theme-modes");const choices=[];for(const [key,label] of [["dark","Dark"],["light","Light"],["system","System"]]){const b=button(label,()=>{theme=key;for(const [k,c] of choices){c.classList.toggle("selected",k===theme);c.setAttribute("aria-pressed",String(k===theme));}},"quiet");b.classList.toggle("selected",key===theme);b.setAttribute("aria-pressed",String(key===theme));choices.push([key,b]);modes.append(b);}box.append(modes,el("p","Accent color","muted"));const palette=el("div",undefined,"accent-palette"),swatches=[];const color=el("input");color.type="color";color.value=accent;const selectAccent=value=>{accent=value;color.value=value;for(const [v,b] of swatches){b.classList.toggle("selected",v.toLowerCase()===value.toLowerCase());b.setAttribute("aria-pressed",String(v.toLowerCase()===value.toLowerCase()));}};for(const [name,value] of accentPresets){const b=button("",()=>selectAccent(value),"accent-swatch");b.style.backgroundColor=value;b.setAttribute("aria-label",name);b.title=name;swatches.push([value,b]);palette.append(b);}const custom=el("label","Custom color","accent-custom");custom.append(color);color.addEventListener("input",()=>selectAccent(color.value));palette.append(custom);box.append(palette);selectAccent(accent);box.append(button("Save appearance",()=>change(s=>{s.appearance={theme,accent};})),button("Reset (dark · rose)",()=>change(s=>{s.appearance={...defaultAppearance};}),"quiet"));return box;}
function renderSettings(){view.append(el("h1","Settings"));const friends=el("section",undefined,"panel");friends.append(el("h2","Close friends"));for(const p of state.profiles)friends.append(button(p.name+" · "+(p.closeFriends?.length||0),()=>closeFriends(p.id),"quiet"));view.append(friends,appearancePanel());const a=el("section",undefined,"panel"),name=field(a,"Universe name",state.world,80);a.append(button("Save name",()=>{if(name.value.trim())change(s=>{s.world=name.value.trim();});}));view.append(a);
 const b=el("section",undefined,"panel");b.append(el("h2","Private backup"),el("p","Export your own fictional profiles, posts, stories and journal as JSON. Kin IDs are omitted or replaced with local IDs. Uploaded post and story photos are included. No chat history, Kin avatar files or external account credentials are included.","muted"),button("Export JSON",async()=>{if(busy)return;busy=true;try{const s=structuredClone(await read());const ids=new Map(s.profiles.map((p,i)=>[p.id,"character-"+(i+1)]));for(const p of s.positions)p.character=ids.get(p.character);for(const r of s.relationships){r.from=ids.get(r.from);r.to=ids.get(r.to);}for(const p of s.phone){p.author=ids.get(p.author);if(p.giver!==undefined)p.giver=ids.get(p.giver);}for(const p of s.profiles){if(p.closeFriends)p.closeFriends=p.closeFriends.map(id=>ids.get(id));p.id=ids.get(p.id);if(p.type==="kin")p.type="npc";if(p.phonePrefs){delete p.phonePrefs.phonePin;delete p.phonePrefs.secretPin;}}for(const key of ["posts","stories","journal"])for(const p of s[key]){p.author=ids.get(p.author);if(key==="stories"&&p.audienceIds)p.audienceIds=p.audienceIds.map(id=>ids.get(id));if(key==="posts"){p.likes=p.likes.map(id=>ids.get(id));for(const c of p.comments)c.author=ids.get(c.author);}}await host("save",{name:"echo-universe.json",body:JSON.stringify(s,null,2)});status.textContent="Export saved.";}catch(e){showError(e);}finally{busy=false;render();}}));view.append(b);
 view.append(el("p","No external network access. No chat-history permission. No scheduled generation. The app asks Kins only when you request a draft; avatar permission uses their existing profile picture.","muted"));}
function render(){applyAppearance();view.replaceChildren();for(const b of $("nav").querySelectorAll("button")){b.classList.toggle("active",b.dataset.tab===tab);b.disabled=busy;}
 if(!state){view.append(el("p","Unable to load a universe. Refresh to try again; no data was overwritten."));return;}({feed:renderFeed,profiles:renderProfiles,world:renderWorld,journal:renderJournal,settings:renderSettings,activity:renderActivity,messages:renderMessages,me:renderMe}[tab])();if(busy)for(const b of view.querySelectorAll("button"))b.disabled=true;}
$("nav").addEventListener("click",e=>{const b=e.target.closest?.("button[data-tab]");if(b)go(b.dataset.tab);});
async function load(){if(busy)return;busy=true;status.textContent="Loading private universe…";try{state=await read();status.textContent="Your private fictional world";}catch(e){state=null;showError(e);}finally{busy=false;render();}
 host("kins").catch(()=>{if(!attachedReady)status.textContent="Universe loaded, but attached Kins are unavailable.";});}
window.matchMedia?.("(prefers-color-scheme: light)").addEventListener?.("change",()=>{if(state?.appearance?.theme==="system")applyAppearance();});
$("refresh").onclick=load;
$("create").onclick=()=>{if(busy||!state)return;open("Create");content.append(button("New post",()=>compose("post")),button("New story",()=>compose("story"),"quiet"));};
$("activity").onclick=()=>go("activity");$("messages").onclick=()=>go("messages");
$("world").onclick=()=>go("world");
load();
