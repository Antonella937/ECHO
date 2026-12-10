// Runs on an isolated local browser. No ECHO account, network, or production data.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,copyFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {world3DScene,cityProject,cityPlaceAnchor,baRiverY,baBridges} from '../src/lib/world-renderer.js';
const source=fileURLToPath(new URL('../src/lib/world-renderer.js',import.meta.url));
const canon=JSON.parse(readFileSync(new URL('../src/lib/world-canon.json',import.meta.url),'utf8'));
for(const city of ['buenos-aires','seoul']){
 const places=canon.places.filter(p=>p.world===city);
 for(const light of ['day','evening','night']){
  const scene=world3DScene(city,light,places);
  assert.ok(scene.buildings>=60);
  assert.equal(scene.vertices.length%30,0);
  assert.ok(scene.vertices.byteLength<=32*1024*1024,'geometry budget');
  const materials=new Set();
  for(let i=0;i<scene.vertices.length;i++){assert.ok(Number.isFinite(scene.vertices[i]));if(i%10===9)materials.add(scene.vertices[i]);}
  for(const id of [2,4,7,8,9,10,11,12,13])assert.ok(materials.has(id),'material '+id);
 }
}
const ba=world3DScene('buenos-aires','day',canon.places.filter(p=>p.world==='buenos-aires'));
const seoul=world3DScene('seoul','day',canon.places.filter(p=>p.world==='seoul'));
assert.ok(seoul.buildings>ba.buildings,'Seoul should be denser');
assert.ok(seoul.forms.includes('glass-tower')&&!ba.forms.includes('glass-tower'),'distinct skyline');
assert.deepEqual(cityProject(50,50),[500,317]);
assert.deepEqual(baBridges,[31,74]);
const baPlaces=canon.places.filter(p=>p.world==='buenos-aires');
for(const p of baPlaces){
 if(p.kind==='bridge')assert.ok(baBridges.includes(p.x)&&Math.abs(p.y-baRiverY(p.x))<5,'bridge on river');
 else assert.ok(Math.abs(p.y-baRiverY(p.x))>=5,'canon lot on dry land: '+p.name);
 if(p.kind==='home')assert.ok(p.y>=82,'residential bank: '+p.name);
}

for(const p of canon.places){for(const fallback of [false,true]){const [x,y]=cityPlaceAnchor(p,fallback);const [gx,gy]=cityProject(p.x,p.y);assert.equal(x,gx);assert.ok(Number.isFinite(y)&&y<gy,'pin above ground');}}
const browser=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
assert.ok(browser,'Chrome/Chromium required for WebGL smoke');
const dir=mkdtempSync(join(tmpdir(),'echo-world-'));
try{
 copyFileSync(source,join(dir,'world-renderer.mjs'));
 const html=`<!doctype html><html><body data-result="pending"><pre id="result"></pre><script type="module">
 import {cityIllustration} from './world-renderer.mjs';
 const places=${JSON.stringify(canon.places)};
 function check(ok,message){if(!ok)throw Error(message);}
 function sample(c){const ctx=c.getContext('2d'),d=ctx.getImageData(0,0,c.width,c.height).data;let min=255,max=0,hash=0;for(let i=0;i<d.length;i+=1932){const v=(d[i]+d[i+1]+d[i+2])/3;min=Math.min(min,v);max=Math.max(max,v);hash=(hash*31+Math.round(v))>>>0;}check(max-min>35,'blank or uniform canvas');return hash;}
 try{
 const hashes=[];
 for(const [city,light] of [['buenos-aires','evening'],['buenos-aires','night'],['seoul','day'],['seoul','night']]){
 const canvas=cityIllustration(city,light,places.filter(p=>p.world===city));check(canvas.dataset.renderer==='webgl','WebGL fallback unexpectedly used: '+city+'/'+light);check(canvas.dataset.scenery==='world-3d-v5','wrong renderer revision');hashes.push(sample(canvas));document.body.append(canvas);
 }
 check(new Set(hashes).size===4,'lighting/city unchanged');
 const original=HTMLCanvasElement.prototype.getContext;
 // Use a fresh imported renderer instance so it cannot reuse a previous GL context.
 HTMLCanvasElement.prototype.getContext=function(type,...args){return type==='webgl'?null:original.call(this,type,...args);};
 const fallback=await import('./world-renderer.mjs?fallback=1');const c=fallback.cityIllustration('buenos-aires','day',places.filter(p=>p.world==='buenos-aires'));check(c.dataset.renderer==='raster-fallback','fallback not selected');check(c.dataset.scenery==='diorama-v7','wrong raster revision');sample(c);document.body.append(c);
 document.body.dataset.result='pass';document.querySelector('#result').textContent='WebGL three variants and raster fallback OK';
 }catch(e){document.body.dataset.result='fail';document.querySelector('#result').textContent=String(e);}
 </script></body></html>`;
 const page=join(dir,'index.html');writeFileSync(page,html);
 const result=spawnSync(browser,['--headless','--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--allow-file-access-from-files','--dump-dom','--virtual-time-budget=30000',pathToFileURL(page).href],{encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
 assert.equal(result.status,0,result.error?.message||result.stderr?.slice(-1500));
 assert.match(result.stdout,/data-result="pass"/,result.stdout?.slice(0,1800));
 console.log('World: geometry, shader compilation, light variants and raster fallback passed');
}finally{rmSync(dir,{recursive:true,force:true});}
