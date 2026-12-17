#!/usr/bin/env python3
"""Prepare and compile a private, isolated copy of ECHO. No deploy or provider calls."""
from pathlib import Path
import shutil, sys, os, subprocess, fnmatch
home=Path.home()
live=home/"echo-recovery-src"
stage=Path(sys.argv[1]).resolve()
assert stage.parent == home and stage.name.startswith("echo-image-stage-")
patched=stage/"patched"
assert patched.is_dir() and (stage/"original").is_dir()
lib="artifacts/api-server/src/lib/"
def edit(path, transform):
    dest=patched/path
    original=live/path
    if not dest.exists():
        assert original.is_file(), path
        dest.parent.mkdir(parents=True,exist_ok=True)
        backup=stage/"original"/path
        backup.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(original,backup)
        shutil.copy2(original,dest)
    old=dest.read_text()
    new=transform(old)
    if old!=new:
        dest.write_text(new)
    print("READY",path)
def local_paths(s):
    return s.replace(r"\/objects\/uploads\/",r"\/objects\/(?:uploads|r2)\/").replace("value.startsWith('/objects/uploads/')",r"/^\/objects\/(?:uploads|r2)\/[0-9a-f-]{36}$/i.test(value)")
for p in [lib+"imageScenePreparation.ts",lib+"imageEditPreparation.ts","artifacts/api-server/src/routes/image-generation.ts","artifacts/echo/src/pages/create.tsx"]:
    edit(p,local_paths)
def read_local(s):
    if "import { readLocalUpload } from './localUpload';" not in s:
        anchor="    const response = await fetchStored(path);"
        assert s.count(anchor)==1,"Review local reference loader"
        s="import { readLocalUpload } from './localUpload';\n"+s
        s=s.replace(anchor,"    const response = process.env.ECHO_IMAGE_PROVIDER === 'runpod'\n      ? await readLocalUpload(path)\n      : await fetchStored(path);",1)
        s=s.replace("if (!response.ok)","if (!response || !response.ok)",1)
    return s
edit(lib+"imageReferences.ts",read_local)
target=stage/"validation-source"
assert not target.exists(),"validation-source already exists; use it for the existing build or remove only that isolated copy manually"
def ignore(path,names):
    patterns=[".git","node_modules","dist",".env",".env.*","*.env","*.pem","*.key","*.dump","*.sql.gz","*.tar.gz","*.zip","backups",".pnpm-store","coverage","*.log"]
    return {n for n in names if any(fnmatch.fnmatch(n,p) for p in patterns)}
shutil.copytree(live,target,symlinks=True,ignore=ignore)
for p in patched.rglob("*"):
    if p.is_file():
        rel=p.relative_to(patched)
        dest=target/rel
        dest.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(p,dest)
assert (target/"deploy/self-hosted/Dockerfile").is_file()
print("VALIDATION_SOURCE",target)
print("No live files changed. Build only, do not use this image in production.")
