#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ "$(id -un)" == echoadmin ]] || { echo "Run as echoadmin, not root."; exit 1; }
base=https://raw.githubusercontent.com/Antonella937/ECHO/58223fcf727a2a22a36d9eac8d31d0c9c5255339/scripts/echo-sound-gpu
work="$(mktemp -d "$HOME/echo-sound-gpu-smoke.XXXXXXXX")"
curl -fsS "$base/receiver.py" -o "$work/receiver.py"
curl -fsS "$base/studio-gpu-worker.py" -o "$work/studio-gpu-worker.py"
python3 "$work/receiver.py" --self-test
export ECHO_SOUND_RUNPOD_ENDPOINT=ap1md7qt7aqd2y
if [[ -z "${RUNPOD_API_KEY:-}" ]]; then
  read -rsp 'RunPod API key (hidden): ' RUNPOD_API_KEY
  printf '\n'
fi
[[ -n "$RUNPOD_API_KEY" ]] || { echo "No key; no GPU request submitted."; exit 1; }
export RUNPOD_API_KEY
mkdir "$work/job"
printf '%s' '{"duration":15,"bpm":120,"instrumental":true,"caption":"Instrumental alternative metal, tight drums and distorted guitar, no vocals","lyrics":"","keyscale":"A minor"}' > "$work/job/job.json"
python3 "$work/studio-gpu-worker.py" "$work/job"
unset RUNPOD_API_KEY
python3 - "$work/job" <<'PY'
import sys,json,wave
from pathlib import Path
p=Path(sys.argv[1])
with wave.open(str(p/'audio.wav'),'rb') as f:
 print('WAV seconds:',f.getnframes()/f.getframerate())
print((p/'metrics.json').read_text())
print('Saved private test:',p/'audio.wav')
PY
echo "Smoke test completed. Production has NOT been changed."
