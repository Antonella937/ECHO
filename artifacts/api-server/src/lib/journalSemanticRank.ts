/** E5 ranks only rows already authorized by the journal repository. No writes. */
export type JournalCandidate = Readonly<{
  title: string; content: string; truthStatus: string; keywords: readonly string[];
}>;
export type E5Embed = (inputs: readonly string[], signal: AbortSignal) => Promise<readonly (readonly number[])[]>;

export function keywordRank(query: string, rows: readonly JournalCandidate[]) {
  const terms = [...new Set(query.toLocaleLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])]
    .filter(t => !['this','that','with','what','about','para','como','esta','este','sobre','porque'].includes(t));
  return rows.map((row,index) => {
    const haystack = [row.title,...row.keywords,row.content].join(' ').toLocaleLowerCase();
    return {index,score:terms.reduce((sum,t)=>sum+(haystack.includes(t)?1:0),0)};
  }).filter(e=>e.score>0 || terms.length===0).sort((a,b)=>b.score-a.score || a.index-b.index)
    .slice(0,5).map(e=>e.index);
}
function unit(vector: readonly number[], dimension: number) {
  if (!Array.isArray(vector) || vector.length !== dimension || !vector.every(Number.isFinite)) throw Error('E5_INVALID_VECTOR');
  const norm = Math.hypot(...vector);
  if (!Number.isFinite(norm) || norm === 0) throw Error('E5_INVALID_VECTOR');
  return vector.map(value=>value/norm);
}
export async function rankApprovedJournals(query: string, rows: readonly JournalCandidate[], options: {
  embed?: E5Embed; minSimilarity?: number; timeoutMs?: number;
} = {}): Promise<{ entries: JournalCandidate[]; method: 'semantic'|'keyword'|'none' }> {
  if (!query.trim() || rows.length===0) return {entries:[],method:'none'};
  const candidates=rows.slice(0,200);
  const fallback=()=>({entries:keywordRank(query,candidates).map(i=>candidates[i]!),method:'keyword' as const});
  if (!options.embed) return fallback();
  const threshold=options.minSimilarity ?? 0.8;
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) throw Error('E5_INVALID_THRESHOLD');
  const timeout=options.timeoutMs ?? 3000;
  if (!Number.isFinite(timeout) || timeout < 1 || timeout > 15000) throw Error('E5_INVALID_TIMEOUT');
  const abort=new AbortController();
  let timer: ReturnType<typeof setTimeout>|undefined;
  try {
    // Prefixes are required for multilingual E5 retrieval, including Spanish.
    const inputs=['query: '+query.slice(0,4000),...candidates.map(r=>'passage: '+[r.title,...r.keywords,r.content].join(' ').slice(0,2200))];
    const vectors=await Promise.race([
      options.embed(inputs,abort.signal),
      new Promise<never>((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(Error('E5_TIMEOUT'));},timeout);}),
    ]);
    if (!Array.isArray(vectors) || vectors.length!==inputs.length || vectors[0]?.length!==384) throw Error('E5_INVALID_RESPONSE');
    const q=unit(vectors[0]!,384);
    const scored=candidates.map((row,index)=>{
      const v=unit(vectors[index+1]!,384);
      return {row,index,score:q.reduce((sum,x,i)=>sum+x*v[i]!,0)};
    });
    return {entries:scored.filter(x=>x.score>=threshold).sort((a,b)=>b.score-a.score || a.index-b.index).slice(0,5).map(x=>x.row),method:'semantic'};
  } catch {
    // Availability failures do not leak text, secrets or provider diagnostics.
    return fallback();
  } finally { if(timer!==undefined) clearTimeout(timer); }
}
