import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runFrankTrial, type FrankTrialInput } from '../src/ai-engine/frank-trial-context';

const base: FrankTrialInput = {
  scope:{ownerId:'owner-test',universeId:'world-test',characterId:'actor-test'},
  mode:'preview',channel:'dm',query:'Remember the appointment?',
  preferences:{style:'narrative',responseTiming:'instant',responseLength:'short',autonomousInitiative:true},
  perspective:'third',italicActions:true,internalThoughts:true,media:{kind:'none'},
};
function fixture(allowed=true) {
  let generated=0, reads=0; let request:{system:string;context:string}|undefined;
  return {
    deps:{
      allowed:async (scope:FrankTrialInput['scope'])=>allowed&&scope.ownerId==='owner-test'&&scope.universeId==='world-test'&&scope.characterId==='actor-test',
      readCharacterContext:async()=>{reads++;return 'A reserved fictional persona.';},
      recallApproved:async(scope:FrankTrialInput['scope'],query:string)=>{
        reads++;assert.deepEqual(scope,base.scope);assert.equal(query,base.query);
        return [{title:'Appointment',content:'Friday at six.',truthStatus:'confirmed'}];
      },
      generate:async(input:{system:string;context:string})=>{generated++;request=input;return 'See you Friday.';},
    },
    count:()=>({generated,reads}), request:()=>request!,
  };
}
test('unauthorized trial cannot read memory or invoke inference',async()=>{
  const f=fixture(false);await assert.rejects(runFrankTrial(base,f.deps),/FRANK_TRIAL_NOT_ALLOWED/);
  assert.deepEqual(f.count(),{generated:0,reads:0});
});
test('other universe cannot read context',async()=>{
  const f=fixture();await assert.rejects(runFrankTrial({...base,scope:{...base.scope,universeId:'other'}},f.deps),/FRANK_TRIAL_NOT_ALLOWED/);
  assert.deepEqual(f.count(),{generated:0,reads:0});
});
test('preview is read-only and reuses approved recall',async()=>{
  const f=fixture();const result=await runFrankTrial(base,f.deps);
  assert.equal(result.executed,false);assert.equal(result.model,'frank-a10');
  assert.equal(JSON.parse(f.request().context).approvedRecall[0].content,'Friday at six.');
  assert.match(f.request().system,/third person/);assert.match(f.request().system,/Italicize narration/);
});
test('texts and calls force plain dialogue regardless of narrative preference',async()=>{
  for(const channel of ['texts','call','video'] as const){
    const f=fixture();await runFrankTrial({...base,channel},f.deps);
    assert.match(f.request().system,/natural dialogue only/);assert.doesNotMatch(f.request().system,/third person/);
  }
});
test('natural DM does not narrate',async()=>{
  const f=fixture();await runFrankTrial({...base,preferences:{...base.preferences,style:'natural'}},f.deps);
  assert.match(f.request().system,/No narrated actions/);
});
test('stored photo cannot be treated as live',async()=>{
  const f=fixture();await runFrankTrial({...base,channel:'video',media:{kind:'photo',observation:'A chair.'}},f.deps);
  assert.match(f.request().system,/NOT a current live view/);
});
test('missing photo evidence is explicitly unavailable',async()=>{
  const f=fixture();await runFrankTrial({...base,media:{kind:'photo'}},f.deps);
  assert.equal(JSON.parse(f.request().context).media.kind,'unavailable');
  assert.match(f.request().system,/No visible image/);
});
test('live frame rejected outside video',async()=>{
  const f=fixture();await assert.rejects(runFrankTrial({...base,media:{kind:'live-frame',observation:'A chair.'}},f.deps),/FRANK_INVALID_LIVE_FRAME/);
  assert.deepEqual(f.count(),{generated:0,reads:0});
});
test('invalid preference does not reach inference',async()=>{
  const f=fixture();await assert.rejects(runFrankTrial({...base,perspective:'invalid' as 'first'},f.deps),/FRANK_INVALID_PREFERENCES/);
  assert.deepEqual(f.count(),{generated:0,reads:0});
});
test('invalid empty output fails closed',async()=>{
  const f=fixture();await assert.rejects(runFrankTrial(base,{...f.deps,generate:async()=>''}),/FRANK_INVALID_REPLY/);
});
