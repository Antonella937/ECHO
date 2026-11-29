import { EngineError, ProviderFailure, type TextProvider } from './contracts';
import { extractUsage } from './openrouter';

const model = 'kyrune-mini-1.0-free';

export const kyruneChatNarration = [
  'Every in-character chat reply must begin with a brief first-person narrative paragraph in single asterisks.',
  'Show what your character thinks, feels, or does in response to this turn. Narrate only your own character.',
  'Leave a blank line, then write what your character actually says or texts in plain text.',
  'Put both paragraphs in the same JSON text field. Example: "*I pause before typing.*\\n\\nhey, yeah :)"',
  'Follow this format even on short or casual turns. Use fresh wording and preserve established boundaries.',
].join('\n');

export const kyruneProvider: TextProvider = {
  name: 'kyrune',
  async complete(input) {
    const key = process.env.KYRUNE_API_KEY?.trim();
    if (!key) throw new EngineError('KYRUNE_NOT_CONFIGURED', 503);

    const isDm = input.conversationMode !== undefined;
    const system = input.system + (isDm
      ? '\nFor this DM only, use the compact output format {"text":"your in-character reply"} or {"text":null} for silence. This replaces only the output shape above. Do not add any other fields.'
      : '\nReturn only the requested JSON object.');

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
          max_tokens: 1200,
          messages: [
            { role: 'system', content: system },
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
    return { text, model, usage: extractUsage(body) };
  },
};

export function isApartment4BKyruneUniverse(ownerId: string, universeId?: string) {
  return ownerId === 'user_3LeoBfUicTthDVixNbkPlqXFkdZ' &&
    universeId === '94a3f816-b207-4bb6-9e08-c3db955a82e8';
}

export function isApartment4BKyruneEnabled() {
  return process.env.ECHO_APARTMENT_4B_AI_ENABLED === 'true';
}
