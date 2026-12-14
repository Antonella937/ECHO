import unittest,tempfile
from pathlib import Path
from gateway import Gateway
from worker_coordinator import WorkerCoordinator
from test_gateway import Fake

class Provider(Fake):
    def __init__(self):
        super().__init__(); self.states={};self.fail=set()
    def health(self,endpoint):
        if endpoint in self.fail: raise TimeoutError()
        h=super().health(endpoint)
        h["workers"].update(self.states.get(endpoint,{}))
        return h

class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.path=str(Path(self.tmp.name)/"db.sqlite")
        self.now=1760000000
        self.config={"daily_usd_micros":1000,"monthly_usd_micros":2000,"engines":{n:{"version":"v1","endpoint":n,"reserve_usd_micros":60,"timeout_seconds":60} for n in ("frank","music")}}
        self.g=Gateway(self.path,self.config,lambda:self.now);self.f=Provider()
    def tearDown(self):self.tmp.cleanup()
    def add(self,key,engine):return self.g.submit("owner",key,engine,{"prompt":"fixture"})["id"]
    def state(self,job):return self.g.get("owner",job)["state"]
    def advance(self):self.now+=6
    def test_switch_waits_for_release(self):
        frank=self.add("a","frank");self.g.tick(self.f);self.advance();self.g.tick(self.f);self.g.tick(self.f)
        self.assertEqual(self.state(frank),"completed")
        music=self.add("b","music");self.f.states["frank"]={"idle":1}
        self.g.tick(self.f);self.assertEqual(self.state(music),"queued")
        self.assertEqual(self.g.status()["dispatch_wait_reason"],"WAITING_FOR_GPU_RELEASE")
        self.f.states["frank"]={};self.g.tick(self.f);self.assertEqual(self.state(music),"queued")
        self.advance();self.g.tick(self.f);self.assertEqual(self.state(music),"running")
        self.assertEqual([e for e,_ in self.f.submits],["frank","music"])
    def test_health_failure_no_charge(self):
        job=self.add("a","frank");self.f.fail.add("music");self.g.tick(self.f)
        self.assertEqual(self.state(job),"queued")
        self.assertEqual(self.g.status()["daily_reserved_usd_micros"],0)
        self.assertEqual(self.g.status()["dispatch_wait_reason"],"PROVIDER_HEALTH_UNCONFIRMED")
    def test_same_endpoint_warm_reuse(self):
        self.config["engines"].pop("music");self.g=Gateway(self.path,self.config,lambda:self.now)
        a=self.add("a","frank");self.g.tick(self.f);self.g.tick(self.f)
        self.f.states["frank"]={"ready":1}
        b=self.add("b","frank");self.g.tick(self.f);self.assertEqual(self.state(b),"running")
    def test_retired_endpoint_still_checked(self):
        self.config["engines"].pop("music");self.g=Gateway(self.path,self.config,lambda:self.now)
        a=self.add("a","frank");self.g.tick(self.f);self.g.tick(self.f)
        self.config["engines"]["frank"]["endpoint"]="new"
        self.g=Gateway(self.path,self.config,lambda:self.now)
        b=self.add("b","frank");self.f.states["frank"]={"idle":1}
        self.g.tick(self.f);self.advance();self.g.tick(self.f)
        self.assertEqual(self.state(b),"queued")
    def test_target_busy(self):
        a=self.add("a","frank");self.f.states["frank"]={"running":1}
        self.g.tick(self.f);self.advance();self.g.tick(self.f)
        self.assertEqual(self.state(a),"queued")
        self.assertEqual(self.g.status()["dispatch_wait_reason"],"TARGET_BUSY")
    def test_unknown_worker_state_blocks(self):
        a=self.add("a","frank");self.f.states["music"]={"future":1}
        self.g.tick(self.f);self.assertEqual(self.state(a),"queued")
        self.assertEqual(self.g.status()["dispatch_wait_reason"],"PROVIDER_HEALTH_UNCONFIRMED")
    def test_restart_resets_confirmation(self):
        a=self.add("a","frank");self.g.tick(self.f);self.advance()
        self.g=Gateway(self.path,self.config,lambda:self.now)
        self.g.tick(self.f);self.assertEqual(self.state(a),"queued")
        self.advance();self.g.tick(self.f);self.assertEqual(self.state(a),"running")
    def test_new_priority_job_does_not_claim_unchecked_target(self):
        a=self.add("a","music");candidate,_=self.g.peek()
        self.add("b","frank");self.assertIsNone(self.g.claim(expected_id=candidate["id"]))
        self.assertEqual(self.state(a),"queued")
    def test_detailed_workers_disagree_blocks_submission(self):
        a=self.add("a","frank")
        orig=self.f.workers
        def detailed(e):
            if e!="frank":return orig(e)
            rows=[{"id":str(i),"status":"IDLE","gpuCount":1,"isStale":False} for i in range(3)]
            return {"workers":rows,"summary":{"total":3,"idle":3,"running":0,"initializing":0,"throttled":0,"unhealthy":0}}
        self.f.workers=detailed
        self.g.tick(self.f);self.advance();self.g.tick(self.f)
        self.assertEqual(self.state(a),"queued")
        self.assertEqual(self.g.status()["dispatch_wait_reason"],"WORKER_STATE_DISAGREEMENT")
        self.assertEqual(self.f.submits,[])
    def test_stale_warm_worker_blocks(self):
        self.config["engines"].pop("music")
        self.g=Gateway(self.path,self.config,lambda:self.now)
        a=self.add("a","frank");self.f.states["frank"]={"idle":1}
        orig=self.f.workers
        def stale(e):
            d=orig(e);d["workers"][0]["isStale"]=True;return d
        self.f.workers=stale;self.g.tick(self.f)
        self.assertEqual(self.state(a),"queued")
        self.assertEqual(self.g.status()["dispatch_wait_reason"],"TARGET_BUSY")
    def test_incomplete_worker_list_blocks(self):
        a=self.add("a","frank");orig=self.f.workers
        def partial(e):
            d=orig(e);d["pagination"]={"hasNextPage":True};return d
        self.f.workers=partial;self.g.tick(self.f)
        self.assertEqual(self.state(a),"queued")
        self.assertEqual(self.g.status()["dispatch_wait_reason"],"PROVIDER_HEALTH_UNCONFIRMED")
    def test_detail_read_error_blocks(self):
        a=self.add("a","frank")
        def fail(e):raise TimeoutError()
        self.f.workers=fail;self.g.tick(self.f)
        self.assertEqual(self.state(a),"queued")
        self.assertEqual(self.f.submits,[])
    def test_health_nonzero_detail_zero_blocks(self):
        a=self.add("a","frank");orig=self.f.workers
        self.f.workers=lambda e:orig(e)
        self.f.states["frank"]={"initializing":1}
        self.f.workers=lambda e:{"workers":[],"summary":{"total":0,"idle":0,"running":0,"initializing":0,"throttled":0,"unhealthy":0}}
        self.g.tick(self.f)
        self.assertEqual(self.state(a),"queued")
        self.assertEqual(self.g.status()["dispatch_wait_reason"],"WORKER_STATE_DISAGREEMENT")
if __name__=="__main__":unittest.main()

