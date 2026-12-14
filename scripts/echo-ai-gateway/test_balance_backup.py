import tempfile,unittest,hashlib
from pathlib import Path
from balance_guard import BalanceGuard
from frank_backup import create,verify
from gateway import Gateway
from test_gateway import Fake
class Provider(Fake):
    def __init__(self):super().__init__();self.b={"billingMode":"PREPAID","balanceAmount":6.07}
    def balance(self):
        if self.b is None:raise TimeoutError()
        return self.b
class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name);self.p=Provider()
    def tearDown(self):self.tmp.cleanup()
    def test_floor(self):
        g=BalanceGuard(5_000_000)
        self.assertTrue(g.allow(self.p,1_000_000));self.assertFalse(g.allow(self.p,1_100_000))
        self.assertEqual(g.reason,"BALANCE_PROTECTED")
    def test_unknown_balance(self):
        g=BalanceGuard(1);self.p.b=None;self.assertFalse(g.allow(self.p,1));self.assertIsNone(g.snapshot)
    def test_bad_balance_modes(self):
        for b in [{"billingMode":"POSTPAID","balanceAmount":100},{"billingMode":"PREPAID","balanceAmount":"NaN"}]:
            self.p.b=b;self.assertFalse(BalanceGuard(1).allow(self.p,1))
    def test_gateway_blocks_before_reservation(self):
        config={"daily_usd_micros":2000000,"monthly_usd_micros":3000000,"engines":{"frank":{"version":"v1","endpoint":"pilot","reserve_usd_micros":1200000,"timeout_seconds":60}}}
        g=Gateway(str(self.root/"db"),config,balance_guard=BalanceGuard(5000000))
        j=g.submit("owner","one","frank",{"prompt":"fixture"});g.tick(self.p)
        self.assertEqual(g.get("owner",j["id"])["state"],"queued");self.assertEqual(g.status()["daily_reserved_usd_micros"],0);self.assertEqual(self.p.submits,[])
        self.p.b["balanceAmount"]=10;g.tick(self.p);self.assertEqual(len(self.p.submits),1)
    def test_backup(self):
        src=self.root/"src";src.mkdir();parent=self.root/"backup";parent.mkdir(mode=0o700);dest=parent/"a10"
        (src/"adapter_model.safetensors").write_bytes(b"fixture");(src/"adapter_config.json").write_text("{}")
        expected=hashlib.sha256(b"fixture").hexdigest()
        self.assertEqual(create(src,dest,expected),verify(dest,expected))
        with self.assertRaises(ValueError):create(src,dest,expected)
        (dest/"adapter_model.safetensors").write_bytes(b"bad")
        with self.assertRaises(ValueError):verify(dest,expected)
    def test_wrong_source(self):
        src=self.root/"src";src.mkdir();parent=self.root/"backup";parent.mkdir(mode=0o700)
        (src/"adapter_model.safetensors").write_bytes(b"bad")
        with self.assertRaises(ValueError):create(src,parent/"a10","a"*64)
        self.assertFalse((parent/"a10").exists())
if __name__=="__main__":unittest.main()
