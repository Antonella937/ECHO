/** Echo's inline format accepts padded roleplay narration. Loose single-star
 * pairs are kept on the same line so separate bullet lines cannot be paired.
 * Conventional Markdown-style emphasis may still span a single newline. */
export function inlineFormatMatches(source:string){
 const pattern=/(\*\*\*[\s\S]+?\*\*\*|\*\*[\s\S]+?\*\*|(?<!\*)\*(?!\*)[ \t]*[^\s*](?:[^*\r\n]*?[^\s*])?[ \t]*\*(?!\*)|(?<!\*)\*(?![\s*])[^*]+?(?<!\s)\*(?!\*)|__[\s\S]+?__|<u>[\s\S]+?<\/u>)/g;
 return source.matchAll(pattern);
}
export function italicContent(token:string){return token.slice(1,-1).replace(/^[ \t]+|[ \t]+$/g,'');}
