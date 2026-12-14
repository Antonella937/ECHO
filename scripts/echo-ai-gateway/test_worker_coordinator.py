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
if __name__=="__main__":unittest.main()
