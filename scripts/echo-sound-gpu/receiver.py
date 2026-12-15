"""Pilot-only RunPod WAV receiver. No production routing or automatic retries."""
import argparse
import base64
import hashlib
import hmac
import io
import json
import os
import re
import tempfile
import wave
from pathlib import Path

CHUNK = 384 * 1024
LIMIT = 50 * 1024 * 1024

def events(item):
    if isinstance(item, list):
        for entry in item:
            yield from events(entry)
    elif isinstance(item, dict):
        if "kind" in item:
            yield item
        elif "output" in item:
            yield from events(item["output"])
        elif "stream" in item:
            yield from events(item["stream"])
        elif item.get("status") in ("FAILED", "CANCELLED", "TIMED_OUT"):
            raise RuntimeError("GPU job failed")
        elif item.get("status") not in ("IN_QUEUE", "IN_PROGRESS", "COMPLETED"):
            raise ValueError("Unexpected stream packet")
    else:
        raise ValueError("Unexpected stream packet")

def receive(stream, destination, expected_duration):
    dest = Path(destination)
    if dest.exists():
        raise FileExistsError(dest)
    if not 15 <= expected_duration <= 180:
        raise ValueError("Invalid duration")
    sha = hashlib.sha256()
    size = count = 0
    manifest = None
    with tempfile.NamedTemporaryFile(dir=dest.parent, prefix=".echo-sound-", suffix=".wav", delete=False) as tmp:
        path = Path(tmp.name)
        try:
            for packet in stream:
                for event in events(packet):
                    kind = event["kind"]
                    if manifest is not None:
                        raise ValueError("Unexpected event after manifest")
                    if kind == "stage":
                        continue
                    if kind == "audio":
                        if type(event["index"]) is not int or event["index"] != count:
                            raise ValueError("Missing, duplicate or out-of-order audio chunk")
                        encoded = event["data"]
                        if not isinstance(encoded, str) or len(encoded) > 4 * ((CHUNK + 2) // 3):
                            raise ValueError("Oversize chunk")
                        raw = base64.b64decode(encoded, validate=True)
                        if not raw or len(raw) > CHUNK or size + len(raw) >= LIMIT:
                            raise ValueError("Invalid chunk size")
                        tmp.write(raw)
                        sha.update(raw)
                        size += len(raw)
                        count += 1
                    elif kind == "manifest":
                        manifest = event
                    else:
                        raise ValueError("Unknown event")
            if not manifest or not count or manifest["size"] != size or manifest["chunks"] != count:
                raise ValueError("Incomplete audio")
            if not hmac.compare_digest(sha.hexdigest(), manifest["sha256"]):
                raise ValueError("WAV checksum mismatch")
            tmp.flush()
            os.fsync(tmp.fileno())
            with wave.open(str(path), "rb") as wav:
                frames, rate = wav.getnframes(), wav.getframerate()
                if not frames or not rate or abs(frames/rate - expected_duration) >= 3:
                    raise ValueError("Unexpected WAV duration")
                frame_size = wav.getnchannels() * wav.getsampwidth()
                remaining = frames
                non_silent = False
                while remaining:
                    n = min(remaining, 16384)
                    data = wav.readframes(n)
                    if len(data) != n * frame_size:
                        raise ValueError("Truncated WAV frames")
                    if wav.getsampwidth() == 1:
                        non_silent |= any(b != 128 for b in data)
                    else:
                        non_silent |= any(data)
                    remaining -= n
                if not non_silent:
                    raise ValueError("Silent WAV")
            # Hard-link is atomic and refuses to overwrite an existing library file.
            os.link(path, dest)
            return {"bytes":size,"chunks":count,"sha256":sha.hexdigest(),"metrics":manifest.get("metrics",{})}
        finally:
            path.unlink(missing_ok=True)

def self_test():
    with tempfile.TemporaryDirectory() as td:
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setparams((1,2,48000,0,"NONE","not compressed"))
            w.writeframes(b"\x01\x00" * (48000*15))
        raw = buf.getvalue()
        chunks = [{"kind":"audio","index":i//CHUNK,"data":base64.b64encode(raw[i:i+CHUNK]).decode()} for i in range(0,len(raw),CHUNK)]
        manifest = {"kind":"manifest","size":len(raw),"sha256":hashlib.sha256(raw).hexdigest(),"chunks":len(chunks)}
        cases = [
            (chunks+[manifest], True),
            ([{"output":x} for x in chunks+[manifest]], True),
            (chunks, False),
            (chunks[1:]+[manifest], False),
            (chunks[:1]+chunks+[manifest], False),
            (chunks+[dict(manifest,sha256="0"*64)], False),
            (chunks+[dict(manifest,size=1)], False),
        ]
        for i,(packets,ok) in enumerate(cases):
            p=Path(td)/f"test-{i}.wav"
            try:
                receive(packets,p,15)
            except (ValueError,RuntimeError):
                assert not ok and not p.exists()
            else:
                assert ok and p.read_bytes()==raw
        print(f"{len(cases)}/{len(cases)} offline transfer tests passed")

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--self-test",action="store_true")
    args=parser.parse_args()
    if args.self_test:
        self_test()
    else:
        parser.error("Pilot library only; call receive() with a RunPod stream.")
