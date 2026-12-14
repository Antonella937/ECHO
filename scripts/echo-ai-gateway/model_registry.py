"""Versioned model registry and output contracts for the private ECHO gateway."""
import copy, json, re
from pathlib import PurePosixPath

ENGINES=("frank","music","images","video","gif")
MEDIA={
    "music":{"audio/mpeg":(".mp3",),"audio/wav":(".wav",),"audio/flac":(".flac",)},
    "images":{"image/png":(".png",),"image/jpeg":(".jpg",".jpeg"),"image/webp":(".webp",)},
    "video":{"video/mp4":(".mp4",),"video/webm":(".webm",)},
    "gif":{"image/gif":(".gif",)}
}
MAX_MEDIA_BYTES={"music":100_000_000,"images":30_000_000,"video":500_000_000,"gif":100_000_000}
def validate_config(config):
    if not isinstance(config,dict) or set(config)!={"daily_usd_micros","monthly_usd_micros","engines"}:
        raise ValueError("INVALID_CONFIG")
    for key in ("daily_usd_micros","monthly_usd_micros"):
        if type(config[key]) is not int or not 0<config[key]<=100_000_000_000:
            raise ValueError("INVALID_BUDGET")
    if config["daily_usd_micros"]>config["monthly_usd_micros"]:
        raise ValueError("INVALID_BUDGET_ORDER")
    if not isinstance(config["engines"],dict):
        raise ValueError("INVALID_ENGINES")
    for name,e in config["engines"].items():
        if name not in ENGINES or not isinstance(e,dict) or set(e)!={"version","endpoint","reserve_usd_micros","timeout_seconds"}:
            raise ValueError("INVALID_ENGINE")
        for k in ("version","endpoint"):
            if not isinstance(e[k],str) or not re.fullmatch(r"[A-Za-z0-9_.-]{1,100}" if k=="version" else r"[A-Za-z0-9_-]{1,100}",e[k]):
                raise ValueError("INVALID_"+k.upper())
        if type(e["reserve_usd_micros"]) is not int or not 0<e["reserve_usd_micros"]<=100_000_000_000:
            raise ValueError("INVALID_RESERVE")
        if type(e["timeout_seconds"]) is not int or not 1<=e["timeout_seconds"]<=3600:
            raise ValueError("INVALID_TIMEOUT")
    return copy.deepcopy(config)

def validate_output(engine, version, job_id, output):
    if not isinstance(output,dict):
        raise ValueError("INVALID_OUTPUT")
    if engine=="frank":
        if output.get("model")!="frank-a10" or not isinstance(output.get("choices"),list) or len(output["choices"])!=1:
            raise ValueError("INVALID_FRANK_OUTPUT")
        choice=output["choices"][0]
        if not isinstance(choice,dict) or choice.get("finish_reason") not in ("stop","length") or not isinstance(choice.get("message"),dict):
            raise ValueError("INVALID_FRANK_OUTPUT")
        content=choice["message"].get("content")
        if not isinstance(content,str) or not content.strip() or len(content)>20000:
            raise ValueError("INVALID_FRANK_OUTPUT")
        return {"model":"frank-a10","choices":[{"message":{"content":content},"finish_reason":choice["finish_reason"]}]}
    if engine not in MEDIA or set(output)!={"engine","version","request_id","artifacts"} or output["engine"]!=engine or output["version"]!=version or output["request_id"]!=job_id:
        raise ValueError("INVALID_MEDIA_OUTPUT")
    artifacts=output["artifacts"]
    if not isinstance(artifacts,list) or not 1<=len(artifacts)<=4:
        raise ValueError("INVALID_ARTIFACTS")
    seen=set()
    for a in artifacts:
        if not isinstance(a,dict) or set(a)!={"path","mime","bytes","sha256"}:
            raise ValueError("INVALID_ARTIFACT")
        path=a["path"]
        if not isinstance(path,str) or not re.fullmatch(r"echo-ai-results/"+re.escape(job_id)+r"/[A-Za-z0-9_-]{1,100}\.[a-z0-9]{2,5}",path):
            raise ValueError("INVALID_ARTIFACT_PATH")
        mime=a["mime"]
        if not isinstance(mime,str) or mime not in MEDIA[engine] or PurePosixPath(path).suffix not in MEDIA[engine][mime]:
            raise ValueError("INVALID_ARTIFACT_TYPE")
        if path in seen or type(a["bytes"]) is not int or not 0<a["bytes"]<=MAX_MEDIA_BYTES[engine] or not isinstance(a["sha256"],str) or not re.fullmatch(r"[a-f0-9]{64}",a["sha256"]):
            raise ValueError("INVALID_ARTIFACT_METADATA")
        seen.add(path)
    return copy.deepcopy(output)
