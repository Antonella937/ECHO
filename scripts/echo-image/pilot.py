"""Isolated Echo Image benchmark. No production integrations or training."""
import argparse
import json
import time
from pathlib import Path

MODEL = "black-forest-labs/FLUX.2-klein-base-4B"
PROMPT = (
    "A new candid editorial photograph of the same fictional adult woman as the "
    "reference images. Preserve facial structure, freckles, piercings, hair and visible "
    "tattoo placement. Seated beside a cafe window in late afternoon, wearing a plain "
    "charcoal sleeveless top, hair loosely tied, looking slightly away, relaxed expression. "
    "Chest-up, eye-level, natural directional window light, rich detailed shadows, "
    "restrained warm-neutral colors, natural skin pores and hair strands, realistic "
    "exposure, gentle highlight rolloff, organic unretouched photographic texture. "
    "A new setting and pose, not a reproduction of a reference."
)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--refs", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--seed", type=int, default=2718)
    parser.add_argument("--steps", type=int, default=50)
    parser.add_argument("--control", action="store_true")
    args = parser.parse_args()
    import torch
    from PIL import Image, ImageOps
    from diffusers import Flux2KleinPipeline
    if not torch.cuda.is_available():
        raise SystemExit("CUDA GPU required")
    if not 1 <= args.steps <= 50:
        raise SystemExit("steps must be between 1 and 50")
    paths = sorted(p for p in args.refs.iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"})
    if not 1 <= len(paths) <= 3:
        raise SystemExit("Provide 1–3 authorized reference images")
    refs = []
    for path in paths:
        with Image.open(path) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((1024, 1024))
            refs.append(im)
    args.out.mkdir(parents=True, exist_ok=True)
    started = time.monotonic()
    torch.cuda.reset_peak_memory_stats()
    pipe = Flux2KleinPipeline.from_pretrained(MODEL, torch_dtype=torch.bfloat16)
    pipe.enable_model_cpu_offload()
    load_time = time.monotonic() - started
    results = []
    for label, images in [("with_references", refs)] + ([("without_references", None)] if args.control else []):
        begin = time.monotonic()
        kwargs = dict(prompt=PROMPT, width=768, height=1024, guidance_scale=4.0,
                      num_inference_steps=args.steps,
                      generator=torch.Generator(device="cuda").manual_seed(args.seed))
        if images is not None:
            kwargs["image"] = images
        result = pipe(**kwargs).images[0]
        target = args.out / (label + ".png")
        result.save(target)
        results.append({"file": target.name, "seconds": round(time.monotonic()-begin, 2),
                        "references": len(images or [])})
        print(json.dumps(results[-1]), flush=True)
    (args.out / "run.json").write_text(json.dumps({
        "model": MODEL, "seed": args.seed, "steps": args.steps,
        "resolution": [768, 1024], "guidance": 4.0,
        "gpu": torch.cuda.get_device_name(0),
        "peak_allocated_gib": round(torch.cuda.max_memory_allocated()/1024**3, 2),
        "load_seconds": round(load_time, 2), "results": results
    }, indent=2))
if __name__ == "__main__":
    main()
