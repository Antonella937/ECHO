import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localE5Embedder} from '../src/ai-engine/frank-local-e5';
const local='http://127.0.0.1:7999/v1/embeddings';
const vector=(v:number)=>[v,...Array(383).fill(0)];
test('disabled when not configured',()=>assert.equal(localE5Embedder(undefined,'e5'),undefined));
test('rejects non-loopback, redirects via URL params, and credentials',()=>{
 for(const url of ['https://example.com/v1/embeddings','http://127.0.0.1:7999/other','http://user@127.0.0.1/v1/embeddings','http://127.0.0.1/v1/embeddings?target=remote'])
  assert.throws(()=>localE5Embedder(url,'e5'),/LOCAL_ENDPOINT_REQUIRED/);
});
test('batches and restores vector order',async()=>{
 let count=0;
 const request:typeof fetch=async(_url,options)=>{
  assert.equal(options?.redirect,'error');
  const data=JSON.parse(String(options?.body));
  assert.equal(data.model,'e5');assert.ok(data.input.length<=16);count++;
  return new Response(JSON.stringify({data:data.input.map((v:string,index:number)=>({index,embedding:vector(Number(v))})).reverse()}));
 };
 const embed=localE5Embedder(local,'e5',request)!;
 const vectors=await embed(Array.from({length:20},(_,i)=>String(i+1)),new AbortController().signal);
 assert.equal(count,2);assert.deepEqual(vectors.map(v=>v[0]),Array.from({length:20},(_,i)=>i+1));
});
test('invalid vector length fails',async()=>{
 const request:typeof fetch=async()=>new Response(JSON.stringify({data:[{index:0,embedding:[1]}]}));
 await assert.rejects(localE5Embedder(local,'e5',request)!(['query: x'],new AbortController().signal),/INVALID_RESPONSE/);
});
test('aborted request does not reach provider',async()=>{
 const controller=new AbortController();controller.abort();
 const request:typeof fetch=async()=>{throw Error('unexpected network');};
 await assert.rejects(localE5Embedder(local,'e5',request)!(['query: x'],controller.signal),/ABORTED/);
});
