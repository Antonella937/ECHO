# Echo Image — isolated pilot 01

This branch does not change Frank, Echo Sound, production ECHO or any existing endpoint.
Only use authorized reference images. Keep references and results out of Git (this repository is public).

## RunPod private GPU Pod
Use a PyTorch CUDA image, one GPU with 24 GB VRAM or more, and sufficient persistent storage for model weights and output. Check price and free storage before starting. Use a separate working directory or volume, never overwrite Frank or Sound data.
Upload the private pilot ZIP through JupyterLab or SSH. Alternatively upload just the three reference images to /workspace/echo-image/refs.

```bash
cd /workspace
git clone -b feat/echo-image-pilot https://github.com/Antonella937/ECHO.git echo-image-code
cd echo-image-code
export HF_HOME=/workspace/echo-image/hf-cache
python -m pip install -U diffusers transformers accelerate safetensors pillow
python scripts/echo-image/pilot.py --refs /workspace/echo-image/refs --out /workspace/echo-image/results --control
```

If Flux2KleinPipeline is unavailable, install the current official Diffusers version from its repository. If HF requests license acceptance or authentication, use the official Hugging Face login flow, never commit the token.

Review both images and run.json; stop the GPU after the test. Storage may continue billing. No publication is automated. The model card is https://huggingface.co/black-forest-labs/FLUX.2-klein-base-4B.

## Acceptance
Assess facial identity, freckles/piercings, visible tattoos, natural texture, color, lighting, and novel composition, comparing the same seed with and without references. No training until baseline passes. Next: independent style LoRA and character references, then private serverless worker and ECHO integration. Respect provider policies and consent/likeness rights.
