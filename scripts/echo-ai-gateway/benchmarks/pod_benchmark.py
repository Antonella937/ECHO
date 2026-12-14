"""Single GPU, one model load, synthetic prompts only. Provider stop is separate."""
import argparse,json,pathlib,sys,time
VERSION="a10-44f5180a"
MODEL="frank-a10"
CASES=("schedule","hyunnn","mar","noah","landon")

def run(runtime,fixture,clock=time.monotonic,emit=print,limit=420):
    rows=fixture["cases"]
    if fixture["model"]!=MODEL or fixture["adapter_version"]!=VERSION or tuple(r["id"] for r in rows)!=CASES:
        raise ValueError("INVALID_FIXTURE")
    if not 60<=limit<=600 or any(not isinstance(r[k],str) or not 1<=len(r[k])<=4000 for r in rows for k in ("system","user")):
        raise ValueError("INVALID_LIMIT")
    start=clock()
    def log(event,**fields):emit(json.dumps({"event":event,**fields},ensure_ascii=False))
    runtime.preload()
    log("model_ready",seconds=round(clock()-start,3))
    results=[]
    for row in [rows[0],*rows]:
        if clock()-start>=limit:break
        t=clock()
        out=runtime.infer({"model":MODEL,"stream":False,"max_tokens":64 if row["id"]=="schedule" else 160,
            "messages":[{"role":"system","content":row["system"]},{"role":"user","content":row["user"]}]})
        if out["model"]!=MODEL:raise ValueError("MODEL_MISMATCH")
        choice=out["choices"][0];reply=choice["message"]["content"]
        if not isinstance(reply,str) or not reply.strip():raise ValueError("EMPTY_REPLY")
        r={"case":row["id"],"seconds":round(clock()-t,3),"finish_reason":choice.get("finish_reason"),"reply":reply}
        results.append(r);log("reply",**r)
    log("finished",completed=len(results),seconds=round(clock()-start,3),provider_stop_required=True)
    return results

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--fixtures",type=pathlib.Path,required=True)
    p.add_argument("--worker-dir",type=pathlib.Path,required=True)
    a=p.parse_args()
    sys.path.insert(0,str(a.worker_dir.resolve(strict=True)))
    import frank_serverless as w
    if w.VERSION!=VERSION:raise ValueError("VERSION_MISMATCH")
    result=run(w.FrankRuntime(),json.loads(a.fixtures.read_text()),emit=lambda s:print(s,flush=True))
    raise SystemExit(0 if len(result)==6 else 2)
