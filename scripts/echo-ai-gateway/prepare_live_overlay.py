"""Prepare minimal source overlay for the live recovery checkout. Never writes to live.
Run from reviewed branch, with --live-root and a NEW private --output directory.
"""
import argparse, hashlib, json, os, pathlib, shutil
ROOT=pathlib.Path(__file__).resolve().parents[2]
SETTINGS="artifacts/echo/src/pages/settings.tsx"
ROUTES="artifacts/api-server/src/routes/ai-engine.ts"
NEW_FILES=(
 "artifacts/echo/src/components/echo/ai-center.tsx",
 "artifacts/echo/src/components/echo/ai-center-status.ts",
 "artifacts/api-server/src/routes/ai-gateway.ts",
 "artifacts/api-server/src/ai-engine/gateway-client.ts",
)
def sha(data):return hashlib.sha256(data).hexdigest()
def insert(text,anchor,replacement):
    if text.count(anchor)!=1:raise ValueError("ANCHOR_MISMATCH")
    return text.replace(anchor,replacement,1)
def prepare(live,source,output):
    live=pathlib.Path(live).resolve(strict=True);source=pathlib.Path(source).resolve(strict=True)
    output=pathlib.Path(output).absolute()
    if output.exists() or output.is_symlink() or output.resolve().is_relative_to(live):
        raise ValueError("NEW_OUTPUT_OUTSIDE_LIVE_REQUIRED")
    files={};manifest={}
    for rel in (SETTINGS,ROUTES):
        p=live/rel
        original=p.read_bytes();text=original.decode("utf-8")
        if "AiCenter" in text or "aiGatewayRouter" in text:raise ValueError("ALREADY_INTEGRATED")
        if rel==SETTINGS:
            if "const { user } = useUser();" not in text or "const language = useLanguage();" not in text:raise ValueError("SETTINGS_CONTEXT_MISMATCH")
            text=insert(text,"import { AutonomySettingsSection }","import { AiCenter } from '@/components/echo/ai-center';\nimport { AutonomySettingsSection }")
            anchor='        <Link href="/creator-hub"'
            text=insert(text,anchor,"        {user?.id && <AiCenter key={user.id} spanish={language === 'es'} />}\n\n"+anchor)
        else:
            text=insert(text,"const router: IRouter = Router();","import { aiGatewayRouter } from './ai-gateway';\n\nconst router: IRouter = Router();")
            text=insert(text,"export default router;","router.use(aiGatewayRouter);\n\nexport default router;")
        files[rel]=text.encode();manifest[rel]={"before_sha256":sha(original),"after_sha256":sha(files[rel])}
    for rel in NEW_FILES:
        if (live/rel).exists() or (live/rel).is_symlink():raise ValueError("NEW_FILE_COLLISION")
        files[rel]=(source/rel).read_bytes()
        manifest[rel]={"before_sha256":None,"after_sha256":sha(files[rel])}
    output.mkdir(mode=0o700)
    for rel,data in files.items():
        dest=output/"overlay"/rel;dest.parent.mkdir(mode=0o700,parents=True,exist_ok=True);dest.write_bytes(data);dest.chmod(0o600)
    (output/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
    (output/"manifest.json").chmod(0o600)
    return manifest
def main():
    p=argparse.ArgumentParser()
    p.add_argument("--live-root",required=True);p.add_argument("--output",required=True)
    args=p.parse_args()
    print(json.dumps(prepare(args.live_root,ROOT,args.output),indent=2))
if __name__=="__main__":main()
