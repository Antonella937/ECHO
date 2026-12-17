#!/usr/bin/env python3
"""Prepare Echo Image changes outside the live checkout; never deploy or read secrets."""
import pathlib, subprocess, tempfile, shutil, os
HOME=pathlib.Path.home()
LIVE=HOME/"echo-recovery-src"
BASE="af6b74efa98d98511640e2debafb038511f808ea"
TARGET="5dae26ed310383271f33135d519d271778f5aa00"
STAGE=pathlib.Path(tempfile.mkdtemp(prefix="echo-image-stage-",dir=HOME))
os.chmod(STAGE,0o700)
repo=STAGE/"upstream"
def git(*args):
    return subprocess.check_output(["git","-C",str(repo),*args],stderr=subprocess.PIPE)
repo.mkdir()
git("init","-q")
git("remote","add","origin","https://github.com/Antonella937/ECHO.git")
for rev in (BASE,TARGET):
    git("fetch","--quiet","--depth=1","origin",rev)
lib="artifacts/api-server/src/lib/"
paths=[lib+"imageGenerationProvider.ts",lib+"imageGenerationService.ts",
       "artifacts/api-server/src/routes/image-generation.ts","artifacts/echo/src/pages/create.tsx"]
def stage(p, data):
    dest=STAGE/"patched"/p
    dest.parent.mkdir(parents=True,exist_ok=True)
    dest.write_bytes(data)
    if (LIVE/p).is_file():
        original=STAGE/"original"/p
        original.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(LIVE/p,original)
    return dest
try:
    for i,p in enumerate(paths):
        old=repo/("base-"+str(i)); old.write_bytes(git("show",BASE+":"+p))
        new=repo/("new-"+str(i)); new.write_bytes(git("show",TARGET+":"+p))
        res=subprocess.run(["git","merge-file","-p",str(LIVE/p),str(old),str(new)],capture_output=True)
        if res.returncode!=0:
            dest=stage(p,res.stdout)
            raise RuntimeError("MERGE_CONFLICT: "+str(dest))
        stage(p,res.stdout)
    transport=lib+"echoImageTransport.ts"
    if (LIVE/transport).exists():
        raise RuntimeError("EXISTING_TRANSPORT: review manually")
    stage(transport,git("show",TARGET+":"+transport))
    p=lib+"localUpload.ts"
    s=(LIVE/p).read_text()
    start=s.index("export async function storeLocalVoiceAudio(")
    end=s.index("\n}",start)+2
    fn=s[start:end]
    assert 'mime !== "audio/wav"' in fn and 'bytes.length < 44' in fn and 'LOCAL_VOICE_STORAGE_UNAVAILABLE' in fn
    fn=fn.replace("storeLocalVoiceAudio","storeLocalGeneratedImage",1).replace('mime !== "audio/wav"','!["image/png", "image/jpeg", "image/webp"].includes(mime) || !Object.hasOwn(mediaLimits, mime)',1).replace("bytes.length < 44","bytes.length < 12",1).replace("Math.min(maxBytes, 50 * 1024 * 1024)","Math.min(maxBytes, 15 * 1024 * 1024)",1).replace("LOCAL_VOICE_STORAGE_UNAVAILABLE","LOCAL_IMAGE_STORAGE_UNAVAILABLE",1)
    assert "audio/wav" not in fn and "storeLocalGeneratedImage" not in s
    stage(p,(s[:end]+"\n\n"+fn+s[end:]).encode())
    p=lib+"generatedImageStorage.ts"
    s=(LIVE/p).read_text()
    anchor="  validateGeneratedImage(bytes, mimeType);"
    assert s.count(anchor)==1
    s="import { storeLocalGeneratedImage } from './localUpload';\n"+s
    s=s.replace(anchor,anchor+"""
  if (process.env.ECHO_LOCAL_UPLOAD_ENABLED === 'true' && process.env.ECHO_LOCAL_MEDIA_ROOT) {
    const objectPath = await storeLocalGeneratedImage(bytes, mimeType);
    // Preserve the existing authenticated media ownership check. On an
    // ambiguous DB error the private file is retained for reconciliation.
    await db.insert(echoMediaTable).values({ ownerId, objectPath });
    return objectPath;
  }
  if (process.env.ECHO_IMAGE_PROVIDER === 'runpod') throw Error('LOCAL_IMAGE_STORAGE_UNAVAILABLE');
""",1)
    stage(p,s.encode())
    p=lib+"imageGenerationProvider.ts"
    dest=STAGE/"patched"/p
    s=dest.read_text()
    old="const storageReady = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);"
    assert s.count(old)==1
    s=s.replace(old,"const storageReady = runpod ? process.env.ECHO_LOCAL_UPLOAD_ENABLED === 'true' && Boolean(process.env.ECHO_LOCAL_MEDIA_ROOT) : Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);")
    s=s.replace("privateStorageConfigured: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),","privateStorageConfigured: storageReady,")
    dest.write_text(s)
    print("STAGE_OK",STAGE)
    print("7 files staged. No production files or containers modified.")
except Exception as err:
    print("STAGE_BLOCKED",STAGE,str(err))
    raise SystemExit(1)
