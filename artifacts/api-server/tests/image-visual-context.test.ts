import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseVisualPlace,choosePlaceReference,latestWorn,requestsDifferentClothes} from '../src/lib/imageVisualContext';
import {prepareImageScene} from '../src/lib/imageScenePreparation';
const path=(n:number)=>'/objects/uploads/'+String(n).padStart(8,'0')+'-0000-4000-8000-000000000000';
const places=[{id:'void',name:'VOID Tattoo Studio',rooms:['Mirror area','Reception'],references:[{mediaRef:path(1),room:'Reception',light:'day'},{mediaRef:path(2),room:'Mirror area',angle:'mirror',light:'night'}]},{id:'home',name:'Home'}];
test('unique place alias and room/light selection',()=>{
 assert.equal(chooseVisualPlace('mirror selfie in VOID at night',places)?.id,'void');
 assert.equal(choosePlaceReference('mirror selfie at night',places[0])?.mediaRef,path(2));
 assert.equal(chooseVisualPlace('photo in a new cafe',places,'void'),undefined);
 assert.equal(chooseVisualPlace('selfie here',places,'void')?.id,'void');
 assert.equal(chooseVisualPlace('VOID and Home',places),undefined);
});
test('only latest confirmed worn look on the requested date',()=>{
 const make=(id:string,mode:string,day:string,time:string)=>({id,title:id,mode,day,createdAt:time,items:[]});
 const rows=[make('old','worn','2026-12-17','2026-12-17T10:00:00Z'),make('current','worn','2026-12-17','2026-12-17T12:00:00Z'),make('planned','planned','2026-12-17','2026-12-17T13:00:00Z'),make('future','worn','2026-12-17','2026-12-17T19:00:00Z')];
 assert.equal(latestWorn(rows,'2026-12-17',Date.parse('2026-12-17T15:00:00Z'))?.id,'current');
 assert.equal(latestWorn(rows,'2026-12-18',Date.parse('2026-12-18T15:00:00Z')),undefined);
});
test('requested wardrobe overrides recorded outfit',()=>{
 assert.equal(requestsDifferentClothes('mirror selfie de Nela en VOID'),false);
 assert.equal(requestsDifferentClothes('Nela con corset negro y falda'),true);
 assert.equal(requestsDifferentClothes('Nela con la misma ropa'),false);
});
test('reference budget keeps identity plus location and clothing distinct',()=>{
 const person={id:'n',name:'Nela',avatar:path(3),identity:{referenceImages:[path(4),path(5),path(6)]}};
 const look={id:'look',title:'Black corset',mode:'worn',day:'2026-12-17',createdAt:'2026-12-17T12:00:00Z',items:[{title:'Corset'}]};
 const result=prepareImageScene('mirror selfie in VOID',person,[person],'natural',undefined,undefined,{location:{name:'VOID',description:'Dark walls',reference:{mediaRef:path(2)}},outfits:[{characterId:'n',name:'Nela',look,referencePaths:[path(7)]}]});
 assert.deepEqual(result.referencePaths,[path(3),path(4),path(2),path(7)]);
 assert.deepEqual(result.referenceAssignments,['Nela','Nela','location only: VOID','clothing only: Nela']);
 assert.match(result.preparedPrompt,/Black corset/);
 assert.equal(result.visualContext?.location,'VOID');
});
