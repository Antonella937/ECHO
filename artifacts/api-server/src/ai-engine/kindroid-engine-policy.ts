/**
 * Owner-approved Kindroid engine contract, independent of transport and permissions.
 * This module is a routing specification, not a live provider dispatcher.
 * Only use for linked Kindroid characters; preserve Kyrune/other engine choices.
 * Never silently fall back between native chat and Ask.
 */
export const KINDROID_NATIVE_CONTEXTS = [
  "direct_reply", "spontaneous_dm", "peer_dm", "group_chat",
  "scene", "roleplay", "narrative_text", "story_reply",
] as const;
export const KINDROID_ASK_CONTEXTS = [
  "post_caption", "story_caption", "post_comment", "like", "reaction", "view",
  "private_diary", "inner_thoughts", "memories", "unsent_letters", "dream_journal",
  "quick_notes", "notes", "browser_search", "browser_history", "calendar",
  "voice_memo", "keepsakes", "closet", "mood", "countdown", "screen_time",
  "pulse_post", "other_phone_activity",
] as const;
export type NativeContext = typeof KINDROID_NATIVE_CONTEXTS[number];
export type AskContext = typeof KINDROID_ASK_CONTEXTS[number];
export type KindroidContext = NativeContext | AskContext;

export const ASK_CONTEXT_GUIDANCE: Record<AskContext, string> = {
  post_caption: "Write a short, natural public caption in the character's own voice. No scene narration, unnecessary explanation or private details.",
  story_caption: "Write a brief, spontaneous story caption appropriate to the media and the character.",
  post_comment: "Write a short public comment suited to the post and the relationship. Do not reveal private context.",
  like: "Decide whether the character would actually like this content. Return only the required decision.",
  reaction: "Choose a reaction that suits the character and the content. Return only the required decision.",
  view: "Decide whether the character would plausibly view this content. Return only the required decision.",
  private_diary: "Write a personal diary entry in the character's own private voice: intimate, reflective, potentially poetic, honest and grounded in what they know. First person, without roleplay stage directions, action narration or dialogue addressed to the owner. Do not force sentiment or disclose other characters' private information.",
  inner_thoughts: "Write candid, personal thoughts, as private inner speech rather than dialogue or a narrated scene. Match the character's current mood and personality.",
  memories: "Write a concise personal recollection of an established event, its significance and feelings. Do not invent a memory or promote speculation to canon.",
  unsent_letters: "Write a private, unsent letter addressed to its intended recipient. Natural epistolary voice; do not send or publish it.",
  dream_journal: "Write a dream recollection and optional personal reflection, explicitly distinguishing a dream from real canon. Use an intimate journal voice.",
  quick_notes: "Write short functional notes or reminders in the character's own shorthand.",
  notes: "Write useful private notes, ideas or checklists suitable to the subject.",
  browser_search: "Form plausible search queries appropriate to the character's current needs. Actual external facts must be retrieved and verified separately.",
  browser_history: "Record plausible search activity as fictional activity, not as proof of a real external search.",
  calendar: "Write concise event titles, dates and notes using verified or explicitly fictional scheduling context. Do not invent confirmed appointments.",
  voice_memo: "Write a natural first-person spoken recording, as if talking into a recorder; do not include roleplay stage directions.",
  keepsakes: "Describe the personal significance of a confirmed keepsake in a short private note.",
  closet: "Write practical outfit notes or inspiration in the character's voice. Distinguish owned items from aspirations.",
  mood: "Express the current mood in the character's own words, with a short reflection where appropriate.",
  countdown: "Write concise, contextually accurate notes about an established upcoming event.",
  screen_time: "Provide plausible fictional activity estimates; do not present them as actual device measurements.",
  pulse_post: "Write a brief public text post in the character's own voice without leaking private conversations.",
  other_phone_activity: "Match the actual purpose and privacy of the phone app. Do not treat a private interpersonal conversation as an auxiliary task.",
};
export function kindroidEnginePolicy(context: KindroidContext):
  { engine: "native"; guidance: null } | { engine: "ask"; guidance: string } {
  if ((KINDROID_NATIVE_CONTEXTS as readonly string[]).includes(context)) {
    return { engine: "native", guidance: null };
  }
  const guidance = Object.prototype.hasOwnProperty.call(ASK_CONTEXT_GUIDANCE, context)
    ? ASK_CONTEXT_GUIDANCE[context as AskContext] : undefined;
  if (!guidance) throw new Error("UNCLASSIFIED_KINDROID_CONTEXT");
  return { engine: "ask", guidance };
}
