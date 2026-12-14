import unittest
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
if __name__=="__main__": unittest.main()
