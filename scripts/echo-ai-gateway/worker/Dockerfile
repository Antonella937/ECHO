FROM runpod/pytorch:3.1.0-cu1281-torch280-ubuntu2404
WORKDIR /opt/echo-worker
ENV HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 PYTHONUNBUFFERED=1 ECHO_MODEL_ROOT=/workspace
COPY scripts/echo-ai-gateway/worker/requirements.txt ./requirements.txt
RUN python -m pip install --no-cache-dir -r requirements.txt && python -m pip check
COPY scripts/frank-a10-worker.py ./frank-a10-worker.py
COPY scripts/echo-ai-gateway/worker/frank_serverless.py ./frank_serverless.py
CMD ["python","-u","frank_serverless.py"]
