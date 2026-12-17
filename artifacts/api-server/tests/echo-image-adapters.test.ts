import test from 'node:test';
import assert from 'node:assert/strict';
import {selectEchoImageAdapters} from '../src/lib/echoImageTransport';
const input = {ownerId:'owner-a', universeId:'world-a', characterId:'nela'};
const profiles = [
  {ownerId:'owner-a',universeId:'world-a',characterId:null,style:'echo_visual_v1'},
  {ownerId:'owner-a',universeId:'world-a',characterId:'nela',identity:'nela_v1'},
  {ownerId:'owner-b',universeId:'world-a',characterId:'nela',identity:'other_v1'},
];
const env = (rows:unknown) => ({ECHO_IMAGE_LORA_PROFILES_JSON:JSON.stringify(rows)});
test('no registry preserves base generation',()=>assert.deepEqual(selectEchoImageAdapters(input,{}),{}));
test('identity and style combine within the same owner and universe',()=>assert.deepEqual(selectEchoImageAdapters(input,env(profiles)),{identity:'nela_v1',style:'echo_visual_v1'}));
test('other characters inherit only style',()=>assert.deepEqual(selectEchoImageAdapters({...input,characterId:'noah'},env(profiles)),{identity:undefined,style:'echo_visual_v1'}));
test('another universe never inherits identity or style',()=>assert.deepEqual(selectEchoImageAdapters({...input,universeId:'world-b'},env(profiles)),{identity:undefined,style:undefined}));
test('other account does not inherit style or Nela identity',()=>assert.deepEqual(selectEchoImageAdapters({...input,ownerId:'owner-b'},env(profiles)),{identity:'other_v1',style:undefined}));
test('reject duplicate and path-like registrations',()=>{
 assert.throws(()=>selectEchoImageAdapters(input,env([...profiles,profiles[1]])),/DUPLICATE/);
 assert.throws(()=>selectEchoImageAdapters(input,env([{...input,identity:'../test'}])),/INVALID_ADAPTER_ID/);
});
