import { EngineError, ProviderFailure, type TextProvider } from './contracts';
import { extractUsage } from './openrouter';

const model = 'kyrune-mini-1.0-free';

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
  'Begin in-character chat replies with a first-person narrative paragraph in single asterisks. Narrative paragraphs may be detailed when the moment calls for it.',
  'Show what your character thinks, feels, or does in response to this turn. Narrate only your own character.',
  'Alternate narration and plain-text dialogue naturally, separated by blank lines. You may use multiple pairs of narration and dialogue in one reply: narration, dialogue, narration, dialogue, and so on. Read and respond to all of the incoming narrative and dialogue, including the final question.',
  'Put every paragraph in ONE JSON text field, with escaped newline characters and no separate action or dialogue fields. Example: "*I pause before typing.*\\n\\nhey, yeah :)\\n\\n*I grin.*\\n\\nwhat do you think?"',
  'Follow this format even on short or casual turns. Use fresh wording and preserve established boundaries.',
].join('\n');

export const kyruneProvider: TextProvider = {
  name: 'kyrune',
  async complete(input) {
    const key = process.env.KYRUNE_API_KEY?.trim();
    if (!key) throw new EngineError('KYRUNE_NOT_CONFIGURED', 503);

    const isDm = input.conversationMode === 'narrative' && Boolean((input.outputSchema.properties as Record<string, unknown> | undefined)?.situation);
    const narrative = input.conversationMode === 'narrative' || input.system.includes(kyruneChatNarration);
    const system = input.system + '\n' + kyruneCharacterFidelity + (isDm
      ? '\nFor this DM only, use the compact output format {"text":"your in-character reply"} or {"text":null} for silence. This replaces only the output shape above. Do not add any other fields.'
      : '\nReturn only the requested JSON object.');

    // Retry once on malformed model output, never on a rejected safety decision.
    for (let attempt = 0; attempt < 2; attempt++) {
      let response: Response;
      try {
        response = await fetch('https://kyrune.red/api/v1/chat/completions', {
          method: 'POST',
          signal: AbortSignal.timeout(isDm ? 75_000 : 55_000),
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            stream: false,
            response_format: { type: 'json_object' },
            max_tokens: narrative ? 2400 : 1200,
            messages: [
              { role: 'system', content: system + (attempt ? '\nYour previous response did not match the output format. Return valid JSON only. Follow the requested schema and escape any line breaks inside JSON strings as \\n.' : '') },
              { role: 'user', content: input.context },
            ],
          }),
        });
      } catch (error) {
        const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
        throw new ProviderFailure(timedOut ? 'KYRUNE_TIMEOUT' : 'KYRUNE_CONNECTION_FAILED', timedOut ? 504 : 502, true);
      }

      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        if (response.status === 429) {
          throw new ProviderFailure('KYRUNE_RATE_LIMITED', 429, true, 60_000);
        }
        throw new ProviderFailure('KYRUNE_REQUEST_FAILED', 502, response.status >= 500);
      }

      let body: unknown;
      try {
        body = await response.json();
      } catch {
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
      if (isDm) {
        let compact: unknown;
        try { compact = JSON.parse(text); } catch { /* The engine reports invalid JSON. */ }
        if (compact && typeof compact === 'object' && !Array.isArray(compact) &&
            Object.keys(compact).length === 1 && 'text' in compact &&
            (typeof compact.text === 'string' || compact.text === null)) {
          text = JSON.stringify({
            action: compact.text === null ? 'none' : 'draft',
            situation: 'dm',
            text: compact.text,
            reaction: null,
            galleryPhotoId: null,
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
        if (attempt === 0 && ['INVALID_MODEL_JSON', 'INVALID_MODEL_DECISION', 'INVALID_GROUP_REPLY'].includes(code)) continue;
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
