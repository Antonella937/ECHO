import hashlib, pathlib, tempfile, unittest, subprocess
from global_pull import GlobalPull,VOLUME
class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.tmp.name)
        self.cli=self.root/"cli";self.cli.write_bytes(b"fixture")
        self.sha=hashlib.sha256(b"fixture").hexdigest()
        self.data=b"\x89PNG\r\n\x1a\nfixture"
        self.calls=[];self.support=True;self.write=True
        self.p=GlobalPull(self.cli,self.sha,self.run_fake)
        self.spool=self.root/"spool";self.dest=self.root/"dest";self.spool.mkdir(mode=0o700);self.dest.mkdir(mode=0o700)
        self.id="a"*32
        self.job={"id":self.id,"state":"completed","engine":"images","version":"v1","result":{"engine":"images","version":"v1","request_id":self.id,"artifacts":[{"path":"echo-ai-results/"+self.id+"/photo.png","mime":"image/png","bytes":len(self.data),"sha256":hashlib.sha256(self.data).hexdigest()}]}}
    def tearDown(self):self.tmp.cleanup()
    def run_fake(self,args,**kw):
        self.calls.append(args)
        if args[-1]=="--help":return subprocess.CompletedProcess(args,0,"  download   download files\n" if self.support else "  get  get volume\n","")
        if self.write:pathlib.Path(args[-1]).write_bytes(self.data)
        return subprocess.CompletedProcess(args,0,"","")
    def test_no_command(self):
        self.support=False
        with self.assertRaisesRegex(ValueError,"UNSUPPORTED"):self.p.media(self.spool,self.dest,"owner",self.job)
        self.assertEqual(len(self.calls),1)
    def test_zero_exit_no_file(self):
        self.write=False
        with self.assertRaisesRegex(ValueError,"MISSING_TRANSFER"):self.p.media(self.spool,self.dest,"owner",self.job)
        self.assertFalse(list(self.dest.rglob("photo.png")))
    def test_transfer_staging(self):
        result=self.p.media(self.spool,self.dest,"owner",self.job)
        self.assertEqual((self.dest/result["artifacts"][0]["key"]).read_bytes(),self.data)
        self.assertEqual(self.calls[1][3],VOLUME)
        self.assertEqual(list(self.spool.iterdir()),[])
    def test_digest_mismatch(self):
        self.data=self.data[:-1]+b"X"
        with self.assertRaisesRegex(ValueError,"DIGEST"):self.p.media(self.spool,self.dest,"owner",self.job)
    def test_invalid_path(self):
        with self.assertRaisesRegex(ValueError,"PATH"):self.p.fetch("../secret",self.root/"file",10)
        self.assertEqual(self.calls,[])
    def test_invalid_cli_digest(self):
        with self.assertRaisesRegex(ValueError,"UNVERIFIED"):GlobalPull(self.cli,"a"*64,self.run_fake)
    def test_backup_existing(self):
        with self.assertRaisesRegex(ValueError,"BACKUP_EXISTS"):self.p.backup_frank(self.spool,self.dest)
        self.assertEqual(self.calls,[])
if __name__=="__main__":unittest.main()
