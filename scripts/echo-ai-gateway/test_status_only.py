import os,tempfile,pathlib,subprocess,sys,time,unittest,socket,http.client,json,stat
class UnixHTTP(http.client.HTTPConnection):
    def __init__(self,path):super().__init__("localhost",timeout=2);self.path=path
    def connect(self):
        self.sock=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);self.sock.settimeout(2);self.sock.connect(self.path)
def request(path,method,url,body=None):
    c=UnixHTTP(path)
    try:
        c.request(method,url,json.dumps(body) if body is not None else None,{"Content-Type":"application/json"})
        r=c.getresponse();return r.status,json.loads(r.read())
    finally:c.close()
class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.tmp.name)
        self.cfg=self.root/"config.json";self.sock=str(self.root/"gateway.sock");self.state=self.root/"state"
        self.config={"daily_usd_micros":1000000,"monthly_usd_micros":20000000,"engines":{}}
        self.cfg.write_text(json.dumps(self.config))
        self.env=dict(os.environ,ECHO_AI_GATEWAY_ENABLED="true");self.env.pop("RUNPOD_API_KEY",None)
        self.args=[sys.executable,str(pathlib.Path(__file__).with_name("server.py").resolve()),"--status-only","--config",str(self.cfg),"--state-dir",str(self.state),"--socket",self.sock]
    def tearDown(self):self.tmp.cleanup()
    def test_real_socket_no_credentials_and_no_writes(self):
        p=subprocess.Popen(self.args,env=self.env,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        try:
            for _ in range(50):
                if pathlib.Path(self.sock).exists():break
                if p.poll() is not None:raise RuntimeError("service stopped")
                time.sleep(.05)
            code,data=request(self.sock,"GET","/v1/status")
            self.assertEqual(code,200);self.assertTrue(all(not e["configured"] for e in data["engines"].values()))
            self.assertEqual(stat.S_IMODE(pathlib.Path(self.sock).stat().st_mode),0o660)
            self.assertEqual(stat.S_IMODE(self.state.stat().st_mode),0o700)
            for route in ("/v1/jobs","/v1/jobs/get","/v1/jobs/cancel"):
                self.assertEqual(request(self.sock,"POST",route,{})[0],403)
            self.assertEqual(request(self.sock,"GET","/v1/status")[1]["counts"],{})
        finally:
            p.terminate();p.communicate(timeout=5)
        self.assertFalse(pathlib.Path(self.sock).exists())
    def test_enabled_engine_refused(self):
        self.config["engines"]["frank"]={"version":"v1","endpoint":"pilot","reserve_usd_micros":1,"timeout_seconds":60}
        self.cfg.write_text(json.dumps(self.config))
        r=subprocess.run(self.args,env=self.env,capture_output=True,timeout=3)
        self.assertNotEqual(r.returncode,0);self.assertFalse(pathlib.Path(self.sock).exists())
    def test_disabled_flag_refused(self):
        r=subprocess.run(self.args,env=dict(self.env,ECHO_AI_GATEWAY_ENABLED="false"),capture_output=True,timeout=3)
        self.assertNotEqual(r.returncode,0)
if __name__=="__main__":unittest.main()
