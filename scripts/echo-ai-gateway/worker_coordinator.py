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
