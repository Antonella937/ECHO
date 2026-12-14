import tempfile,unittest,hashlib,os,copy
from pathlib import Path
from media_importer import stage_media
class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();root=Path(self.tmp.name)
        self.src=root/"source";self.dst=root/"dest";self.src.mkdir();self.dst.mkdir(mode=0o700)
        self.id="a"*32;self.dir=self.src/"echo-ai-results"/self.id;self.dir.mkdir(parents=True)
        self.data=b"\x89PNG\r\n\x1a\n"+b"fixture-not-a-decoded-picture"
        self.path=self.dir/"photo.png";self.path.write_bytes(self.data)
        self.job={"id":self.id,"state":"completed","engine":"images","version":"v1","result":{"engine":"images","version":"v1","request_id":self.id,"artifacts":[{"path":"echo-ai-results/"+self.id+"/photo.png","mime":"image/png","bytes":len(self.data),"sha256":hashlib.sha256(self.data).hexdigest()}]}}
    def tearDown(self):self.tmp.cleanup()
    def stage(self,owner="owner"):return stage_media(self.src,self.dst,owner,self.job)
    def test_copy_and_idempotence(self):
        r=self.stage();self.assertEqual(r,self.stage())
        f=self.dst/r["artifacts"][0]["key"];self.assertEqual(f.read_bytes(),self.data);self.assertEqual(f.stat().st_mode&0o777,0o600)
    def test_owner_separated(self):
        self.assertNotEqual(self.stage()["artifacts"][0]["key"],self.stage("other")["artifacts"][0]["key"])
    def test_wrong_digest(self):
        self.path.write_bytes(self.data[:-1]+b"X")
        with self.assertRaisesRegex(ValueError,"DIGEST"):self.stage()
        self.assertFalse(list(self.dst.rglob("photo.png")))
    def test_wrong_signature(self):
        self.data=b"x"*len(self.data);self.path.write_bytes(self.data)
        self.job["result"]["artifacts"][0]["sha256"]=hashlib.sha256(self.data).hexdigest()
        with self.assertRaisesRegex(ValueError,"SIGNATURE"):self.stage()
    def test_source_symlink(self):
        other=self.dir/"other";self.path.rename(other);self.path.symlink_to(other)
        with self.assertRaises(OSError):self.stage()
    def test_destination_symlink(self):
        scope=self.dst/hashlib.sha256(b"owner").hexdigest();scope.symlink_to(self.src,target_is_directory=True)
        with self.assertRaises(OSError):self.stage()
    def test_nonprivate_destination(self):
        self.dst.chmod(0o755)
        with self.assertRaisesRegex(ValueError,"PRIVATE"):self.stage()
    def test_conflicting_destination_not_overwritten(self):
        f=self.dst/self.stage()["artifacts"][0]["key"];f.write_bytes(b"bad")
        with self.assertRaises(ValueError):self.stage()
        self.assertEqual(f.read_bytes(),b"bad")
    def test_unfinished_job(self):
        self.job["state"]="running"
        with self.assertRaises(ValueError):self.stage()
if __name__=="__main__":unittest.main()
