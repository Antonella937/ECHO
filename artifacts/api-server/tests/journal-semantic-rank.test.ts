import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankApprovedJournals, type E5Embed, type JournalCandidate } from '../src/lib/journalSemanticRank';

const rows: JournalCandidate[]=[
  {title:'Rehearsal',content:'The band practices Thursday.',truthStatus:'confirmed',keywords:['music']},
  {title:'Travel',content:'Her flight lands on Friday.',truthStatus:'rumor',keywords:['airport']},
  {title:'Lunch',content:'Soup at noon.',truthStatus:'confirmed',keywords:[]},
];
const vec=(a:number,b:number)=>[a,b,...Array(382).fill(0)];
test('semantic retrieval matches paraphrases and preserves truth status',async()=>{
  const embed:E5Embed=async(inputs)=>{
    assert.equal(inputs[0],'query: ¿Cuándo llega el avión?');
    assert.ok(inputs.slice(1).every(s=>s.startsWith('passage: ')));
    return [vec(1,0),vec(0,1),vec(5,0),vec(-1,0)];
  };
  const result=await rankApprovedJournals('¿Cuándo llega el avión?',rows,{embed});
  assert.equal(result.method,'semantic');
  assert.deepEqual(result.entries,[rows[1]]);
  assert.equal(result.entries[0]?.truthStatus,'rumor');
});
test('empty query or no authorized candidates never invokes embeddings',async()=>{
  const embed:E5Embed=async()=>{throw Error('must not be called');};
  assert.deepEqual(await rankApprovedJournals(' ',rows,{embed}),{entries:[],method:'none'});
  assert.deepEqual(await rankApprovedJournals('query',[],{embed}),{entries:[],method:'none'});
});
test('unrelated vectors do not force irrelevant recall',async()=>{
  const result=await rankApprovedJournals('query',rows,{embed:async()=>[vec(1,0),vec(0,1),vec(0,1),vec(-1,0)]});
  assert.deepEqual(result,{entries:[],method:'semantic'});
});
test('missing provider is explicit keyword fallback',async()=>{
  assert.deepEqual(await rankApprovedJournals('rehearsal',rows),{entries:[rows[0]],method:'keyword'});
});
test('malformed embeddings safely fall back to lexical retrieval',async()=>{
  for(const embed of [async()=>[[1]],async()=>[vec(0,0),vec(1,0),vec(1,0),vec(1,0)],async()=>[vec(NaN,0),vec(1,0),vec(1,0),vec(1,0)]]){
    assert.deepEqual(await rankApprovedJournals('rehearsal',rows,{embed}),{entries:[rows[0]],method:'keyword'});
  }
});
test('timeout cancels embedding and falls back',async()=>{
  let signal:AbortSignal|undefined;
  const embed:E5Embed=async(_,s)=>{signal=s;return new Promise(()=>{});};
  const result=await rankApprovedJournals('rehearsal',rows,{embed,timeoutMs:5});
  assert.equal(signal?.aborted,true);assert.equal(result.method,'keyword');
});
test('only supplied candidates are embedded; return cap is five',async()=>{
  const authorized=Array.from({length:210},(_,i)=>({...rows[0],title:'entry '+i}));
  const result=await rankApprovedJournals('entry',authorized,{embed:async(inputs)=>{
    assert.equal(inputs.length,201);assert.ok(!inputs.some(s=>s.includes('entry 209')));
    return inputs.map(()=>vec(1,0));
  }});
  assert.equal(result.entries.length,5);assert.equal(result.entries[0]?.title,'entry 0');
});
test('provider exception never exposes provider text',async()=>{
  const result=await rankApprovedJournals('rehearsal',rows,{embed:async()=>{throw Error('private content');}});
  assert.deepEqual(result,{entries:[rows[0]],method:'keyword'});
});
