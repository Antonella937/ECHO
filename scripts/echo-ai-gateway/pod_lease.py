"""Bounded single-Pod lease. No keys in arguments/logs, no create/delete/restart.
The provider's stopAt is set atomically with start; a local timer is defense in depth.
"""
import datetime as dt
import json, os, pathlib, re, time, urllib.request, urllib.error

UTC=dt.timezone.utc
POD_ID="0854m54kgj98xz"
VOLUME_ID="cmxjvd7tv000007ibdoqx4mh8"
ENDPOINT_ID="edtm7f43jcme48"
MAX_SECONDS=600
FLOOR=4.50
MAX_RATE=.59
BASE="https://api.runpod.io/v2"
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None
class Api:
    def __init__(self,key):
        if not key or any(c.isspace() for c in key):raise ValueError("KEY_REQUIRED")
        self.key=key;self.opener=urllib.request.build_opener(NoRedirect())
    def call(self,path,body=None):
        req=urllib.request.Request(BASE+path,data=None if body is None else json.dumps(body).encode(),
            headers={"Authorization":"Bearer "+self.key,"Content-Type":"application/json","Accept":"application/json"})
        try:
            with self.opener.open(req,timeout=12) as r:
                raw=r.read(524289)
                if len(raw)>524288:raise ValueError("RESPONSE_LIMIT")
                return json.loads(raw)
        except urllib.error.HTTPError as e:raise RuntimeError("PROVIDER_HTTP_"+str(e.code)) from None
    def pod(self):return self.call("/pods/"+POD_ID)
    def start(self,deadline):return self.call("/pods/"+POD_ID+"/action",{"action":"start","stopAt":deadline})
    def stop(self):return self.call("/pods/"+POD_ID+"/action",{"action":"stop"})
    def balance(self):return self.call("/billing/balance")
    def workers(self):return self.call("/serverless/"+ENDPOINT_ID+"/workers")
    def endpoint(self):return self.call("/serverless/"+ENDPOINT_ID)
    def pods(self):
        cursor=None;result=[];seen=set()
        for _ in range(20):
            from urllib.parse import urlencode
            query={"limit":100}
            if cursor:query["cursor"]=cursor
            page=self.call("/pods?"+urlencode(query))
            rows=page["pods"];meta=page["pagination"]
            if not isinstance(rows,list) or type(meta["hasNextPage"]) is not bool:raise ValueError("BAD_PAGINATION")
            result.extend(rows)
            if not meta["hasNextPage"]:return result
            cursor=meta["nextCursor"]
            if not isinstance(cursor,str) or not cursor or cursor in seen:raise ValueError("BAD_CURSOR")
            seen.add(cursor)
        raise ValueError("INCOMPLETE_INVENTORY")

def timestamp(value):
    t=dt.datetime.fromisoformat(value.replace("Z","+00:00"))
    if t.tzinfo is None:raise ValueError("INVALID_DEADLINE")
    return t.timestamp()
def identity(p):
    if p.get("id")!=POD_ID:raise ValueError("POD_ID_MISMATCH")
def preflight(api):
    p=api.pod();identity(p)
    if p.get("status")!="EXITED" or p.get("locked") is not False:raise ValueError("POD_NOT_STOPPED")
    if p.get("cloud")!="SECURE" or p.get("gpu",{}).get("id")!="NVIDIA A40" or p["gpu"].get("count")!=1:raise ValueError("GPU_MISMATCH")
    rate=p.get("cost")
    if type(rate) not in (float,int) or not 0<rate<=MAX_RATE:raise ValueError("RATE_LIMIT")
    if p.get("mounts",{}).get("global")!=[{"path":"/workspace","volumeId":VOLUME_ID}]:raise ValueError("VOLUME_MISMATCH")
    if p.get("ports")!=[]:raise ValueError("UNEXPECTED_PUBLIC_PORTS")
    e=api.endpoint()
    if e.get("id")!=ENDPOINT_ID or e.get("workers",{}).get("max")!=0:raise ValueError("SERVERLESS_NOT_PAUSED")
    w=api.workers()
    # The actual REST response may omit pagination when returning all workers.
    # Require an explicitly empty list and every documented count to be zero.
    summary=w.get("summary")
    if w.get("workers")!=[] or not isinstance(summary,dict) or any(type(summary.get(k)) is not int or summary[k]!=0 for k in ("idle","initializing","running","throttled","unhealthy","total")):
        raise ValueError("SERVERLESS_WORKERS_PRESENT")
    page=w.get("pagination")
    if page is not None and (not isinstance(page,dict) or page.get("hasNextPage") is not False or page.get("nextCursor")):
        raise ValueError("SERVERLESS_WORKER_LIST_INCOMPLETE")
    pods=api.pods()
    ids=[r.get("id") for r in pods]
    if len(ids)!=len(set(ids)) or POD_ID not in ids or any(r.get("status") not in ("EXITED","TERMINATED") for r in pods):raise ValueError("OTHER_PODS_PRESENT")
    bal=api.balance();amount=bal.get("balanceAmount")
    if bal.get("billingMode")!="PREPAID" or type(amount) not in (int,float) or not FLOOR+rate*MAX_SECONDS/3600<=amount<1e9:raise ValueError("BALANCE_LIMIT")
    return {"pod":POD_ID,"status":"EXITED","rate":rate,"balance":amount,"max_seconds":MAX_SECONDS}

def stop_verified(api,attempts=4,sleep=time.sleep):
    # Only stop this exact allowlisted Pod; never delete or restart it.
    for _ in range(attempts):
        p=api.pod();identity(p)
        if p.get("status") in ("EXITED","TERMINATED"):return True
        if p.get("status") not in ("PROVISIONING","STARTING","RUNNING","ERROR"):raise ValueError("UNKNOWN_STATUS")
        try:api.stop()
        except Exception:pass
        sleep(3)
    p=api.pod();identity(p)
    return p.get("status") in ("EXITED","TERMINATED")

def start_bounded(api,deadline,now=time.time):
    preflight(api)
    expires=timestamp(deadline)
    if not 60<=expires-now()<=MAX_SECONDS:raise ValueError("INVALID_DEADLINE")
    # No retry of start, including an ambiguous HTTP outcome.
    try:
        reply=api.start(deadline);identity(reply)
        p=api.pod();identity(p)
        for item in (reply,p):
            if item.get("status") not in ("PROVISIONING","STARTING","RUNNING") or item.get("gpu",{}).get("count")!=1:
                raise ValueError("START_STATE_UNCONFIRMED")
            if abs(timestamp(item.get("stopAt") or "")-expires)>1:raise ValueError("PROVIDER_DEADLINE_UNCONFIRMED")
        return {"pod":POD_ID,"status":p["status"],"stopAt":p["stopAt"]}
    except BaseException:
        # The request may have reached Runpod. Stop instead of resubmitting.
        if not stop_verified(api):raise RuntimeError("STOP_UNCONFIRMED") from None
        raise

def main():
    import argparse
    p=argparse.ArgumentParser()
    p.add_argument("operation",choices=("preflight","stop","start"))
    p.add_argument("--key-file",type=pathlib.Path,required=True)
    p.add_argument("--deadline")
    a=p.parse_args()
    st=a.key_file.stat()
    if st.st_mode&0o077 or st.st_uid!=os.getuid() or a.key_file.is_symlink():raise SystemExit("PRIVATE_KEY_FILE_REQUIRED")
    api=Api(a.key_file.read_text().strip())
    try:
        if a.operation=="preflight":out=preflight(api)
        elif a.operation=="stop":out={"stopped":stop_verified(api)}
        else:
            if not a.deadline:raise ValueError("DEADLINE_REQUIRED")
            out=start_bounded(api,a.deadline)
        print(json.dumps(out))
        if out.get("stopped") is False:return 2
        return 0
    except Exception as e:
        # Don't print provider responses/credentials.
        print("LEASE_ERROR",type(e).__name__,file=__import__("sys").stderr)
        return 1
if __name__=="__main__":raise SystemExit(main())
