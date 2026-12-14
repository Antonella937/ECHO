import unittest
import pathlib, tempfile, json, threading
from http.server import HTTPServer, BaseHTTPRequestHandler
from unittest.mock import patch
import frank_serverless as w
class Tests(unittest.TestCase):
    def setUp(self):
        self.job={"input":{"engine":"frank","version":w.VERSION,"request_id":"a"*32,"payload":{"model":"frank-a10","messages":[{"role":"system","content":"fictional test"},{"role":"user","content":"hello"}]}}}
    def test_valid(self):
        with patch.object(w.runtime,"infer",return_value={"model":"frank-a10"}) as infer:
            self.assertEqual(w.handler(self.job),{"model":"frank-a10"})
            infer.assert_called_once_with(self.job["input"]["payload"])
    def test_reject_wrong_engine(self):
        self.job["input"]["engine"]="music"
        with self.assertRaises(ValueError): w.handler(self.job)
    def test_reject_wrong_version(self):
        self.job["input"]["version"]="latest"
        with self.assertRaises(ValueError): w.handler(self.job)
    def test_reject_injected_path(self):
        self.job["input"]["payload"]["adapter"]="/tmp/other"
        with self.assertRaises(ValueError): w.handler(self.job)
    def test_reject_bad_roles(self):
        self.job["input"]["payload"]["messages"][0]["role"]="assistant"
        with self.assertRaises(ValueError): w.handler(self.job)
    def test_reject_oversized(self):
        self.job["input"]["payload"]["messages"][0]["content"]="a"*160001
        with self.assertRaises(ValueError): w.handler(self.job)
    def test_reject_stream(self):
        self.job["input"]["payload"]["stream"]=True
        with self.assertRaises(ValueError): w.handler(self.job)
    def test_reject_token_limit(self):
        self.job["input"]["payload"]["max_tokens"]=513
        with self.assertRaises(ValueError): w.handler(self.job)
    def test_missing_storage_fails_before_model_load(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(w,"BASE",pathlib.Path(tmp)/"missing"), patch.object(w,"ADAPTER",pathlib.Path(tmp)/"missing"):
            with self.assertRaisesRegex(RuntimeError,"PERSISTENT_MODEL_NOT_MOUNTED"):
                w.FrankRuntime().start()
    def test_actual_loopback_request(self):
        requests=[]
        class Fake(BaseHTTPRequestHandler):
            def log_message(self,*args): pass
            def do_POST(self):
                requests.append((self.path,json.loads(self.rfile.read(int(self.headers["Content-Length"])))))
                body=b'{"model":"frank-a10","choices":[{"message":{"content":"Friday at eight."},"finish_reason":"stop"}]}'
                self.send_response(200);self.send_header("Content-Length",str(len(body)));self.end_headers();self.wfile.write(body)
        runtime=w.FrankRuntime()
        with HTTPServer(("127.0.0.1",0),Fake) as server:
            runtime.server=server
            thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
            try:
                data=self.job["input"]["payload"]
                for _ in range(2):
                    self.assertEqual(runtime.infer(data)["choices"][0]["message"]["content"],"Friday at eight.")
                self.assertEqual(requests,[("/v1/chat/completions",data)]*2)
            finally:
                server.shutdown();thread.join()
    def test_preload_before_worker_start(self):
        events=[]
        with patch.object(w.runtime,"preload",side_effect=lambda:events.append("model")):
            w.boot(lambda _:events.append("worker"),"1")
        self.assertEqual(events,["model","worker"])
    def test_default_lazy_mode_preserved(self):
        with patch.object(w.runtime,"preload") as preload:
            w.boot(lambda _:None,"0");preload.assert_not_called()
    def test_preload_failure_prevents_worker_ready(self):
        with patch.object(w.runtime,"preload",side_effect=RuntimeError("load failed")):
            with self.assertRaises(RuntimeError):w.boot(lambda _:self.fail("started"),"1")
    def test_preload_is_idempotent(self):
        runtime=w.FrankRuntime()
        with patch.object(runtime,"start",side_effect=lambda:setattr(runtime,"server",object())) as start:
            runtime.preload();runtime.preload();start.assert_called_once()
    def test_metrics_do_not_include_request_content(self):
        with patch("builtins.print") as printer:
            w.metric("inference",w.time.monotonic(),cold=False)
            data=json.loads(printer.call_args.args[0])
            self.assertEqual(set(data),{"event","phase","seconds","cold"})
            self.assertFalse(data["cold"])
if __name__=="__main__": unittest.main()

