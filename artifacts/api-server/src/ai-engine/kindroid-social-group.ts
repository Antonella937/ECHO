import { kindroidPeerGroupProvider } from './kindroid';
import { EngineError, unknownUsage, type TextProvider } from './contracts';

/**
 * Context injection for a dedicated, manually provisioned Kindroid social
 * group. This helper never targets a private ai_id conversation and must not
 * be wired until the group's memory settings are verified separately.
 */
export async function sendKindroidSocialGroupContext(
  groupId: string,
  context: string,
  request: typeof fetch = fetch,
): Promise<void> {
  const key = process.env.ECHO_KINDROID_API_KEY;
  if (!key) throw new EngineError('KINDROID_KEY_MISSING', 503);
  if (!/^[A-Za-z0-9_-]{8,160}$/.test(groupId)) throw new EngineError('KINDROID_GROUP_ID_INVALID', 400);
  if (!context.trim() || context.length > 1500) throw new EngineError('KINDROID_SOCIAL_CONTEXT_INVALID', 400);
  let response: Response;
  try {
    response = await request('https://api.kindroid.ai/v1/groupchats-user-message', {
      method: 'POST',
      signal: AbortSignal.timeout(90000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ group_id: groupId, message: context }),
    });
  } catch (error) {
    throw new EngineError(
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
        ? 'KINDROID_SOCIAL_GROUP_CONTEXT_TIMEOUT'
        : 'KINDROID_SOCIAL_GROUP_CONTEXT_CONNECTION_FAILED',
      502,
    );
  }
  if (!response.ok) {
    throw new EngineError(response.status === 429 ? 'KINDROID_RATE_LIMITED' : 'KINDROID_SOCIAL_GROUP_CONTEXT_FAILED', response.status === 429 ? 429 : 502);
  }
}

/**
 * Prepared social-only group adapter. Must be used only after a dedicated
 * group mapping and memory settings have been verified. Caller is responsible
 * for serializing requests per group; concurrent social events must not
 * interleave their prompts and responses.
 */
const groupQueues = new Map<string, Promise<void>>();

export async function withGroupLock<T>(groupId: string, run: () => Promise<T>): Promise<T> {
  const previous = groupQueues.get(groupId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>(resolve => { release = resolve; });
  const tail = previous.then(() => current);
  groupQueues.set(groupId, tail);
  await previous;
  try { return await run(); }
  finally { release(); if (groupQueues.get(groupId) === tail) groupQueues.delete(groupId); }
}

export function kindroidSocialGroupProvider(
  groupId: string,
  kinId: string,
  situation: 'post' | 'comment' | 'like_post' | 'like_comment' | 'story_reaction',
  context: string,
  echoCharacterId?: string,
  request: typeof fetch = fetch,
  allowedGalleryPhotoIds: readonly string[] = [],
  publishStory = false,
  ask?: (instruction:string, reference:string)=>Promise<string>,
): TextProvider {
  return {
    name: 'kindroid',
    async complete(input) {
      // The in-process queue is NOT a distributed lock. Until a cross-instance
      // group lease is implemented and tested, refuse live social generation
      // unless the deployment explicitly confirms a single API instance.
      // This protects Kindroid group turn attribution across Render replicas.
      if (!ask && process.env.ECHO_KINDROID_SOCIAL_SINGLE_INSTANCE_VERIFIED !== 'true') {
        throw new EngineError('KINDROID_SOCIAL_DISTRIBUTED_LOCK_REQUIRED', 503);
      }
      // Validate both identities before writing anything into the shared group.
      // Previously an invalid Kin ID could leave an orphaned technical prompt
      // in Kindroid before the group provider rejected the ID.
      if ((!ask && !/^[A-Za-z0-9_-]{8,160}$/.test(groupId)) ||
          !/^[A-Za-z0-9_-]{8,160}$/.test(kinId)) {
        throw new EngineError('KINDROID_GROUP_ID_INVALID', 400);
      }
      return withGroupLock(ask ? 'ask:'+kinId : groupId, async () => {
      const choices = situation === 'story_reaction'
        ? 'VIEW, LIKE, LAUGH, SURPRISE, FIRE'
        : situation.startsWith('like_') ? 'LIKE, SKIP' : '';
      const captionLimit = publishStory ? 80 : 150;
      const publicationType = publishStory ? 'Instagram Story' : 'Instagram feed post';
      const postInstruction = allowedGalleryPhotoIds.length
        ? `Write a casual English caption for an ${publicationType} in your voice. Use ${publishStory ? 'a brief phrase' : 'at most one short sentence'} (max ${captionLimit} characters). Pick one verified photo, ground the caption in it, and put PHOTO_ID: followed by its ID on the last line: ${allowedGalleryPhotoIds.join(', ')}. Avoid narration and visual directions. If no photo fits, reply SKIP.`
        : 'No eligible photo is available. Reply SKIP.';
      const instruction = choices
        ? `ECHO social event for ${situation}. Respond with exactly one of: ${choices}. No narration.`
        : situation === 'post' ? postInstruction
        : 'ECHO social event for comment. Write only a natural English public comment in your voice, or SKIP if you would not engage. No narration.';
      // Kindroid determines the next Kin after receiving the group user message.
      // Do not preflight get-turn here: an idle group may legitimately have
      // the user turn, which would reject every first social event.
      // The group provider verifies the Kin before requesting AI generation.
      let generated: Awaited<ReturnType<TextProvider['complete']>>;
      if (ask) {
        const reply = await ask(instruction, context.slice(0, 3000));
        generated = {text:JSON.stringify({text:reply}),model:'kindroid',usage:unknownUsage(),attempts:[]};
      } else {
        await sendKindroidSocialGroupContext(groupId, `${instruction}\n${context.slice(0, 1050)}`, request);
        generated = await kindroidPeerGroupProvider(groupId, kinId, echoCharacterId, request, true).complete({
          ...input, validate: undefined,
        });
      }
      let envelope: unknown;
      try { envelope = JSON.parse(generated.text); }
      catch { throw new EngineError('KINDROID_SOCIAL_RESPONSE_INVALID', 502); }
      if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) ||
          typeof (envelope as { text?: unknown }).text !== 'string') {
        throw new EngineError('KINDROID_SOCIAL_RESPONSE_INVALID', 502);
      }
      const reply = (envelope as { text: string }).text.trim();
      const cleaned = reply
        .replace(/^\s*(?:<<\s*)?START MESSAGE(?:\s*>>)?\s*\n/i, '')
        .replace(/\n\s*(?:<<\s*)?END MESSAGE(?:\s*>>)?\s*$/i, '')
        .trim();
      let galleryPhotoId: string | null = null;
      let publishText = cleaned;
      if (situation === 'post') {
        const photoMatch = cleaned.match(/(?:^|\n)PHOTO_ID:\s*([A-Za-z0-9_-]{8,120})\s*$/i);
        if (photoMatch) {
          if (!allowedGalleryPhotoIds.includes(photoMatch[1])) throw new EngineError('KINDROID_SOCIAL_GALLERY_ID_NOT_ALLOWED', 422);
          galleryPhotoId = photoMatch[1];
          publishText = cleaned.slice(0, photoMatch.index).trim();
        }
        if (!galleryPhotoId && /(?:^|\n)PHOTO_ID:/i.test(cleaned)) throw new EngineError('KINDROID_SOCIAL_GALLERY_ID_INVALID', 422);
      }
      let action: string = 'draft';
      let text: string | null = null;
      let reaction: string | null = null;
      if (choices) {
        const token = cleaned.toUpperCase();
        if (!choices.split(', ').includes(token)) throw new EngineError('KINDROID_SOCIAL_DECISION_INVALID', 502);
        if (situation === 'story_reaction') {
          reaction = ({ LIKE: '❤', LAUGH: '😂', SURPRISE: '😮', FIRE: '🔥' } as Record<string, string>)[token] ?? null;
          action = reaction ? 'react' : 'none';
        } else {
          action = token === 'LIKE' ? 'like' : 'none';
        }
      } else if (publishText.toUpperCase() === 'SKIP') {
        action = 'none';
      } else {
        const maxLength = situation === 'post' ? captionLimit : 1000;
        if (situation === 'post' && !galleryPhotoId) throw new EngineError('GALLERY_PHOTO_REQUIRED', 422);
        // Never silently publish a chopped-off sentence as the Kin's words.
        // Reject and leave the social action unexecuted instead.
        if (!publishText || publishText.length > maxLength) {
          throw new EngineError('KINDROID_SOCIAL_DECISION_INVALID', 502);
        }
        text = publishText;
      }
      const decision = JSON.stringify({
        action, situation, text, reaction, reason: ask ? 'Kindroid Ask social decision' : 'Isolated Kindroid social group',
        suggestedDelayMinutes: 0, galleryPhotoId, contextSections: [],
      });
      input.validate?.(decision);
      return { ...generated, text: decision };
      });
    },
  };
}
