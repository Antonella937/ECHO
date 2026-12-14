"""Serverless adapter for exact Frank A10. No ECHO credentials or direct data access."""
import importlib.util, pathlib, threading, json, os
from http.server import HTTPServer
import urllib.request

VERSION="a10-44f5180a"
ROOT=pathlib.Path(os.environ.get("ECHO_MODEL_ROOT","/runpod-volume"))
BASE=ROOT/"echo-mind/qwen35-v3/official-checkpoint"
ADAPTER=ROOT/"echo-mind/qwen35-v32-prep/results-frank-final-a-01/checkpoint-010"
SHA="44f5180add87a60ff6ffe5ec29438bc72cb9efb0f532218d827d8b03676bff7d"

def validate(job):
    if not isinstance(job,dict): raise ValueError("INVALID_JOB")
    p=job.get("input")
    if not isinstance(p,dict) or set(p)!={"engine","version","request_id","payload"}: raise ValueError("INVALID_JOB")
    if p["engine"]!="frank" or p["version"]!=VERSION: raise ValueError("UNSUPPORTED_ENGINE_VERSION")
    if not isinstance(p["request_id"],str) or len(p["request_id"])!=32 or any(c not in "0123456789abcdef" for c in p["request_id"]): raise ValueError("INVALID_REQUEST_ID")
    data=p["payload"]
    if not isinstance(data,dict) or not set(data)<= {"model","messages","max_tokens","stream"}: raise ValueError("INVALID_PAYLOAD")
    if data.get("model")!="frank-a10" or data.get("stream",False) is not False: raise ValueError("INVALID_MODEL")
    messages=data.get("messages")
    if not isinstance(messages,list) or len(messages)!=2: raise ValueError("INVALID_MESSAGES")
    for msg,role in zip(messages,("system","user")):
        if not isinstance(msg,dict) or set(msg)!={"role","content"} or msg["role"]!=role or not isinstance(msg["content"],str): raise ValueError("INVALID_MESSAGES")
    cap=data.get("max_tokens",512)
    if type(cap) is not int or not 1<=cap<=512: raise ValueError("INVALID_TOKEN_LIMIT")
    if len(json.dumps(data,ensure_ascii=False).encode())>160000: raise ValueError("PAYLOAD_LIMIT")
    return data

class FrankRuntime:
    def __init__(self):
        self.server=None
        self.lock=threading.Lock()
    def start(self):
        spec=importlib.util.spec_from_file_location("a10",pathlib.Path(__file__).with_name("frank-a10-worker.py"))
        a10=importlib.util.module_from_spec(spec); spec.loader.exec_module(a10)
        if a10.EXPECTED_SHA!=SHA: raise RuntimeError("WORKER_ARTIFACT_MISMATCH")
        if not (BASE/'model.safetensors.index.json').is_file() or not (ADAPTER/'adapter_model.safetensors').is_file():
            raise RuntimeError('PERSISTENT_MODEL_NOT_MOUNTED')
        model,tokenizer=a10.load(BASE,ADAPTER)
        self.server=HTTPServer(("127.0.0.1",0),a10.create_handler(model,tokenizer))
        threading.Thread(target=self.server.serve_forever,daemon=True).start()
    def infer(self,data):
        with self.lock:
            if self.server is None: self.start()
            url="http://127.0.0.1:"+str(self.server.server_port)
            req=urllib.request.Request(url+"/v1/chat/completions",data=json.dumps(data,ensure_ascii=False).encode(),headers={"Content-Type":"application/json"})
            with urllib.request.urlopen(req,timeout=85) as r:
                raw=r.read(512001)
                if len(raw)>512000: raise RuntimeError("OUTPUT_LIMIT")
                out=json.loads(raw)
            if out.get("model")!="frank-a10": raise RuntimeError("MODEL_MISMATCH")
            return out

runtime=FrankRuntime()
def handler(job):
    data=validate(job)
    return runtime.infer(data)

if __name__=="__main__":
    import runpod
    runpod.serverless.start({"handler":handler})
