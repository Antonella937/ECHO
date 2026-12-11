/** Detect an actual newly captured/sent photograph, not a promise, quote,
 * forwarded existing image, historical event, GIF, or another person's action. */
export function narratedCameraShot(reply: string): string | null {
  const action = /\bi\s+(?:(?:pull out|grab|lift|raise|hold up)\s+(?:my|the)\s+(?:phone|camera)\s+and\s+)?(?:(?:quickly|quietly|just|playfully|finally)\s+)?(?:snap(?:ped)?|tak(?:e|ing)|took|captur(?:e|ed)|add(?:ed)?|attach(?:ed)?|send|sent)\s+(?:(?:a|the|my|an|quick|little|new|fresh|candid|spontaneous|mirror)\s+){0,6}(?:selfie|photo(?:graph)?|picture|snapshot)\b|\bme\s+(?:saco|saqué|tomo|tomé)\s+(?:(?:una|un|rápida|rápido)\s+){0,4}(?:selfie|foto|fotografía)\b|\b(?:saco|saqué|tomo|tomé|adjunto|envío|mando)\s+(?:una|un)\s+(?:selfie|foto|fotografía)\b/iu;
  for (const line of reply.split(/\r?\n/)) {
    const candidate = line.trim().replace(/^\*+|\*+$/g, "").trim();
    const match = action.exec(candidate);
    if (!match || /^["“>]/.test(candidate) || /[?¿]/.test(candidate) ||
        /\b(?:yesterday|last (?:night|week|month|year)|old photo|old selfie|from (?:my|the) gallery|forward(?:ed|ing)?|repost|ayer|anoche|reenvío|reenvío|galería)\b/i.test(candidate) ||
        /\b(?:if|maybe|imagine|wish|remember|wanted|used to|should|could|might|would|will|won't|don't|didn't|never|si|quizás|imagino|ojalá|recuerdo)\b/i.test(candidate.slice(0, match.index))) continue;
    // A fresh selfie is distinguishable from a generic attachment. Do not
    // fabricate an existing photo simply because someone says "I send a photo".
    if (/\b(?:add(?:ed)?|attach(?:ed)?|send|sent|adjunto|envío|mando)\b/i.test(match[0]) &&
        !/\b(?:selfie|new|fresh|just took|just snapped|just captured)\b/i.test(candidate)) continue;
    return candidate.slice(Math.max(0, match.index - 160), match.index + 420);
  }
  return null;
}

/** Nearby current context only; never pass entire chats, old memories or other
 * characters' private conversations to the image service. */
export function cameraScene(reply:string):string|null {
 const shot=narratedCameraShot(reply);
 if(!shot)return null;
 const lines=reply.split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
 const index=lines.findIndex(l=>l.includes(shot));
 const nearby=index<0?[]:lines.slice(Math.max(0,index-6),index).filter(l=>l.startsWith("*")&&l.endsWith("*")).slice(-3);
 const context=nearby.filter(l=>!/\b(?:yesterday|last (?:night|week|month)|remember|imagine|if|wish)\b/i.test(l)).map(l=>l.replace(/^\*+|\*+$/g,"").slice(0,220));
 return [...context,shot].join("\n").slice(0,1100);
}
