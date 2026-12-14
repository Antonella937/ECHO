import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localCompletion} from '../src/ai-engine/local-completion';
const url='http://127.0.0.1:8001/v1/chat/completions';
const model='frank-a10';
const input={system:'Fictional persona',context:'Test only'};
const response=(name=model,content='Hello.',finish_reason='stop')=>new Response(JSON.stringify({model:name,choices:[{message:{content},finish_reason}]}));
test('rejects unconfigured or external completion service',()=>{
 for(const u of [undefined,'https://example.com/v1/chat/completions','http://127.0.0.1/other','http://user@127.0.0.1/v1/chat/completions'])
  assert.throws(()=>localCompletion({url:u,model}));
});
test('sends bounded request and checks configured model',async()=>{
 const request:typeof fetch=async(_url,options)=>{
  const body=JSON.parse(String(options?.body));
  assert.equal(options?.redirect,'error');assert.equal(body.stream,false);assert.equal(body.max_tokens,512);
  assert.deepEqual(body.messages,[{role:'system',content:input.system},{role:'user',content:input.context}]);
  return response();
 };
 assert.equal(await localCompletion({url,model,request})(input),'Hello.');
});
test('rejects other model and truncated output',async()=>{
 for(const result of [response('base-model'),response(model,'partial','length')]){
  await assert.rejects(localCompletion({url,model,request:async()=>result})(input),/LOCAL_MODEL_(MISMATCH|INVALID_OUTPUT)/);
 }
});
test('JSON memory request is deterministic',async()=>{
 const request:typeof fetch=async(_url,options)=>{
  const body=JSON.parse(String(options?.body));assert.equal(body.temperature,0);
  assert.deepEqual(body.response_format,{type:'json_object'});return response(model,'{"candidate":null}');
 };
 assert.equal(await localCompletion({url,model,request,json:true})(input),'{"candidate":null}');
});
test('single-flight and timeout release local queue',async()=>{
 let signal:AbortSignal|undefined;
 const complete=localCompletion({url,model,timeoutMs:20,request:async(_,opts)=>{signal=opts?.signal??undefined;return new Promise(()=>{});}});
 const pending=complete(input);
 await assert.rejects(complete(input),/LOCAL_MODEL_BUSY/);
 await assert.rejects(pending,/LOCAL_MODEL_TIMEOUT/);assert.equal(signal?.aborted,true);
 await assert.rejects(complete(input),/LOCAL_MODEL_TIMEOUT/);
});
