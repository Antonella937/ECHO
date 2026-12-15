#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ "$(id -un)" == echoadmin ]] || { echo "Run as echoadmin (not root)."; exit 1; }
root="$HOME/echo-sound-lab"
worker="$root/studio-worker.py"
backup="$root/studio-worker.cpu.py"
dest="$root/gpu-backend"
base=https://raw.githubusercontent.com/Antonella937/ECHO/50002b25fe66bff049690d8e7fe3508f201e899a/scripts/echo-sound-gpu
[[ "$(sha256sum "$worker" | cut -d' ' -f1)" == b1bcd2d58c49788b9960c0c6e7ffb36037301a45a3a0d24e2ed254cbd892b9fe ]] || { echo "Original worker changed; stop and review."; exit 1; }
[[ ! -e "$backup" && ! -e "$dest" ]] || { echo "Existing GPU installation or backup; stop and review."; exit 1; }
systemctl is-active --quiet echo-sound-studio.service
stage="$(mktemp -d "$root/.gpu-install.XXXXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
chmod 700 "$stage"
mkdir -m 700 "$stage/backend"
for f in receiver.py studio-gpu-worker.py; do
  curl -fsS "$base/$f" -o "$stage/backend/$f"
done
curl -fsS "$base/studio-router.py" -o "$stage/router.py"
python3 -m py_compile "$stage/router.py" "$stage/backend/"*.py
python3 "$stage/backend/receiver.py" --self-test
python3 - "$stage/router.py" <<'PY'
import importlib.util,sys
spec=importlib.util.spec_from_file_location("router",sys.argv[1])
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
assert m.backend({"instrumental":True})=="gpu"
assert m.backend({"instrumental":False})=="gpu"
assert m.backend({"vocalSingerId":"test"})=="cpu"
assert m.backend({"vocalDescription":"test"})=="cpu"
assert m.backend({},True)=="cpu"
print("5/5 routing tests passed")
PY
python3 - "$stage/backend" <<'PY'
import getpass,json,os,sys
from pathlib import Path
from urllib.request import Request,urlopen
p=Path(sys.argv[1])
endpoint="ap1md7qt7aqd2y"
key=getpass.getpass("ECHO-SOUND API key (hidden): ").strip()
if not key or any(c.isspace() for c in key): raise SystemExit("Invalid key")
try:
    req=Request("https://api.runpod.ai/v2/"+endpoint+"/health",headers={"Authorization":"Bearer "+key})
    with urlopen(req,timeout=15) as r:
        data=json.load(r)
    if "jobs" not in data or "workers" not in data: raise ValueError()
except Exception:
    raise SystemExit("Endpoint authorization failed; no production changes.")
fd=os.open(p/"api.key",os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
with os.fdopen(fd,"w") as f:f.write(key+"\n")
(p/"endpoint").write_text(endpoint+"\n")
print("Endpoint authorization verified")
PY
python3 - "$root/studio-jobs" <<'PY'
import json,sys
from pathlib import Path
count=0
for p in Path(sys.argv[1]).glob("*/job.json"):
    d=json.loads(p.read_text())
    count+=d.get("status") in ("queued","running")
if count:raise SystemExit(f"{count} active jobs; no production changes. Finish/cancel them before rerunning.")
print("No active music jobs")
PY
[[ "$(sha256sum "$worker" | cut -d' ' -f1)" == b1bcd2d58c49788b9960c0c6e7ffb36037301a45a3a0d24e2ed254cbd892b9fe ]]
cp -p "$worker" "$stage/original"
cp -p "$worker" "$stage/next"
cat "$stage/router.py" > "$stage/next"
mv -T -- "$stage/backend" "$dest"
mv -T -- "$stage/original" "$backup"
mv -T -- "$stage/next" "$worker"
systemctl is-active --quiet echo-sound-studio.service
echo "GPU ROUTER INSTALLED. Standard jobs use RunPod; Vocal DNA stays local."
echo "Existing queue and library unchanged. No daemon restart needed."
echo "Manual CPU mode: touch $dest/cpu-only"
echo "Reenable GPU: rm $dest/cpu-only"
