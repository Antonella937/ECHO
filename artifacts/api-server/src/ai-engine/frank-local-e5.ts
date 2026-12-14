import type { E5Embed } from '../lib/journalSemanticRank';

/** Private local transport only. No client-selected destination or remote fallback.
 * Expected API: POST /v1/embeddings, OpenAI-compatible embedding response.
 * The model id must be configured to the exact local multilingual E5 small deployment.
 */
export function localE5Embedder(url: string | undefined, model: string | undefined, request: typeof fetch = fetch): E5Embed | undefined {
  if (!url || !model) return undefined;
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'http:' || !['127.0.0.1','[::1]'].includes(endpoint.hostname) ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash || endpoint.pathname !== '/v1/embeddings') {
    throw Error('FRANK_E5_LOCAL_ENDPOINT_REQUIRED');
  }
  return async(inputs,signal)=>{
    if (inputs.length<1 || inputs.length>201) throw Error('FRANK_E5_BATCH_LIMIT');
    const vectors: number[][]=[];
    // Bound request size for CPU inference. Preserve input order.
    for(let offset=0;offset<inputs.length;offset+=16){
      if(signal.aborted)throw Error('FRANK_E5_ABORTED');
      const batch=inputs.slice(offset,offset+16);
      const response=await request(endpoint,{
        method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',signal,
        body:JSON.stringify({model,input:batch,encoding_format:'float'}),
      });
      if(!response.ok)throw Error('FRANK_E5_UNAVAILABLE');
      const body=await response.json() as {data?:Array<{index:number;embedding:number[]}>};
      if(!Array.isArray(body.data)||body.data.length!==batch.length)throw Error('FRANK_E5_INVALID_RESPONSE');
      const sorted=[...body.data].sort((a,b)=>a.index-b.index);
      for(let i=0;i<sorted.length;i++){
        const entry=sorted[i];
        if(entry.index!==i||!Array.isArray(entry.embedding)||entry.embedding.length!==384||!entry.embedding.every(Number.isFinite))
          throw Error('FRANK_E5_INVALID_RESPONSE');
        vectors.push(entry.embedding);
      }
    }
    return vectors;
  };
}
