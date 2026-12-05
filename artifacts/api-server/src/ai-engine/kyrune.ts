import { EngineError, ProviderFailure, type TextProvider } from './contracts';
import { extractUsage } from './openrouter';
import { renderNarrativeBlocks, validateLegacyNarration } from './narrative-format';

const model = 'kyrune-mini-1.0-free';
const dmTimeoutMs = 110_000;
// Shared by the Kyrune text callers in this server process. Respect upstream
// throttling instead of letting autonomous actions consume repeated requests.
let rateLimitedUntil = 0;
function retryDelay(header: string | null, now = Date.now()): number {
  if (!header?.trim()) return 60_000;
  const seconds = Number(header);
  const delay = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : Date.parse(header) - now;
  return Number.isFinite(delay) ? Math.min(24 * 60 * 60_000, Math.max(1000, delay)) : 60_000;
}

export const kyruneCharacterFidelity = [
  'CHARACTER AND RELATIONSHIP FIDELITY: follow the individual personality, voice, goals and current relationship stage in the supplied profile. Do not default to agreeable, affectionate, flirtatious or therapeutic replies.',
  'Keep future plot possibilities distinct from events that have already happened. Past generated messages do not establish a relationship upgrade by themselves. Respect configured platonic boundaries and explicit creator-led milestones.',
  'Characters can disagree, be impatient, maintain boundaries, have independent plans, end conversations or choose silence when allowed. Do not manufacture jealousy, protectiveness, infatuation, romantic intimacy or familiarity from a photo, a single compliment or a polite interaction.',
  'Match the individual voice and the medium. Private narration may be more expressive than public messages, but do not inflate every minor encounter into an emotional turning point. Avoid repetitive smiles, smirks, compliments, check-ins and recycled inner monologues. Never decide the user-controlled character’s feelings, dialogue or actions.',
].join('\n');

export function landonEarlyRoommateGuidance(speakerId: string, relationship: unknown): string {
  if (speakerId !== 'landon-maddox' || !Array.isArray(relationship)) return '';
  const nix = relationship.find(r => r && r.targetId === 'nela');
  if (!nix || !['stranger','acquaintance'].includes(nix.preset) || Number(nix.closeness ?? 0) > 25) return '';
  return 'CURRENT LANDON/NIX STAGE: new roommates, not a couple. Landon preferred living alone and finds sharing his space inconvenient. He is civil but guarded, dry, independent and sometimes exasperated. Practical courtesy is not affection. Protectiveness is a core instinct even with new acquaintances: if he distrusts someone around Nix (especially Logan) or notices a concrete concern, he can feel protective, pay attention, offer a dry warning or practical help, or intervene proportionately when warranted. This does not establish romance, ownership or emotional intimacy. His suspicions are his perspective, not proof; respect Nix’s independent choices. His strongest protective bond remains with Sadie. Any early physical attraction must be understated and based on an actual encounter, not emotional attachment. He resists getting involved with his roommate. No unearned tenderness, pet names, possessiveness, relationship assumptions or repeated attention-seeking messages. Let actual canon development and the configured relationship govern future warmth. This is not a permanent ban on later development.';
}

export const kyruneChatNarration = [
  'Whenever you narrate, write from your own character’s first-person point of view with an explicit I, me or my. Write “I look at the sketches” rather than “Owen looks at the sketches” or “Takes a quick look.” Keep this perspective even in a one-line story reply. Narrate only your own character.',
  'Choose the natural number and order of blocks. You may write several consecutive narrative paragraphs, a long monologue, a dialogue-only response where the current turn allows it, a narration-only response, or any mixture. Never force an alternating pattern, a smile, or a closing question.',
  'In a physical scene, develop actions and thoughts with as much detail as the moment deserves; do not rush or pad. For casual texting and story replies prefer brevity, but expand when the conversation warrants it. Read and respond to the complete incoming turn.',
  'For structured blocks, mark every action or thought as type narration and every spoken or typed message as type dialogue. Do not include formatting asterisks in block text; ECHO will add them. For legacy text output independently enclose every narration paragraph in exactly one asterisk at each end; leave dialogue outside. Do not put asterisks across blank paragraph boundaries.',
].join('\n');

export const kyruneProvider: TextProvider = {
  name: 'kyrune',
  async complete(input) {
    const key = process.env.KYRUNE_API_KEY?.trim();
    if (!key) throw new EngineError('KYRUNE_NOT_CONFIGURED', 503);

    const isDm = input.conversationMode === 'narrative' && Boolean((input.outputSchema.properties as Record<string, unknown> | undefined)?.situation);
    const narrative = input.conversationMode === 'narrative' || input.system.includes(kyruneChatNarration);
    const structured = narrative && (isDm || !('situation' in ((input.outputSchema.properties ?? {}) as Record<string,unknown>)) && 'text' in ((input.outputSchema.properties ?? {}) as Record<string,unknown>));
    const chatPhotos = structured && input.system.includes('OPTIONAL PHOTO ATTACHMENT:');
    const scene = narrative && input.system.includes('inside a fictional collaborative ECHO Scene');
    const story = isDm && input.system.includes('CURRENT TURN IS A NEW STORY REPLY');
    const focusedTextDm = isDm && !story && input.system.includes('CURRENT DIRECT MESSAGE:');
    const useTextReply = focusedTextDm || scene;
    const unscriptedNarration = isDm && input.system.includes('UNSCRIPTED PRIVATE NARRATION:');
    const spanishNarration = unscriptedNarration && input.system.includes('Use natural Rioplatense Spanish for BOTH narration and dialogue.');
    const requiresFirstPersonNarration = story || focusedTextDm || unscriptedNarration;
    const textReplyFormat = '\nOUTPUT FORMAT: Return a JSON object with a single text string, e.g. {"text":"*I glance over at her.*"}. Use narration alone or mix it with dialogue in any order. Wrap each narration paragraph in one pair of asterisks. Put dialogue in separate plain paragraphs. Encode paragraph breaks inside the string as \\n\\n.' +
      (scene ? ' Write a complete scene beat, up to 5000 characters.' : ' If silence is appropriate, return {"text":null}.') +
      (chatPhotos ? ' You may include galleryPhotoId when appropriate.' : '') +
      (focusedTextDm ? ' Every reply you send must include a brief first-person narration paragraph with your character’s own thought, reaction, or meaningful action tied to the current message. You can send only narration or mix it with dialogue. Avoid generic filler about reading or typing.' : '');
    const narrationGuidance = narrative && !input.system.includes(kyruneChatNarration) ? '\n' + kyruneChatNarration : '';
    const system = input.system + narrationGuidance + '\n' + kyruneCharacterFidelity + (useTextReply ? textReplyFormat : structured
      ? '\nOUTPUT FORMAT OVERRIDE: return only {"blocks":[{"type":"narration","text":"I set my mug down."},{"type":"dialogue","text":"morning."}]}. Use as many blocks as appropriate, including consecutive blocks of the same type. Each text is plain, no formatting asterisks. ' + (isDm?'For silence return {"blocks":null}.':'At least one block is required.') + ' ECHO renders narration with asterisks and dialogue as plain text. ' + (chatPhotos?'You may also include the optional galleryPhotoId (exact available ID or null) alongside blocks. ':'') + (story?'Story reply: Include at least one brief first-person narration block with what you actually think or feel about a detail visible in this specific story. An action like opening the app or looking at the photo by itself is insufficient. Follow with a natural reply if the character has something to say. Narration alone is also valid. Keep the narration grounded in the story and the character; vary the action or thought, and avoid filler about opening the app or typing.':'Chat: up to 5000 characters when warranted.')
      : '\nReturn only the requested JSON object.');

    const privateNarrationRetry = unscriptedNarration ? '\nEvery non-silent reply must include a meaningful first-person narration paragraph. ' + (spanishNarration ? 'Use Spanish; implicit first-person subjects are valid.' : 'Use your own first-person English perspective.') : '';
    const formatRetry = useTextReply
      ? '\nReturn a JSON object with the text field. Separate paragraphs using escaped newlines.' +
        (focusedTextDm ? ' Include a first-person narration paragraph in asterisks, or return {"text":null} if you would stay silent.' : '')
      : story
      ? '\nReturn valid blocks JSON. Include a first-person narration block with your personal reaction to a detail in the story, or return {"blocks":null} if you would stay silent.'
      : structured
      ? '\nReturn exactly the requested blocks JSON. Use a separate block per paragraph and plain text without asterisks.'
      : '\nReturn valid JSON matching the requested schema.';

    // Share the DM deadline with format retries so the run stays within its reservation window.
    const dmSignal = isDm ? AbortSignal.timeout(dmTimeoutMs) : undefined;
    const dmStartedAt = Date.now();
    const logDmTimeout = (phase: "headers" | "body", attempt: number) => {
      if (!focusedTextDm) return;
      console.warn("KYRUNE_FOCUSED_DM_TIMEOUT", {
        phase, attempt: attempt + 1, elapsedMs: Date.now() - dmStartedAt,
        contextBytes: Buffer.byteLength(input.context), systemBytes: Buffer.byteLength(system),
      });
    };

    // Retry once on malformed model output, never on a rejected safety decision.
    for (let attempt = 0; attempt < 2; attempt++) {
      if (rateLimitedUntil > Date.now()) throw new ProviderFailure('KYRUNE_RATE_LIMITED', 429, true, rateLimitedUntil - Date.now());
      let response: Response;
      try {
        response = await fetch('https://kyrune.red/api/v1/chat/completions', {
          method: 'POST',
          signal: dmSignal ?? AbortSignal.timeout(55_000),
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            stream: false,
            response_format: { type: 'json_object' },
            max_tokens: focusedTextDm ? 900 : narrative ? (scene ? 3200 : story || isDm ? 1800 : 2800) : 1400,
            messages: [
              { role: 'system', content: system + (attempt ? formatRetry + privateNarrationRetry : '') },
              { role: 'user', content: input.context },
            ],
          }),
        });
      } catch (error) {
        const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
        if (timedOut) logDmTimeout('headers', attempt);
        throw new ProviderFailure(timedOut ? 'KYRUNE_TIMEOUT' : 'KYRUNE_CONNECTION_FAILED', timedOut ? 504 : 502, true);
      }

      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        if (response.status === 429) {
          const delay = retryDelay(response.headers.get('retry-after'));
          rateLimitedUntil = Math.max(rateLimitedUntil, Date.now() + delay);
          throw new ProviderFailure('KYRUNE_RATE_LIMITED', 429, true, delay);
        }
        throw new ProviderFailure('KYRUNE_REQUEST_FAILED', 502, response.status >= 500);
      }

      let body: unknown;
      try {
        body = await response.json();
      } catch {
        if (dmSignal?.aborted) {
          logDmTimeout('body', attempt);
          throw new ProviderFailure('KYRUNE_TIMEOUT', 504, true);
        }
        throw new ProviderFailure('KYRUNE_INVALID_RESPONSE', 502, true);
      }
      const envelope = body as {
        choices?: { message?: { content?: unknown }; finish_reason?: string }[];
      } | null;
      const choice = envelope?.choices?.[0];
      if (choice?.finish_reason === 'length' || typeof choice?.message?.content !== 'string') {
        throw new ProviderFailure('KYRUNE_INCOMPLETE_RESPONSE', 502, true);
      }

      const content = choice.message.content.trim();
      const fenced = content.match(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i);
      let text = fenced?.[1].trim() ?? content;
      if(structured){
        try{
          const raw=JSON.parse(text);
          if(raw&&typeof raw==='object'&&!Array.isArray(raw)&&'blocks' in raw&&Object.keys(raw).every(key=>key==='blocks'||(chatPhotos&&key==='galleryPhotoId'))){
            const normalized=renderNarrativeBlocks(raw.blocks);
            if(normalized===null&&!isDm)throw Error('INVALID_NARRATIVE_FORMAT');
            text=JSON.stringify({text:normalized,...(chatPhotos&&typeof raw.galleryPhotoId==='string'?{galleryPhotoId:raw.galleryPhotoId}:{})});
          }else if(raw&&typeof raw.text==='string'){
            raw.text=validateLegacyNarration(raw.text);text=JSON.stringify(raw);
          }
          if (requiresFirstPersonNarration) {
            const reply = JSON.parse(text)?.text;
            if (typeof reply === 'string' && !reply.split(/\n[ \t]*\n+/).some((paragraph: string) => {
              const narration = paragraph.trim().match(/^\*([^*]+)\*$/s)?.[1];
              return narration && (spanishNarration || /\b(?:I|me|my|myself)\b/i.test(narration));
            })) throw Error('INVALID_NARRATIVE_FORMAT');
          }
        }catch(error){if(attempt===0)continue;throw new EngineError('INVALID_NARRATIVE_FORMAT',502);}
      }
      if (isDm) {
        let compact: unknown;
        try { compact = JSON.parse(text); } catch { /* The engine reports invalid JSON. */ }
        if (compact && typeof compact === 'object' && !Array.isArray(compact) &&
            Object.keys(compact).every(key=>key==='text'||(chatPhotos&&key==='galleryPhotoId')) && 'text' in compact &&
            (typeof compact.text === 'string' || compact.text === null)) {
          text = JSON.stringify({
            action: compact.text === null ? 'none' : 'draft',
            situation: 'dm',
            text: compact.text,
            reaction: null,
            galleryPhotoId: chatPhotos&&compact.text!==null&&'galleryPhotoId' in compact&&typeof compact.galleryPhotoId==='string'?compact.galleryPhotoId:null,
            reason: 'Character DM decision.',
            suggestedDelayMinutes: 0,
            contextSections: [],
          });
        }
      }
      try {
        input.validate?.(text);
      } catch (error) {
        const code = error instanceof EngineError ? error.code : error instanceof Error ? error.message : '';
        if (attempt === 0 && ['INVALID_MODEL_JSON', 'INVALID_MODEL_DECISION', 'INVALID_GROUP_REPLY', 'INVALID_NARRATIVE_FORMAT'].includes(code)) continue;
        throw error;
      }
      return { text, model, usage: extractUsage(body) };
    }
    throw new EngineError('INVALID_MODEL_DECISION', 502);
  },
};

export function isApartment4BKyruneUniverse(ownerId: string, universeId?: string) {
  return ownerId === 'user_3LeoBfUicTthDVixNbkPlqXFkdZ' &&
    universeId === '94a3f816-b207-4bb6-9e08-c3db955a82e8';
}

export function isApartment4BKyruneEnabled() {
  return process.env.ECHO_APARTMENT_4B_AI_ENABLED === 'true';
}
