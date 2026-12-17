import type { ImageGenerationResult } from './imageGenerationProvider';
import type { ImageGenerationReference } from './imageGenerationPayload';

export const RUNPOD_IMAGE_MODEL = 'black-forest-labs/FLUX.2-klein-base-4B';
export type EchoImageMode = 'preview' | 'studio';
export type EchoImageProgress = { stage: 'queued' | 'preparing' | 'loading' | 'generating' | 'encoding' | 'saving'; step?: number; total?: number };
export const usesEchoImage = (env: NodeJS.ProcessEnv = process.env) => env.ECHO_IMAGE_PROVIDER === 'runpod';
export function echoImageConfigured(env: NodeJS.ProcessEnv = process.env) {
  return usesEchoImage(env) && /^[a-z0-9]{8,40}$/i.test(env.ECHO_IMAGE_RUNPOD_ENDPOINT ?? '') &&
    Boolean(env.ECHO_IMAGE_RUNPOD_KEY) && env.ECHO_IMAGE_RUNPOD_POLICY_VERIFIED === 'true';
}
// Only the authenticated server selects registered adapter IDs. Never accept URLs or
// file paths from a browser, model prompt, or character message.
export type EchoImageAdapters = { identity?: string; style?: string };
export function selectEchoImageAdapters(input: {ownerId:string; universeId:string; characterId:string}, env: NodeJS.ProcessEnv = process.env): EchoImageAdapters {
  const raw = env.ECHO_IMAGE_LORA_PROFILES_JSON;
  if (!raw) return {};
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.length > 500) throw Error('ECHO_IMAGE_INVALID_ADAPTER_REGISTRY');
  const valid = (v: unknown): v is string => typeof v === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(v);
  const found = rows.filter(r => r && r.ownerId === input.ownerId && r.universeId === input.universeId);
  const exact = found.filter(r => r.characterId === input.characterId);
  const defaults = found.filter(r => r.characterId === null);
  if (exact.length > 1 || defaults.length > 1) throw Error('ECHO_IMAGE_DUPLICATE_ADAPTER_PROFILE');
  const identity = exact[0]?.identity;
  const style = exact[0]?.style ?? defaults[0]?.style;
  if ((identity !== undefined && !valid(identity)) || (style !== undefined && !valid(style))) throw Error('ECHO_IMAGE_INVALID_ADAPTER_ID');
  return {identity, style};
}
export async function requestEchoImage(input: {
  prompt: string; references: ImageGenerationReference[]; mode: EchoImageMode;
  maximumUsd: number; adapters?: EchoImageAdapters; onProgress?: (progress: EchoImageProgress) => void;
}): Promise<ImageGenerationResult> {
  if (!echoImageConfigured()) throw Error('ECHO_IMAGE_NOT_CONFIGURED');
  const base = 'https://api.runpod.ai/v2/' + process.env.ECHO_IMAGE_RUNPOD_ENDPOINT;
  const headers = { Authorization: 'Bearer ' + process.env.ECHO_IMAGE_RUNPOD_KEY, 'Content-Type': 'application/json' };
  const progress = (p: EchoImageProgress) => input.onProgress?.(p);
  progress({ stage: 'queued' });
  const submitted = await fetch(base + '/run', {
    method: 'POST', headers, signal: AbortSignal.timeout(20_000),
    body: JSON.stringify({ input: { prompt: input.prompt, mode: input.mode,
      references: input.references.map(r => r.bytes.toString('base64')),
      referenceAuthorization: 'owner-authorized-v1', adapters: input.adapters ?? {} } }),
  });
  if (!submitted.ok) throw Error('ECHO_IMAGE_SUBMIT_FAILED');
  const job = await submitted.json() as { id?: string };
  if (!job.id || !/^[a-zA-Z0-9_-]{1,100}$/.test(job.id)) throw Error('ECHO_IMAGE_INVALID_JOB');
  const deadline = Date.now() + 360_000;
  // Never resubmit after an ambiguous request. Cancel the known job on timeout.
  try {
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 2500));
      const response = await fetch(base + '/status/' + job.id, { headers, signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw Error('ECHO_IMAGE_STATUS_FAILED');
      const result = await response.json() as {status?: string; output?: unknown};
      if (result.status === 'IN_QUEUE') progress({stage:'queued'});
      if (result.status === 'IN_PROGRESS') {
        let raw = result.output;
        if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { raw = null; } }
        if (raw && typeof raw === 'object') {
          const p = raw as {stage?: string; step?: number; total?: number};
          if (p.stage && ['preparing','loading','generating','encoding'].includes(p.stage)) {
            progress({stage: p.stage as EchoImageProgress['stage'], step: p.step, total: p.total});
          } else progress({stage:'generating'});
        } else progress({stage:'generating'});
      }
      if (result.status === 'COMPLETED') {
        const out = result.output as {imageBase64?: string; mimeType?: string; model?: string} | undefined;
        if (!out || typeof out.imageBase64 !== 'string' || out.imageBase64.length > 15_000_000 ||
            out.mimeType !== 'image/webp' || out.model !== RUNPOD_IMAGE_MODEL) throw Error('ECHO_IMAGE_INVALID_OUTPUT');
        const bytes = Buffer.from(out.imageBase64, 'base64');
        if (bytes.length < 12 || bytes.toString('ascii',0,4) !== 'RIFF' || bytes.toString('ascii',8,12) !== 'WEBP') throw Error('ECHO_IMAGE_INVALID_OUTPUT');
        progress({stage:'saving'});
        // Cost is a conservative reserved ceiling, not actual RunPod billing.
        return { bytes, mimeType:'image/webp', provider:'runpod', model:RUNPOD_IMAGE_MODEL, billedUsd:input.maximumUsd };
      }
      if (['FAILED','CANCELLED','TIMED_OUT'].includes(result.status ?? '')) throw Error('ECHO_IMAGE_JOB_FAILED');
    }
    throw Error('ECHO_IMAGE_JOB_TIMEOUT');
  } catch (error) {
    await fetch(base + '/cancel/' + job.id, {method:'POST',headers,signal:AbortSignal.timeout(10_000)}).catch(() => {});
    throw error;
  }
}
