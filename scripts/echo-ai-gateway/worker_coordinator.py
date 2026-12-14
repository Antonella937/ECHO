"""Fail-closed cross-endpoint admission. No provider scaling mutations."""
import time

WORKER_KEYS={"idle","initializing","ready","running","throttled","unhealthy"}
JOB_KEYS={"inProgress","inQueue"}
def checked_health(data):
    if not isinstance(data,dict): raise ValueError("INVALID_HEALTH")
    workers,jobs=data.get("workers"),data.get("jobs")
    for value,required in ((workers,WORKER_KEYS),(jobs,JOB_KEYS)):
        if not isinstance(value,dict) or not required<=value.keys() or any(type(n) is not int or n<0 for n in value.values()):
            raise ValueError("INVALID_HEALTH")
    if set(workers)!=WORKER_KEYS: raise ValueError("UNKNOWN_WORKER_STATE")
    return workers,jobs

DETAIL_STATES={"IDLE","RUNNING","INITIALIZING","THROTTLED","UNHEALTHY"}
def checked_workers(data):
    if not isinstance(data,dict):raise ValueError("INVALID_WORKER_LIST")
    rows,summary=data.get("workers"),data.get("summary")
    if not isinstance(rows,list) or not isinstance(summary,dict) or len(rows)>100:raise ValueError("INVALID_WORKER_LIST")
    page=data.get("pagination")
    if page is not None and (not isinstance(page,dict) or page.get("hasNextPage") is not False):raise ValueError("INCOMPLETE_WORKER_LIST")
    counts={k.lower():0 for k in DETAIL_STATES};ids=set()
    for row in rows:
        if not isinstance(row,dict) or not isinstance(row.get("id"),str) or not row["id"] or row["id"] in ids or row.get("status") not in DETAIL_STATES or type(row.get("gpuCount")) is not int or row["gpuCount"]<0 or type(row.get("isStale")) is not bool:raise ValueError("INVALID_WORKER")
        ids.add(row["id"]);counts[row["status"].lower()]+=1
    expected={**counts,"total":len(rows)}
    if any(type(summary.get(k)) is not int or summary[k]!=v for k,v in expected.items()):raise ValueError("WORKER_SUMMARY_MISMATCH")
    return rows

class WorkerCoordinator:
    def __init__(self,clock=time.monotonic,settle_seconds=5):
        self.clock=clock
        self.settle_seconds=settle_seconds
        self.clear_since={}
        self.reason=None
    def reset(self):
        self.clear_since.clear()
    def allow(self,provider,target,endpoints):
        # Check every configured or previously dispatched endpoint, including
        # retired versions. An external caller can race these observations;
        # production requires exclusive gateway submission credentials.
        other=set(endpoints)-{target}
        self.clear_since={k:v for k,v in self.clear_since.items() if k in other}
        try:
            all_health={e:checked_health(provider.health(e)) for e in sorted(other|{target})}
            details={e:checked_workers(provider.workers(e)) for e in sorted(other|{target})}
            for e,(w,j) in all_health.items():
                rows=details[e]
                # Treat idle/ready as equivalent only for one warm worker.
                # A zero/nonzero disagreement, duplicate worker or busy state
                # must not authorize dispatch.
                count=sum(w.values())
                if count!=len(rows):
                    self.reset();self.reason="WORKER_STATE_DISAGREEMENT";return False
                if e==target and any(row["isStale"] or row["gpuCount"]!=1 or row["status"]!="IDLE" for row in rows):
                    self.reset();self.reason="TARGET_BUSY";return False
                if e!=target and rows:self.clear_since.pop(e,None)
        except Exception:
            self.reset();self.reason="PROVIDER_HEALTH_UNCONFIRMED";return False
        now=self.clock()
        for e in other:
            w,j=all_health[e]
            if sum(w.values()) or j["inQueue"] or j["inProgress"]:
                self.clear_since.pop(e,None)
            else:
                self.clear_since.setdefault(e,now)
        w,j=all_health[target]
        if j["inQueue"] or j["inProgress"] or sum(w.values())>1 or any(w[k] for k in ("running","initializing","throttled","unhealthy")):
            self.reason="TARGET_BUSY";return False
        if any(e not in self.clear_since or now-self.clear_since[e]<self.settle_seconds for e in other):
            self.reason="WAITING_FOR_GPU_RELEASE";return False
        self.reason=None
        return True
