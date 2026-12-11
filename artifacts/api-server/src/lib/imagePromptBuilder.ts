import type { ImageGenerationStyle } from './imageGenerationProvider';

export const imageStyleInstructions: Record<ImageGenerationStyle, string> = {
  natural: 'ECHO RAW: candid everyday documentary photograph, subtle authentic skin texture and fine pores, directional available light, natural tonal variation, physically plausible deep shadows and depth when the scene calls for them. Prefer scene-appropriate white balance and a lived-in environment rather than staged decor; avoid default golden warmth, magazine-perfect retouching and uniformly bright studio lighting. Follow explicit scene lighting and composition.',
  phone: 'ECHO RAW: photorealistic smartphone snapshot, spontaneous framing, ordinary lived-in backgrounds, realistic direct flash or ambient light with natural shadow falloff, subtle digital noise and occasional optical softness when plausible. Avoid automatic warm grading, studio fill light, beauty filters and excessive background blur. Follow explicit scene lighting and composition.',
  analog: 'ECHO RAW: photorealistic 35mm documentary film photography, fine organic film grain, scene-appropriate colors, authentic analog exposure, directional light and dimensional shadows. No automatic sepia or warm filter, glossy commercial retouching or artificial vintage damage. Follow explicit scene lighting and composition.',
  editorial: 'Photorealistic editorial fashion photography, professional but believable lighting, realistic skin and anatomy.',
  cinematic: 'Photorealistic cinematic still, dramatic naturalistic light, deep shadows, realistic proportions.',
};

/** Preserve real distinguishing features without hallucinating skin damage. */
export const skinFidelityInstructions = [
  'Render human skin with subtle realistic pores, soft tonal variation and natural photographic detail, without over-sharpening, excessive contrast or exaggerated texture.',
  'Preserve only freckles, moles, birthmarks, scars, acne or other skin marks actually visible in the references or explicitly specified in the character identity or scene.',
  'Do not invent or amplify dark speckles, blotches, rashes, bruises, lesions, inflamed patches, acne, dirt or mottled discoloration on the face, neck, chest or body.',
  'Do not interpret photographic realism or natural skin texture as a request for blemishes or skin damage.',
  'Keep skin tones and facial features consistent across the face, neck and body, with physically plausible lighting and shadows.',
  'Do not erase genuine identifying freckles, birthmarks, scars, skin texture or other documented traits; avoid plastic smoothing, beauty filters and airbrushing.',
].join(' ');

/** Reference photos establish anatomy and identity, never a mandatory outfit. */
export const identityVsStylingInstruction = [
  'Use reference images strictly to preserve each person’s identity: facial structure, facial features, skin tone, natural hair characteristics, body build and proportions, distinctive tattoos, scars, birthmarks and characteristic piercings.',
  'Clothes, dresses, shoes, headphones, hats, jewelry, bags, props, makeup, temporary hairstyles, poses, lighting and backgrounds in reference images are NOT fixed identity traits.',
  'Choose clothing and accessories fresh for the requested scene; do not automatically copy the reference outfit or repeat signature garments or headphones.',
  'When a scene explicitly requests a different outfit, styling or accessory, follow the scene while keeping the person recognizable.',
].join(' ');

export interface ImagePromptIdentity {
  facialDescription?: unknown;
  bodyDescription?: unknown;
  appearance?: unknown;
  styleNotes?: unknown;
}

export function buildCharacterImagePrompt(input: {
  name: string;
  scene: string;
  style: ImageGenerationStyle;
  identity: ImagePromptIdentity;
}) {
  const scene = input.scene.trim();
  if (scene.length < 3 || scene.length > 2000) throw Error('INVALID_IMAGE_SCENE');
  const descriptions = [
    input.identity.facialDescription, input.identity.bodyDescription,
    input.identity.appearance, input.identity.styleNotes,
  ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map(v => v.slice(0, 4000));
  return [
    'Create a believable real photograph, not an illustration, doll, render or beauty-filtered image.',
    imageStyleInstructions[input.style],
    identityVsStylingInstruction,
    skinFidelityInstructions,
    `Character: ${input.name.slice(0, 160)}.`,
    ...descriptions,
    `Scene: ${scene}.`,
    'Avoid waxy/plastic skin, artificial symmetry, airbrushing and uncanny facial features.',
  ].join('\n');
}

/** Build a single scene with distinct identities; never blend character features. */
export function buildMultiCharacterImagePrompt(input: {
  characters: Array<{ name: string; identity: ImagePromptIdentity }>;
  scene: string;
  style: ImageGenerationStyle;
}): string {
  if (input.characters.length < 1 || input.characters.length > 4) throw Error('INVALID_IMAGE_CHARACTER_COUNT');
  const scene = input.scene.trim();
  if (scene.length < 3 || scene.length > 2000) throw Error('INVALID_IMAGE_SCENE');
  const identities = input.characters.map((character, index) => {
    const details = [
      character.identity.facialDescription, character.identity.bodyDescription,
      character.identity.appearance, character.identity.styleNotes,
    ].filter((value): value is string => typeof value === 'string' && !!value.trim())
      .map(value => value.slice(0, 1500));
    return [
      `Person ${index + 1}: ${character.name.slice(0, 160)}.`,
      ...details,
      `Any reference images assigned to Person ${index + 1} depict ONLY ${character.name.slice(0, 160)}.`,
    ].join('\n');
  });
  return [
    'Create one believable real photograph, not an illustration or render.',
    imageStyleInstructions[input.style],
    `The photograph must contain ${input.characters.length} distinct named people. Preserve each individual identity.`,
    'Do not merge, swap, average, or transfer faces, natural hair characteristics, tattoos, body features or other traits between people.',
    identityVsStylingInstruction,
    skinFidelityInstructions,
    ...identities,
    `Scene: ${scene}.`,
    'Natural anatomy, authentic skin texture and lighting; no beauty-filtered or plastic faces.',
  ].join('\n');
}

/** Resolve whole-name mentions in a scene against characters in this owner universe only. */
export function resolveSceneCharacters<T extends { id: string; name: string; archived?: boolean }>(
  scene: string, active: T, available: T[], maxCharacters = 4,
): T[] {
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
  const text = normalize(scene);
  const matches = available.filter(character => !character.archived && character.id !== active.id
    && typeof character.name === 'string' && character.name.trim().length >= 2
    && new RegExp(`(^|[^\\p{L}\\p{N}])${normalize(character.name.trim()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^\\p{L}\\p{N}])`, 'u').test(text));
  return [active, ...matches.slice(0, Math.max(0, maxCharacters - 1))];
}
