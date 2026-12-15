"""ECHO Sound GPU adapter. Existing daemon owns queue and scoped job directories."""
import base64, json, os, re, signal, sys, time
from pathlib import Path
from urllib.request import Request, urlopen
from receiver import receive, events
from repaint_local import payload_for, splice

class Cancelled(Exception): pass

def atomic(path, value):
    temp = path.with_name(path.name + ".tmp")
    temp.write_text(value)
    temp.replace(path)

class RunPod:
    def __init__(self, endpoint, key):
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", endpoint) or not key:
            raise ValueError("Missing GPU configuration")
        self.base = "https://api.runpod.ai/v2/" + endpoint
        self.key = key
    def request(self, path, payload=None):
        data = None if payload is None else json.dumps(payload).encode()
        req = Request(self.base + path, data=data, headers={
            "Authorization": "Bearer " + self.key, "Content-Type": "application/json",
            "Accept": "application/json"})
        with urlopen(req, timeout=20) as res:
            body = res.read(16 * 1024 * 1024 + 1)
            if len(body) > 16 * 1024 * 1024: raise ValueError("Oversized API response")
            return json.loads(body)

def run(job, client, timeout=900):
    d = json.loads((job/"job.json").read_text())
    if (job/"cancel").exists(): raise Cancelled()
    payload = {k:d[k] for k in ("duration","bpm","instrumental","caption","lyrics","keyscale")}
    if d.get("sourceId"):
        if d.get("vocalSingerId"): raise ValueError("Separate vocal reference unsupported in Repaint")
        payload.update(payload_for(job,d))
    if d.get("vocalSingerId"):
        if os.environ.get("ECHO_SOUND_GPU_ALLOW_VOCAL") != "1":
            raise ValueError("GPU vocal transfer not enabled")
        ref = job/"reference.wav"
        if not 0 < ref.stat().st_size <= 2880100: raise ValueError("Invalid reference")
        payload["reference_b64"] = base64.b64encode(ref.read_bytes()).decode("ascii")
        payload["vocalDescription"] = d.get("vocalDescription","")
    if (job/"audio.wav").exists() or (job/"gpu-request.json").exists():
        raise ValueError("Job already submitted or completed")
    atomic(job/"stage","loading")
    # Record intent before POST; no retries of ambiguous submissions.
    atomic(job/"gpu-request.json",json.dumps({"status":"submitting"}))
    jid = None
    started = time.monotonic()
    def stop(*_): raise Cancelled()
    old = signal.signal(signal.SIGTERM,stop)
    try:
        ans = client.request("/run",{"input":payload})
        jid = ans.get("id")
        if not isinstance(jid,str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}",jid):
            jid = None
            raise ValueError("Missing GPU job ID")
        atomic(job/"gpu-request.json",json.dumps({"id":jid,"status":"submitted"}))
        def stream():
            while True:
                if (job/"cancel").exists() or time.monotonic()-started > timeout: raise Cancelled()
                packet = client.request("/stream/"+jid)
                if isinstance(packet,dict):
                    status = packet.get("status")
                    if status in ("FAILED","CANCELLED","TIMED_OUT"): raise RuntimeError("GPU job failed")
                    # RunPod returns a stream list or a status envelope.
                    entries = list(events(packet))
                elif isinstance(packet,list):
                    status = None
                    entries = list(events(packet))
                else: raise ValueError("Unexpected stream")
                for entry in entries:
                    if entry.get("kind") == "stage":
                        stage = entry.get("stage")
                        if stage in ("loading","generating","transferring"):
                            atomic(job/"stage",stage)
                    yield entry
                if any(e.get("kind") == "manifest" for e in entries): break
                if status == "COMPLETED" and not entries: raise ValueError("Missing final manifest")
                if not entries:
                    state = client.request("/status/"+jid).get("status")
                    if state in ("FAILED","CANCELLED","TIMED_OUT"): raise RuntimeError("GPU job failed")
                    # Allow stream drain after completion; bounded by timeout.
                    time.sleep(1)
        result = receive(stream(),job/"audio.wav",d["duration"])
        metrics = dict(result["metrics"],backend="runpod",sha256=result["sha256"],
                       bytes=result["bytes"],chunks=result["chunks"],
                       totalSeconds=round(time.monotonic()-started,2))
        if (job/"cancel").exists(): raise Cancelled()
        if d.get("sourceId"):
            metrics["transportSha256"]=metrics["sha256"]
            metrics.update(splice(job/"source.wav",job/"audio.wav",job/"audio.wav",d["repaintStart"],d["repaintEnd"]))
            metrics["mode"]="repaint"
        atomic(job/"metrics.json",json.dumps(metrics))
        atomic(job/"gpu-request.json",json.dumps({"id":jid,"status":"completed"}))
        atomic(job/"stage","complete")
    except BaseException:
        if jid:
            try: client.request("/cancel/"+jid,{})
            except Exception: pass
        (job/"audio.wav").unlink(missing_ok=True)
        (job/"metrics.json").unlink(missing_ok=True)
        raise
    finally:
        signal.signal(signal.SIGTERM,old)

if __name__ == "__main__":
    run(Path(sys.argv[1]),RunPod(os.environ["ECHO_SOUND_RUNPOD_ENDPOINT"],os.environ["RUNPOD_API_KEY"]))
