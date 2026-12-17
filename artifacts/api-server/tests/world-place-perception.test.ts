import test from 'node:test';
import assert from 'node:assert/strict';
import {ownPlacePerception,perceptionText,type World} from '../src/autonomy/world-policy';
const now=10000;
const world:World={places:[{id:'void',name:'VOID Tattoo Studio',world:'buenos-aires',x:1,y:1,visualDescription:'Black walls and amber lamps',familiarCharacterIds:['mar','noah'],references:[{room:'',note:'Black leather sofa'},{room:'bathroom',note:'Black sink'}]},{id:'home',name:'Home',world:'buenos-aires',x:2,y:2}],positions:[{character:'hyun',from:'home',to:'void',start:1000,end:9000,route:'streets'},{character:'mar',from:'home',to:'void',start:1000,end:9000,route:'streets'},{character:'noah',from:'home',to:'void',start:1000,end:11000,route:'streets'}],visits:[{id:'another',character:'mar',placeId:'void',arrivedAt:500}]};
test('only arrived character can observe; no inherited visits',()=>{
 const hyun=ownPlacePerception(world,'hyun',now);
 assert.equal(hyun?.familiarity,'no_prior_visit_recorded');
 assert.match(perceptionText(hyun),/amber lamps/);
 assert.match(perceptionText(hyun),/Black leather sofa/);
 assert.doesNotMatch(perceptionText(hyun),/Black sink/);
 assert.equal(ownPlacePerception(world,'mar',now)?.familiarity,'familiar');
 assert.equal(ownPlacePerception(world,'noah',now),undefined);
 assert.equal(ownPlacePerception(world,'elliot',now),undefined);
});
test('past own visits establish familiarity, not current arrival',()=>{
 const w={...world,visits:[{id:'current',character:'hyun',placeId:'void',arrivedAt:9000}]};
 assert.equal(ownPlacePerception(w,'hyun',now)?.familiarity,'no_prior_visit_recorded');
 w.visits.push({id:'prior',character:'hyun',placeId:'void',arrivedAt:500});
 assert.equal(ownPlacePerception(w,'hyun',now)?.familiarity,'familiar');
 assert.doesNotMatch(perceptionText(ownPlacePerception(w,'hyun',now),false),/familiar to you/);
});
