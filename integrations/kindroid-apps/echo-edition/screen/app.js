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
const empty=()=>({version:1,revision:0,world:"My universe",profiles:[],posts:[],stories:[],journal:[]});
const string=(v,n)=>typeof v==="string"&&v.length<=n;
const idOk=v=>string(v,200)&&v.length>0;
function validate(s){
 if(!s||s.version!==1||!Number.isSafeInteger(s.revision)||s.revision<0||!string(s.world,80))throw Error("Unsupported universe format. Nothing was overwritten.");
 for(const key of ["profiles","posts","stories","journal"])if(!Array.isArray(s[key])||s[key].length>MAX)throw Error("Invalid saved universe.");
 if(s.profiles.some(p=>!p||!idOk(p.id)||!string(p.name,80)||!string(p.bio,500)||!["kin","npc","user"].includes(p.type)))throw Error("Invalid profiles.");
 const ids=new Set(s.profiles.map(p=>p.id));if(ids.size!==s.profiles.length)throw Error("Duplicate profiles.");
 for(const key of ["posts","stories","journal"])for(const p of s[key]){
  if(!p||!idOk(p.id)||!ids.has(p.author)||!string(p.text,1900)||!Number.isFinite(p.at)||!["manual","kin-draft"].includes(p.source))throw Error("Invalid saved entry.");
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
function line(p,detail){const row=el("div",undefined,"row");const d=el("div");d.append(el("strong",p.name),el("div",detail,"muted"));row.append(ava(p),d);return row;}
const stamp=at=>new Date(at).toLocaleString();
const uid=()=>crypto.randomUUID?crypto.randomUUID():Date.now()+"-"+Math.random().toString(36).slice(2);
function showError(e){status.textContent=e instanceof Error?e.message:"Something went wrong.";}
function open(title){content.replaceChildren(el("h2",title));if(!dialog.open)dialog.showModal();}
function close(){if(!busy)dialog.close();}
$("close").onclick=close;dialog.addEventListener("cancel",e=>{if(busy)e.preventDefault();});
async function change(fn){
 if(busy||!state)return;
 busy=true;status.textContent="Saving…";
 try{
  const current=await read();
  if(current.revision!==state.revision){state=current;throw Error("Another view changed this universe. Review the latest data and try again.");}
  const next=structuredClone(current);fn(next);next.revision++;validate(next);
  const body=JSON.stringify(next);if(new TextEncoder().encode(body).length>2000000)throw Error("Universe storage limit reached. Export or remove entries first.");
  await host("files.write",{path:PATH,body});state=next;status.textContent="Saved privately.";dialog.close();
 }catch(e){showError(e);}finally{busy=false;render();}
}
function requireProfiles(){if(!state.profiles.length){status.textContent="Add a profile or import your attached Kins first.";tab="profiles";render();return false;}return true;}
function compose(kind,target){
 if(busy||!requireProfiles())return;
 open({post:"New post",story:"New story · 24 hours",comment:"New comment",journal:"Private journal entry"}[kind]);
 const author=pick(content,"Write as",state.profiles);
 const text=field(content,"Text","",kind==="comment"?500:1900,true);
 const hint=el("p","Optional: ask an attached Kin for a draft. Uses app credits. Review the result before saving.","muted");content.append(hint);
 const context=field(content,"Fictional context for the draft","",1400,true);
 const draft=button("Ask this Kin for a draft",async()=>{
  if(busy)return;const p=profile(author.value);
  if(p.type!=="kin"||!attachedReady||!kins.some(k=>k.id===p.id)){hint.textContent="Choose a currently attached Kin.";return;}
  busy=true;draft.disabled=true;save.disabled=true;author.disabled=true;status.textContent="Generating draft…";
  try{const base=kind==="comment"?"Post being commented on: "+(state.posts.find(x=>x.id===target)?.text||"").slice(0,300)+"\n":"";
   const r=await host("action",{name:"draft_post",input:{kinId:p.id,kind,context:(base+context.value).slice(0,1800)}},120000);
   if(typeof r.summary!=="string"||!r.summary.trim())throw Error("No draft returned.");
   text.value=r.summary.slice(0,text.maxLength);text.dataset.draftAuthor=p.id;hint.textContent="Generated draft — edit it if you like. Not published yet.";status.textContent="Draft ready.";
  }catch(e){showError(e);hint.textContent="Draft failed; nothing was saved.";}finally{busy=false;draft.disabled=false;save.disabled=false;author.disabled=false;}
 });
 const save=button("Save "+kind,()=>{const value=text.value.trim();if(!value){hint.textContent="Enter some text first.";return;}
 const id=author.value;change(s=>{const entry={id:uid(),author:id,text:value,at:Date.now(),source:text.dataset.draftAuthor===id?"kin-draft":"manual"};
 if(kind==="comment"){const post=s.posts.find(x=>x.id===target);if(!post||post.comments.length>=60)throw Error("Comment limit reached or post removed.");post.comments.push({id:entry.id,author:id,text:value,at:entry.at});}
 else{const key=kind==="post"?"posts":kind==="story"?"stories":"journal";if(s[key].length>=MAX)throw Error("Entry limit reached. Remove old entries first.");s[key].unshift(kind==="post"?{...entry,likes:[],comments:[]}:entry);}
 });});
 const actions=el("div",undefined,"actions");actions.append(draft,save);content.append(actions);
}
function remove(key,id){if(busy)return;open("Remove this entry?");content.append(el("p","This removes the entry from your private ECHO copy."),button("Remove",()=>change(s=>{s[key]=s[key].filter(x=>x.id!==id);}),"danger"));}
function reactions(post){open("React to this post");const a=pick(content,"React as",state.profiles);content.append(button("Toggle like",()=>change(s=>{const p=s.posts.find(x=>x.id===post.id);if(!p)throw Error("Post not found.");p.likes=p.likes.includes(a.value)?p.likes.filter(x=>x!==a.value):[...p.likes,a.value];})));}
function renderFeed(){
 const header=el("div",undefined,"row spread");header.append(el("h1",state.world),button("+ Post",()=>compose("post")));view.append(header);
 const stories=el("div",undefined,"stories");stories.append(button("+ Story",()=>compose("story"),"story"));
 for(const s of state.stories.filter(s=>Date.now()-s.at<DAY)){stories.append(button(profile(s.author).name+" · "+s.text.slice(0,32),()=>{open("Story");content.append(line(profile(s.author),stamp(s.at)),el("p",s.text),button("Remove",()=>remove("stories",s.id),"danger"));},"story"));}
 view.append(stories);
 if(!state.posts.length)view.append(el("p","Your feed is waiting for its first post. Add your characters and start their story.","muted"));
 for(const p of state.posts){const a=el("article");a.append(line(profile(p.author),stamp(p.at)+(p.source==="kin-draft"?" · Kin draft":" · fictional")),el("p",p.text));
 const actions=el("div",undefined,"actions");actions.append(button("♡ "+p.likes.length,()=>reactions(p),"quiet"),button("Comment · "+p.comments.length,()=>compose("comment",p.id),"quiet"),button("Remove",()=>remove("posts",p.id),"danger"));a.append(actions);
 for(const c of p.comments){const t=el("div",undefined,"comment");t.append(el("strong",profile(c.author).name+" "),document.createTextNode(c.text));a.append(t);}
 view.append(a);}
}
function editProfile(p){
 open(p?"Edit profile":"Create fictional profile");const n=field(content,"Name",p?.name||"",80);const bio=field(content,"Bio",p?.bio||"",500,true);
 let type=null;if(!p)type=pick(content,"Profile type",[{id:"user",name:"My persona"},{id:"npc",name:"Original NPC"}]);
 content.append(el("p","Use fictional identities, not profiles impersonating real people.","muted"),button("Save profile",()=>{if(!n.value.trim())return;change(s=>{if(p){const old=s.profiles.find(x=>x.id===p.id);old.name=n.value.trim();old.bio=bio.value;}else{if(s.profiles.length>=100)throw Error("Profile limit reached.");s.profiles.push({id:"local-"+uid(),name:n.value.trim(),bio:bio.value,type:type.value});}});}));
}
function renderProfiles(){
 view.append(el("h1","Profiles"));const actions=el("div",undefined,"actions");actions.append(button("+ Profile",()=>editProfile()),button("Import attached Kins",()=>{if(!attachedReady){status.textContent="Refresh to load attached Kins.";return;}change(s=>{for(const k of kins)if(!s.profiles.some(p=>p.id===k.id)){if(s.profiles.length>=100)throw Error("Profile limit reached.");s.profiles.push({id:k.id,name:k.name.slice(0,80),bio:"",type:"kin"});}});},"quiet"));view.append(actions);
 view.append(el("p",attachedReady?kins.length+" attached Kins. Import only into your private fictional world.":"Attached Kins unavailable until Kindroid responds.","muted"));
 for(const p of state.profiles){const a=el("article");a.append(line(p,p.type==="kin"?(kins.some(k=>k.id===p.id)?"Attached Kin":"Kin · not attached"):p.type==="user"?"Your fictional persona":"Original fictional NPC"),el("p",p.bio||"No biography yet."),button("Edit",()=>editProfile(p),"quiet"));view.append(a);}
}
function renderJournal(){view.append(el("h1","Private journal"),button("+ Entry",()=>compose("journal")),el("p","Entries are fictional drafts saved to this app. They are not automatically shared with other Kins.","muted"));for(const j of state.journal){const a=el("article");a.append(line(profile(j.author),stamp(j.at)),el("p",j.text),button("Remove",()=>remove("journal",j.id),"danger"));view.append(a);}}
function renderSettings(){view.append(el("h1","Your universe"));const a=el("section",undefined,"panel"),name=field(a,"Universe name",state.world,80);a.append(button("Save name",()=>{if(name.value.trim())change(s=>{s.world=name.value.trim();});}));view.append(a);
 const b=el("section",undefined,"panel");b.append(el("h2","Private backup"),el("p","Export your own fictional profiles, posts, stories and journal as JSON. Kin IDs are omitted or replaced with local IDs. No chat history, avatars or external account credentials are included.","muted"),button("Export JSON",async()=>{if(busy)return;busy=true;try{const s=structuredClone(await read());const ids=new Map(s.profiles.map((p,i)=>[p.id,"character-"+(i+1)]));for(const p of s.profiles){p.id=ids.get(p.id);if(p.type==="kin")p.type="npc";}for(const key of ["posts","stories","journal"])for(const p of s[key]){p.author=ids.get(p.author);if(key==="posts"){p.likes=p.likes.map(id=>ids.get(id));for(const c of p.comments)c.author=ids.get(c.author);}}await host("save",{name:"echo-universe.json",body:JSON.stringify(s,null,2)});status.textContent="Export saved.";}catch(e){showError(e);}finally{busy=false;render();}}));view.append(b);
 view.append(el("p","No external network access. No chat-history permission. No scheduled generation. The app asks Kins only when you request a draft; avatar permission uses their existing profile picture.","muted"));}
function render(){view.replaceChildren();for(const b of $("nav").querySelectorAll("button")){b.classList.toggle("active",b.dataset.tab===tab);b.disabled=busy;}
 if(!state){view.append(el("p","Unable to load a universe. Refresh to try again; no data was overwritten."));return;}({feed:renderFeed,profiles:renderProfiles,journal:renderJournal,settings:renderSettings}[tab])();if(busy)for(const b of view.querySelectorAll("button"))b.disabled=true;}
$("nav").addEventListener("click",e=>{if(!busy&&e.target.dataset.tab){tab=e.target.dataset.tab;render();}});
async function load(){if(busy)return;busy=true;status.textContent="Loading private universe…";try{state=await read();status.textContent="Your private fictional world";}catch(e){state=null;showError(e);}finally{busy=false;render();}
 host("kins").catch(()=>{if(!attachedReady)status.textContent="Universe loaded, but attached Kins are unavailable.";});}
$("refresh").onclick=load;load();
