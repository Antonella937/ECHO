import {bridgeTargetAnswered} from "../ai-engine/bridge-order";
import type {
  CharacterDecisionInput,
  Character,
  Comment,
  Message,
  Post,
  RoutineEntry,
  Story,
  SocialState,
} from "@workspace/api-zod";
import { canCharacterViewCloseFriendsStory } from "../lib/storySharePolicy";
import { recentEncounter } from "../ai-engine/conversation-continuity";

export type AutonomySituation = CharacterDecisionInput["situation"];
export type ExecutedAutonomyAction = {
  status: string;
  action: string | null;
  situation: string | null;
  targetId?: string | null;
  createdAt: Date;
};

export type Opportunity = {
  situation: AutonomySituation | null;
  postId?: string;
  commentId?: string;
  recipientId?: string;
  storyId?: string;
  /** A photo story uses the existing post draft schema without expanding model actions. */
  publishStory?: boolean;
  messageId?: string;
  reasonCode:
    | "OPPORTUNITY_SELECTED"
    | "SILENCE_SELECTED"
    | "SLEEP_ROUTINE"
    | "COOLDOWN"
    | "DAILY_CAP"
    | "NO_SOCIAL_TARGET";
  reason: string;
  localHour: number;
  timezone: string;
};

export const SOCIAL_PERMISSION_KEYS = ["feedPublishing", "storyPublishing", "feedComments", "feedLikes", "storyInteractions", "dmReactions", "secondaryActions"] as const;
export type SocialPermissionKey = typeof SOCIAL_PERMISSION_KEYS[number];
export type SocialPermissions = Record<SocialPermissionKey, boolean>;
export function resolveSocialPermissions(value: unknown): SocialPermissions {
  const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return Object.fromEntries(SOCIAL_PERMISSION_KEYS.map(key => [key, record[key] !== false])) as SocialPermissions;
}
export function socialOpportunityAllowed(value: unknown, opportunity: Opportunity): boolean {
  const p = resolveSocialPermissions(value);
  switch (opportunity.situation) {
    case "post": return opportunity.publishStory ? p.storyPublishing : p.feedPublishing;
    case "comment": return p.feedComments;
    case "like_post": case "like_comment": return p.feedLikes;
    case "story_reaction": return p.storyInteractions;
    case "dm_reaction": return p.dmReactions;
    default: return true;
  }
}

export const AUTONOMOUS_STORIES_PER_DAY = 2;
const DAY_MS = 24 * 60 * 60 * 1000;
const frequencyWeight = (value: unknown) =>
  value === "frequent" ? 1.55 : value === "rare" ? 0.55 : 1;

function clockParts(now: Date, timezone: string) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const get = (key: string) => parts.find((part) => part.type === key)?.value ?? "";
    const weekdays: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
    return {
      hour: Number(get("hour")),
      minute: Number(get("minute")),
      weekday: weekdays[get("weekday")] ?? 1,
      date: (() => {
        const dateParts = new Intl.DateTimeFormat("en-CA", {
          timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
        }).formatToParts(now);
        const part = (type: string) => dateParts.find((item) => item.type === type)?.value ?? "00";
        return `${part("year")}-${part("month")}-${part("day")}`;
      })(),
    };
  } catch {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(now);
    const get = (key: string) => parts.find((part) => part.type === key)?.value ?? "";
    const weekdays: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
    return { hour: Number(get("hour")), minute: Number(get("minute")), weekday: weekdays[get("weekday")] ?? 1, date: now.toISOString().slice(0, 10) };
  }
}

function minutes(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function activeRoutineEntry(entries: RoutineEntry[], now: Date, timezone: string) {
  const local = clockParts(now, timezone);
  const minuteOfDay = local.hour * 60 + local.minute;
  return entries.find((entry) => {
    const start = minutes(entry.start), end = minutes(entry.end);
    if (start === null || end === null) return false;
    const crossesMidnight = start > end;
    const afterMidnight = crossesMidnight && minuteOfDay < end;
    const inWindow = crossesMidnight
      ? minuteOfDay >= start || minuteOfDay < end
      : minuteOfDay >= start && minuteOfDay < end;
    if (!inWindow) return false;
    // The post-midnight portion belongs to the previous calendar day's
    // schedule (e.g. Friday 22:00–Saturday 02:00 is a Friday routine).
    const scheduledDay = afterMidnight ? new Date(now.getTime() - DAY_MS) : now;
    const scheduledLocal = afterMidnight ? clockParts(scheduledDay, timezone) : local;
    if (entry.recurrence === "once") return entry.date === scheduledLocal.date;
    return entry.weekdays.includes(scheduledLocal.weekday);
  });
}

function asTime(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

function recentActorActivity(state: SocialState, characterId: string, now: Date): number[] {
  return [
    ...state.posts.filter((item: Post) => item.authorId === characterId && item.origin !== "autonomy").map((item) => asTime(item.createdAt)),
    ...state.comments.filter((item: Comment) => item.authorId === characterId && item.origin !== "autonomy").map((item) => asTime(item.createdAt)),
    ...state.stories.filter((item: Story) => item.authorId === characterId && item.origin !== "autonomy").map((item) => asTime(item.createdAt)),
    ...state.messages.filter((item: Message) => item.senderId === characterId && item.origin !== "autonomy").map((item) => asTime(item.createdAt)),
  ].filter((time): time is number => time !== null && time <= now.getTime() && now.getTime() - time < DAY_MS);
}

// Autonomous social outreach is limited to followed accounts. An existing DM
// thread is an additional valid DM connection, even without a follow.
function hasDmThread(state: SocialState, a: string, b: string) {
  return state.messages.some(message =>
    !message.hiddenForIds?.includes(a) &&
    ((message.senderId === a && message.recipientId === b) ||
      (message.senderId === b && message.recipientId === a)));
}

function availableTargets(state: SocialState, character: Character) {
  const following = new Set(state.follows[character.id] ?? []);
  return state.characters.filter(candidate =>
    candidate.id !== character.id && !candidate.archived &&
    (following.has(candidate.id) || hasDmThread(state, character.id, candidate.id)) &&
    (character.configuration?.relationships?.some(relation => relation.targetId === candidate.id) ||
      hasDmThread(state, character.id, candidate.id)));
}

/**
 * The currently selected identity is the human-operated account in this universe.
 * Favor it without bypassing follow, relationship, privacy or anti-repeat checks.
 * A rotating share preserves character-to-character interactions.
 */
function prioritizeHumanAccount<T>(items: T[], state: SocialState, getId: (item: T) => string, random: () => number): T[] {
  const humanId = state.primaryCharacterId ?? state.currentCharacterId;
  if (!humanId || !state.characters.some(c => c.id === humanId && !c.archived)) return items;
  const preferred = items.filter(item => getId(item) === humanId);
  const others = items.filter(item => getId(item) !== humanId);
  if (!preferred.length || !others.length) return items;
  return random() < 0.75 ? [...preferred, ...others] : [...others, ...preferred];
}

function commentTarget(state: SocialState, character: Character, now: Date, random: () => number) {
  const following = new Set(state.follows[character.id] ?? []);
  const posts = [...state.posts]
    .filter(post => post.authorId !== character.id &&
      following.has(post.authorId) && post.commentsEnabled !== false &&
      (asTime(post.createdAt) ?? 0) <= now.getTime() &&
      now.getTime() - (asTime(post.createdAt) ?? 0) < 30 * DAY_MS)
    .sort((a, b) => (asTime(b.createdAt) ?? 0) - (asTime(a.createdAt) ?? 0));
  for (const post of prioritizeHumanAccount(posts, state, post => post.authorId, random)) {
    // First interaction is a comment on the publication, not a forced reply.
    if (!state.comments.some(item => item.postId === post.id && item.authorId === character.id)) return {post,comment:undefined};
    const reply = [...state.comments]
      .filter(item => item.postId === post.id && !item.guestHandle && item.authorId !== character.id && item.parentId === null &&
        !state.comments.some(child => child.parentId === item.id && child.authorId === character.id))
      .sort((a, b) => (asTime(b.createdAt) ?? 0) - (asTime(a.createdAt) ?? 0))[0];
    if (reply) return { post, comment: reply };
  }
  return undefined;
}

function countRecentHistory(history: ExecutedAutonomyAction[], now: Date) {
  return history.filter((event) =>
    event.status === "executed" &&
    event.createdAt.getTime() <= now.getTime() &&
    now.getTime() - event.createdAt.getTime() < DAY_MS,
  );
}

/**
 * Chooses at most one present-time text scenario. It never queues missed checks,
 * never writes social data, and receives an injectable random source for tests.
 */
/** A VIEW may be reconsidered once; a recorded reaction is final. */
export function storyOpportunityAllowed(history: ExecutedAutonomyAction[], storyId: string, now: Date): boolean {
  const attempts = history.filter(event => event.situation === "story_reaction" && event.targetId === storyId);
  if (attempts.some(event => (event.action === "react" || event.action === "draft")) || attempts.length >= 2) return false;
  if (!attempts.length) return true;
  const last = attempts.reduce((latest, event) => Math.max(latest, asTime(event.createdAt) ?? 0), 0);
  return last > 0 && now.getTime() - last >= 2 * 60 * 60_000;
}

export function chooseAutonomyOpportunity(input: {
  state: SocialState;
  character: Character;
  history: ExecutedAutonomyAction[];
  now?: Date;
  random?: () => number;
  minCooldownMinutes?: number;
  maxActionsPerDay?: number;
  lane?: "dm" | "social";
  dmFrequency?: "rarely" | "sometimes" | "frequently";
  /** Recipients allowed by server-side mutual DM permissions. */
  allowedDmRecipientIds?: ReadonlySet<string>;
  /** Explicit permission for automatic story reactions and replies. */
  allowStoryInteractions?: boolean;
  /** Feed posting, comments and likes require social autonomy opt-in. */
  allowSocialActions?: boolean;
  /** Optional per-action restrictions; omission preserves existing behavior. */
  allowFeedPublishing?: boolean;
  allowStoryPublishing?: boolean;
  allowFeedComments?: boolean;
  allowFeedLikes?: boolean;
  allowDmReactions?: boolean;
  /** Story-only opt-in must not authorize unrelated cold DMs. */
  allowSpontaneousOutreach?: boolean;
  /** Story replies may reach the owner without spontaneous outreach permission. */
  allowOwnerStoryReplies?: boolean;
  /** Explicitly linked characters can reply to their peer’s first story. */
  linkedStoryPeerId?: string;
  /** Owner-initiated DM replies remain available without unsolicited DM opt-in. */
  allowOwnerIncomingReplies?: boolean;
  /** Whether cold outreach to the owner is enabled. */
  allowOwnerSpontaneousDm?: boolean;
  /** Apartment 4B stores newest stories first; prefer explicit chronological sorting. */
  preferNewestStories?: boolean;
  /** Restrict an immediate reply to the exact incoming DM, never another thread. */
  targetIncomingMessageId?: string;
  orderedBridgeTarget?: boolean;
  ignoreStoryRepliesForIncoming?: boolean;
  deferOwnerIncomingToQueue?: boolean;
  dispatchedKindroidStories?: ReadonlySet<string>;
}): Opportunity {
  const { state, character } = input;
  const now = input.now ?? new Date();
  const random = input.random ?? Math.random;
  const config = character.configuration;
  const timezone = config?.routine?.timezone?.trim() || "UTC";
  const local = clockParts(now, timezone);
  // Social posting and conversational DM replies have independent budgets.
  // Otherwise frequent DMs permanently suppress posts, likes and comments.
  const allRecentHistory = countRecentHistory(input.history, now);
  // Feed actions have their own quota. Story likes and message reactions are
  // personal interactions and must not consume a character's posting budget.
  const history = allRecentHistory.filter(event =>
    input.lane === "social"
      ? event.situation !== "dm"
      : event.situation === "dm");
  const feedHistory = history.filter(event =>
    !["story_reaction", "dm_reaction"].includes(event.situation ?? ""));
  // Only autonomous executions determine autonomous cooldown and daily caps.
  // Manual account management never postpones the character's own activity.
  const recentSocial: number[] = [];
  const latestActivity = Math.max(
    ...recentSocial,
    ...(input.lane === "social" ? feedHistory : history).map((event) => event.createdAt.getTime()),
    0,
  );
  // Reply to the latest unanswered incoming DM before considering unsolicited social activity.
  // All identities in a universe, including owner-controlled identities, can receive replies.
  const incoming = [...state.messages]
    .filter((message) => !message.historyOnly && message.recipientId === character.id &&
      message.senderId !== character.id &&
      (!input.deferOwnerIncomingToQueue || message.senderId !== state.primaryCharacterId) &&
      (message.senderId !== state.primaryCharacterId || input.allowOwnerIncomingReplies !== false) &&
      (!input.allowedDmRecipientIds || input.allowedDmRecipientIds.has(message.senderId) || (input.allowOwnerIncomingReplies && message.senderId === state.primaryCharacterId)) &&
      !message.hiddenForIds?.includes(character.id) &&
      (message.text.trim().length > 0 || (message.attachments?.length ?? 0) > 0 || Boolean(message.musicTrackId)) &&
      (asTime(message.createdAt) ?? 0) <= now.getTime() &&
      now.getTime() - (asTime(message.createdAt) ?? 0) < 30 * DAY_MS)
    .sort((a, b) => (asTime(b.createdAt) ?? 0) - (asTime(a.createdAt) ?? 0));
  const target = input.targetIncomingMessageId
    ? incoming.find(message => message.id === input.targetIncomingMessageId)
    : undefined;
  const latestForTargetThread = target && incoming.find(message =>
    message.threadId === target.threadId && message.senderId === target.senderId);
  // A newer incoming message supersedes an older trigger in the same thread.
  const candidates = input.targetIncomingMessageId
    ? (target && (input.orderedBridgeTarget || latestForTargetThread?.id === target.id) ? [target] : [])
    : incoming;
  const unanswered = candidates.find((message) => {
    if(input.orderedBridgeTarget&&message.id===input.targetIncomingMessageId)return !bridgeTargetAnswered(state.messages,message);
    const sentAt = asTime(message.createdAt) ?? 0;
    const latestOwnReply = state.messages
      .filter((item) => item.threadId === message.threadId &&
        item.senderId === character.id && item.recipientId === message.senderId && (!(input.preferNewestStories || input.linkedStoryPeerId || input.ignoreStoryRepliesForIncoming) || !item.storyId))
      .reduce((latest, item) => Math.max(latest, asTime(item.createdAt) ?? 0), 0);
    return latestOwnReply < sentAt;
  });
  // Incoming replies use a short independent delay, not the 6-hour posting cooldown.
  // A per-character daily ceiling still prevents unbounded conversations.
  // An incoming DM is a reply obligation, not spontaneous outreach. Do not
  // impose a blanket two-minute delay or cooldown between conversational turns.
  // Idempotency and the unanswered-message check prevent duplicate replies.
  if (input.lane !== "social" && unanswered) {
    return { situation: "dm", recipientId: unanswered.senderId, messageId: unanswered.id,
      reasonCode: "OPPORTUNITY_SELECTED",
      reason: "A recent incoming direct message is awaiting a reply.",
      localHour: local.hour, timezone };
  }

  // A targeted trigger must never fall through to unsolicited outreach.
  if (input.targetIncomingMessageId) {
    return { situation: null, reasonCode: "NO_SOCIAL_TARGET",
      reason: "The targeted incoming DM is no longer eligible.",
      localHour: local.hour, timezone };
  }

  // A story reply is a private DM, not a public story reaction. Keep it in the
  // existing DM lane so bilateral permissions and delivery limits still apply.
  const dmChance = input.dmFrequency === "frequently" ? 0.42 : input.dmFrequency === "rarely" ? 0.08 : 0.25;
  // Story replies are timely reactions to a new story, not cold outreach.
  // Keep the daily action ceiling and per-story deduplication, but don't apply
  // the six-hour unsolicited-DM cooldown to a newly posted story.
  const unsolicitedDmCooldownPassed = latestActivity === 0 ||
    now.getTime() - latestActivity >= (input.minCooldownMinutes ?? 360) * 60_000;
  if (input.lane === "dm" && input.allowStoryInteractions !== false && !unanswered &&
      history.length < (input.maxActionsPerDay ?? 2) &&
      random() < dmChance) {
    const following = new Set(state.follows[character.id] ?? []);
    const candidate = prioritizeHumanAccount(input.preferNewestStories ? [...state.stories].sort((a, b) => (asTime(b.createdAt) ?? 0) - (asTime(a.createdAt) ?? 0)) : [...state.stories].reverse(), state, story => story.authorId, random).find(story =>
      story.authorId !== character.id && following.has(story.authorId) &&
      (story.authorId !== state.primaryCharacterId || input.allowOwnerStoryReplies !== false) &&
      // In-person narrative DMs have priority over a separate online story reply.
      // Keep passive views and reactions independent. Unknown mode does not block.
      (!input.preferNewestStories || story.authorId !== state.primaryCharacterId || recentEncounter(state,character.id,story.authorId,now).mode!=='in_person') &&
      (!input.allowedDmRecipientIds || input.allowedDmRecipientIds.has(story.authorId) || (input.allowOwnerStoryReplies && story.authorId === state.primaryCharacterId)) &&
      (story.authorId === input.linkedStoryPeerId || character.configuration?.relationships?.some(relation => relation.targetId === story.authorId) ||
        hasDmThread(state, character.id, story.authorId)) &&
      canCharacterViewCloseFriendsStory(state, story, character.id) &&
      (asTime(story.createdAt) ?? 0) > now.getTime() - DAY_MS &&
      (asTime(story.createdAt) ?? 0) <= now.getTime() &&
      // De-duplicate by story, not by recipient: an earlier ordinary DM must not
      // suppress a later eligible story reply. Daily caps and cooldown still apply.
      !input.dispatchedKindroidStories?.has(`dm:${story.id}`) &&
      !state.messages.some(message => message.senderId === character.id && message.storyId === story.id));
    if (candidate) {
      return { situation: "dm", recipientId: candidate.authorId, storyId: candidate.id,
        reasonCode: "OPPORTUNITY_SELECTED",
        reason: "A visible story from a followed account invites an occasional private reply.",
        localHour: local.hour, timezone };
    }
  }
  // Unsolicited outreach still obeys the character's configured cooldown.
  if (input.lane === "dm" && !unsolicitedDmCooldownPassed) {
    return { situation: null, reasonCode: "NO_SOCIAL_TARGET",
      reason: "Unsolicited DM cooldown is active.", localHour: local.hour, timezone };
  }
  // Quiet hours remain the default. A character with an explicitly scheduled
  // late-night activity can still initiate an occasional DM while awake.
  // Never infer wakefulness merely from a missing routine.
  const spontaneousRoutine = config?.routine?.entries?.length
    ? activeRoutineEntry(config.routine.entries, now, timezone)
    : undefined;
  const scheduledAwake = spontaneousRoutine &&
    !/\b(sleep|sleeping|dormir|durmiendo|descansando|rest)\b/i.test(
      `${spontaneousRoutine.activity ?? ""} ${spontaneousRoutine.title ?? ""}`);
  const spontaneousHourAllowed = (local.hour >= 8 && local.hour < 23) ||
    (local.hour >= 23 || local.hour < 3) && Boolean(scheduledAwake);
  // Ordinary spontaneous outreach is separate from story replies. Previously the
  // DM lane could only reply to an incoming message or a recent story, leaving
  // characters silent whenever nobody posted a story. Keep this inexpensive:
  // select locally before calling a model, honor relationships, daily caps and
  // cooldowns, and avoid outreach during sleeping hours.
  if (input.lane === "dm" && input.allowSpontaneousOutreach !== false && !unanswered &&
      history.length < 30 &&
      (latestActivity === 0 || now.getTime() - latestActivity >= (input.minCooldownMinutes ?? 360) * 60_000) &&
      spontaneousHourAllowed) {
    // The worker runs every two minutes. Tiny per-tick probabilities made
    // opted-in characters appear inactive for hours even before cooldowns.
    // Keep outreach probabilistic and let the existing daily caps, cooldowns,
    // recipient eligibility and mutual DM permissions enforce pacing.
    const recipients = availableTargets(state, character).filter(candidate =>
      (!input.allowedDmRecipientIds || input.allowedDmRecipientIds.has(candidate.id)) &&
      (candidate.id !== state.primaryCharacterId || input.allowOwnerSpontaneousDm !== false) &&
      (!input.preferNewestStories || candidate.id!==state.primaryCharacterId || recentEncounter(state,character.id,candidate.id,now).mode!=='in_person') &&
      !history.some(item => item.situation === "dm" && item.targetId === candidate.id &&
        now.getTime() - item.createdAt.getTime() < (input.minCooldownMinutes ?? 360) * 60_000));
    // Only roll for spontaneous outreach when an eligible contact exists.
    // Keep the selected frequency and cooldown unchanged; do not fabricate a
    // message or call Kindroid when there is nobody authorized to receive it.
    if (recipients.length) {
      const outreachChance = input.dmFrequency === "frequently" ? 0.18 :
        input.dmFrequency === "rarely" ? 0.015 : 0.06;
      if (random() < outreachChance) {
        const prioritized = prioritizeHumanAccount(recipients, state, recipient => recipient.id, random);
        const recipient = prioritized[0];
        return { situation: "dm", recipientId: recipient.id,
          reasonCode: "OPPORTUNITY_SELECTED",
          reason: "An occasional spontaneous message to an established contact.",
          localHour: local.hour, timezone };
      }
    }
  }
  if (input.lane === "dm") {
    return { situation: null, reasonCode: "SILENCE_SELECTED",
      reason: "No incoming DM or eligible spontaneous outreach at this check.",
      localHour: local.hour, timezone };
  }
  // Social activity should have its own cadence, independent of DMs and
  // manually authored content. Never silently extend the configured interval.
  const cooldownMs = (input.minCooldownMinutes ?? 360) * 60_000;
  if (latestActivity > 0 && now.getTime() - latestActivity < cooldownMs) {
    return { situation: null, reasonCode: "COOLDOWN", reason: "Minimum cooldown has not elapsed.", localHour: local.hour, timezone };
  }
  // Executed autonomous actions are already in history; do not count them twice
  // merely because their resulting posts/messages also exist in the state.
  if (feedHistory.length >= (input.maxActionsPerDay ?? 2)) {
    return { situation: null, reasonCode: "DAILY_CAP", reason: "Character daily action cap reached.", localHour: local.hour, timezone };
  }

  const activeRoutine = config?.routine?.entries?.length
    ? activeRoutineEntry(config.routine.entries, now, timezone)
    : undefined;
  const currentActivity = `${activeRoutine?.activity ?? ""} ${config?.currentState?.activity ?? ""}`.toLowerCase();
  if (/\b(sleep|sleeping|dormir|durmiendo|descansando)\b/.test(currentActivity)) {
    return { situation: null, reasonCode: "SLEEP_ROUTINE", reason: "Current routine or state indicates sleep/rest.", localHour: local.hour, timezone };
  }

  const social = config?.social;
  const base = social?.activity === "high" ? 0.48 : social?.activity === "low" ? 0.18 : 0.32;
  let opportunityChance = base;
  if (social?.sociability === "high") opportunityChance += 0.07;
  if (social?.sociability === "low") opportunityChance -= 0.05;
  if (social?.spontaneity === "high") opportunityChance += 0.06;
  if (social?.allowSilence) opportunityChance *= 0.82;
  if (local.hour < 6 || local.hour >= 23) opportunityChance *= 0.28;
  if (activeRoutine && !/free|leisure|social|salir|tiempo libre/i.test(String(activeRoutine.activity))) opportunityChance *= 0.6;
  opportunityChance = Math.max(0.04, Math.min(0.65, opportunityChance));

  if (random() >= opportunityChance) {
    return { situation: null, reasonCode: "SILENCE_SELECTED", reason: "Current activity and configured social pace favor doing nothing.", localHour: local.hour, timezone };
  }

  const comment = commentTarget(state, character, now, random);
  const following = new Set(state.follows[character.id] ?? []);
  const relevantAuthor = (authorId: string) => authorId !== character.id && following.has(authorId);
  const recentTargetUsed = (situation: AutonomySituation, targetId: string) =>
    history.some(event => event.situation === situation && event.targetId === targetId);
  const recent30d = (value: Date | string) => {
    const time = asTime(value);
    return time !== null && time <= now.getTime() && now.getTime() - time < 30 * DAY_MS;
  };
  const targetPost = prioritizeHumanAccount([...state.posts].sort((a, b) => (asTime(b.createdAt) ?? 0) - (asTime(a.createdAt) ?? 0)), state, post => post.authorId, random)
    .find(post => recent30d(post.createdAt) && relevantAuthor(post.authorId) &&
      !post.likes.includes(character.id) && !recentTargetUsed("like_post", post.id));
  const targetComment = prioritizeHumanAccount([...state.comments].sort((a, b) => (asTime(b.createdAt) ?? 0) - (asTime(a.createdAt) ?? 0)), state, item => state.posts.find(post => post.id === item.postId)?.authorId ?? '', random)
    .find(item => {
      const parent = state.posts.find(post => post.id === item.postId);
      return !!parent && item.authorId !== character.id && !!item.text?.trim() && recent30d(item.createdAt) &&
        relevantAuthor(parent.authorId) &&
        !item.likes.includes(character.id) && !recentTargetUsed("like_comment", item.id);
    });
  // A prior VIEW is not a permanent refusal to like a story. Allow at most
  // one reconsideration after two hours, while keeping reactions final.
  // The zero-cost story policy records a view, not a generated reaction.
  // Already-seen stories may still be liked later; the recent-target guard
  // prevents repeatedly selecting the same story within the action history.
  const targetStory = prioritizeHumanAccount([...state.stories].sort((a, b) => (asTime(b.createdAt) ?? 0) - (asTime(a.createdAt) ?? 0)), state, story => story.authorId, random)
    .find(item => recent24h(item.createdAt) && item.authorId !== character.id &&
      following.has(item.authorId) &&
      canCharacterViewCloseFriendsStory(state, item, character.id) &&
      !(item.likes ?? []).includes(character.id) &&
      !(item.storyComments ?? []).some(comment => comment.authorId === character.id) &&
      !item.reactions?.some(reaction => reaction.actorId === character.id) &&
      !input.dispatchedKindroidStories?.has(`story_reaction:${item.id}`) && storyOpportunityAllowed(history, item.id, now));
  const targetMessage = [...state.messages].sort((a, b) => (asTime(b.createdAt) ?? 0) - (asTime(a.createdAt) ?? 0))
    .find(item => item.recipientId === character.id && item.senderId !== character.id &&
      !item.hiddenForIds?.includes(character.id) && !!item.text?.trim() && recent30d(item.createdAt) &&
      !item.reactions?.some(reaction => reaction.actorId === character.id) && !recentTargetUsed("dm_reaction", item.id));
  function recent24h(value: Date | string) {
    const time = asTime(value);
    return time !== null && time <= now.getTime() && now.getTime() - time < DAY_MS;
  }
  const recentDate = (value: Date | string) => {
    const time = asTime(value);
    return time !== null && time <= now.getTime() && now.getTime() - time < DAY_MS;
  };
  const postCount = state.posts.filter((item) => item.authorId === character.id && item.origin === "autonomy" && recentDate(item.createdAt)).length;
  const storyCount = state.stories.filter((item) => item.authorId === character.id && item.origin === "autonomy" && recentDate(item.createdAt)).length;
  const commentCount = state.comments.filter((item) => item.authorId === character.id && item.origin === "autonomy" && recentDate(item.createdAt)).length;
  const actionCount = (situation: AutonomySituation) => history.filter(item => item.situation === situation).length;
  const weights = [
    ...(input.allowSocialActions !== false && input.allowFeedPublishing !== false && postCount < 1 ? [{ situation: "post" as const, weight: frequencyWeight(social?.postsFrequency), publishStory: false }] : []),
    ...(input.allowSocialActions !== false && input.allowStoryPublishing !== false && storyCount < AUTONOMOUS_STORIES_PER_DAY ? [{ situation: "post" as const, weight: 2 * frequencyWeight(social?.storiesFrequency), publishStory: true }] : []),
    ...(input.allowSocialActions !== false && input.allowFeedComments !== false && comment && commentCount < 3 ? [{ situation: "comment" as const, weight: frequencyWeight(social?.commentsFrequency) }] : []),
    ...(input.allowSocialActions !== false && input.allowFeedLikes !== false && targetPost && actionCount("like_post") < 3
      ? [{ situation: "like_post" as const, weight: frequencyWeight(social?.likesFrequency) }] : []),
    ...(input.allowSocialActions !== false && input.allowFeedLikes !== false && targetComment && actionCount("like_comment") < 3
      ? [{ situation: "like_comment" as const, weight: frequencyWeight(social?.likesFrequency) }] : []),
    ...(input.allowStoryInteractions !== false && targetStory && actionCount("story_reaction") < 2
      ? [{ situation: "story_reaction" as const, weight: frequencyWeight(social?.storiesFrequency) }] : []),
    ...(input.allowSocialActions !== false && input.allowDmReactions !== false && targetMessage && actionCount("dm_reaction") < 2
      ? [{ situation: "dm_reaction" as const, weight: frequencyWeight(social?.likesFrequency) }] : []),
  ];
  if (weights.length === 0) {
    return { situation: null, reasonCode: "NO_SOCIAL_TARGET", reason: "No text action is currently eligible under the anti-repetition caps.", localHour: local.hour, timezone };
  }
  const total = weights.reduce((sum, item) => sum + item.weight, 0);
  let cursor = random() * total;
  const selected = weights.find((item) => (cursor -= item.weight) < 0) ?? weights[0];
  if (selected.situation === "comment" && comment) {
    return {
      situation: "comment",
      postId: comment.post.id,
      ...(comment.comment ? { commentId: comment.comment.id } : {}),
      reasonCode: "OPPORTUNITY_SELECTED",
      reason: comment.comment
        ? "A relevant conversation has a comment that can be replied to once."
        : "A recent relevant post can be commented on without repeating a prior comment.",
      localHour: local.hour,
      timezone,
    };
  }

  if (selected.situation === "like_post" && targetPost) {
    return { situation: "like_post", postId: targetPost.id, reasonCode: "OPPORTUNITY_SELECTED",
      reason: "A recent post from a relevant account has text context and has not been liked by this character.", localHour: local.hour, timezone };
  }
  if (selected.situation === "like_comment" && targetComment) {
    return { situation: "like_comment", postId: targetComment.postId, commentId: targetComment.id,
      reasonCode: "OPPORTUNITY_SELECTED", reason: "A relevant comment is available for a non-repeating like.", localHour: local.hour, timezone };
  }
  if (selected.situation === "story_reaction" && targetStory) {
    return { situation: "story_reaction", storyId: targetStory.id, reasonCode: "OPPORTUNITY_SELECTED",
      reason: "An accessible story from a followed account can be viewed without reacting or optionally receive a reaction.", localHour: local.hour, timezone };
  }
  if (selected.situation === "dm_reaction" && targetMessage) {
    return { situation: "dm_reaction", messageId: targetMessage.id, reasonCode: "OPPORTUNITY_SELECTED",
      reason: "A recent, visible message has text context and has not been reacted to by this character.", localHour: local.hour, timezone };
  }
  if (selected.situation === "post") {
    return { situation: "post", ...(selected.publishStory ? { publishStory: true } : {}), reasonCode: "OPPORTUNITY_SELECTED", reason: selected.publishStory ? "The character may publish a photo story." : "The character may publish a feed post.", localHour: local.hour, timezone };
  }
  return { situation: null, reasonCode: "NO_SOCIAL_TARGET", reason: "The selected opportunity no longer has a valid target.", localHour: local.hour, timezone };
}

export function liveEligibility(input: {
  globalKillSwitchEngaged: boolean;
  characterEnabled: boolean;
  opportunity: Opportunity;
}) {
  return !input.globalKillSwitchEngaged && input.characterEnabled && input.opportunity.situation !== null;
}
