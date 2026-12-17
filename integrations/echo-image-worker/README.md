# Echo Image optimized worker (private pilot)
Do not send images until the owner approves the reference transfer, the provider's policies are verified, budget gates are configured, and the endpoint is secured. Do not use this to evade moderation or likeness restrictions. No credentials or character images belong in this public repository.

Build a custom container from this directory. Use FLUX.2 Klein Base 4B with cached models, one worker maximum, minimum zero, FlashBoot if supported, idle timeout 30–60 seconds, execution timeout 300 seconds. Prefer 24 GB or more; direct CUDA is not yet benchmarked. The cache path is resolved using RunPod's documented Hugging Face cache layout. Pin dependency versions and container digest after validation. No fallback to other providers.

Preview is 640x832, 24 steps with 512px references, Studio is 768x1024, 50 steps and 768px references. Distilled Klein 4B is optional via a separate worker configured with ECHO_IMAGE_MODEL, 4 steps, guidance 1; do not assume style adapters or fidelity transfer. Measure quality and latency before enabling. The existing Base model remains the quality reference.

Worker sends stage and denoising step progress, returns WebP with dimensions and measured inference time, and reuses the pipeline during worker lifetime. Output is only a private job result; not published to a feed. No live GPU benchmark has been run for these changes.
