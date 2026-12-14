import test from 'node:test';
import assert from 'node:assert/strict';
import {engineIds,parseCenterStatus,reservationPercent} from './ai-center-status.ts';
const fixture=()=>({engines:Object.fromEntries(engineIds.map(e=>[e,{configured:e==='frank',version:e==='frank'?'a10-44f5180a':null}])),counts:{queued:2,running:1},daily_reserved_usd_micros:100,monthly_reserved_usd_micros:200,daily_limit_usd_micros:1000,monthly_limit_usd_micros:2000});
test('real fields, missing counts default to zero',()=>{const x=parseCenterStatus(fixture());assert.equal(x.engines.frank.configured,true);assert.equal(x.engines.music.version,null);assert.equal(x.counts.failed,0);assert.equal(x.balance_protection,null);});
test('reject invalid engine and malformed payload',()=>{const f=fixture();delete f.engines.frank;assert.throws(()=>parseCenterStatus(f));assert.throws(()=>parseCenterStatus(null));assert.throws(()=>parseCenterStatus({...fixture(),daily_reserved_usd_micros:-1}));});
test('balance readings include timestamp and no fabricated live status',()=>{const x=parseCenterStatus({...fixture(),balance_protection:{floor_usd_micros:100,last_read:{balance_usd_micros:6071832,checked_at:1760000000},reason:'BALANCE_PROTECTED'}});assert.equal(x.balance_protection?.last_read?.balance_usd_micros,6071832);assert.equal(x.balance_protection?.reason,'BALANCE_PROTECTED');});
test('reservation bar remains bounded',()=>{assert.equal(reservationPercent(0,0),0);assert.equal(reservationPercent(200,100),100);assert.equal(reservationPercent(25,100),25);});
