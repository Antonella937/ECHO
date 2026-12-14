import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type RequestListener} from 'node:http';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {unixModelFetch} from '../src/ai-engine/model-unix-transport';
import {localCompletion} from '../src/ai-engine/local-completion';

const endpoint='http://127.0.0.1:17993/v1/chat/completions';
async function withSocket(fn:(socket:string)=>Promise<void>,handle:RequestListener){
 const dir=await mkdtemp(join(tmpdir(),'frank-socket-'));
 const socket=join(dir,'worker.sock');
 const server=createServer(handle);
 try{
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(socket,resolve);});
  await fn(socket);
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(dir,{recursive:true,force:true});}
}
test('local completion over real Unix socket',async()=>{
 await withSocket(async socket=>{
  const generate=localCompletion({url:endpoint,model:'frank-a10',request:unixModelFetch(socket,'/v1/chat/completions')});
  assert.equal(await generate({system:'test',context:'fictional fixture'}),'Friday at eight.');
 },(req,res)=>{
  assert.equal(req.url,'/v1/chat/completions');assert.equal(req.method,'POST');
  let body='';req.on('data',b=>body+=b);req.on('end',()=>{
   assert.equal(JSON.parse(body).model,'frank-a10');
   res.end(JSON.stringify({model:'frank-a10',choices:[{message:{content:'Friday at eight.'},finish_reason:'stop'}]}));
  });
 });
});
test('rejects remote origins and unexpected paths before connection',async()=>{
 const f=unixModelFetch('/tmp/absent.sock','/v1/embeddings');
 for(const url of ['https://example.com/v1/embeddings','http://127.0.0.1/other','http://127.0.0.1/v1/embeddings?target=remote']){
  await assert.rejects(f(url,{method:'POST',body:'{}'}),/INVALID_SOCKET_REQUEST/);
 }
});
test('redirects are rejected without following external location',async()=>{
 await withSocket(async socket=>{
  const f=unixModelFetch(socket,'/v1/chat/completions');
  await assert.rejects(f(endpoint,{method:'POST',body:'{}'}),/MODEL_SOCKET_REDIRECT/);
 },(_req,res)=>{res.writeHead(302,{Location:'https://example.com/'});res.end();});
});
test('oversized replies fail',async()=>{
 await withSocket(async socket=>{
  await assert.rejects(unixModelFetch(socket,'/v1/chat/completions')(endpoint,{method:'POST',body:'{}'}),/MODEL_SOCKET_RESPONSE_LIMIT|MODEL_SOCKET_ABORTED/);
 },(_req,res)=>res.end('x'.repeat(520000)));
});
test('abort closes a pending socket request',async()=>{
 await withSocket(async socket=>{
  const controller=new AbortController();
  const pending=unixModelFetch(socket,'/v1/chat/completions')(endpoint,{method:'POST',body:'{}',signal:controller.signal});
  controller.abort();
  await assert.rejects(pending,/abort/i);
 },()=>{});
});
