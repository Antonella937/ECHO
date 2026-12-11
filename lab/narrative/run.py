#!/usr/bin/env python3
"""Local-only narrative evaluation. No production data or paid API calls."""
import argparse, json, time, pathlib, urllib.request, urllib.error
p=argparse.ArgumentParser()
p.add_argument("--model",required=True)
p.add_argument("--port",type=int,default=8081)
p.add_argument("--output",required=True)
a=p.parse_args()
if not 1<=a.port<=65535: p.error("invalid port")
cases=json.loads(pathlib.Path(__file__).with_name("cases.json").read_text())["cases"]
out=pathlib.Path(a.output)
# Do not overwrite previous experiments.
with out.open("x",encoding="utf-8") as f:
    for c in cases:
        request=urllib.request.Request(
            f"http://127.0.0.1:{a.port}/v1/chat/completions",
            data=json.dumps({"model":a.model,"messages":[{"role":"system","content":c["system"]}]+c["messages"],"temperature":0.8,"max_tokens":700}).encode(),
            headers={"Content-Type":"application/json"},method="POST")
        start=time.monotonic()
        result={"case_id":c["id"],"model":a.model,"rubric":c["rubric"],"ratings":None}
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request,timeout=180) as r:
                data=json.loads(r.read())
            result.update(answer=data["choices"][0]["message"]["content"],usage=data.get("usage"))
        except Exception as e:
            result["error"]=type(e).__name__
        result["latency_seconds"]=round(time.monotonic()-start,3)
        f.write(json.dumps(result,ensure_ascii=False)+"\n")
        f.flush()
