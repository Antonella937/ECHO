FROM runpod/pytorch:3.1.0-cu1281-torch280-ubuntu2404
WORKDIR /app
# Reuse the base image's CUDA-enabled Torch without attempting to uninstall
# Debian-managed Python libraries from the system interpreter.
RUN python -m venv --system-site-packages /opt/echo-image-venv
ENV PATH="/opt/echo-image-venv/bin:$PATH" PYTHONUNBUFFERED=1
COPY requirements.txt .
RUN python -m pip install --no-cache-dir -r requirements.txt
COPY handler.py .
RUN python -c "import torch, runpod; from diffusers import Flux2KleinPipeline; assert torch.version.cuda; assert hasattr(runpod.serverless, 'progress_update')"
CMD ["python","-u","handler.py"]
