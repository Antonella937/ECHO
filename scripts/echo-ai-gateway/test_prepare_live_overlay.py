import tempfile,pathlib,unittest,json
from prepare_live_overlay import prepare,SETTINGS,ROUTES,NEW_FILES
class Tests(unittest.TestCase):
    def setUp(self):
        self.t=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.t.name);self.live=self.root/"live";self.src=self.root/"src"
        self.original={SETTINGS:"import { AutonomySettingsSection } from 'a';\nconst { user } = useUser();\nconst language = useLanguage();\n        <Link href=\"/creator-hub\" />\n// live-only\n",ROUTES:"const router: IRouter = Router();\nrouter.use(existing);\nexport default router;\n"}
        for rel,s in self.original.items():
            p=self.live/rel;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(s)
        for rel in NEW_FILES:
            p=self.src/rel;p.parent.mkdir(parents=True,exist_ok=True);p.write_text("// new")
    def tearDown(self):self.t.cleanup()
    def test_preserves_live_and_adds_only_expected_files(self):
        out=self.root/"out";m=prepare(self.live,self.src,out)
        self.assertEqual(set(m),{SETTINGS,ROUTES,*NEW_FILES})
        for rel,s in self.original.items():self.assertEqual((self.live/rel).read_text(),s)
        self.assertIn("// live-only",(out/"overlay"/SETTINGS).read_text())
        self.assertIn("router.use(existing)",(out/"overlay"/ROUTES).read_text())
    def test_duplicate_anchor_blocks(self):
        p=self.live/ROUTES;p.write_text(p.read_text()+"export default router;")
        with self.assertRaisesRegex(ValueError,"ANCHOR"):prepare(self.live,self.src,self.root/"out")
        self.assertFalse((self.root/"out").exists())
    def test_collision_blocks(self):
        p=self.live/NEW_FILES[0];p.parent.mkdir(parents=True,exist_ok=True);p.write_text("existing")
        with self.assertRaisesRegex(ValueError,"COLLISION"):prepare(self.live,self.src,self.root/"out")
    def test_live_output_blocks(self):
        with self.assertRaises(ValueError):prepare(self.live,self.src,self.live/"out")
if __name__=="__main__":unittest.main()
