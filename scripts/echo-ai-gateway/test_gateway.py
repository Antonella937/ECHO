import tempfile, unittest
from pathlib import Path
from gateway import Gateway

class Fake:
    def __init__(self):
        self.submits=[]; self.reply={"status":"COMPLETED","output":{"model":"frank-a10","choices":[{"message":{"content":"Friday at eight."},"finish_reason":"stop"}]}}
    def health(self,endpoint):
        return {"workers":{k:0 for k in ('idle','initializing','ready','running','throttled','unhealthy')},"jobs":{"inQueue":0,"inProgress":0}}
    def workers(self,endpoint):
        h=self.health(endpoint)["workers"]
        rows=[]
        for k in ("idle","ready","running","initializing","throttled","unhealthy"):
            for i in range(h.get(k,0)):
                rows.append({"id":k+str(i),"status":"IDLE" if k=="ready" else k.upper(),"gpuCount":1,"isStale":False})
        counts={k:sum(r["status"]==k.upper() for r in rows) for k in ("idle","running","initializing","throttled","unhealthy")}
        return {"workers":rows,"summary":{**counts,"total":len(rows)}}
    def submit(self,endpoint,payload):
        self.submits.append((endpoint,payload)); return "job-1"
    def status(self,endpoint,remote):
        return self.reply

class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.path=str(Path(self.tmp.name)/"jobs.db")
        self.now=1760000000
        self.config={"daily_usd_micros":100,"monthly_usd_micros":200,"engines":{n:{"version":"v1","endpoint":"pilot","reserve_usd_micros":60,"timeout_seconds":60} for n in ("frank","music")}}
        self.g=Gateway(self.path,self.config,lambda:self.now)
        self.f=Fake()
    def tearDown(self): self.tmp.cleanup()
    def add(self,key="one",engine="frank",owner="owner"):
        return self.g.submit(owner,key,engine,{"prompt":"hello"})["id"]
    def state(self,ident): return self.g.get("owner",ident)["state"]
    def test_priority_and_serial(self):
        music=self.add("music","music"); frank=self.add("frank")
        self.g.tick(self.f)
        self.assertEqual(self.state(frank),"running"); self.assertEqual(self.state(music),"queued")
        self.g.tick(self.f)
        self.assertEqual(self.state(frank),"completed")
        self.g.tick(self.f)
        self.assertEqual(self.state(music),"budget_denied"); self.assertEqual(len(self.f.submits),1)
    def test_owner_and_idempotency(self):
        ident=self.add(); self.assertEqual(ident,self.add())
        self.assertIsNone(self.g.get("other",ident))
        self.assertFalse(self.g.cancel("other",ident))
        with self.assertRaisesRegex(ValueError,"IDEMPOTENCY_CONFLICT"):
            self.g.submit("owner","one","frank",{"prompt":"different"})
    def test_cancel(self):
        ident=self.add(); self.assertTrue(self.g.cancel("owner",ident))
        self.g.tick(self.f); self.assertEqual(self.state(ident),"cancelled"); self.assertEqual(self.f.submits,[])
    def test_restart_queued_running(self):
        ident=self.add()
        self.g=Gateway(self.path,self.config,lambda:self.now)
        self.g.recover(); self.g.tick(self.f)
        self.g=Gateway(self.path,self.config,lambda:self.now)
        self.g.recover(); self.g.tick(self.f)
        self.assertEqual(self.state(ident),"completed"); self.assertEqual(len(self.f.submits),1)
    def test_ambiguous_submit_blocks(self):
        ident=self.add(); other=self.add("other")
        def fail(*args): raise TimeoutError()
        self.f.submit=fail; self.g.tick(self.f); self.g.tick(self.f)
        self.assertEqual(self.state(ident),"uncertain"); self.assertEqual(self.state(other),"queued")
        self.assertEqual(self.g.status()["daily_reserved_usd_micros"],60)
    def test_crash_before_remote_id(self):
        ident=self.add(); self.g.claim()
        self.g=Gateway(self.path,self.config,lambda:self.now); self.g.recover()
        self.assertEqual(self.state(ident),"uncertain")
        self.g.tick(self.f); self.assertEqual(self.f.submits,[])
    def test_timeout_blocks(self):
        ident=self.add(); self.g.tick(self.f)
        self.f.reply={"status":"IN_PROGRESS"}; self.now+=61
        self.g.tick(self.f); self.assertEqual(self.state(ident),"uncertain")
    def test_monthly_budget_persists(self):
        for i in range(3):
            ident=self.add(str(i)); self.g.tick(self.f); self.g.tick(self.f); self.now+=86400
            self.assertEqual(self.state(ident),"completed")
        ident=self.add("four"); self.g.tick(self.f)
        self.assertEqual(self.state(ident),"budget_denied")
    def test_config_changed(self):
        ident=self.add(); self.config["engines"]["frank"]["version"]="v2"
        self.g=Gateway(self.path,self.config,lambda:self.now)
        self.g.tick(self.f); self.assertEqual(self.state(ident),"failed")
    def test_unknown_engine(self):
        with self.assertRaisesRegex(ValueError,"ENGINE_UNAVAILABLE"): self.add(engine="video")
    def test_remote_failure(self):
        ident=self.add(); self.g.tick(self.f); self.f.reply={"status":"FAILED"}
        self.g.tick(self.f); self.assertEqual(self.state(ident),"failed")
        self.assertEqual(self.g.status()["daily_reserved_usd_micros"],60)

    def test_invalid_output_not_completed(self):
        ident=self.add(); self.g.tick(self.f)
        self.f.reply={"status":"COMPLETED","output":{"error":"worker failed"}}
        self.g.tick(self.f)
        self.assertEqual(self.state(ident),"failed")
        self.assertEqual(self.g.get("owner",ident)["error"],"INVALID_OUTPUT")
    def test_music_result_metadata_and_routing(self):
        ident=self.add("song","music")
        self.g.tick(self.f)
        self.assertEqual(self.f.submits[0][1]["engine"],"music")
        art={"path":"echo-ai-results/"+ident+"/track.wav","mime":"audio/wav","bytes":12345,"sha256":"a"*64}
        self.f.reply={"status":"COMPLETED","output":{"engine":"music","version":"v1","request_id":ident,"artifacts":[art]}}
        self.g.tick(self.f)
        self.assertEqual(self.state(ident),"completed")
        self.assertEqual(self.g.get("owner",ident)["result"]["artifacts"],[art])
    def test_other_engine_output_rejected(self):
        ident=self.add("song","music"); self.g.tick(self.f); self.g.tick(self.f)
        self.assertEqual(self.state(ident),"failed")
if __name__=="__main__": unittest.main()

