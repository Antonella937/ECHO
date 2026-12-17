#!/usr/bin/env python3
"""Deploy the already-built private Echo Image release, with readiness checks and rollback."""
from pathlib import Path
import json, os, subprocess, sys, time, fnmatch
home=Path.home()
stage=Path(sys.argv[1]).resolve()
assert stage.parent==home and stage.name.startswith("echo-image-stage-")
assert sys.argv[2:]==["--deploy"], "Pass --deploy to restart the API and web"
os.umask(0o077)
plan=json.loads((stage/"release-plan.json").read_text())
cmd=plan["compose"]; names=plan["services"]; overlay=Path(plan["overlay"])
assert overlay.parent==stage and overlay.is_file()
def docker(*args, timeout=120):
    p=subprocess.run(["sudo","docker",*args],capture_output=True,text=True,timeout=timeout)
    if p.returncode: raise RuntimeError("DOCKER_FAILED: "+args[0]+" "+(args[1] if len(args)>1 and args[0]!="compose" else ""))
    return p.stdout
def model(extra=[]):
    return json.loads(docker(*cmd,*extra,"config","--format","json"))
def image_info(tag):
    return json.loads(docker("image","inspect",tag))[0]
def current(s):
    ids=docker(*cmd,"ps","-q",names[s]).splitlines()
    assert len(ids)==1,"Expected one container for "+s
    return json.loads(docker("inspect",ids[0]))[0]
def env_dict(v):
    return dict(x.split("=",1) for x in v if "=" in x)
def probe(s):
    c=current(s)
    if not c["State"]["Running"]: return False
    if c["State"].get("Health",{}).get("Status") in ("starting","unhealthy"): return False
    if s=="api":
        docker("exec",c["Id"],"node","-e","fetch('http://127.0.0.1:'+ (process.env.PORT||8080)+'/api/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))",timeout=15)
    else:
        docker("exec",c["Id"],"wget","-q","-O","/dev/null","http://127.0.0.1/api/healthz",timeout=15)
        docker("exec",c["Id"],"wget","-q","-O","/dev/null","http://127.0.0.1/",timeout=15)
    return True
def wait_ready(expected, seconds=100):
    deadline=time.monotonic()+seconds
    while time.monotonic()<deadline:
        try:
            if all(current(s)["Image"]==expected[s] and probe(s) for s in ("api","web")): return True
        except Exception: pass
        time.sleep(3)
    return False
def up(extra):
    docker(*cmd,*extra,"up","-d","--no-deps","--no-build","--pull","never",names["api"],names["web"],timeout=180)
try:
    base=model()["services"]
    new=model(["-f",str(overlay)])["services"]
    assert set(base)==set(new)
    changed={names["api"],names["web"]}
    assert all(base[k]==new[k] for k in base if k not in changed),"UNRELATED_SERVICE_CHANGED"
    prior=plan["previous"]
    expected={}
    for s in ("api","web"):
        c=current(s)
        assert c["Image"]==prior[s],"LIVE_IMAGE_CHANGED: "+s
        assert image_info("echo-image-rollback-"+s+":pilot02")["Id"]==prior[s],"ROLLBACK_IMAGE_MISMATCH"
        expected[s]=image_info("echo-image-candidate-"+s+":pilot02")["Id"]
        conf=base[names[s]]
        oldenv=env_dict(c["Config"]["Env"])
        desired=env_dict(image_info(prior[s])["Config"].get("Env") or [])
        desired.update({k:str(v) for k,v in (conf.get("environment") or {}).items() if v is not None})
        assert all(desired.get(k)==v for k,v in oldenv.items() if k not in ("HOSTNAME",)),"LIVE_ENV_DIFFERS: "+s
        permitted={"image","pull_policy","environment","env_file"} if s=="api" else {"image","pull_policy"}
        assert {k:v for k,v in conf.items() if k not in permitted}=={k:v for k,v in new[names[s]].items() if k not in permitted},"UNEXPECTED_CONFIG_CHANGE: "+s
        assert probe(s),"BASELINE_UNHEALTHY: "+s
    for k in ("ECHO_PAID_IMAGE_GENERATION_ENABLED","ECHO_IMAGE_PROVIDER_CONTRACT_VERIFIED","ECHO_IMAGE_RUNPOD_POLICY_VERIFIED"):
        assert str(new[names["api"]]["environment"].get(k)).lower()=="false",k
    # Protect against deploying a snapshot after unrelated source changes.
    live=home/"echo-recovery-src"; snapshot=stage/"validation-source"; patched=stage/"patched"
    patterns=[".git","node_modules","dist",".env",".env.*","*.env","*.pem","*.key","*.dump","*.sql.gz","*.tar.gz","*.zip","backups",".pnpm-store","coverage","*.log"]
    def included(n): return not any(fnmatch.fnmatch(n,p) for p in patterns)
    for root, dirs, files in os.walk(live):
        dirs[:]=[d for d in dirs if included(d)]
        for f in files:
            if not included(f): continue
            p=Path(root)/f; rel=p.relative_to(live)
            ref=(stage/"original"/rel) if (patched/rel).is_file() else snapshot/rel
            if p.is_symlink(): assert ref.is_symlink() and os.readlink(p)==os.readlink(ref),"SOURCE_CHANGED: "+str(rel)
            else: assert ref.is_file() and p.read_bytes()==ref.read_bytes(),"SOURCE_CHANGED: "+str(rel)
    # Keep Caddy routing identical if the file isn't supplied by a retained mount.
    c=current("web")
    mounted=any(m["Destination"] in ("/etc/caddy","/etc/caddy/Caddyfile") for m in c["Mounts"])
    if not mounted:
        old=docker("exec",c["Id"],"cat","/etc/caddy/Caddyfile")
        candidate=docker("run","--rm","--network","none","--entrypoint","cat",expected["web"],"/etc/caddy/Caddyfile")
        assert old==candidate,"CADDY_ROUTING_CHANGED"
    rollback=stage/"echo-image-rollback.json"
    rollback.write_text(json.dumps({"services":{names[s]:{"image":"echo-image-rollback-"+s+":pilot02","pull_policy":"never"} for s in ("api","web")}}))
    print("PREFLIGHT_OK — production healthy, rollback images verified; restarting only API and web",flush=True)
except Exception as e:
    print("DEPLOY_BLOCKED:",e,flush=True)
    sys.exit(1)
try:
    up(["-f",str(overlay)])
    if not wait_ready(expected): raise RuntimeError("NEW_RELEASE_HEALTH_FAILED")
    print("ECHO_IMAGE_DEPLOYED_DISABLED — API and web healthy; image generation disabled",flush=True)
except Exception as e:
    print("DEPLOY_FAILED:",e,"— restoring prior images",flush=True)
    try:
        up(["-f",str(rollback)])
        if not wait_ready(prior): raise RuntimeError("ROLLBACK_HEALTH_FAILED")
        print("ROLLBACK_OK",flush=True)
    except Exception as error:
        print("ROLLBACK_REQUIRES_ATTENTION:",error,flush=True)
    sys.exit(1)
