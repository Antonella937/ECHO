import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {localMediaLocation,writeLocalMedia,readLocalMedia} from "../src/lib/localMediaStorage";
const path="/objects/r2/12345678-1234-4234-8234-123456789abc";
test("local private media preserves existing keys and supports video-style range requests",async()=>{
 const root=await mkdtemp(join(tmpdir(),"echo-local-media-"));
 try{
  const bytes=Buffer.from("89504e470d0a1a0a010203040506","hex");
  assert.equal(localMediaLocation(root,path),join(root,path.slice(9)));
  assert.throws(()=>localMediaLocation(root,"/objects/r2/../../secret"));
  assert.throws(()=>localMediaLocation("relative",path));
  assert.equal((await readLocalMedia(root,path)).status,404);
  await assert.rejects(writeLocalMedia(root,path,Buffer.from("html"),"image/png"));
  await writeLocalMedia(root,path,bytes,"image/png");
  const full=await readLocalMedia(root,path);
  assert.equal(full.status,200);
  assert.equal(full.headers.get("content-type"),"image/png");
  assert.deepEqual(Buffer.from(await full.arrayBuffer()),bytes);
  const part=await readLocalMedia(root,path,"bytes=2-5");
  assert.equal(part.status,206);
  assert.equal(part.headers.get("content-range"),"bytes 2-5/"+bytes.length);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()),bytes.subarray(2,6));
  assert.equal((await readLocalMedia(root,path,"bytes=999-")).status,416);
  await assert.rejects(writeLocalMedia(root,path,bytes,"image/png"));
 }finally{await rm(root,{recursive:true,force:true});}
});
