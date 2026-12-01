import type { SocialState } from "@workspace/api-zod";
import { canCharacterViewCloseFriendsStory } from "../lib/storySharePolicy";

export type EncounterMode = "in_person" | "remote" | "unknown";
const time = (v: Date | string) => new Date(v).getTime();
const HOUR = 60*60_000;
/** Only the human's explicit narration is evidence of current co-presence.
 * A shared home, a picture, another character's draft, or a friendly DM is
 * not evidence. This is a short-lived conservative scheduling hint, not a
 * persistent location or a replacement for the actual conversational turn.
 */
export function recentEncounter(state:SocialState,speakerId:string,humanId:string,now:Date,through?:Date|string){
  const cutoff = Math.min(now.getTime(), through?time(through):now.getTime());
  const turns=state.messages.filter(m=>m.senderId===humanId&&m.recipientId===speakerId&&!m.storyId&&!m.hiddenForIds?.includes(speakerId)&&time(m.createdAt)<=cutoff&&time(m.createdAt)>=cutoff-45*60_000).sort((a,b)=>time(b.createdAt)-time(a.createdAt)).slice(0,6);
  for(const m of turns){
    // Explicit action paragraphs only; do not treat quoted dialogue, captions,
    // hypothetical plans or another person's narrative as presence.
    const actions=[...m.text.matchAll(/(?:^|\n)\s*\*(?!\*)[^*]+(?:\*|$)/g)].map(x=>x[0]).join(" ").toLowerCase();
    if(!actions)continue;
    if(/\bi\s+(?:text|message|dm|call|video call|send\s+(?:you|him|her)\s+a\s+(?:text|message)|type\s+(?:a|my)\s+(?:reply|message)|reply\s+(?:to|on)\s+(?:my|the)\s+phone)\b/.test(actions) || /\bi\s+(?:leave|head out|walk out|go back to my (?:room|apartment|house)|return to my (?:room|apartment)|say goodbye)\b/.test(actions))return {mode:"remote" as const,evidenceMessageId:m.id,at:new Date(m.createdAt).toISOString()};
    const actor=state.characters.find(c=>c.id===speakerId)?.name?.split(/\s+/)[0]?.toLowerCase();
    const inPerson=/\bi\s+(?:sit|stand|lean|walk|move|step|shuffle|turn|reach)\b[^.!?]{0,100}\b(?:next to you|beside you|across from you|toward you|towards you|over to you|in front of you)\b/.test(actions)
      || /\bi\s+(?:hand|pass|give|offer|show)\s+you\b/.test(actions)
      || /\bi\s+(?:look|glance|smile|grin)\s+at\s+you\b/.test(actions)
      || (actor&&actions.includes(actor)&&/\b(?:kitchen|living room|hallway|room|table|counter|couch|doorway)\b/.test(actions)&&/\bi\s+(?:finally\s+)?(?:emerge|walk|step|enter|shuffle|come|sit|stand|join|glance|look)\b/.test(actions))
      || /\b(?:we(?:'re| are| were)\s+(?:both\s+)?(?:in the same room|sitting together|standing together|in the kitchen together)|i(?:'m| am)\s+(?:here|in the kitchen|in the room)\s+with you)\b/.test(actions);
    if(inPerson)return {mode:"in_person" as const,evidenceMessageId:m.id,at:new Date(m.createdAt).toISOString()};
  }
  return {mode:"unknown" as const,evidenceMessageId:null,at:null};
}

/** Existing actual view or reply receipts are the only evidence a person
 * knows a story. Current visibility still matters. Never supply unrelated
 * authors, stories from the future, blocked or expired material.
 */
export function recentKnownStories(state:SocialState,speakerId:string,authorId:string,now:Date){
  if(speakerId===authorId||!state.characters.some(c=>c.id===authorId&&!c.archived)||!state.characters.some(c=>c.id===speakerId&&!c.archived)||!(state.follows[speakerId]??[]).includes(authorId))return [];
  return state.stories.filter(st=>st.authorId===authorId && time(st.createdAt)<=now.getTime() && time(st.createdAt)>now.getTime()-24*HOUR && canCharacterViewCloseFriendsStory(state,st,speakerId) && (
    st.seenBy.includes(speakerId) || state.messages.some(m=>m.senderId===speakerId&&m.recipientId===authorId&&m.storyId===st.id&&!m.hiddenForIds?.includes(speakerId)&&time(m.createdAt)<=now.getTime()) || (st.likes??[]).includes(speakerId)
  )).sort((a,b)=>time(b.createdAt)-time(a.createdAt)).slice(0,2);
}

export const encounterContinuityRule = "CROSS-CHANNEL CONTINUITY: The current direct turn and its recent ordinary conversation establish the medium. If the human describes being physically with you, continue speaking and acting in that shared place; a story publication or separate online reply does not teleport either character or end the scene. If the human explicitly texts remotely, use texting. If unclear, do not invent a location or co-presence. Firsthand memories of shared events take precedence over indirect social media observations. When asked about last night or an experience you shared, respond from your actual recollection, not from the feed. Only use the recent known stories as optional background that this speaker has actually viewed or interacted with, not as a new message to answer. It is natural to mention a relevant detail or caption aloud in person, or in a normal chat, when it fits. Do not repeat a prior story reply, force a reference, assume when it was viewed, invent visual details, or claim to know other people's private activity. A photo records a moment, not live presence. No change to the human's actions, relationship or timeline.";
