/** Explicit creator-confirmed fictional canon, not a visual identity classifier.
 * Call only after the Apartment 4B owner/universe and media visibility checks.
 * Tags are credits/mentions unless the creator has established who is pictured.
 */
const confirmedCast: Readonly<Record<string, readonly string[]>> = {
  's_mx41os0r5dqy0': ['nela'],
  's_mx42crfu3ndf4': ['jules-vega', 'nela'],
  's_mx43vd891qrj2': ['jules-vega', 'tess-okafor', 'nela'],
  'p_mx3iici0b1glr': ['jules-vega'],
};
export function confirmedFictionalPhotoCast(targetId: string | undefined, speakerId: string) {
  const depictedCharacterIds = targetId && Object.hasOwn(confirmedCast, targetId) ? [...confirmedCast[targetId]] : [];
  return {
    depictedCharacterIds,
    speakerDepicted: depictedCharacterIds.length ? depictedCharacterIds.includes(speakerId) : null,
    source: depictedCharacterIds.length ? 'creator-confirmed fictional canon' : null,
  };
}
