import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type RequestListener} from 'node:http';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gatewayClient} from '../src/ai-engine/gateway-client';
async function withSocket(fn:(socket:string)=>Promise<void>,handle:RequestListener){
 const dir=await mkdtemp(join(tmpdir(),'echo-gateway-'));const socket=join(dir,'gateway.sock');const s=createServer(handle);
 try{await new Promise<void>((resolve,reject)=>{s.once('error',reject);s.listen(socket,resolve);});await fn(socket);}
 finally{s.closeAllConnections();await new Promise<void>(resolve=>s.close(()=>resolve()));await rm(dir,{recursive:true,force:true});}
}
test('real private socket status and async job submission',async()=>{
 await withSocket(async socket=>{
  const client=gatewayClient(socket);
  assert.deepEqual(await client('/v1/status'),{status:200,data:{engines:{}}});
  assert.deepEqual(await client('/v1/jobs',{owner:'fixture',engine:'frank'}),{status:202,data:{state:'queued'}});
 },(req,res)=>{
  if(req.method==='GET'){assert.equal(req.url,'/v1/status');res.end('{"engines":{}}');return;}
  assert.equal(req.url,'/v1/jobs');let body='';req.on('data',b=>body+=b);
  req.on('end',()=>{assert.deepEqual(JSON.parse(body),{owner:'fixture',engine:'frank'});res.writeHead(202);res.end('{"state":"queued"}');});
 });
});
test('reject invalid route and request before connecting',async()=>{
 const client=gatewayClient('/tmp/missing.sock');
 await assert.rejects(client('/v1/status',{}),/INVALID_REQUEST/);
 await assert.rejects(client('/v1/jobs'),/INVALID_REQUEST/);
 await assert.rejects(client('/v1/jobs',{payload:'x'.repeat(163000)}),/INPUT_LIMIT/);
});
test('never follow redirects',async()=>{
 await withSocket(async socket=>{await assert.rejects(gatewayClient(socket)('/v1/status'),/REDIRECT/);},(_req,res)=>{res.writeHead(302,{Location:'https://example.com'});res.end();});
});
test('malformed JSON rejected',async()=>{
 await withSocket(async socket=>{await assert.rejects(gatewayClient(socket)('/v1/status'),/INVALID_JSON/);},(_req,res)=>res.end('bad'));
});
test('missing socket fails without external fallback',async()=>{
 await assert.rejects(gatewayClient('/tmp/echo-absent-test-gateway.sock')('/v1/status'));
});
