import { EngineError, ProviderFailure, type TextProvider } from './contracts';
import { extractUsage } from './openrouter';

const model = 'kyrune-mini-1.0-free';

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
    const system = input.system + (isDm
      ? '\nFor this DM only, use the compact output format {"text":"your in-character reply"} or {"text":null} for silence. This replaces only the output shape above. Do not add any other fields.'
      : '\nReturn only the requested JSON object.');

    // Retry once on malformed model output, never on a rejected safety decision.
    for (let attempt = 0; attempt < 2; attempt++) {
      let response: Response;
      try {
        response = await fetch('https://kyrune.com/api/v1/chat/completions', {
          method: 'POST',
          signal: AbortSignal.timeout(55_000),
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
      } catch {
        throw new ProviderFailure('KYRUNE_CONNECTION_FAILED', 502, true);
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
