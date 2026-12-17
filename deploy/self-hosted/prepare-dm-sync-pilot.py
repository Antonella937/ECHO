#!/usr/bin/env python3
"""Prepare a DM sync candidate from the deployed local source; never deploy or modify production data."""
from pathlib import Path
import json, os, shutil, subprocess, sys, tempfile
os.umask(0o077)
home=Path.home()
stage=Path(sys.argv[1]).resolve()
assert stage.parent==home and stage.name.startswith("echo-image-stage-")
plan=json.loads((stage/"release-plan.json").read_text())
cmd=plan["compose"]+["-f",plan["overlay"]]
names=plan["services"]
def docker(*args):
    r=subprocess.run(["sudo","docker",*args],capture_output=True,text=True,check=True)
    return r.stdout
live={}
for s in ("api","web"):
    cid=docker(*cmd,"ps","-q",names[s]).strip()
    assert cid and "\n" not in cid,"CONTAINER_UNAVAILABLE"
    live[s]=json.loads(docker("inspect",cid))[0]
    assert live[s]["State"]["Running"],"SERVICE_NOT_RUNNING"
    assert live[s]["Image"]==json.loads(docker("image","inspect","echo-image-candidate-"+s+":pilot02"))[0]["Id"],"LIVE_RELEASE_CHANGED: "+s
source=stage/"validation-source"
assert source.is_dir()
target=Path(tempfile.mkdtemp(prefix="echo-dm-sync-stage-",dir=home))
work=target/"source"
shutil.copytree(source,work,symlinks=True)
def patch(rel,replacements):
    p=work/rel
    s=p.read_text()
    original=s
    for a,b in replacements:
        assert s.count(a)==1,"SOURCE_ANCHOR_MISMATCH: "+rel+" "+a[:90]
        s=s.replace(a,b,1)
    assert s!=original
    p.write_text(s)
    print("PATCH_OK",rel,flush=True)
root="artifacts/echo/src/"
patch(root+"store/synchronization.ts",[
("  private fastAcknowledged = new Set<string>();","""  private fastAcknowledged = new Set<string>();
  private confirmedMessageIds = new Set<string>();
  private fastRunning: Promise<void> | null = null;
  isMessageConfirmed(id: string): boolean {
    return this.confirmedMessageIds.has(id) || this.fastAcknowledged.has(id);
  }
  private observeRemoteMessages(state: SocialState | null) {
    this.confirmedMessageIds = new Set((state?.messages ?? []).map(m => m.id));
  }"""),
("  private async flushPendingPlainTexts() {","""  private flushPendingPlainTexts(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.fastRunning) return this.fastRunning;
    this.fastRunning = this.sendPendingPlainTexts().finally(() => { this.fastRunning = null; });
    return this.fastRunning;
  }
  private async sendPendingPlainTexts() {"""),
("        this.fastAcknowledged.add(m.id);","        this.fastAcknowledged.add(m.id);\n        this.emit();"),
("      this.remoteRevision = remote.revision;","      this.remoteRevision = remote.revision;\n      this.observeRemoteMessages(remote.state);"),
("    this.generation++;\n    // Persist the pending change even when network requests fail.","    this.generation++;\n    // Persist the pending change even when network requests fail."),
("    this.emit();\n  }\n  async importLegacy() {","    this.emit();\n    // Do not wait for a full-state synchronization already in flight.\n    void this.flushPendingPlainTexts().catch(() => undefined);\n  }\n  async importLegacy() {"),
("        const remote = await this.io.loadUniverse(this.universeId);\n        if (this.stopped) return;","        const remote = await this.io.loadUniverse(this.universeId);\n        if (this.stopped) return;\n        this.observeRemoteMessages(remote.state);"),
("        this.remoteRevision = saved.revision;","        this.remoteRevision = saved.revision;\n        this.observeRemoteMessages(saved.state);"),
])
patch(root+"store/social-store.tsx",[
("  syncConflictCount: number;","  syncConflictCount: number;\n  isMessageConfirmed(id: string): boolean;"),
("      if (now - lastRefresh < 15000) return;","      if (now - lastRefresh < 2000) return;"),
("      syncConflictCount: view.conflicts.length,","      syncConflictCount: view.conflicts.length,\n      isMessageConfirmed: (id: string) => coordinator.current?.isMessageConfirmed(id) ?? false,"),
("view.conflicts.length, actions, dispatch, adapter, charactersById]);","view, actions, dispatch, adapter, charactersById]);")
])
patch(root+"pages/conversation.tsx",[
("  const { me, character, actions, state } = useSocial();","  const { me, character, actions, state, isMessageConfirmed } = useSocial();"),
("""    void refreshDmRef.current().catch(() => {
      // The sync coordinator retains and surfaces conflicts/errors globally.
      // A failed refresh must not discard locally composed messages.
    });
  }, [id, user?.id, identityId]);""",
"""    const refresh = () => {
      if (document.visibilityState === 'hidden' || !navigator.onLine) return;
      void refreshDmRef.current().catch(() => undefined);
    };
    refresh();
    const timer = window.setInterval(refresh, 5000);
    window.addEventListener('online', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', refresh);
    };
  }, [id, user?.id, identityId]);"""),
("key={m.id} m={m} layout={appearance.layout??'chat'}","key={m.id} m={m} confirmed={isMessageConfirmed(m.id)} layout={appearance.layout??'chat'}"),
("function Bubble({ m, layout, mine,","function Bubble({ m, confirmed, layout, mine,"),
("  m: Message; layout: 'chat' | 'narrative';","  m: Message; confirmed: boolean; layout: 'chat' | 'narrative';"),
("{t(m.readBy.includes(otherId)?'Visto':'Enviado')}","{confirmed?t(m.readBy.includes(otherId)?'Visto':'Enviado'):t('Pendiente')}"),
("<CheckCheck size={14}/>{confirmed?","{confirmed?<CheckCheck size={14}/>:null}{confirmed?")
])
patch(root+"store/persistence.ts",[
("export function savePendingPlainText(message:SocialState['messages'][number],universeId:string) {","export async function savePendingPlainText(message:SocialState['messages'][number],universeId:string) {\n  const controller = new AbortController();\n  const timer = setTimeout(() => controller.abort(), 12000);"),
("  return customFetch<{id:string;revision:number;status:'saved'|'already_saved'}>(","  try { return await customFetch<{id:string;revision:number;status:'saved'|'already_saved'}>("),
("method:'POST',responseType:'json',headers:{'Content-Type':'application/json'},\n      body:JSON.stringify({id,senderId,recipientId,text,createdAt}),\n    });","method:'POST',responseType:'json',headers:{'Content-Type':'application/json'},\n      signal:controller.signal,body:JSON.stringify({id,senderId,recipientId,text,createdAt}),\n    }); } finally { clearTimeout(timer); }")
])
# Do not change authorization, provider routing, permissions, or database schema.
# Preserve exact runtime configuration. Build only the web candidate.
model=json.loads(docker(*cmd,"config","--format","json"))
args={}
for s in names.values():
    b=model["services"][s].get("build") or {}
    if isinstance(b,dict):
        for k,v in (b.get("args") or {}).items():
            if k in ("VITE_CLERK_PUBLISHABLE_KEY","VITE_CLERK_PROXY_URL") and v:
                assert k not in args or args[k]==v
                args[k]=v
running=dict(x.split("=",1) for x in live["api"]["Config"]["Env"] if "=" in x)
key=args.get("VITE_CLERK_PUBLISHABLE_KEY") or running.get("VITE_CLERK_PUBLISHABLE_KEY") or running.get("CLERK_PUBLISHABLE_KEY")
assert key and key.startswith(("pk_live_","pk_test_")),"CLERK_PUBLIC_KEY_NOT_FOUND"
args["VITE_CLERK_PUBLISHABLE_KEY"]=key
if running.get("VITE_CLERK_PROXY_URL"): args.setdefault("VITE_CLERK_PROXY_URL",running["VITE_CLERK_PROXY_URL"])
# Print only booleans and counts, no secrets.
a=set(x.strip() for x in running.get("ECHO_BETA_ALLOWED_USER_IDS","").split(",") if x.strip())
b=set(x.strip() for x in running.get("ECHO_AUTONOMY_PRIVATE_BETA_OWNER_IDS","").split(",") if x.strip())
print("FAST_SCOPE_CHECK",{"fast_users":len(a),"autonomy_users":len(b),"intersection":len(a&b)},flush=True)
buildargs=[item for k,v in args.items() for item in ("--build-arg",k+"="+v)]
for kind,tag in (("build","echo-dm-sync-validation:pilot01"),("web","echo-dm-sync-web:pilot01")):
    subprocess.run(["sudo","docker","build","--target",kind,"-t",tag,"-f",str(work/"deploy/self-hosted/Dockerfile"),*buildargs,str(work)],check=True)
    if kind=="build":
        subprocess.run(["sudo","docker","run","--rm","--network","none",tag,"pnpm","--filter","@workspace/echo","exec","tsx","--test","tests/privacy-sync.test.ts"],check=True)
overlay=target/"dm-sync-release.json"
overlay.write_text(json.dumps({"services":{names["web"]:{"image":"echo-dm-sync-web:pilot01","pull_policy":"never"}}}))
after=json.loads(docker(*cmd,"-f",str(overlay),"config","--format","json"))
for s,conf in model["services"].items():
    expected=dict(conf)
    if s==names["web"]: expected.update(image="echo-dm-sync-web:pilot01",pull_policy="never")
    assert after["services"][s]==expected,"UNEXPECTED_COMPOSE_CHANGE"
print("DM_SYNC_CANDIDATE_READY",str(target),flush=True)
print("NO_DEPLOY: no service restarted; verify fast-route rejection separately",flush=True)
