# Build from the pinned upstream source because the documented GHCR tag is unavailable.
FROM nvidia/cuda:12.8.1-runtime-ubuntu22.04
ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8 LC_ALL=C.UTF-8 UV_NO_CACHE=1
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates curl build-essential libsndfile1 libsndfile1-dev ffmpeg libffi-dev libssl-dev && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:0.10.4 /uv /uvx /bin/
WORKDIR /app
ARG ACE_REVISION=dce621408bee8c31b4fcf4811682eb9359e1bc94
RUN git init && git remote add origin https://github.com/ACE-Music/ACE-Step-1.5.git && git fetch --depth=1 origin "$ACE_REVISION" && git checkout --detach FETCH_HEAD && git submodule update --init --recursive --depth=1 && rm -rf .git
RUN uv python install 3.11 && uv sync --frozen --no-dev --python 3.11
RUN uv pip install --python /app/.venv/bin/python 'runpod>=1.7.7,<2'
ARG MODEL_REVISION=066d57904366d65ef77848d43eca198d3753aea9
RUN /app/.venv/bin/python -c "from huggingface_hub import snapshot_download; snapshot_download(repo_id='ACE-Step/Ace-Step1.5', revision='${MODEL_REVISION}', local_dir='/app/checkpoints',allow_patterns=['acestep-v15-turbo/*','vae/*','Qwen3-Embedding-0.6B/*','*.json','*.pt'])"
RUN /app/.venv/bin/python -c "from huggingface_hub import snapshot_download; snapshot_download(repo_id='ACE-Music/acestep-v15-base', revision='e432212', local_dir='/app/checkpoints/acestep-v15-base')"
COPY echo_editor.py /app/echo_editor.py
ENV ACESTEP_DEVICE=cuda ACESTEP_INIT_LLM=false ACESTEP_LM_BACKEND=pt HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 TOKENIZERS_PARALLELISM=false
COPY handler.py /app/echo_sound_handler.py
RUN /app/.venv/bin/python -c "import runpod, torch, soundfile; from acestep.handler import AceStepHandler; from acestep.inference import GenerationParams, GenerationConfig, generate_music"
HEALTHCHECK NONE
ENTRYPOINT ["/app/.venv/bin/python","-u","/app/echo_sound_handler.py"]
