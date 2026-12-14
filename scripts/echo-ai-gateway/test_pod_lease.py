import unittest,datetime as dt
from pod_lease import *
class Fake:
    def __init__(self):
        self.p={"id":POD_ID,"status":"EXITED","locked":False,"cloud":"SECURE","gpu":{"id":"NVIDIA A40","count":1},"cost":.59,"mounts":{"global":[{"path":"/workspace","volumeId":VOLUME_ID}]},"ports":[]}
        self.starts=0;self.stops=0;self.bad_deadline=False;self.ambiguous=False
    def pod(self):return dict(self.p)
    def endpoint(self):return {"id":ENDPOINT_ID,"workers":{"max":0}}
    def workers(self):return {"workers":[],"summary":dict.fromkeys(("idle","initializing","running","throttled","unhealthy","total"),0),"pagination":{"hasNextPage":False}}
    def pods(self):return [self.p]
    def balance(self):return {"billingMode":"PREPAID","balanceAmount":5.94}
    def start(self,d):
        self.starts+=1;self.p.update(status="RUNNING",stopAt=None if self.bad_deadline else d)
        if self.ambiguous:raise TimeoutError()
        return self.pod()
    def stop(self):self.stops+=1;self.p["status"]="EXITED"
class Tests(unittest.TestCase):
    def setUp(self):
        self.f=Fake()
        self.now=1760000000
        self.deadline=dt.datetime.fromtimestamp(self.now+600,UTC).isoformat()
    def test_preflight_read_only(self):
        self.assertEqual(preflight(self.f)["status"],"EXITED");self.assertEqual(self.f.starts,0)
    def test_atomic_deadline(self):
        self.assertEqual(start_bounded(self.f,self.deadline,lambda:self.now)["stopAt"],self.deadline);self.assertEqual(self.f.starts,1)
    def test_bad_deadline_stops(self):
        self.f.bad_deadline=True
        with self.assertRaises(ValueError):start_bounded(self.f,self.deadline,lambda:self.now)
        self.assertEqual(self.f.stops,1);self.assertEqual(self.f.starts,1)
    def test_ambiguous_start_stops_without_retry(self):
        self.f.ambiguous=True
        with self.assertRaises(TimeoutError):start_bounded(self.f,self.deadline,lambda:self.now)
        self.assertEqual(self.f.stops,1);self.assertEqual(self.f.starts,1)
    def test_wrong_gpu(self):
        self.f.p["gpu"]["count"]=2
        with self.assertRaises(ValueError):preflight(self.f)
    def test_low_balance(self):
        self.f.balance=lambda:{"billingMode":"PREPAID","balanceAmount":4}
        with self.assertRaises(ValueError):preflight(self.f)
    def test_other_pod(self):
        self.f.pods=lambda:[self.f.p,{"id":"other","status":"RUNNING"}]
        with self.assertRaises(ValueError):preflight(self.f)
    def test_serverless_active(self):
        self.f.endpoint=lambda:{"id":ENDPOINT_ID,"workers":{"max":1}}
        with self.assertRaises(ValueError):preflight(self.f)
    def test_max_duration(self):
        with self.assertRaises(ValueError):start_bounded(self.f,self.deadline,lambda:self.now-1)
        self.assertEqual(self.f.starts,0)

    def test_real_empty_workers_without_pagination(self):
        w=self.f.workers();w.pop("pagination")
        self.f.workers=lambda:w
        self.assertEqual(preflight(self.f)["status"],"EXITED")
    def test_nonzero_count_even_with_empty_list(self):
        w=self.f.workers();w["summary"]["initializing"]=1;w.pop("pagination")
        self.f.workers=lambda:w
        with self.assertRaisesRegex(ValueError,"SERVERLESS_WORKERS_PRESENT"):preflight(self.f)
    def test_partial_worker_page(self):
        w=self.f.workers();w["pagination"]["hasNextPage"]=True
        self.f.workers=lambda:w
        with self.assertRaisesRegex(ValueError,"SERVERLESS_WORKER_LIST_INCOMPLETE"):preflight(self.f)
    def test_missing_worker_count(self):
        w=self.f.workers();w["summary"].pop("idle")
        self.f.workers=lambda:w
        with self.assertRaisesRegex(ValueError,"SERVERLESS_WORKERS_PRESENT"):preflight(self.f)
