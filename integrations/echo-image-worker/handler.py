"""Private RunPod worker for Echo Image. Model remains resident per worker."""
import base64
import io
import hashlib
import re
import threading
import math
import json
import os
import pathlib
import time
import warnings

import runpod
import torch
from PIL import Image, ImageOps
from diffusers import Flux2KleinPipeline

BASE = "black-forest-labs/FLUX.2-klein-base-4B"
FAST = "black-forest-labs/FLUX.2-klein-4B"
MODEL = os.getenv("ECHO_IMAGE_MODEL", BASE)
if MODEL not in (BASE, FAST):
    raise RuntimeError("Unsupported model")
Image.MAX_IMAGE_PIXELS = 24_000_000
warnings.simplefilter("error", Image.DecompressionBombWarning)

def model_path():
    root = pathlib.Path(os.getenv("HF_HUB_CACHE", "/runpod-volume/echo-image/hf-cache/hub")) / ("models--" + MODEL.replace("/", "--"))
    ref = root / "refs/main"
    if ref.is_file():
        rev = ref.read_text().strip()
        if rev.isalnum():
            snap = root / "snapshots" / rev
            if (snap / "model_index.json").is_file():
                return str(snap)
    # Preloaded local image or regular HF cache can be used instead.
    return os.getenv("ECHO_IMAGE_MODEL_PATH", MODEL)

pipe = None
pipeline_lock = threading.Lock()
ADAPTER_ROOT = pathlib.Path(os.getenv("ECHO_IMAGE_ADAPTER_ROOT", "/runpod-volume/echo-training/adapters"))
ID_PATTERN = re.compile(r"[a-z][a-z0-9_]{0,63}")

def resolve_adapters(requested):
    """Only approved, versioned, integrity-checked local adapters. No user paths."""
    if not isinstance(requested, dict) or set(requested) - {"identity", "style"}:
        raise ValueError("INVALID_ADAPTER_SELECTION")
    if not requested:
        return []
    if MODEL != BASE:
        raise ValueError("ADAPTER_REQUIRES_BASE")
    root = ADAPTER_ROOT.resolve()
    manifest = json.loads((root / "registry.json").read_text())
    if manifest.get("version") != 1 or not isinstance(manifest.get("adapters"), dict):
        raise ValueError("INVALID_ADAPTER_REGISTRY")
    selected = []
    for kind in ("identity", "style"):
        if kind not in requested:
            continue
        key = requested[kind]
        if not isinstance(key, str) or not ID_PATTERN.fullmatch(key):
            raise ValueError("INVALID_ADAPTER_ID")
        item = manifest["adapters"].get(key)
        if not isinstance(item, dict) or item.get("approved") is not True or item.get("kind") != kind or item.get("model") != BASE:
            raise ValueError("ADAPTER_NOT_APPROVED")
        filename = item.get("file")
        if not isinstance(filename, str) or filename != key + ".safetensors":
            raise ValueError("INVALID_ADAPTER_FILE")
        path = (root / filename).resolve()
        if path.parent != root or not path.is_file() or path.stat().st_size > 2_000_000_000:
            raise ValueError("ADAPTER_FILE_UNAVAILABLE")
        expected = item.get("sha256")
        if not isinstance(expected, str) or not re.fullmatch(r"[0-9a-f]{64}", expected):
            raise ValueError("INVALID_ADAPTER_DIGEST")
        digest = hashlib.sha256()
        with path.open("rb") as stream:
            for block in iter(lambda: stream.read(1024*1024), b""):
                digest.update(block)
        if digest.hexdigest() != expected:
            raise ValueError("ADAPTER_INTEGRITY_FAILED")
        weight = item.get("weight")
        trigger = item.get("trigger")
        if type(weight) not in (int, float) or not math.isfinite(weight) or not 0 < weight <= 1.5:
            raise ValueError("INVALID_ADAPTER_WEIGHT")
        if not isinstance(trigger, str) or not ID_PATTERN.fullmatch(trigger):
            raise ValueError("INVALID_ADAPTER_TRIGGER")
        selected.append((kind, key, path, float(weight), trigger))
    return selected

def generate_with_adapters(args, selected):
    """Serialize all requests and always remove adapters before serving another job."""
    global pipe
    with pipeline_lock:
        pipeline = load()
        try:
            if selected:
                for kind, key, path, weight, trigger in selected:
                    pipeline.load_lora_weights(str(path.parent), weight_name=path.name, adapter_name=kind, local_files_only=True)
                pipeline.set_adapters([x[0] for x in selected], adapter_weights=[x[3] for x in selected])
                args = dict(args, prompt=", ".join([x[4] for x in selected] + [args["prompt"]]))
            with torch.inference_mode():
                return pipeline(**args).images[0]
        finally:
            if selected:
                try:
                    pipeline.unload_lora_weights()
                except Exception:
                    # Fail the job and discard a potentially contaminated pipeline.
                    pipe = None
                    raise
def load():
    global pipe
    if pipe is None:
        pipe = Flux2KleinPipeline.from_pretrained(model_path(), torch_dtype=torch.bfloat16)
        if torch.cuda.get_device_properties(0).total_memory >= 23 * 1024**3:
            pipe.to("cuda")
        else:
            pipe.enable_model_cpu_offload()
        pipe.set_progress_bar_config(disable=True)
    return pipe

def update(job, stage, step=0, total=0):
    runpod.serverless.progress_update(job, json.dumps({"stage":stage,"step":step,"total":total}))

def handler(job):
    data = job.get("input") or {}
    prompt = data.get("prompt")
    refs = data.get("references", [])
    mode = data.get("mode", "preview")
    if not isinstance(prompt, str) or not 3 <= len(prompt.strip()) <= 14000:
        raise ValueError("INVALID_PROMPT")
    if not isinstance(refs, list) or not 0 <= len(refs) <= 4 or mode not in ("preview", "studio"):
        raise ValueError("INVALID_INPUT")
    if data.get("referenceAuthorization") != "owner-authorized-v1":
        raise ValueError("REFERENCE_AUTHORIZATION_REQUIRED")
    seed = data.get("seed", 2718)
    if type(seed) is not int or not 0 <= seed <= 2**32-1:
        raise ValueError("INVALID_SEED")
    if MODEL == FAST and mode == "studio":
        raise ValueError("STUDIO_REQUIRES_BASE")
    steps = 4 if MODEL == FAST else (50 if mode == "studio" else 24)
    width, height = (768, 1024) if mode == "studio" else (640, 832)
    max_ref = 768 if mode == "studio" else 512
    update(job, "preparing")
    images = []
    total_bytes = 0
    for ref in refs:
        if not isinstance(ref, str) or len(ref) > 20_000_000:
            raise ValueError("INVALID_REFERENCE")
        raw = base64.b64decode(ref, validate=True)
        total_bytes += len(raw)
        if total_bytes > 40_000_000:
            raise ValueError("REFERENCE_LIMIT")
        with Image.open(io.BytesIO(raw)) as im:
            if im.format not in ("PNG","JPEG","WEBP"):
                raise ValueError("INVALID_REFERENCE_TYPE")
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((max_ref,max_ref), Image.Resampling.LANCZOS)
            images.append(im.copy())
    update(job, "loading", 0, steps)
    selected = resolve_adapters(data.get("adapters", {}))
    started = time.monotonic()
    def step_callback(_pipe, i, _t, kw):
        if i == 0 or (i+1) % 2 == 0 or i+1 == steps:
            update(job, "generating", i+1, steps)
        return kw
    update(job, "generating", 0, steps)
    args = dict(prompt=prompt, width=width, height=height, num_inference_steps=steps,
                guidance_scale=1.0 if MODEL == FAST else 4.0,
                generator=torch.Generator(device="cuda").manual_seed(seed),
                callback_on_step_end=step_callback)
    if images:
        args["image"] = images
    result = generate_with_adapters(args, selected)
    update(job, "encoding", steps, steps)
    out = io.BytesIO()
    result.save(out, format="WEBP", quality=94, method=4)
    return {"imageBase64":base64.b64encode(out.getvalue()).decode("ascii"),
            "mimeType":"image/webp","model":MODEL,"steps":steps,
            "seconds":round(time.monotonic()-started,2),"width":width,"height":height,
            "adapters":[x[1] for x in selected]}
if __name__ == "__main__":
    runpod.serverless.start({"handler":handler})
