import test from "node:test";
import assert from "node:assert/strict";
import { createSeedState } from "../../echo/src/store/seed";
import { applyAutonomyDecision, SocialExecutionError, canCommitKindroidOwnerReply, incomingDmFingerprint } from "../src/autonomy/executor";
import type { CharacterDecision, SocialState } from "@workspace/api-zod";
import { chooseAutonomyOpportunity, type Opportunity } from "../src/autonomy/policy";

import { buildCharacterContext } from "../src/ai-engine/context";
import { previewDecision } from "../src/ai-engine/engine";

const NOW = new Date("2026-11-05T12:00:00.000Z");
function fixture() {
  const state = createSeedState() as SocialState;
  const actor = state.characters.find(c => c.id === "mar");
  const target = state.characters.find(c => c.id === "noah");
  assert.ok(actor && target);
  state.posts = [];
  state.comments = [];
  state.messages = [];
  state.notifications = [];
  state.follows = { ...state.follows, mar: ["noah"] };
  return state;
}
function decision(action: CharacterDecision["action"], situation: CharacterDecision["situation"], text = "Hola desde ECHO"): CharacterDecision {
  return { action, situation, text, reason: "offline social regression", suggestedDelayMinutes: 0, contextSections: ["identity"] };
}
function apply(state: SocialState, opportunity: Opportunity, value: CharacterDecision) {
  let next = 0;
  return applyAutonomyDecision(state, "mar", opportunity, value, NOW, () => "offline-id-" + ++next);
}
test("autonomous post creates only one text post with explicit origin", () => {
  const state = fixture();
  const result = apply(state, { situation: "post" } as Opportunity, decision("draft", "post"));
  assert.equal(result.changed, true);
  assert.equal(result.state.posts.length, 1);
  assert.equal(result.state.posts[0].origin, "autonomy");
  assert.equal(result.state.posts[0].image, "");
  assert.equal(state.posts.length, 0);
});
test("autonomous like cannot target an unrelated author or like twice", () => {
  const state = fixture();
  state.posts.push({
    id: "post-1", authorId: "noah", image: "", caption: "Ensayo",
    location: "", createdAt: NOW, likes: [], savedBy: [], commentsEnabled: true,
  });
  const opportunity = { situation: "like_post", postId: "post-1" } as Opportunity;
  const first = apply(state, opportunity, decision("like", "like_post", ""));
  assert.deepEqual(first.state.posts[0].likes, ["mar"]);
  assert.equal(first.state.notifications.length, 1);
  assert.throws(() => apply(first.state, opportunity, decision("like", "like_post", "")),
    (error: unknown) => error instanceof SocialExecutionError && error.reasonCode === "POST_LIKE_TARGET_UNAVAILABLE");
  const unrelated = { ...state, follows: { ...state.follows, mar: [] } };
  assert.throws(() => apply(unrelated, opportunity, decision("like", "like_post", "")), SocialExecutionError);
});
test("autonomous comments require enabled comments and do not mutate the original state", () => {
  const state = fixture();
  state.posts.push({
    id: "post-1", authorId: "noah", image: "", caption: "Ensayo",
    location: "", createdAt: NOW, likes: [], savedBy: [], commentsEnabled: true,
  });
  const opportunity = { situation: "comment", postId: "post-1" } as Opportunity;
  const result = apply(state, opportunity, decision("draft", "comment"));
  assert.equal(result.state.comments.length, 1);
  assert.equal(result.state.comments[0].origin, "autonomy");
  assert.equal(result.state.notifications.length, 1);
  assert.equal(state.comments.length, 0);
  const blocked = { ...state, posts: [{ ...state.posts[0], commentsEnabled: false }] };
  assert.throws(() => apply(blocked, opportunity, decision("draft", "comment")), SocialExecutionError);
});
test("autonomous DM rejects strangers and accepts an existing conversation", () => {
  const state = fixture();
  const opportunity = { situation: "dm", recipientId: "noah" } as Opportunity;
  assert.throws(() => apply(state, opportunity, decision("draft", "dm")), SocialExecutionError);
  state.messages.push({
    id: "existing", threadId: "mar__noah", senderId: "noah", recipientId: "mar",
    text: "¿Ensayamos?", createdAt: NOW, storyId: null, postId: null, readBy: ["noah"],
  });
  const result = apply(state, opportunity, decision("draft", "dm"));
  assert.equal(result.state.messages.length, 2);
  assert.equal(result.state.messages[1].origin, "autonomy");
  assert.equal(result.state.messages[1].recipientId, "noah");
  assert.equal(result.state.notifications.length, 1);
});

test("autonomous posts remove visual directions without discarding the real caption", () => {
  const state = fixture();
  const result = apply(state, { situation: "post" } as Opportunity,
    decision("draft", "post", "Morning in the studio. ☕\n\n[Image: A charcoal-covered hand holding coffee.]"));
  assert.equal(result.state.posts[0].caption, "Morning in the studio. ☕");
  assert.equal(result.state.posts[0].image, "");
});
test("autonomous posts reject image-only prompts instead of publishing them", () => {
  const state = fixture();
  assert.throws(() => apply(state, { situation: "post" } as Opportunity,
    decision("draft", "post", "[Image: a photo that does not exist]")),
    (error: unknown) => error instanceof SocialExecutionError && error.reasonCode === "EMPTY_POST_TEXT");
});

test("linked Atelier characters can answer a first visible story without sending a cold DM", () => {
  const state = fixture();
  const actor = state.characters.find(c => c.id === "mar")!;
  state.primaryCharacterId = "noah";
  actor.configuration = undefined;
  state.stories = [{ id: "first-story", authorId: "noah", image: "", caption: "late coffee",
    createdAt: NOW, seenBy: [], origin: "user" }];
  const options = {
    state, character: actor, history: [], now: NOW, random: () => 0, lane: "dm" as const,
    allowedDmRecipientIds: new Set<string>(), allowStoryInteractions: true, allowOwnerStoryReplies: true,
    allowSpontaneousOutreach: false, linkedStoryPeerId: "noah",
  };
  const opportunity = chooseAutonomyOpportunity(options);
  assert.equal(opportunity.storyId, "first-story");
  const replied = apply(state, opportunity, decision("draft", "dm", "black coffee?"));
  assert.equal(replied.state.messages[0].storyId, "first-story");
  assert.equal(chooseAutonomyOpportunity({ ...options, state: replied.state }).situation, null);
});

test("owner direct replies, story replies and outreach use independent switches", () => {
 const state=fixture();
 const actor=state.characters.find(c=>c.id==="mar")!;
 state.primaryCharacterId="noah";
 state.messages=[{id:"owner-turn",threadId:"mar__noah",senderId:"noah",recipientId:"mar",text:"Hola",createdAt:NOW,storyId:null,postId:null,readBy:["noah"],origin:"user"}];
 const base={state,character:actor,history:[],now:NOW,random:()=>0,lane:"dm" as const,
 allowedDmRecipientIds:new Set(["noah"]),allowSocialActions:false,allowStoryInteractions:false,
 allowOwnerStoryReplies:false,allowSpontaneousOutreach:false,allowOwnerSpontaneousDm:false,
 targetIncomingMessageId:"owner-turn"};
 assert.equal(chooseAutonomyOpportunity({...base,allowOwnerIncomingReplies:true}).messageId,"owner-turn");
 assert.equal(chooseAutonomyOpportunity({...base,allowOwnerIncomingReplies:false,allowOwnerSpontaneousDm:true}).situation,null);
 state.messages[0].historyOnly=true;
 assert.equal(chooseAutonomyOpportunity({...base,allowOwnerIncomingReplies:true}).situation,null);
 state.messages=[];
 state.stories=[{id:"owner-story",authorId:"noah",image:"",caption:"coffee",createdAt:NOW,seenBy:[],origin:"user"}];
 const storyBase={...base,targetIncomingMessageId:undefined,linkedStoryPeerId:"noah",allowOwnerIncomingReplies:false};
 assert.equal(chooseAutonomyOpportunity({...storyBase,allowStoryInteractions:true,allowOwnerStoryReplies:true}).storyId,"owner-story");
 assert.equal(chooseAutonomyOpportunity({...storyBase,allowStoryInteractions:true,allowOwnerStoryReplies:false}).situation,null);
});

test("an unseen followed story can be liked, and a restricted story cannot", () => {
  const state = fixture();
  state.stories = [{ id: "story", authorId: "noah", image: "asset:story", caption: "", createdAt: NOW, seenBy: [] }];
  const input = { characterId: "mar", situation: "story_reaction" as const, storyId: "story" };
  assert.doesNotThrow(() => buildCharacterContext(state, input, NOW));
  const reacted = apply(state, { situation: "story_reaction", storyId: "story" } as Opportunity,
    { ...decision("react", "story_reaction"), text: null, reaction: "❤" });
  assert.deepEqual(reacted.state.stories[0].seenBy, ["mar"]);
  assert.deepEqual(reacted.state.stories[0].likes, ["mar"]);
  state.stories[0].closeFriendsOnly = true;
  state.closeFriends = {};
  assert.throws(() => buildCharacterContext(state, input, NOW), /INVALID_STORY_TARGET/);
});

test("text-only live publishing supports posts and stories only when opted in", async () => {
  const state = fixture();
  const output = decision("draft", "post", "still raining outside the studio");
  const provider = { name: "offline", complete: async () => ({ text: JSON.stringify(output), model: "offline" }) };
  const input = { characterId: "mar", situation: "post" as const };
  const prepare = (publishStory: boolean, allowText: boolean) => previewDecision(
    provider as Parameters<typeof previewDecision>[0], state, input, 1, NOW, "persisted_owner_universe",
    undefined, [], "live_dm_reply", "en", [], undefined, "", publishStory, false, allowText,
  );
  for (const publishStory of [false, true]) {
    await assert.rejects(prepare(publishStory, false), /GALLERY_PHOTO_REQUIRED/);
    const preview = await prepare(publishStory, true);
    const result = apply(state, { situation: "post", publishStory } as Opportunity, preview.decision);
    assert.equal((publishStory ? result.state.stories : result.state.posts).at(-1)?.caption, output.text);
  }
});

test("Kindroid reply survives a concurrent DM to a different character without overwriting it", () => {
  const state = fixture();
  state.primaryCharacterId = "nela";
  const incoming = { id: "incoming-mar", threadId: "mar__nela", senderId: "nela", recipientId: "mar",
    text: "Hi Mar", createdAt: new Date(NOW.getTime()-3000), storyId: null, postId: null, readBy: ["nela"], origin: "user" as const };
  state.messages.push(incoming);
  const opportunity = { situation: "dm", recipientId: "nela", messageId: incoming.id } as Opportunity;
  const fingerprint = incomingDmFingerprint(incoming);
  const latest = { ...state, messages: [...state.messages, { ...incoming, id: "incoming-noah", threadId: "nela__noah", recipientId: "noah", text: "Hi Noah", createdAt: new Date(NOW.getTime()-1000) }] };
  assert.equal(canCommitKindroidOwnerReply(latest, "mar", opportunity, fingerprint), true);
  const result = apply(latest, opportunity, decision("draft", "dm", "Hi Nela"));
  assert.equal(result.state.messages.length, 3);
  assert.equal(result.state.messages[1].id, "incoming-noah");
  assert.equal(result.state.messages[2].senderId, "mar");
  assert.equal(result.state.messages[2].recipientId, "nela");
  assert.equal(canCommitKindroidOwnerReply(result.state, "mar", opportunity, fingerprint), false);
  assert.equal(canCommitKindroidOwnerReply({ ...latest, messages: latest.messages.map(m => m.id === incoming.id ? { ...m, text: "edited" } : m) }, "mar", opportunity, fingerprint), false);
  assert.equal(canCommitKindroidOwnerReply({ ...latest, messages: [...latest.messages, { ...incoming, id: "newer-mar", createdAt: NOW }] }, "mar", opportunity, fingerprint), false);
  assert.equal(canCommitKindroidOwnerReply({ ...latest, messages: latest.messages.filter(m => m.id !== incoming.id) }, "mar", opportunity, fingerprint), false);
});

test("Kindroid history recovery imports only the original matching turn", async () => {
  const { originalKindroidReply } = await import("../src/lib/kindroid-dm-recovery");
  const sentAt = NOW.getTime(), expected = "This is the actual original message sent by the owner.";
  const user = {id:"u1",sender_type:"user",timestamp:sentAt/1000,message:expected};
  const reply = {id:"r1",sender:"kin-id",sender_type:"ai",timestamp:sentAt/1000+20,message:"Original answer"};
  assert.equal(originalKindroidReply([user,reply],expected,"kin-id",sentAt)?.text,"Original answer");
  assert.equal(originalKindroidReply([user],expected,"kin-id",sentAt),null);
  assert.equal(originalKindroidReply([user,{...reply,sender:"other",sender_type:"user"}],expected,"kin-id",sentAt),null);
  assert.equal(originalKindroidReply([user,reply,{...user,id:"u2",timestamp:sentAt/1000+40}],expected,"kin-id",sentAt),null);
  assert.equal(originalKindroidReply([{...user,message:"unrelated"},reply],expected,"kin-id",sentAt),null);
});

test("opt-in autonomous story comment is public, bounded and unique",()=>{
  const previous=process.env.ECHO_AUTONOMOUS_STORY_COMMENTS_ENABLED;
  try {
    process.env.ECHO_AUTONOMOUS_STORY_COMMENTS_ENABLED="true";
    const s=fixture();
    s.stories=[{id:"story-comment-test",authorId:"noah",image:"",caption:"Coffee",createdAt:NOW,seenBy:[],origin:"user"}];
    const op={situation:"story_reaction",storyId:"story-comment-test"} as Opportunity;
    const mentioned=s.characters.find(c=>c.id==="nela")!;
    const d={...decision("draft","story_reaction","Coffee time! @"+mentioned.handle),reaction:null};
    const out=apply(s,op,d);
    assert.equal(out.state.stories[0].storyComments?.[0].text,d.text);
    assert.equal(out.state.messages.length,0);
    assert.ok(out.state.notifications.some(n=>n.kind==="story_comment"));
    assert.ok(out.state.notifications.some(n=>n.kind==="mention"&&n.recipientId==="nela"));
    assert.throws(()=>apply(out.state,op,d),SocialExecutionError);
    assert.throws(()=>apply({...s,stories:[{...s.stories[0],closeFriendsOnly:true}]},op,d),SocialExecutionError);
    process.env.ECHO_AUTONOMOUS_STORY_COMMENTS_ENABLED="false";
    assert.throws(()=>apply(s,op,d),SocialExecutionError);
  } finally {if(previous===undefined)delete process.env.ECHO_AUTONOMOUS_STORY_COMMENTS_ENABLED;else process.env.ECHO_AUTONOMOUS_STORY_COMMENTS_ENABLED=previous;}
});

import { canText, phoneTextOpportunity, textAnchor, groupTextAllowed, groupTextOpportunity } from "../src/autonomy/phone-text-policy";
test("Texts permission is mutual and a channel-only block denies both directions",()=>{
 const prefs={a:{aliases:{b:"B"},favorites:[]},b:{aliases:{a:"A"},favorites:[]}};
 assert.equal(canText({prefs},"a","b"),true);
 assert.equal(canText({prefs:{a:prefs.a}},"a","b"),false);
 assert.equal(canText({prefs,textBlocks:{b:["a"]}},"a","b"),false);
 assert.equal(canText({prefs,textBlocks:{b:["a"]}},"b","a"),false);
});
test("Texts automation waits for an unanswered incoming message and cannot repeat daily",()=>{
 const now=Date.parse("2026-12-10T12:00:00Z");
 const prefs={a:{aliases:{b:"B"},favorites:[]},b:{aliases:{a:"A"},favorites:[]}};
 const message={id:"m1",from:"b",to:"a",text:"hey",date:new Date(now-120000).toISOString()};
 const s={prefs,messages:[message]};
 const route={actor:"a",peer:"b",start:true,reply:true};
 assert.equal(phoneTextOpportunity(s,route,now)?.anchor,"m1");
 assert.equal(phoneTextOpportunity({...s,textAutoAttempts:[{actor:"a",at:new Date(now-1000).toISOString()}]},route,now),undefined);
 assert.equal(phoneTextOpportunity({...s,messages:[{...message,hiddenFor:["a"]}]},route,now),undefined);
 assert.equal(phoneTextOpportunity({...s,messages:[{...message,audioRef:"/objects/r2/x"}]},route,now),undefined);
 assert.equal(phoneTextOpportunity({...s,messages:[{...message,from:"a",to:"b"}]},route,now),undefined);
 assert.ok(phoneTextOpportunity({...s,messages:[]},route,now));
 assert.notEqual(textAnchor(message),textAnchor({...message,text:"changed"}));
 assert.notEqual(textAnchor(message),textAnchor({...message,hiddenFor:["a"]}));
});

test("Texts group requires all members active and mutually saved, including non-creator pairs",()=>{
 const prefs={a:{aliases:{b:"B",c:"C"},favorites:[]},b:{aliases:{a:"A",c:"C"},favorites:[]},c:{aliases:{a:"A",b:"B"},favorites:[]}};
 const group={members:["a","b","c"]};const active=new Set(group.members);
 assert.equal(groupTextAllowed({prefs},group,active),true);
 assert.equal(groupTextAllowed({prefs},group,new Set(["a","b"])),false);
 assert.equal(groupTextAllowed({prefs,textBlocks:{b:["c"]}},group,active),false);
 assert.equal(groupTextAllowed({prefs}, {members:["a","a","b"]},active),false);
});

test("group Texts autonomy ignores other groups, hidden anchors and autonomous chains",()=>{
 const now=Date.parse("2026-12-10T12:00:00Z"),active=new Set(["a","b","c"]);
 const prefs={a:{aliases:{b:"B",c:"C"},favorites:[]},b:{aliases:{a:"A",c:"C"},favorites:[]},c:{aliases:{a:"A",b:"B"},favorites:[]}};
 const m={id:"m",groupId:"g",from:"b",text:"rehearsal?",date:new Date(now-600000).toISOString()};
 const s={prefs,messages:[],textGroups:[{id:"g",members:["a","b","c"]}],groupMessages:[m,{...m,id:"private",groupId:"other"}]};
 const route={actor:"a",peer:"g",start:true,reply:true};
 assert.equal(groupTextOpportunity(s,route,active,now)?.anchor,"m");
 assert.equal(groupTextOpportunity(s,route,active,now)?.history.length,1);
 assert.equal(groupTextOpportunity({...s,textAutoAttempts:[{id:"m",actor:"b",at:m.date}]},route,active,now),undefined);
 assert.equal(groupTextOpportunity({...s,groupMessages:[{...m,hiddenFor:["a"]}]},route,active,now),undefined);
 assert.equal(groupTextOpportunity({...s,textBlocks:{c:["b"]}},route,active,now),undefined);
 assert.equal(groupTextOpportunity(s,route,new Set(["a","b"]),now),undefined);
});

import {worldRoute,positionOf,worldClock,type WorldState} from "../../echo/src/lib/world-model";
test("World uses the same fictional street coordinates and timed arrival across views",()=>{
 const a={id:"a",name:"Studio",world:"buenos-aires" as const,x:12,y:16},b={id:"b",name:"Home",world:"buenos-aires" as const,x:74,y:76};
 const s:WorldState={places:[a,b],positions:[{character:"kin",from:"a",to:"b",start:1000,end:61000,route:"streets"}]};
 const pts=worldRoute(a,b);
 assert.deepEqual(pts[0],[a.x,a.y]);assert.deepEqual(pts.at(-1),[b.x,b.y]);
 assert.equal(positionOf(s,"kin",31000)?.progress,.5);
 assert.equal(positionOf(s,"kin",61000)?.moving,false);assert.equal(positionOf(s,"kin",61000)?.to.id,"b");
 assert.equal(positionOf(s,"missing",31000),undefined);
});
test("World intercity travel stays in the origin city until arrival; clock is city-local",()=>{
 const a={id:"a",name:"Airport A",world:"buenos-aires" as const,x:12,y:16},b={id:"b",name:"Airport B",world:"seoul" as const,x:74,y:76};
 const s:WorldState={places:[a,b],positions:[{character:"kin",from:"a",to:"b",start:1000,end:61000,route:"flight"}]};
 assert.deepEqual(worldRoute(a,b),[]);assert.equal(positionOf(s,"kin",31000)?.world,"buenos-aires");assert.equal(positionOf(s,"kin",61000)?.world,"seoul");
 const time=Date.parse("2026-12-10T12:00:00Z");assert.equal(worldClock("buenos-aires",time),"09:00");assert.equal(worldClock("seoul",time),"21:00");
});

import {worldDecision,completedVisit,ownWorldContext,type World as PolicyWorld,type Actor as WorldActor} from "../src/autonomy/world-policy";
import {worldTimestamp,worldDateTime} from "../../echo/src/lib/world-model";
test("World routines require opt-in, established origin, unique exact place and local schedule",()=>{
 const now=Date.parse("2026-12-10T12:00:00Z");
 const home={id:"home",name:"Home",world:"buenos-aires" as const,x:12,y:16},studio={id:"studio",name:"Estudio Feral",world:"buenos-aires" as const,x:31,y:36};
 const s:PolicyWorld={places:[home,studio],positions:[{character:"kin",from:null,to:"home",start:now-1000,end:now-1000,route:"streets"}],automation:["kin"]};
 const actor:WorldActor={id:"kin",configuration:{routine:{timezone:"America/Argentina/Buenos_Aires",entries:[{id:"r",title:"Ensayo",activity:"Playing drums",location:"Estudio Feral",weekdays:[4],start:"08:30",end:"11:00"}]}}};
 const p=worldDecision(s,actor,now);assert.equal(p?.to,"studio");assert.equal(p?.activity?.label,"Playing drums");assert.ok(p&&p.end>now);
 assert.equal(worldDecision({...s,automation:[]},actor,now),undefined);
 assert.equal(worldDecision({...s,positions:[]},actor,now),undefined);
 assert.equal(worldDecision({...s,places:[home,studio,{...studio,id:"duplicate"}]},actor,now),undefined);
 assert.equal(worldDecision({...s,positions:[{...s.positions[0],manualUntil:now+1000}]},actor,now),undefined);
 assert.equal(worldDecision({...s,positions:[p!]},actor,p!.end),undefined);
 const visit=completedVisit({...s,positions:[p!]},"kin",p!.end);assert.equal(visit?.placeId,"studio");
 assert.equal(completedVisit({...s,positions:[p!],visits:[visit!]},"kin",p!.end),undefined);
 assert.equal(ownWorldContext({...s,positions:[p!]},"kin",now)?.destination,"Estudio Feral");
 assert.equal(ownWorldContext({...s,positions:[p!]},"other",now),undefined);
});
test("World requires explicitly approved airport-to-airport flight and respects arrival time",()=>{
 const now=Date.parse("2026-12-10T12:00:00Z");
 const a={id:"a",name:"Airport A",world:"buenos-aires" as const,x:12,y:16,kind:"airport"},b={id:"b",name:"Airport B",world:"seoul" as const,x:74,y:76,kind:"airport"};
 const s:PolicyWorld={places:[a,b],positions:[{character:"kin",from:null,to:"a",start:now-1000,end:now-1000,route:"streets"}],automation:["kin"],agenda:[{id:"flight",character:"kin",originId:"a",placeId:"b",title:"Flight",start:now,end:now+3600000,kind:"flight"}]};
 const p=worldDecision(s,{id:"kin"},now);assert.equal(p?.route,"flight");assert.equal(p?.end,now+3600000);
 assert.equal(worldDecision({...s,agenda:[]},{id:"kin"},now),undefined);
 assert.equal(worldDecision(s,{id:"kin"},now+36*60000),undefined);
 assert.equal(worldDecision({...s,agenda:[{...s.agenda![0],originId:"b"}]},{id:"kin"},now),undefined);
 assert.equal(worldTimestamp("buenos-aires","2026-12-10T09:00"),now);
 assert.equal(worldTimestamp("seoul","2026-12-10T21:00"),now);
 assert.equal(worldDateTime("seoul",now),"2026-12-10T21:00");
});

import {confirmedAffection,affectionPair} from "../src/autonomy/phone-affection-policy";
test("Private affection capture requires reciprocal completed fictional moments and fresh visible evidence",()=>{
 const now=Date.parse("2026-12-10T12:00:00Z");
 const a={id:"a",senderId:"kin",recipientId:"peer",text:"I kissed you.",createdAt:new Date(now-120000).toISOString(),threadId:"thread"};
 const b={id:"b",senderId:"peer",recipientId:"kin",text:"I kissed you back.",createdAt:new Date(now-60000).toISOString(),threadId:"thread"};
 assert.equal(confirmedAffection("Te abracé."),"affection");
 for(const text of ["I want to kiss you","Did we kiss?","I never kissed you","We might kiss","Te quiero besar","I dreamed we kissed"])assert.equal(confirmedAffection(text),null);
 assert.deepEqual(affectionPair([a,b],"kin","peer",now-180000,[],now),{kind:"kiss",at:now-60000,evidence:["a","b"]});
 assert.equal(affectionPair([a,b],"kin","peer",now-30000,[],now),null);
 assert.equal(affectionPair([a,b],"kin","peer",now-180000,["a"],now),null);
 assert.equal(affectionPair([a,{...b,hiddenForIds:["peer"]}],"kin","peer",now-180000,[],now),null);
 assert.equal(affectionPair([a,{...b,threadId:"other"}],"kin","peer",now-180000,[],now),null);
 assert.equal(affectionPair([a,{...b,text:"I hugged you"}],"kin","peer",now-180000,[],now),null);
});

test("autonomous comments cannot accidentally reply to simulated fan accounts",()=>{
 const state=fixture();
 state.posts.push({id:"post-1",authorId:"noah",image:"",caption:"Ensayo",location:"",createdAt:NOW,likes:[],savedBy:[],commentsEnabled:true});
 state.comments.push({id:"fan",postId:"post-1",authorId:"noah",guestHandle:"fakefan",text:"Amazing",createdAt:NOW,parentId:null,replyToAuthorId:null,likes:[],origin:"user"});
 assert.throws(()=>apply(state,{situation:"comment",postId:"post-1",commentId:"fan"} as Opportunity,decision("draft","comment")), (e:unknown)=>e instanceof SocialExecutionError&&e.reasonCode==="REPLY_TARGET_UNAVAILABLE");
 const next=apply(state,{situation:"comment",postId:"post-1"} as Opportunity,decision("draft","comment"));
 assert.equal(next.state.comments[1].parentId,null);
 assert.equal(next.state.comments[1].replyToAuthorId,null);
 assert.equal(next.state.notifications.at(-1)?.kind,"comment");
});
