/** Convert typed narrative blocks into the existing ECHO text storage format.
 * No inference about what a character meant to say; the model declares each block.
 * Every paragraph of narration is independently delimited. Dialogue is plain.
 */
export function renderNarrativeBlocks(value:unknown):string|null {
  if(value===null)return null;
  if(!Array.isArray(value)||value.length===0||value.length>60)throw Error("INVALID_NARRATIVE_FORMAT");
  const paragraphs:string[]=[];
  for(const raw of value){
    if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).length!==2||!["narration","dialogue"].includes(raw.type)||typeof raw.text!=="string"||!raw.text.trim())throw Error("INVALID_NARRATIVE_FORMAT");
    for(let part of raw.text.trim().replace(/\r\n?/g,"\n").split(/\n[ \t]*\n+/)){
      part=part.trim();if(!part)continue;
      // Providers sometimes redundantly surround a narration block with stars.
      if(raw.type==="narration"&&/^\*[^*][\s\S]*[^*]\*$/.test(part))part=part.slice(1,-1).trim();
      if(!part||part.includes("*"))throw Error("INVALID_NARRATIVE_FORMAT");
      paragraphs.push(raw.type==="narration"?"*"+part+"*":part);
    }
  }
  if(!paragraphs.length)throw Error("INVALID_NARRATIVE_FORMAT");
  return paragraphs.join("\n\n");
}
/** Older responses may already be valid text. Reject an unmatched delimiter
 * rather than moving dialogue inside an inferred narrative span. */
export function validateLegacyNarration(text:string):string {
  for(const paragraph of text.split(/\n[ \t]*\n+/)){
    const single=paragraph.replace(/\*\*\*[\s\S]+?\*\*\*|\*\*[\s\S]+?\*\*/g,"").match(/(?<!\*)\*(?!\*)/g);
    if((single?.length??0)%2!==0)throw Error("INVALID_NARRATIVE_FORMAT");
  }
  return text;
}
