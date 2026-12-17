#!/usr/bin/env python3
"""Prepare candidate images and a private compose override; never start services."""
from pathlib import Path
import json, os, re, subprocess, sys
home=Path.home()
stage=Path(sys.argv[1]).resolve()
assert stage.parent==home and stage.name.startswith("echo-image-stage-")
source=stage/"validation-source"
assert (source/"deploy/self-hosted/Dockerfile").is_file()
envfile=home/"echo-private/echo-image.env"
cfg=dict(x.split("=",1) for x in envfile.read_text().splitlines() if "=" in x)
assert cfg.get("ECHO_IMAGE_RUNPOD_KEY") and re.fullmatch(r"user_[A-Za-z0-9]+",cfg["ECHO_IMAGE_GENERATION_ALLOWED_USER_IDS"])
for k in ("ECHO_PAID_IMAGE_GENERATION_ENABLED","ECHO_IMAGE_PROVIDER_CONTRACT_VERIFIED","ECHO_IMAGE_RUNPOD_POLICY_VERIFIED"):
    assert cfg[k]=="false",k
os.umask(0o077)
def docker(*args):
    p=subprocess.run(["sudo","docker",*args],capture_output=True,text=True)
    if p.returncode:
        raise RuntimeError("DOCKER_CHECK_FAILED: "+args[0]+" (details withheld to protect secrets)")
    return p.stdout
def current(service):
    ids=docker("ps","--filter","label=com.docker.compose.service="+service,"--format","{{.ID}}").splitlines()
    matches=[]
    for id in ids:
        c=json.loads(docker("inspect",id))[0]
        if c["Config"]["Labels"].get("com.docker.compose.project")=="echo-recovery": matches.append(c)
    assert len(matches)==1,"Expected one running echo-recovery "+service
    return matches[0]
try:
    api,web=current("api"),current("web")
    labels=api["Config"]["Labels"]
    files=labels["com.docker.compose.project.config_files"].split(",")
    work=labels["com.docker.compose.project.working_dir"]
    cmd=["compose","--project-directory",work,"-p","echo-recovery"]
    for ef in labels.get("com.docker.compose.project.environment_file","").split(","):
        if ef: cmd.extend(["--env-file",ef])
    for f in files: cmd.extend(["-f",f])
    model=json.loads(docker(*cmd,"config","--format","json"))
    services=model["services"]
    args={}
    running_env=dict(x.split("=",1) for x in api["Config"]["Env"] if "=" in x)
    for service in ("api","web"):
        b=services[service].get("build") or {}
        if isinstance(b,dict):
            for k,v in (b.get("args") or {}).items():
                if k in ("VITE_CLERK_PUBLISHABLE_KEY","VITE_CLERK_PROXY_URL") and v:
                    if k in args and args[k]!=v: raise RuntimeError("CLERK_BUILD_ARGS_CONFLICT")
                    args[k]=v
    key=args.get("VITE_CLERK_PUBLISHABLE_KEY") or running_env.get("VITE_CLERK_PUBLISHABLE_KEY") or running_env.get("CLERK_PUBLISHABLE_KEY")
    if not key or not key.startswith(("pk_live_","pk_test_")): raise RuntimeError("CLERK_PUBLIC_BUILD_KEY_NOT_FOUND")
    args["VITE_CLERK_PUBLISHABLE_KEY"]=key
    if "VITE_CLERK_PROXY_URL" not in args and running_env.get("VITE_CLERK_PROXY_URL"):
        args["VITE_CLERK_PROXY_URL"]=running_env["VITE_CLERK_PROXY_URL"]
    # Never print resolved Compose or environment. Check that staging backups still
    # correspond to the source tree; do not silently apply a stale patch.
    for p in (stage/"original").rglob("*"):
        if p.is_file():
            original=home/"echo-recovery-src"/p.relative_to(stage/"original")
            assert original.is_file() and original.read_bytes()==p.read_bytes(),"SOURCE_CHANGED: "+str(p.relative_to(stage/"original"))
    print("COMPOSE_LAYERS",len(files),flush=True)
    print("CLERK_BUILD_CONFIG_OK",flush=True)
    for service,c in (("api",api),("web",web)):
        docker("image","tag",c["Image"],"echo-image-rollback-"+service+":pilot02")
    print("ROLLBACK_IMAGES_TAGGED",flush=True)
    buildargs=[item for k,v in args.items() for item in ("--build-arg",k+"="+v)]
    for service in ("api","web"):
        subprocess.run(["sudo","docker","build","--target",service,"-t","echo-image-candidate-"+service+":pilot02","-f",str(source/"deploy/self-hosted/Dockerfile"),*buildargs,str(source)],check=True)
    overlay=stage/"echo-image-release.json"
    overrides={k:v for k,v in cfg.items() if k!="ECHO_IMAGE_RUNPOD_KEY"}
    # The secret is supplied by a private env file. Refuse a competing explicit
    # variable rather than accidentally using a stale provider credential.
    assert "ECHO_IMAGE_RUNPOD_KEY" not in (services["api"].get("environment") or {}),"EXISTING_KEY_OVERRIDE"
    overlay.write_text(json.dumps({"services":{"api":{"image":"echo-image-candidate-api:pilot02","pull_policy":"never","env_file":[str(envfile)],"environment":overrides},"web":{"image":"echo-image-candidate-web:pilot02","pull_policy":"never"}}},indent=2))
    overlay.chmod(0o600)
    checked=json.loads(docker(*cmd,"-f",str(overlay),"config","--format","json"))
    e=checked["services"]["api"]["environment"]
    assert e["ECHO_IMAGE_RUNPOD_KEY"]==cfg["ECHO_IMAGE_RUNPOD_KEY"]
    for k in ("ECHO_PAID_IMAGE_GENERATION_ENABLED","ECHO_IMAGE_PROVIDER_CONTRACT_VERIFIED","ECHO_IMAGE_RUNPOD_POLICY_VERIFIED"): assert str(e[k]).lower()=="false"
    for s in ("api","web"): assert checked["services"][s]["image"]=="echo-image-candidate-"+s+":pilot02"
    # Keep only command options and image IDs, not the resolved environment.
    (stage/"release-plan.json").write_text(json.dumps({"compose":cmd,"overlay":str(overlay),"previous":{"api":api["Image"],"web":web["Image"]}},indent=2))
    print("RELEASE_CANDIDATES_READY")
    print("No service restarted. Image generation remains disabled in the candidate.")
except Exception as e:
    print("RELEASE_BLOCKED:",str(e))
    sys.exit(1)
