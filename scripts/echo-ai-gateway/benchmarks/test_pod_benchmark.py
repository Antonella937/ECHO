import unittest,json,pathlib
from pod_benchmark import run
class Fake:
    def __init__(self):self.loads=0;self.calls=[]
    def preload(self):self.loads+=1
    def infer(self,p):
        self.calls.append(p)
        return {"model":"frank-a10","choices":[{"message":{"content":"test"},"finish_reason":"stop"}]}
class Tests(unittest.TestCase):
    def setUp(self):
        self.data=json.loads(pathlib.Path(__file__).with_name("frank-fixtures.json").read_text())
        self.f=Fake()
    def test_reuse(self):
        out=run(self.f,self.data,clock=lambda:0,emit=lambda s:None)
        self.assertEqual(self.f.loads,1);self.assertEqual(len(out),6)
        self.assertEqual(self.f.calls[0],self.f.calls[1])
    def test_wrong_model(self):
        self.data["model"]="wrong"
        with self.assertRaises(ValueError):run(self.f,self.data)
        self.assertEqual(self.f.loads,0)
    def test_deadline(self):
        times=iter([0,421,421,421])
        self.assertEqual(run(self.f,self.data,clock=lambda:next(times),emit=lambda s:None),[])
        self.assertEqual(self.f.calls,[])
    def test_no_retry(self):
        def bad(p):self.f.calls.append(p);raise RuntimeError("fail")
        self.f.infer=bad
        with self.assertRaises(RuntimeError):run(self.f,self.data,emit=lambda s:None)
        self.assertEqual(len(self.f.calls),1)
