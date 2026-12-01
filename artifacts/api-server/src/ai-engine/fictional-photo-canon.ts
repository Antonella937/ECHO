/** Creator-declared fictional cast, never a face-identification system.
 * Tags are mentions/credits; only explicit cast metadata or creator-confirmed
 * narrative attribution establishes who appears. */
const confirmedCast: Readonly<Record<string, readonly string[]>> = {
  's_mx41os0r5dqy0': ['nela'],
  's_mx42crfu3ndf4': ['jules-vega', 'nela'],
  's_mx43vd891qrj2': ['jules-vega', 'tess-okafor', 'nela'],
  's_mx4bbss5574k1': ['nela', 'jules-vega', 'tess-okafor'],
  'p_mx3iici0b1glr': ['jules-vega'],
};
// The creator confirms Jules is in the second afterparty photo too.
// Other participants are not conclusively specified for that exact story.
const partialCast: Readonly<Record<string, readonly string[]>> = {
  's_mx4b9wymeiz2d': ['jules-vega'],
};
export function confirmedFictionalPhotoCast(targetId: string | undefined, speakerId: string, declared?: readonly string[], allowedIds?: ReadonlySet<string>) {
  const explicit = declared !== undefined;
  const complete = explicit || (!!targetId && Object.hasOwn(confirmedCast,targetId));
  const raw = explicit ? declared : targetId ? confirmedCast[targetId] ?? partialCast[targetId] ?? [] : [];
  const depictedCharacterIds = [...new Set(raw)].filter(id => !allowedIds || allowedIds.has(id)).slice(0,50);
  return {
    depictedCharacterIds,
    speakerDepicted: depictedCharacterIds.includes(speakerId) ? true : complete ? false : null,
    source: explicit ? 'creator-declared fictional cast' : depictedCharacterIds.length ? 'creator-confirmed fictional canon' : null,
    castComplete: complete,
  };
}
export function fictionalSelfPerspective(cast: ReturnType<typeof confirmedFictionalPhotoCast>, speakerName: string, depictedNames: string[]): string {
  if (cast.speakerDepicted !== true) return '';
  return "CURRENT PHOTO — CONFIRMED FICTIONAL SELF: YOU (" + speakerName + ") are in this picture. Confirmed participants: " + depictedNames.join(", ") + ". Your reaction must reflect your own participation, using I/me/my or we/us/our as natural. Do not describe the whole group as 'you guys' or 'the three of you' or compliment your own outfit as if the recipient wore it. Do not infer positions, garments or additional identities unless explicitly attributed. Remember this event only from your own perspective.";
}
