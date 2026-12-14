import unittest,copy
from model_registry import validate_config,validate_output,MEDIA
class RegistryTests(unittest.TestCase):
    def setUp(self):
        self.config={"daily_usd_micros":100,"monthly_usd_micros":200,"engines":{"frank":{"version":"v1","endpoint":"pilot","reserve_usd_micros":60,"timeout_seconds":60}}}
        self.job="a"*32
        self.out={"engine":"images","version":"v1","request_id":self.job,"artifacts":[{"path":"echo-ai-results/"+self.job+"/photo.png","mime":"image/png","bytes":100,"sha256":"b"*64}]}
    def test_config_is_snapshot(self):
        c=validate_config(self.config);self.config["engines"]["frank"]["version"]="v2"
        self.assertEqual(c["engines"]["frank"]["version"],"v1")
    def test_reject_invalid_budget_and_endpoint(self):
        for key,value in [("daily_usd_micros",True),("daily_usd_micros",201)]:
            c=copy.deepcopy(self.config);c[key]=value
            with self.assertRaises(ValueError): validate_config(c)
        self.config["engines"]["frank"]["endpoint"]="https://example.com"
        with self.assertRaises(ValueError):validate_config(self.config)
    def test_all_media_types(self):
        for engine,mimes in MEDIA.items():
            mime,ext=next(iter(mimes.items()));o=copy.deepcopy(self.out)
            o["engine"]=engine;o["artifacts"][0].update(path="echo-ai-results/"+self.job+"/asset"+ext[0],mime=mime)
            self.assertEqual(validate_output(engine,"v1",self.job,o),o)
    def test_cross_job_and_path_traversal(self):
        for p in ("echo-ai-results/"+"c"*32+"/photo.png","../photo.png","https://example.com/photo.png","echo-ai-results/"+self.job+"/../photo.png"):
            o=copy.deepcopy(self.out);o["artifacts"][0]["path"]=p
            with self.assertRaises(ValueError):validate_output("images","v1",self.job,o)
    def test_bad_artifact_metadata(self):
        for key,value in [("bytes",True),("bytes",30000001),("sha256","bad"),("mime","video/mp4")]:
            o=copy.deepcopy(self.out);o["artifacts"][0][key]=value
            with self.assertRaises(ValueError):validate_output("images","v1",self.job,o)
    def test_bad_version(self):
        with self.assertRaises(ValueError):validate_output("images","v2",self.job,self.out)
    def test_duplicate_artifacts(self):
        self.out["artifacts"]*=2
        with self.assertRaises(ValueError):validate_output("images","v1",self.job,self.out)
    def test_frank_extra_fields_not_forwarded(self):
        out={"model":"frank-a10","choices":[{"message":{"content":"hello","extra":"hidden"},"finish_reason":"stop"}],"other":"hidden"}
        self.assertEqual(validate_output("frank","v1",self.job,out),{"model":"frank-a10","choices":[{"message":{"content":"hello"},"finish_reason":"stop"}]})
if __name__=="__main__": unittest.main()
