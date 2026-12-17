#!/usr/bin/env python3
"""Build an adapter-ready API from the already deployed, validated local release. No restart."""
import json, os, pathlib, shutil, subprocess, sys, urllib.request
home=pathlib.Path.home()
stage=pathlib.Path(sys.argv[1]).resolve()
assert stage.parent==home and stage.name.startswith("echo-image-stage-")
os.umask(0o077)
plan=json.loads((stage/"release-plan.json").read_text())
cmd=plan["compose"]+["-f",plan["overlay"]]
service=plan["services"]["api"]
source=stage/"validation-source"
target=stage/"adapter-validation-source"
base="c9828b8f6dd4c85468b0f7116ff5d5e8e1f40ae3"
head="2789df841fe593dcf254c141ee5bd8e5e2c79f58"
def docker(*args):
    p=subprocess.run(["sudo","docker",*args],capture_output=True,text=True)
    if p.returncode: raise RuntimeError("DOCKER_FAILED: "+args[0])
    return p.stdout
def fetch(rev,path):
    with urllib.request.urlopen("https://raw.githubusercontent.com/Antonella937/ECHO/"+rev+"/"+path,timeout=30) as r: return r.read()
assert source.is_dir() and not target.exists(),"Existing adapter staging directory; do not overwrite"
live=json.loads(docker("inspect",docker(*cmd,"ps","-q",service).strip()))[0]
old=json.loads(docker("image","inspect","echo-image-candidate-api:pilot02"))[0]["Id"]
assert live["Image"]==old and live["State"]["Running"],"CURRENT_API_CHANGED"
model=json.loads(docker(*cmd,"config","--format","json"))
env=model["services"][service]["environment"]
assert str(env["ECHO_PAID_IMAGE_GENERATION_ENABLED"]).lower()=="false"
args={}
for name in plan["services"].values():
    b=model["services"][name].get("build") or {}
    if isinstance(b,dict):
        for k,v in (b.get("args") or {}).items():
            if k in ("VITE_CLERK_PUBLISHABLE_KEY","VITE_CLERK_PROXY_URL") and v:
                assert k not in args or args[k]==v
                args[k]=v
running=dict(x.split("=",1) for x in live["Config"]["Env"] if "=" in x)
key=args.get("VITE_CLERK_PUBLISHABLE_KEY") or running.get("VITE_CLERK_PUBLISHABLE_KEY") or running.get("CLERK_PUBLISHABLE_KEY")
assert key and key.startswith(("pk_live_","pk_test_")),"CLERK_PUBLIC_KEY_NOT_FOUND"
args["VITE_CLERK_PUBLISHABLE_KEY"]=key
if running.get("VITE_CLERK_PROXY_URL"): args.setdefault("VITE_CLERK_PROXY_URL",running["VITE_CLERK_PROXY_URL"])
shutil.copytree(source,target,symlinks=True)
for file in ("echoImageTransport.ts","imageGenerationService.ts"):
    rel="artifacts/api-server/src/lib/"+file
    dest=target/rel
    b=stage/("adapter-base-"+file); n=stage/("adapter-new-"+file)
    b.write_bytes(fetch(base,rel)); n.write_bytes(fetch(head,rel))
    merged=subprocess.run(["git","merge-file","-p",str(dest),str(b),str(n)],capture_output=True)
    assert merged.returncode==0,"MERGE_CONFLICT: "+file
    dest.write_bytes(merged.stdout)
    print("ADAPTER_PATCH_OK",file,flush=True)
rel="artifacts/api-server/tests/echo-image-adapters.test.ts"
(target/rel).write_bytes(fetch(head,rel))
buildargs=[item for k,v in args.items() for item in ("--build-arg",k+"="+v)]
for kind,tag in (("build","echo-image-adapter-validation:pilot03"),("api","echo-image-adapter-api:pilot03")):
    subprocess.run(["sudo","docker","build","--target",kind,"-t",tag,"-f",str(target/"deploy/self-hosted/Dockerfile"),*buildargs,str(target)],check=True)
    if kind=="build":
        for test in (["pnpm","--filter","@workspace/api-server","test:image-offline"],["pnpm","--filter","@workspace/api-server","exec","tsx","--test","tests/echo-image-adapters.test.ts"]):
            subprocess.run(["sudo","docker","run","--rm","--network","none",tag,*test],check=True)
overlay=stage/"echo-image-adapter-release.json"
overlay.write_text(json.dumps({"services":{service:{"image":"echo-image-adapter-api:pilot03","pull_policy":"never"}}}))
after=json.loads(docker(*cmd,"-f",str(overlay),"config","--format","json"))
for s,conf in model["services"].items():
    expected=dict(conf)
    if s==service: expected.update(image="echo-image-adapter-api:pilot03",pull_policy="never")
    assert after["services"][s]==expected,"UNEXPECTED_COMPOSE_CHANGE"
print("ADAPTER_API_READY — no service restarted; generation remains disabled",flush=True)
