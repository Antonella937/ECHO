"""Private RunPod worker for Echo Image. Model remains resident per worker."""
import base64
import io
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
    root = pathlib.Path("/runpod-volume/huggingface-cache/hub") / ("models--" + MODEL.replace("/", "--"))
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
    pipeline = load()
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
    with torch.inference_mode():
        result = pipeline(**args).images[0]
    update(job, "encoding", steps, steps)
    out = io.BytesIO()
    result.save(out, format="WEBP", quality=94, method=4)
    return {"imageBase64":base64.b64encode(out.getvalue()).decode("ascii"),
            "mimeType":"image/webp","model":MODEL,"steps":steps,
            "seconds":round(time.monotonic()-started,2),"width":width,"height":height}
if __name__ == "__main__":
    runpod.serverless.start({"handler":handler})
