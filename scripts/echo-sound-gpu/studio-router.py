"""Production routing only. CPU worker remains intact; no implicit retries."""
import json, os, re, stat, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
GPU = ROOT / "gpu-backend"
CPU = ROOT / "studio-worker.cpu.py"

def backend(job, manual_cpu=False):
    # Never send a stored Vocal DNA reference to the remote endpoint in this phase.
    if manual_cpu or job.get("vocalSingerId") or job.get("vocalDescription"):
        return "cpu"
    return "gpu"

def main():
    if len(sys.argv) != 2:
        raise SystemExit("Expected one job directory")
    job = Path(sys.argv[1]).resolve()
    if job.parent != (ROOT / "studio-jobs").resolve():
        raise SystemExit("Invalid job directory")
    d = json.loads((job / "job.json").read_text())
    if backend(d, (GPU / "cpu-only").exists() or (job / "reference.wav").exists()) == "cpu":
        os.execv(sys.executable, [sys.executable, "-u", str(CPU), str(job)])
    keyfile = GPU / "api.key"
    st = keyfile.stat()
    if not stat.S_ISREG(st.st_mode) or st.st_uid != os.getuid() or st.st_mode & 0o077:
        raise SystemExit("Invalid GPU credential permissions")
    key = keyfile.read_text().strip()
    endpoint = (GPU / "endpoint").read_text().strip()
    if not key or not re.fullmatch(r"[A-Za-z0-9_-]+", endpoint):
        raise SystemExit("Invalid GPU configuration")
    env = dict(os.environ, RUNPOD_API_KEY=key, ECHO_SOUND_RUNPOD_ENDPOINT=endpoint)
    env.pop("ECHO_SOUND_GPU_ALLOW_VOCAL", None)
    os.execve(sys.executable, [sys.executable, "-u", str(GPU / "studio-gpu-worker.py"), str(job)], env)

if __name__ == "__main__":
    main()
