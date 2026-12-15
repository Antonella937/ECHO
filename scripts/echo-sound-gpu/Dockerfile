FROM ghcr.io/ace-step/ace-step-1.5:0.1.8
WORKDIR /app
RUN uv pip install --python /app/.venv/bin/python 'runpod>=1.7.7,<2'
ARG MODEL_REVISION=066d57904366d65ef77848d43eca198d3753aea9
RUN /app/.venv/bin/python -c "from huggingface_hub import snapshot_download; snapshot_download(repo_id='ACE-Step/Ace-Step1.5', revision='${MODEL_REVISION}', local_dir='/app/checkpoints',allow_patterns=['acestep-v15-turbo/*','vae/*','Qwen3-Embedding-0.6B/*','*.json','*.pt'])"
ENV ACESTEP_DEVICE=cuda ACESTEP_INIT_LLM=false ACESTEP_LM_BACKEND=pt HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1
COPY handler.py /app/echo_sound_handler.py
RUN /app/.venv/bin/python -c "import runpod, torch, soundfile; from acestep.handler import AceStepHandler; from acestep.inference import GenerationParams, GenerationConfig, generate_music"
HEALTHCHECK NONE
ENTRYPOINT ["/app/.venv/bin/python","-u","/app/echo_sound_handler.py"]
