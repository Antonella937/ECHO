import { IMAGE_GENERATION_MODEL, MAX_IMAGE_COST_USD, type ImageGenerationStyle } from './imageGenerationProvider';
import { canGenerateImages } from './imageGenerationAccess';
import { paidImageGenerationActivated } from './imageGenerationActivation';
import { loadImageReferences } from './imageReferences';
import { reserveImageBudget, settleImageBudget } from './imageBudget';
import { requestFalImage } from './falImageTransport';
import { requestFalTextImage, FAL_TEXT_IMAGE_MODEL, FAL_TEXT_IMAGE_ESTIMATED_USD } from './falTextImageTransport';
import { falProEditEstimatedCostUsd } from './falImagePricing';
import { saveGeneratedImage } from './generatedImageStorage';
import { orchestrateImageGeneration } from './imageGenerationOrchestrator';
import { prepareImageEdit, validateImageEditReferences } from './imageEditPreparation';
import { usesEchoImage, echoImageConfigured, requestEchoImage, selectEchoImageAdapters, RUNPOD_IMAGE_MODEL, type EchoImageMode, type EchoImageProgress } from './echoImageTransport';

/**
 * Live service composition. Not reachable from any HTTP route until explicit
 * owner consent, provider verification, migration and budget activation.
 * All checks before the first provider call are fail-closed.
 */
export async function generateCharacterImage(input: {
  ownerId: string;
  universeId: string;
  characterId: string;
  preparedPrompt: string;
  style: ImageGenerationStyle;
  referencePaths: string[];
  edit?: { sourcePath: string; instruction: string };
  purpose?: 'hyun_private_sketch';
  echoImageMode?: EchoImageMode;
  onProgress?: (progress: EchoImageProgress) => void;
}) {
  // Autonomous spending requires a separate explicit operator switch.
  if (input.purpose === 'hyun_private_sketch' && process.env.ECHO_HYUN_AUTONOMOUS_SKETCH_ENABLED !== 'true') {
    throw Error('HYUN_PRIVATE_SKETCH_NOT_OPTED_IN');
  }
  if (!paidImageGenerationActivated()) throw Error('PAID_IMAGE_GENERATION_DISABLED');
  if (!canGenerateImages(input.ownerId)) throw Error('IMAGE_GENERATION_ACCOUNT_NOT_ALLOWED');
  const runpod = usesEchoImage();
  if (runpod && (input.purpose || !echoImageConfigured() || !process.env.ECHO_IMAGE_GENERATION_ALLOWED_USER_IDS?.split(',').map(v => v.trim()).includes(input.ownerId))) throw Error('ECHO_IMAGE_PRIVATE_PILOT_NOT_ALLOWED');
  const adapters = runpod ? selectEchoImageAdapters(input) : {};
  const apiKey = process.env.FAL_KEY;
  if (!runpod && !apiKey) throw Error('IMAGE_PROVIDER_KEY_MISSING');
  // Verify all private references and download them before any budget reservation.
  const editPlan = input.edit ? prepareImageEdit({ instruction: input.edit.instruction, sourcePath: input.edit.sourcePath, identityPaths: input.referencePaths }) : null;
  const references = await loadImageReferences(input.ownerId, editPlan?.referencePaths ?? input.referencePaths);
  if (editPlan) validateImageEditReferences(input.edit!.sourcePath, references);
  // Validate actual image dimensions and model rate card before reserving funds.
  const estimatedCostUsd = runpod ? MAX_IMAGE_COST_USD : references.length ? falProEditEstimatedCostUsd(references) : FAL_TEXT_IMAGE_ESTIMATED_USD;
  if (estimatedCostUsd > MAX_IMAGE_COST_USD) throw Error('FAL_IMAGE_ESTIMATE_EXCEEDS_PER_IMAGE_LIMIT');
  return orchestrateImageGeneration({
    reserve: reserveImageBudget,
    settle: settleImageBudget,
    store: (ownerId, result) => saveGeneratedImage(ownerId, result.bytes, result.mimeType),
    generate: ({ prompt, references: verified }) => runpod
      ? requestEchoImage({ prompt, references: verified, mode: input.echoImageMode ?? 'preview', maximumUsd: MAX_IMAGE_COST_USD, adapters, onProgress: input.onProgress })
      : verified.length ? requestFalImage({ apiKey: apiKey!, prompt, references: verified })
      : requestFalTextImage({ apiKey: apiKey!, prompt }),
  }, {
    ownerId: input.ownerId,
    universeId: input.universeId,
    characterId: input.characterId,
    prompt: editPlan ? input.preparedPrompt + '\n' + editPlan.prompt : input.preparedPrompt,
    style: input.style,
    references,
    provider: runpod ? 'runpod' : 'fal.ai',
    model: runpod ? RUNPOD_IMAGE_MODEL : references.length ? IMAGE_GENERATION_MODEL : FAL_TEXT_IMAGE_MODEL,
    maximumUsd: MAX_IMAGE_COST_USD,
    purpose: input.purpose,
  });
}
