import { bridgeReplyId,bridgeTargetAnswered } from "../ai-engine/bridge-order";
import { bridgeReceiptKey,orderedBridgeScopeMatches,orderedBridgeKinId } from "../ai-engine/echo-bridge-dm";
import { atelierLink, atelierSocialEnabled, isAtelierUniverse, isAtelierIncomingDm } from "../ai-engine/atelier-bridge";
import { randomUUID } from "node:crypto";
import { and, eq, gte, sql } from "drizzle-orm";
import {
  SaveUniverseBody,
  type CharacterDecision,
  type Comment,
  type Message,
  type Notification,
  type Post,
  type SocialState,
  type Story,
} from "@workspace/api-zod";
import {
  db,
  echoAutonomyCharactersTable,
  echoAutonomyOwnersTable,
  echoAutonomyRunsTable,
  echoUniversesTable,
  echoMemoryArchiveTable,
  echoCharacterGalleryTable,
} from "@workspace/db";
import { DEFAULT_CHARACTER_CONTROL, isAutonomyLiveExecutionEnabled, isAutonomyOwnerAuthorized } from "./constants";
import { AUTONOMOUS_STORIES_PER_DAY, socialOpportunityAllowed, resolveSocialPermissions, type Opportunity } from "./policy";
import { recordAutonomyEvent } from "./event-memory";
import { repairUniverseJson } from "../lib/universeRepository";
import { displacedMemories } from "../lib/memoryArchive";
import { sendNewOwnerPush } from "../lib/onesignal-push";
import { resolveExactPublicMediaCast } from "../ai-engine/visual-narrative-context";
import { canCharacterViewCloseFriendsStory } from "../lib/storySharePolicy";
import { claimChatPhoto } from "../lib/chat-photo-choices";
import { isApartment4BKyruneUniverse } from "../ai-engine/kyrune";

const DAY_MS = 24 * 60 * 60_000;
const ALLOWED_REACTIONS = new Set(["❤", "😂", "😮", "😢", "🔥", "👏"]);

export type LiveExecutionOutcome =
  | { status: "executed"; action: string; situation: string; targetId: string | null; messageId?: string; revision: number }
  | { status: "no_action" | "disabled" | "duplicate" | "stale_revision" | "blocked" | "rate_limited"; reasonCode: string };

export class SocialExecutionError extends Error {
  constructor(public readonly reasonCode: string) {
    super(reasonCode);
  }
}

function threadIdFor(a: string, b: string) {
  return [a, b].sort().join("__");
}

function timeOf(value: Date | string | null | undefined) {
  if (!value) return NaN;
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

function recentWithin(value: Date | string | null | undefined, now: Date, durationMs: number) {
  const time = timeOf(value);
  return Number.isFinite(time) && time <= now.getTime() && now.getTime() - time < durationMs;
}

function actionNotification(
  id: string,
  recipientId: string,
  actorId: string,
  kind: string,
  excerpt: string,
  createdAt: Date,
  postId: string | null = null,
  commentId: string | null = null,
  storyId: string | null = null,
): Notification {
  return { id, recipientId, actorId, kind, excerpt: excerpt.slice(0, 180), postId, commentId, storyId, createdAt, read: false };
}

function relevantAuthor(state: SocialState, actorId: string, authorId: string, tagged = false) {
  const actor = state.characters.find((item) => item.id === actorId);
  return authorId !== actorId && (tagged || !!state.follows[actorId]?.includes(authorId) ||
    !!actor?.configuration?.relationships?.some((relationship) => relationship.targetId === authorId));
}

// A provider reply is tied to its incoming turn, not to unrelated universe writes.
export function incomingDmFingerprint(message: Message): string {
  return JSON.stringify([message.id, message.senderId, message.recipientId, message.threadId,
    timeOf(message.createdAt), message.text, message.storyId ?? null, message.postId ?? null,
    message.musicTrackId ?? null, message.attachments ?? []]);
}
export function canCommitKindroidOwnerReply(state: SocialState, characterId: string,
  opportunity: Opportunity, expectedFingerprint: string, orderedBridge=false): boolean {
  const recipientId = opportunity.recipientId;
  if (opportunity.situation !== "dm" || !opportunity.messageId || opportunity.storyId ||
      !recipientId || recipientId !== state.primaryCharacterId) return false;
  if (!state.characters.some(c => c.id === characterId && !c.archived) ||
      !state.characters.some(c => c.id === recipientId && !c.archived)) return false;
  const target = state.messages.find(m => m.id === opportunity.messageId);
  if (!target || target.senderId !== recipientId || target.recipientId !== characterId ||
      target.origin !== "user" || target.historyOnly || target.storyId || target.hiddenForIds?.includes(characterId) ||
      incomingDmFingerprint(target) !== expectedFingerprint) return false;
  const targetTime = timeOf(target.createdAt);
  if (!Number.isFinite(targetTime)) return false;
  if(orderedBridge)return !bridgeTargetAnswered(state.messages,target);
  // Do not deliver a stale or duplicate answer if this very thread advanced.
  return !state.messages.some(m => m.id !== target.id && m.threadId === target.threadId &&
    !m.storyId &&
    ((m.senderId === characterId && m.recipientId === recipientId) ||
     (m.senderId === recipientId && m.recipientId === characterId)) &&
    timeOf(m.createdAt) >= targetTime);
}

export function applyAutonomyDecision(
  state: SocialState,
  characterId: string,
  opportunity: Opportunity,
  decision: CharacterDecision,
  now = new Date(),
  idFactory: () => string = randomUUID,
): { state: SocialState; changed: boolean; targetId: string | null; messageId?: string } {
  if (decision.action === "none" && decision.situation === "story_reaction" && opportunity.storyId) {
    const story = state.stories.find(item => item.id === opportunity.storyId);
    if (!story || !recentWithin(story.createdAt, now, DAY_MS) ||
      story.authorId === characterId || !state.follows[characterId]?.includes(story.authorId) ||
      !canCharacterViewCloseFriendsStory(state, story, characterId) || story.seenBy.includes(characterId)) {
      return { state, changed: false, targetId: null };
    }
    return {
      state: { ...state, stories: state.stories.map(item => item.id === story.id
        ? { ...item, seenBy: [...new Set([...item.seenBy, characterId])] } : item) },
      changed: true, targetId: story.id,
    };
  }
  if (decision.action === "none") return { state, changed: false, targetId: null };
  const character = state.characters.find((item) => item.id === characterId && !item.archived);
  if (!character) throw new SocialExecutionError("CHARACTER_NOT_ACTIVE");

  const rawText = decision.text?.trim() ?? "";
  // Model-generated visual directions are metadata, never user-facing captions.
  // A gallery image is attached separately after authorization and availability checks.
  const text = decision.action === "draft" && decision.situation === "post"
    ? rawText.replace(/\[\s*(?:image|photo|picture|visual|alt(?:\s+text)?|image\s+description)\s*:\s*[^\]]*\]/gi, "").trim()
    : rawText;

  if (decision.action === "draft" && decision.situation === "post") {
    if (!text) throw new SocialExecutionError("EMPTY_POST_TEXT");
    if (opportunity.publishStory) {
      if (state.stories.filter(item => item.authorId === characterId && item.origin === "autonomy" && recentWithin(item.createdAt, now, DAY_MS)).length >= AUTONOMOUS_STORIES_PER_DAY) {
        throw new SocialExecutionError("DAILY_STORY_CAP");
      }
      const story: Story = {
        id: idFactory(), authorId: characterId, image: "", caption: text.slice(0, 600),
        createdAt: now, seenBy: [], origin: "autonomy",
      };
      return { state: recordAutonomyEvent({ ...state, stories: [...state.stories, story] }, characterId,
        { sourceId: story.id, kind: "post", text: `Historia publicada: ${story.caption}` }, now),
        changed: true, targetId: story.id };
    }
    const post: Post = {
      id: idFactory(), authorId: characterId, image: "", caption: text, location: "",
      createdAt: now, likes: [], savedBy: [], origin: "autonomy", illustrative: false, commentsEnabled: true,
    };
    return { state: recordAutonomyEvent({ ...state, posts: [...state.posts, post] }, characterId,
      { sourceId: post.id, kind: "post", text: `Publicado: ${text}` }, now), changed: true, targetId: post.id };
  }

  if (decision.action === "draft" && decision.situation === "comment") {
    if (!text || !opportunity.postId) throw new SocialExecutionError("INVALID_COMMENT_TARGET");
    const post = state.posts.find((item) => item.id === opportunity.postId && item.commentsEnabled !== false);
    if (!post || !recentWithin(post.createdAt, now, 30 * DAY_MS)) {
      throw new SocialExecutionError("COMMENT_TARGET_UNAVAILABLE");
    }
    const parent = opportunity.commentId
      ? state.comments.find((item) => item.id === opportunity.commentId && item.postId === post.id)
      : undefined;
    if (opportunity.commentId && (!parent || parent.guestHandle || parent.authorId === characterId)) {
      throw new SocialExecutionError("REPLY_TARGET_UNAVAILABLE");
    }
    const postIsRelevant = relevantAuthor(state, characterId, post.authorId, !!post.taggedAccountIds?.includes(characterId));
    const parentIsRelevant = !!parent && relevantAuthor(state, characterId, parent.authorId);
    if ((!parent && !postIsRelevant) || (parent && !postIsRelevant && !parentIsRelevant)) {
      throw new SocialExecutionError("COMMENT_TARGET_NOT_RELEVANT");
    }
    if (parent && state.comments.some((item) => item.parentId === parent.id && item.authorId === characterId)) {
      throw new SocialExecutionError("DUPLICATE_REPLY");
    }
    const comment: Comment = {
      id: idFactory(), postId: post.id, authorId: characterId, text, createdAt: now,
      parentId: parent?.id ?? null, replyToAuthorId: parent?.authorId ?? null, likes: [], origin: "autonomy",
    };
    const recipientId = parent?.authorId ?? post.authorId;
    const notification = actionNotification(
      idFactory(), recipientId, characterId, parent ? "reply" : "comment", text, now, post.id, comment.id,
    );
    return {
      state: recordAutonomyEvent({ ...state, comments: [...state.comments, comment], notifications: [...state.notifications, notification] },
        characterId, { sourceId: comment.id, kind: "interaction", text: `Comenté en una publicación: ${text}`, targetId: post.authorId }, now),
      changed: true, targetId: comment.id,
    };
  }

  if (decision.action === "draft" && decision.situation === "dm") {
    const recipientId = opportunity.recipientId;
    if (!text || !recipientId || recipientId === characterId ||
      !state.characters.some((item) => item.id === recipientId && !item.archived)) {
      throw new SocialExecutionError("DM_RECIPIENT_UNAVAILABLE");
    }
    const hasRelationship = character.configuration?.relationships?.some((item) => item.targetId === recipientId);
    const hasConversation = state.messages.some((item) =>
      !item.hiddenForIds?.includes(characterId) &&
      ((item.senderId === characterId && item.recipientId === recipientId) ||
        (item.recipientId === characterId && item.senderId === recipientId)));
    if (!opportunity.storyId && !hasRelationship && !hasConversation) throw new SocialExecutionError("DM_RECIPIENT_UNAVAILABLE");
    const story = opportunity.storyId ? state.stories.find(item => item.id === opportunity.storyId) : undefined;
    if (opportunity.storyId && (!story || story.authorId !== recipientId ||
      !recentWithin(story.createdAt, now, DAY_MS) ||
      !state.follows[characterId]?.includes(story.authorId) ||
      !canCharacterViewCloseFriendsStory(state, story, characterId) ||
      state.messages.some(item => item.senderId === characterId && item.storyId === story.id))) {
      throw new SocialExecutionError("STORY_DM_TARGET_UNAVAILABLE");
    }
    const message: Message = {
      id: idFactory(), threadId: threadIdFor(characterId, recipientId), senderId: characterId, recipientId,
      text, createdAt: now, storyId: story?.id ?? null, postId: null, readBy: [characterId], origin: "autonomy",
    };
    const notification = actionNotification(idFactory(), recipientId, characterId, "message", text, now, null, null, story?.id ?? null);
    return {
      state: recordAutonomyEvent({ ...state, messages: [...state.messages, message], notifications: [...state.notifications, notification] },
        characterId, { sourceId: message.id, kind: "conversation", text: `Envié un mensaje: ${text}`, targetId: recipientId }, now),
      changed: true, targetId: recipientId, messageId: message.id,
    };
  }

  if (decision.action === "like" && decision.situation === "like_post") {
    const target = opportunity.postId ? state.posts.find((item) => item.id === opportunity.postId) : undefined;
    if (!target || !recentWithin(target.createdAt, now, 30 * DAY_MS) ||
      !relevantAuthor(state, characterId, target.authorId, !!target.taggedAccountIds?.includes(characterId)) ||
      target.likes.includes(characterId)) throw new SocialExecutionError("POST_LIKE_TARGET_UNAVAILABLE");
    const updated = { ...target, likes: [...target.likes, characterId] };
    const notification = actionNotification(idFactory(), target.authorId, characterId, "like", target.caption, now, target.id);
    return {
      state: {
        ...state, posts: state.posts.map((item) => item.id === target.id ? updated : item),
        notifications: [...state.notifications, notification],
      },
      changed: true, targetId: target.id,
    };
  }

  if (decision.action === "like" && decision.situation === "like_comment") {
    const target = opportunity.commentId ? state.comments.find((item) => item.id === opportunity.commentId) : undefined;
    const post = target ? state.posts.find((item) => item.id === target.postId) : undefined;
    if (!target || !post || !recentWithin(target.createdAt, now, 30 * DAY_MS) ||
      !target.text.trim() || target.authorId === characterId ||
      !relevantAuthor(state, characterId, post.authorId, !!post.taggedAccountIds?.includes(characterId)) &&
        !relevantAuthor(state, characterId, target.authorId) || target.likes.includes(characterId)) {
      throw new SocialExecutionError("COMMENT_LIKE_TARGET_UNAVAILABLE");
    }
    const updated = { ...target, likes: [...target.likes, characterId] };
    const notification = actionNotification(
      idFactory(), target.authorId, characterId, "like", target.text, now, post.id, target.id,
    );
    return {
      state: {
        ...state, comments: state.comments.map((item) => item.id === target.id ? updated : item),
        notifications: [...state.notifications, notification],
      },
      changed: true, targetId: target.id,
    };
  }

  if (decision.action === "draft" && decision.situation === "story_reaction") {
    const target = state.stories.find(item => item.id === opportunity.storyId);
    const author = target && state.characters.find(c => c.id === target.authorId && !c.archived);
    if (process.env.ECHO_AUTONOMOUS_STORY_COMMENTS_ENABLED !== 'true' || !target || !author || author.privateAccount ||
      target.closeFriendsOnly || target.repostOfStoryId || target.repostOfPostId ||
      !recentWithin(target.createdAt, now, DAY_MS) || target.authorId === characterId ||
      !state.follows[characterId]?.includes(target.authorId) || !text || text.length > 160 ||
      /[\r\n]|https?:\/\/|\/objects\//i.test(text) || (target.storyComments ?? []).length >= 500 ||
      target.storyComments?.some(c => c.authorId === characterId)) throw new SocialExecutionError("STORY_COMMENT_TARGET_UNAVAILABLE");
    const entry = {id:idFactory(),authorId:characterId,text,createdAt:now};
    const notice = actionNotification('story-comment:'+entry.id,target.authorId,characterId,'story_comment',text,now,null,null,target.id);
    const handles = new Set([...text.matchAll(/(?:^|[^a-zA-Z0-9_])@([a-zA-Z0-9_][a-zA-Z0-9_.]{0,29})/g)].map(m=>m[1].replace(/\.+$/,'').toLowerCase()));
    const mentions = state.characters.filter(c=>!c.archived && c.id!==characterId && c.id!==target.authorId && handles.has(c.handle.toLowerCase())).map(c=>actionNotification('story-comment:'+entry.id+':mention:'+c.id,c.id,characterId,'mention',text,now,null,null,target.id));
    return {state:{...state,stories:state.stories.map(s=>s.id===target.id?{...s,seenBy:[...new Set([...s.seenBy,characterId])],storyComments:[...(s.storyComments??[]),entry]}:s),notifications:[...state.notifications,notice,...mentions]},changed:true,targetId:target.id};
  }

  if (decision.action === "react" && decision.situation === "story_reaction") {
    const target = opportunity.storyId ? state.stories.find((item) => item.id === opportunity.storyId) : undefined;
    if (!target || !recentWithin(target.createdAt, now, DAY_MS) ||
      !state.follows[characterId]?.includes(target.authorId) ||
      !canCharacterViewCloseFriendsStory(state, target, characterId) ||
      target.reactions?.some((item) => item.actorId === characterId)) {
      throw new SocialExecutionError("STORY_REACTION_TARGET_UNAVAILABLE");
    }
    const value = decision.reaction;
    if (!value || !ALLOWED_REACTIONS.has(value)) throw new SocialExecutionError("INVALID_REACTION");
    const reaction = { id: idFactory(), actorId: characterId, value };
    const notification = actionNotification(
      idFactory(), target.authorId, characterId, "story_reply", value, now, null, null, target.id,
    );
    return {
      state: {
        ...state,
        stories: state.stories.map((item) => item.id === target.id
          ? { ...item, seenBy: [...new Set([...item.seenBy, characterId])], likes: value === '❤' ? [...new Set([...(item.likes ?? []), characterId])] : (item.likes ?? []), reactions: [...(item.reactions ?? []), reaction] } : item),
        notifications: [...state.notifications, notification],
      },
      changed: true, targetId: target.id,
    };
  }

  if (decision.action === "react" && decision.situation === "dm_reaction") {
    const target = opportunity.messageId ? state.messages.find((item) => item.id === opportunity.messageId) : undefined;
    if (!target || target.recipientId !== characterId || target.senderId === characterId ||
      target.hiddenForIds?.includes(characterId) || !target.text.trim() ||
      !recentWithin(target.createdAt, now, 30 * DAY_MS) ||
      target.reactions?.some((item) => item.actorId === characterId)) {
      throw new SocialExecutionError("DM_REACTION_TARGET_UNAVAILABLE");
    }
    const value = decision.reaction;
    if (!value || !ALLOWED_REACTIONS.has(value)) throw new SocialExecutionError("INVALID_REACTION");
    const reaction = { id: idFactory(), actorId: characterId, value };
    const notification = actionNotification(
      idFactory(), target.senderId, characterId, "message", value, now,
    );
    return {
      state: {
        ...state,
        messages: state.messages.map((item) => item.id === target.id
          ? { ...item, reactions: [...(item.reactions ?? []), reaction] } : item),
        notifications: [...state.notifications, notification],
      },
      changed: true, targetId: target.id,
    };
  }

  throw new SocialExecutionError("ACTION_SITUATION_MISMATCH");
}

function recentActorActivityCount(state: SocialState, characterId: string, now: Date) {
  return [
    ...state.posts.filter((item) => item.authorId === characterId && item.origin !== "autonomy").map((item) => item.createdAt),
    ...state.comments.filter((item) => item.authorId === characterId && item.origin !== "autonomy").map((item) => item.createdAt),
    ...state.stories.filter((item) => item.authorId === characterId && item.origin !== "autonomy").map((item) => item.createdAt),
  ].filter((value) => recentWithin(value, now, DAY_MS)).length;
}

export async function executeAutonomyDecision(input: {
  ownerId: string;
  universeId?: string;
  runId: string;
  characterId: string;
  sourceRevision: number;
  reservedSourceRevision?: number;
  incomingFingerprint?: string;
  opportunity: Opportunity;
  decision: CharacterDecision;
  contextHash?: string | null;
  model?: string | null;
  liveEnabled?: boolean;
  now?: Date;
}): Promise<LiveExecutionOutcome> {
  if (!(input.liveEnabled ?? isAutonomyLiveExecutionEnabled())) return { status: "disabled", reasonCode: "LIVE_EXECUTION_DISABLED" };
  if (!input.ownerId || !isAutonomyOwnerAuthorized(input.ownerId)) return { status: "disabled", reasonCode: "OWNER_NOT_AUTHORIZED" };
  const now = input.now ?? new Date();
  const universeId = input.universeId ?? "primary";
  const pushCommit: { snapshots?: [Parameters<typeof sendNewOwnerPush>[1],Parameters<typeof sendNewOwnerPush>[2]] } = {};
  const outcome = await db.transaction(async (tx): Promise<LiveExecutionOutcome> => {
    const [run] = await tx.select().from(echoAutonomyRunsTable).where(and(
      eq(echoAutonomyRunsTable.ownerId, input.ownerId),
      eq(echoAutonomyRunsTable.universeId, universeId),
      eq(echoAutonomyRunsTable.id, Number(input.runId)),
    )).for("update").limit(1);
    if (!run || run.characterId !== input.characterId) return { status: "blocked", reasonCode: "RUN_NOT_OWNED" };
    // The reserved run must belong to this exact source revision. Never let a
    // caller swap the revision associated with a persisted idempotency key.
    const rebaseKindroidReply = input.model === "kindroid" && input.decision.action === "draft" &&
      input.decision.situation === "dm" && input.opportunity.situation === "dm" &&
      !!input.opportunity.messageId && !input.opportunity.storyId && !!input.incomingFingerprint &&
      input.reservedSourceRevision !== undefined;
    if (run.sourceRevision !== (rebaseKindroidReply ? input.reservedSourceRevision : input.sourceRevision) ||
        (rebaseKindroidReply && input.sourceRevision < run.sourceRevision)) {
      return { status: "blocked", reasonCode: "RUN_SOURCE_REVISION_MISMATCH" };
    }
    if (run.status === "executed") return { status: "duplicate", reasonCode: "ALREADY_EXECUTED" };
    if (run.status !== "running") return { status: "blocked", reasonCode: "RUN_NOT_RUNNING" };

    const [owner] = await tx.select().from(echoAutonomyOwnersTable).where(
      eq(echoAutonomyOwnersTable.ownerId, input.ownerId),
    ).for("update").limit(1);
    const [characterControl] = await tx.select().from(echoAutonomyCharactersTable).where(and(
      eq(echoAutonomyCharactersTable.ownerId, input.ownerId),
      eq(echoAutonomyCharactersTable.universeId, universeId),
      eq(echoAutonomyCharactersTable.characterId, input.characterId),
    )).for("update").limit(1);
    const incomingDmReplyEnabled = input.opportunity.situation === "dm" &&
      Boolean(input.opportunity.messageId) && characterControl?.dmEnabled === true;
    // A direct owner-initiated bridge reply uses its enabled scoped Kin link.
    const scopedBridgeReply = rebaseKindroidReply && orderedBridgeScopeMatches({ownerId:input.ownerId,universeId,characterId:input.characterId});
    const bridgeLink = scopedBridgeReply ? await tx.execute(sql`SELECT 1 FROM echo_kindroid_character_links
      WHERE owner_id=${input.ownerId} AND universe_id=${universeId} AND character_id=${input.characterId}
        AND kin_id=${orderedBridgeKinId({ownerId:input.ownerId,universeId,characterId:input.characterId})??''} AND enabled=true LIMIT 1`) : null;
    const authorized = scopedBridgeReply ? !!bridgeLink?.rows.length && characterControl?.directReplyEnabled===true : !!(characterControl?.enabled || incomingDmReplyEnabled || (input.opportunity.situation==='dm' && (characterControl?.directReplyEnabled || characterControl?.storyReplyEnabled || characterControl?.dmEnabled)));
    if ((owner?.killSwitchEngaged ?? true) || !authorized) {
      await tx.update(echoAutonomyRunsTable).set({
        status: "blocked", lastErrorCode: "OPT_IN_OR_KILL_SWITCH", finishedAt: now, updatedAt: now,
      }).where(and(
        eq(echoAutonomyRunsTable.ownerId, input.ownerId),
        eq(echoAutonomyRunsTable.universeId, universeId),
        eq(echoAutonomyRunsTable.id, run.id),
      ));
      return { status: "disabled", reasonCode: "OPT_IN_OR_KILL_SWITCH" };
    }

    if (!socialOpportunityAllowed(characterControl?.socialPermissions, input.opportunity) ||
        (input.opportunity.situation === "dm" && (!input.opportunity.messageId || !!input.opportunity.storyId) &&
         !resolveSocialPermissions(characterControl?.socialPermissions).secondaryActions)) {
      await tx.update(echoAutonomyRunsTable).set({
        status: "blocked", lastErrorCode: "SOCIAL_ACTION_DISABLED", finishedAt: now, updatedAt: now,
      }).where(eq(echoAutonomyRunsTable.id, run.id));
      return { status: "blocked", reasonCode: "SOCIAL_ACTION_DISABLED" };
    }

    const [universe] = await tx.select().from(echoUniversesTable).where(
      and(
        eq(echoUniversesTable.ownerId, input.ownerId),
        eq(echoUniversesTable.universeId, universeId),
      ),
    ).for("update").limit(1);
    if (!universe || universe.archivedAt || universe.deletedAt ||
        (universe.revision !== input.sourceRevision && !rebaseKindroidReply) || universe.revision < input.sourceRevision) {
      await tx.update(echoAutonomyRunsTable).set({
        status: "stale_revision", lastErrorCode: "UNIVERSE_REVISION_CHANGED", finishedAt: now, updatedAt: now,
      }).where(and(
        eq(echoAutonomyRunsTable.ownerId, input.ownerId),
        eq(echoAutonomyRunsTable.universeId, universeId),
        eq(echoAutonomyRunsTable.id, run.id),
      ));
      return { status: "stale_revision", reasonCode: "UNIVERSE_REVISION_CHANGED" };
    }
    const stored = SaveUniverseBody.safeParse({ state: universe.state, expectedRevision: universe.revision });
    if (!stored.success) {
      await tx.update(echoAutonomyRunsTable).set({
        status: "blocked", lastErrorCode: "INVALID_UNIVERSE", finishedAt: now, updatedAt: now,
      }).where(and(
        eq(echoAutonomyRunsTable.ownerId, input.ownerId),
        eq(echoAutonomyRunsTable.universeId, universeId),
        eq(echoAutonomyRunsTable.id, run.id),
      ));
      return { status: "blocked", reasonCode: "INVALID_UNIVERSE" };
    }

    // A rejected request is a UI preference; a blocked sender is a hard delivery restriction.
    // Check inside the same transaction that commits autonomous messages.
    if (input.decision.action === "draft" && input.decision.situation === "dm" && input.opportunity.recipientId) {
      const blocked = await tx.execute(sql`SELECT 1 FROM echo_dm_request_decisions
        WHERE owner_id = ${input.ownerId} AND universe_id = ${universeId}
          AND actor_id = ${input.opportunity.recipientId} AND sender_id = ${input.characterId}
          AND status = 'blocked' LIMIT 1`);
      if (blocked.rows.length) {
        await tx.update(echoAutonomyRunsTable).set({
          status: "blocked", lastErrorCode: "DM_RECIPIENT_BLOCKED_SENDER", finishedAt: now, updatedAt: now,
        }).where(and(eq(echoAutonomyRunsTable.ownerId, input.ownerId),
          eq(echoAutonomyRunsTable.universeId, universeId), eq(echoAutonomyRunsTable.id, run.id)));
        return { status: "blocked", reasonCode: "DM_RECIPIENT_BLOCKED_SENDER" };
      }
    }
    const state = stored.data.state;
    const ownerDm = input.opportunity.situation==='dm' && input.opportunity.recipientId===state.primaryCharacterId;
    const directTarget=state.messages.find(m=>m.id===input.opportunity.messageId);
    const ownerDmAllowed=!ownerDm || (input.opportunity.messageId ?
      characterControl?.directReplyEnabled===true && !!directTarget && directTarget.senderId===state.primaryCharacterId && directTarget.recipientId===input.characterId && !directTarget.historyOnly :
      input.opportunity.storyId ? characterControl?.storyReplyEnabled===true : characterControl?.dmEnabled===true);
    if(!ownerDmAllowed || (universe.state as {settings?:{autonomyPaused?:boolean}}).settings?.autonomyPaused){
      await tx.update(echoAutonomyRunsTable).set({status:"blocked",lastErrorCode:"OPT_IN_OR_KILL_SWITCH",finishedAt:now,updatedAt:now}).where(eq(echoAutonomyRunsTable.id,run.id));
      return {status:"blocked",reasonCode:"OPT_IN_OR_KILL_SWITCH"};
    }
    const receiptKey=rebaseKindroidReply?bridgeReceiptKey(input.characterId,input.opportunity.messageId!):null;
    const bridgeReceipt=receiptKey?await tx.execute(sql`SELECT status FROM echo_ai_autonomy_runs WHERE owner_id=${input.ownerId} AND universe_id=${universeId} AND idempotency_key=${receiptKey} AND status IN ('bridge_payload','bridge_delivered','bridge_cancelled') FOR UPDATE`):null;
    if(bridgeReceipt?.rows[0] && bridgeReceipt.rows[0].status!=="bridge_payload")return {status:"duplicate",reasonCode:"BRIDGE_ALREADY_RESOLVED"};
    if (rebaseKindroidReply && !canCommitKindroidOwnerReply(state, input.characterId, input.opportunity, input.incomingFingerprint!,bridgeReceipt?.rows[0]?.status==='bridge_payload')) {
      await tx.update(echoAutonomyRunsTable).set({
        status: "blocked", lastErrorCode: "DM_THREAD_CHANGED_OR_ALREADY_ANSWERED", finishedAt: now, updatedAt: now,
      }).where(eq(echoAutonomyRunsTable.id, run.id));
      return { status: "blocked", reasonCode: "DM_THREAD_CHANGED_OR_ALREADY_ANSWERED" };
    }
    const character = state.characters.find((item) => item.id === input.characterId && !item.archived);
    if (!character) return { status: "blocked", reasonCode: "CHARACTER_NOT_ACTIVE" };
    const minCooldownMinutes = Math.max(60, Math.min(1440, characterControl?.minCooldownMinutes ?? DEFAULT_CHARACTER_CONTROL.minCooldownMinutes));
    const maxActionsPerDay = Math.max(1, Math.min(4, characterControl?.maxActionsPerDay ?? DEFAULT_CHARACTER_CONTROL.maxActionsPerDay));
    const since = new Date(now.getTime() - DAY_MS);
    const executedRows = await tx.select({
      action: echoAutonomyRunsTable.action,
      situation: echoAutonomyRunsTable.situation,
      targetId: echoAutonomyRunsTable.targetId,
      createdAt: echoAutonomyRunsTable.createdAt,
    }).from(echoAutonomyRunsTable).where(and(
      eq(echoAutonomyRunsTable.ownerId, input.ownerId),
      eq(echoAutonomyRunsTable.universeId, universeId),
      eq(echoAutonomyRunsTable.characterId, input.characterId),
      eq(echoAutonomyRunsTable.status, "executed"),
      gte(echoAutonomyRunsTable.createdAt, since),
    ));
    const [ownerHour] = await tx.select({ value: sql<number>`count(*)::int` }).from(echoAutonomyRunsTable).where(and(
      eq(echoAutonomyRunsTable.ownerId, input.ownerId), eq(echoAutonomyRunsTable.status, "executed"),
      sql`${echoAutonomyRunsTable.situation} NOT IN ('dm', 'dm_reaction')`,
      gte(echoAutonomyRunsTable.createdAt, new Date(now.getTime() - 60 * 60_000)),
    ));
    const [ownerDay] = await tx.select({ value: sql<number>`count(*)::int` }).from(echoAutonomyRunsTable).where(and(
      eq(echoAutonomyRunsTable.ownerId, input.ownerId), eq(echoAutonomyRunsTable.status, "executed"),
      sql`${echoAutonomyRunsTable.situation} NOT IN ('dm', 'dm_reaction')`,
      gte(echoAutonomyRunsTable.createdAt, since),
    ));
    if (input.opportunity.situation !== "dm" && ((ownerHour?.value ?? 0) >= 6 || (ownerDay?.value ?? 0) >= 35)) {
      await tx.update(echoAutonomyRunsTable).set({
        status: "rate_limited", lastErrorCode: "OWNER_ACTION_CAP", finishedAt: now, updatedAt: now,
      }).where(and(
        eq(echoAutonomyRunsTable.ownerId, input.ownerId),
        eq(echoAutonomyRunsTable.universeId, universeId),
        eq(echoAutonomyRunsTable.id, run.id),
      ));
      return { status: "rate_limited", reasonCode: "OWNER_ACTION_CAP" };
    }

    const history = executedRows.map((item) => ({ ...item, status: "executed" }));
    const recent = recentActorActivityCount(state, input.characterId, now);
    const toTime = timeOf;
    const recentManualTimes = [
      ...state.posts.filter((item) => item.authorId === input.characterId && item.origin !== "autonomy").map((item) => toTime(item.createdAt)),
      ...state.comments.filter((item) => item.authorId === input.characterId && item.origin !== "autonomy").map((item) => toTime(item.createdAt)),
      ...state.stories.filter((item) => item.authorId === input.characterId && item.origin !== "autonomy").map((item) => toTime(item.createdAt)),
    ].filter((time) => Number.isFinite(time) && time <= now.getTime() && now.getTime() - time < DAY_MS);
    const latestActivity = Math.max(
      ...recentManualTimes,
      ...history.filter((item) => item.situation !== "dm" && item.situation !== "dm_reaction").map((item) => item.createdAt.getTime()),
      0,
    );
    const typeCaps: Record<string, number> = {
      post: 1, comment: 3, dm: 1, like_post: 3, like_comment: 3, story_reaction: 2, dm_reaction: 2,
    };
    const storyIds = new Set(state.stories.map(item => item.id));
    const situationCount = history.filter(item => item.situation === input.opportunity.situation &&
      (item.situation !== "post" || !item.targetId || !storyIds.has(item.targetId))).length;
    const stateTypeCount = input.opportunity.situation === "post"
      ? state.posts.filter((item) => item.authorId === input.characterId && item.origin !== "autonomy" &&
        toTime(item.createdAt) >= since.getTime()).length
      : input.opportunity.situation === "comment"
        ? state.comments.filter((item) => item.authorId === input.characterId && item.origin !== "autonomy" &&
          toTime(item.createdAt) >= since.getTime()).length
        : input.opportunity.situation === "dm"
          ? state.messages.filter((item) => item.senderId === input.characterId && item.origin !== "autonomy" &&
            toTime(item.createdAt) >= since.getTime()).length
          : 0;
    const isDm = input.opportunity.situation === "dm";
    // Owner-initiated turns shouldn't be dropped by the autonomous outreach budget.
    const bridge = atelierLink();
    const atelier = bridge && isAtelierUniverse(input.ownerId, universeId, bridge) && input.characterId === bridge.actorId;
    const isAtelierOwnerReply = isDm && atelier && state.messages.some(message =>
      message.id === input.opportunity.messageId && isAtelierIncomingDm(message, bridge));
    const isApartmentOwnerReply = isDm && isApartment4BKyruneUniverse(input.ownerId, universeId) &&
      state.messages.some(message => message.id === input.opportunity.messageId && !message.storyId &&
        message.origin === "user" && message.senderId === state.primaryCharacterId &&
        message.recipientId === input.characterId && message.senderId === input.opportunity.recipientId);
    // Keep a bounded budget for initiated DMs and other reply paths.
    const dmHistory = history.filter((item) => item.situation === "dm");
    const latestDmAt = Math.max(0, ...state.messages
      .filter((item) => item.senderId === input.characterId && item.origin === "autonomy")
      .map((item) => toTime(item.createdAt)).filter(Number.isFinite));
    const dmLimitHit = dmHistory.length >= 30 ||
      (latestDmAt > 0 && now.getTime() - latestDmAt < 2 * 60_000);
    // DM messages and reactions never consume social caps or reset social cooldowns.
    const socialLimitHit = recent + history.filter((item) => item.situation !== "dm" && item.situation !== "dm_reaction").length >= maxActionsPerDay ||
      (latestActivity > 0 && now.getTime() - latestActivity < minCooldownMinutes * 60_000);
    const totalLimitHit = isDm ? !rebaseKindroidReply && !isApartmentOwnerReply && !isAtelierOwnerReply && dmLimitHit : socialLimitHit;
    if (totalLimitHit || (!isDm && !input.opportunity.publishStory && input.opportunity.situation &&
      situationCount + stateTypeCount >= (typeCaps[input.opportunity.situation] ?? 0))) {
      await tx.update(echoAutonomyRunsTable).set({
        status: "rate_limited", lastErrorCode: totalLimitHit ? "CHARACTER_COOLDOWN_OR_DAILY_CAP" : "ACTION_TYPE_CAP",
        finishedAt: now, updatedAt: now,
      }).where(and(
        eq(echoAutonomyRunsTable.ownerId, input.ownerId),
        eq(echoAutonomyRunsTable.universeId, universeId),
        eq(echoAutonomyRunsTable.id, run.id),
      ));
      return { status: "rate_limited", reasonCode: totalLimitHit ? "CHARACTER_COOLDOWN_OR_DAILY_CAP" : "ACTION_TYPE_CAP" };
    }

    let mutation: ReturnType<typeof applyAutonomyDecision>;
    try {
      if (input.decision.action === "draft" && input.decision.situation === "post" && !input.decision.galleryPhotoId &&
          !(atelier && atelierSocialEnabled())) {
        throw new SocialExecutionError("GALLERY_PHOTO_REQUIRED");
      }
      let firstId=true;
      const idFactory=bridgeReceipt?.rows[0]?.status==='bridge_payload'?()=>{if(firstId){firstId=false;return bridgeReplyId(input.characterId,input.opportunity.messageId!);}return randomUUID();}:randomUUID;
      mutation = applyAutonomyDecision(state, input.characterId, input.opportunity, input.decision, rebaseKindroidReply ? new Date() : now,idFactory);
    } catch (error) {
      const reasonCode = error instanceof SocialExecutionError ? error.reasonCode : "ACTION_REVALIDATION_FAILED";
      await tx.update(echoAutonomyRunsTable).set({
        status: "blocked", lastErrorCode: reasonCode, finishedAt: now, updatedAt: now,
      }).where(and(
        eq(echoAutonomyRunsTable.ownerId, input.ownerId),
        eq(echoAutonomyRunsTable.universeId, universeId),
        eq(echoAutonomyRunsTable.id, run.id),
      ));
      return { status: "blocked", reasonCode };
    }
    if (!mutation.changed) {
      await tx.update(echoAutonomyRunsTable).set({
        status: "no_action", action: "none", situation: input.decision.situation,
        contextHash: input.contextHash ?? null, model: input.model ?? null,
        finishedAt: now, updatedAt: now,
      }).where(and(
        eq(echoAutonomyRunsTable.ownerId, input.ownerId),
        eq(echoAutonomyRunsTable.universeId, universeId),
        eq(echoAutonomyRunsTable.id, run.id),
      ));
      return { status: "no_action", reasonCode: "MODEL_SELECTED_NONE" };
    }

    // Honor only the model's explicit photo choice. Recheck ownership, availability,
    // reservation and reuse in the same transaction as the feed post or story write.
    if (input.decision.action === "draft" && input.decision.situation === "post" &&
        input.decision.galleryPhotoId && mutation.targetId) {
      const [selected] = await tx.select().from(echoCharacterGalleryTable).where(and(
        eq(echoCharacterGalleryTable.id,input.decision.galleryPhotoId),
        eq(echoCharacterGalleryTable.ownerId,input.ownerId),
        eq(echoCharacterGalleryTable.universeId,universeId),
        eq(echoCharacterGalleryTable.characterId,input.characterId),
        eq(echoCharacterGalleryTable.reserved,false),
      )).for("update").limit(1);
      const placement = input.opportunity.publishStory ? "story" : "feed";
      if (!selected?.mediaRef?.trim() ||
          (selected.placement !== "both" && selected.placement !== placement) || selected.visionStatus !== 'complete' || !selected.visionAnalysis ||
          !(selected.reusable || selected.usedCount === 0) ||
          !(selected.usedCount === 0 || !selected.lastUsedAt || now.getTime()-selected.lastUsedAt.getTime()>=30*DAY_MS)) {
        // The Kin explicitly chose a photo. Do not silently publish the caption
        // without it if another worker reserved/used it or analysis is missing.
        throw new SocialExecutionError('GALLERY_PHOTO_UNAVAILABLE');
      }
      {
        const post = mutation.state.posts.find(item => item.id === mutation.targetId);
        const story = mutation.state.stories.find(item => item.id === mutation.targetId);
        if (post || story) {
          if (post) post.image = selected.mediaRef;
          if (story) story.image = selected.mediaRef;
          if(universeId==="94a3f816-b207-4bb6-9e08-c3db955a82e8"){
            const cast=resolveExactPublicMediaCast(state,input.characterId,selected.mediaRef);
            if(cast.castComplete){if(post)post.depictedCharacterIds=cast.depictedCharacterIds;if(story)story.depictedCharacterIds=cast.depictedCharacterIds;}
          }
          await tx.update(echoCharacterGalleryTable).set({
            usedCount: sql`${echoCharacterGalleryTable.usedCount} + 1`, lastUsedAt: now,
          }).where(eq(echoCharacterGalleryTable.id,selected.id));
        }
      }
    }

    if(isApartment4BKyruneUniverse(input.ownerId,universeId)&&input.decision.situation==='dm'&&!input.opportunity.storyId&&input.decision.action==='draft'&&input.decision.galleryPhotoId&&mutation.messageId){
      const message=mutation.state.messages.find(m=>m.id===mutation.messageId);
      if(message){
        const used=new Set(state.messages.filter(m=>m.senderId===input.characterId&&m.recipientId===message.recipientId).flatMap(m=>(m.attachments??[]).map(a=>a.url)));
        const attachment=await claimChatPhoto(tx,input.ownerId,universeId,input.characterId,state,input.decision.galleryPhotoId,[message.recipientId],used);
        if(attachment)message.attachments=[...(message.attachments??[]),attachment];
        else throw new SocialExecutionError('CHAT_PHOTO_UNAVAILABLE');
      }
    }
    const [saved] = await tx.update(echoUniversesTable).set({
      state: repairUniverseJson(mutation.state as unknown as Record<string, unknown>),
      revision: sql`${echoUniversesTable.revision} + 1`,
      updatedAt: now,
    }).where(and(
      eq(echoUniversesTable.ownerId, input.ownerId),
      eq(echoUniversesTable.universeId, universeId),
      eq(echoUniversesTable.revision, universe.revision),
    )).returning({ revision: echoUniversesTable.revision });
    if (!saved) throw new SocialExecutionError("UNIVERSE_REVISION_CHANGED");
    if(bridgeReceipt?.rows[0]?.status==="bridge_payload"){
      await tx.execute(sql`UPDATE echo_ai_autonomy_runs SET status='bridge_delivered',updated_at=now(),finished_at=now() WHERE owner_id=${input.ownerId} AND universe_id=${universeId} AND idempotency_key=${receiptKey} AND status='bridge_payload'`);
      await tx.execute(sql`DELETE FROM echo_bridge_dm_outbox WHERE owner_id=${input.ownerId} AND universe_id=${universeId} AND character_id=${input.characterId} AND message_id=${input.opportunity.messageId}`);
    }

    // The autonomy executor writes directly to the universe table, bypassing
    // writeUniverse. Archive evicted memories in this same transaction.
    if (process.env.ECHO_MEMORY_ARCHIVE_ENABLED === "true") {
      const events = displacedMemories(state, mutation.state);
      if (events.length) await tx.insert(echoMemoryArchiveTable)
        .values(events.map(event => ({ ownerId: input.ownerId, universeId, ...event })))
        .onConflictDoNothing();
    }

    await tx.update(echoAutonomyRunsTable).set({
      status: "executed",
      action: input.decision.action,
      situation: input.decision.situation,
      targetId: mutation.targetId,
      sourceRevision: input.sourceRevision,
      contextHash: input.contextHash ?? null,
      model: input.model ?? null,
      lastErrorCode: null,
      finishedAt: now,
      updatedAt: now,
    }).where(and(
      eq(echoAutonomyRunsTable.ownerId, input.ownerId),
      eq(echoAutonomyRunsTable.universeId, universeId),
      eq(echoAutonomyRunsTable.id, run.id),
      eq(echoAutonomyRunsTable.status, "running"),
    ));
    pushCommit.snapshots=[state,mutation.state];
    return {
      status: "executed",
      action: input.decision.action,
      situation: input.decision.situation,
      targetId: mutation.targetId,
      messageId: mutation.messageId,
      revision: saved.revision,
    };
  });
  if(outcome.status==="executed"&&pushCommit.snapshots)void sendNewOwnerPush(input.ownerId,...pushCommit.snapshots,universeId).catch(()=>console.warn("Autonomy push dispatch failed"));
  return outcome;
}
