import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atelierLink, authorizedBridgeHeader, boundedMemory, echoMemory, isAtelierUniverse, atelierProvider, atelierSocialEnabled, isAtelierIncomingDm } from '../src/ai-engine/atelier-bridge';

const token = 'a'.repeat(43);
const env = { ECHO_ATELIER_BRIDGE_ENABLED:'true', ECHO_ATELIER_OWNER_ID:'test-owner', ECHO_ATELIER_UNIVERSE_ID:'test-universe', ECHO_ATELIER_ACTOR_ID:'yeoun', ECHO_ATELIER_PEER_ID:'nela', ECHO_ATELIER_BRIDGE_TOKEN:token, ECHO_ATELIER_ORIGIN:'https://atelier.example.com' };
const link = atelierLink(env)!;
const now = '2026-12-03T20:00:00Z';
test('bridge is disabled by default and scoped to exact owner and universe', () => {
  assert.equal(atelierLink({}),null);
  assert.equal(atelierLink({...env,ECHO_ATELIER_ORIGIN:'http://atelier.example.com'}),null);
  assert.equal(atelierLink({...env,ECHO_ATELIER_BRIDGE_TOKEN:'short'}),null);
  assert.equal(isAtelierUniverse('test-owner','test-universe',link),true);
  assert.equal(isAtelierUniverse('other','test-universe',link),false);
  assert.equal(isAtelierUniverse('test-owner','primary',link),false);
  assert.equal(authorizedBridgeHeader('Bearer '+token,token),true);
  assert.equal(authorizedBridgeHeader('Bearer wrong',token),false);
});
test('only visible DMs belonging to the exact private pair are exported', () => {
  const base = {createdAt:now,senderId:'nela',recipientId:'yeoun'};
  const state = {characters:[{id:'nela'},{id:'yeoun'},{id:'other'}],messages:[
    {...base,text:'hi'},
    {...base,createdAt:'2026-12-03T20:00:01Z',senderId:'yeoun',recipientId:'nela',text:'hi back'},
    {...base,recipientId:'other',text:'do not export'},
    {...base,text:'hidden',hiddenForIds:['nela']},
    {...base,text:'ECHO story discussion',storyId:'story-1'},
  ]};
  assert.deepEqual(echoMemory(state,link).map(m=>[m.role,m.text]),[['user','hi'],['assistant','hi back']]);
  assert.deepEqual(echoMemory({...state,characters:[{id:'yeoun',archived:true},{id:'nela'}]},link),[]);
});
test('recent data is bounded, invalid rows removed and links redacted', () => {
  const rows = boundedMemory([{role:'user',text:'hello https://example.com',at:now},{role:'system',text:'no',at:now},{role:'assistant',text:'invalid',at:'not a date'}]);
  assert.deepEqual(rows.map(m=>m.text),['hello [link omitted]']);
  const large = boundedMemory(Array.from({length:100},(_,i)=>({role:'user',text:'x'.repeat(2000),at:new Date(Date.parse(now)+i*1000)})));
  assert.ok(large.length<10);
  assert.ok(large.every(m=>m.text.length<=1600));
});
test('peer transport is authenticated and fails closed on unavailable memory', async () => {
  let called = 0;
  const provider = await atelierProvider(link, async (url,opts) => {
    called++;
    assert.equal(url,'https://atelier.example.com/internal/echo-memory');
    assert.equal((opts?.headers as Record<string,string>).authorization,'Bearer '+token);
    assert.equal(opts?.redirect,'error');
    return Response.json({version:1,messages:[{role:'assistant',text:'hello',at:now}]});
  });
  assert.equal(provider.name,'kyrune');
  assert.equal(called,1);
  await assert.rejects(atelierProvider(link,async()=>Response.json({}, {status:503})), /ATELIER_MEMORY_UNAVAILABLE/);
});

test('social opt-in never broadens the cross-channel DM target', () => {
  assert.equal(atelierSocialEnabled(env), false);
  assert.equal(atelierSocialEnabled({ ...env, ECHO_ATELIER_SOCIAL_ENABLED: 'true' }), true);
  const incoming = { senderId: 'nela', recipientId: 'yeoun', origin: 'user' };
  assert.equal(isAtelierIncomingDm(incoming, link), true);
  assert.equal(isAtelierIncomingDm({ ...incoming, storyId: 'story-1' }, link), false);
  assert.equal(isAtelierIncomingDm({ ...incoming, hiddenForIds: ['nela'] }, link), false);
  assert.equal(isAtelierIncomingDm({ ...incoming, origin: 'autonomy' }, link), false);
  assert.equal(isAtelierIncomingDm({ ...incoming, senderId: 'someone-else' }, link), false);
});

test('owner-authored base memory is recalled only for the linked private peer, without mutating chat history', () => {
  const memory = {relationships:[
    {id:'anto-base-example',kind:'manual',targetId:'nela',text:'Established private fact'},
    {id:'anto-base-other',kind:'manual',targetId:'other',text:'do not export'},
    {id:'unrelated',kind:'manual',targetId:'nela',text:'unrelated memory'},
    {id:'anto-base-auto',kind:'conversation',targetId:'nela',text:'untrusted automatic memory'},
  ]};
  const state = {characters:[{id:'nela'},{id:'yeoun',configuration:{memory}},{id:'other'}],messages:[]};
  const snapshot = JSON.stringify(state);
  const rows = echoMemory(state,link);
  assert.equal(rows.length,1);
  assert.match(rows[0]!.text,/not a chat message/);
  assert.match(rows[0]!.text,/Established private fact/);
  assert.equal(JSON.stringify(state),snapshot);
  assert.equal(echoMemory({...state,characters:[{id:'nela'},{id:'yeoun',archived:true,configuration:{memory}}]},link).length,0);
  assert.equal(echoMemory(state,{...link,peerId:'unknown'}).length,0);
});
