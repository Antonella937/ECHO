"""Pull verified artifacts from the existing global volume, with no GPU.
This is an operator-side read-only adapter, not a public upload service.
"""
import hashlib, os, pathlib, re, shutil, subprocess, tempfile
from model_registry import validate_output
from media_importer import stage_media
from frank_backup import create as create_backup, EXPECTED_SHA

VOLUME="cmxjvd7tv000007ibdoqx4mh8"
FRANK_PATH="echo-mind/qwen35-v32-prep/results-frank-final-a-01/checkpoint-010"
MAX_CONFIG=1_000_000
FRANK_BYTES=116429720

def private_dir(path):
    p=pathlib.Path(path)
    if not p.is_absolute() or p.is_symlink() or not p.is_dir() or p.stat().st_uid!=os.getuid() or p.stat().st_mode&0o077:
        raise ValueError("PRIVATE_DIRECTORY_REQUIRED")
    return p

def checksum(p):
    if p.is_symlink() or not p.is_file():raise ValueError("MISSING_TRANSFER")
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()

class GlobalPull:
    def __init__(self,cli,cli_sha256,runner=subprocess.run):
        self.cli=pathlib.Path(cli)
        if not self.cli.is_absolute() or not re.fullmatch(r"[a-f0-9]{64}",cli_sha256) or checksum(self.cli)!=cli_sha256:
            raise ValueError("UNVERIFIED_CLI")
        self.runner=runner
    def run(self,args,timeout):
        # No credentials, arbitrary URL, or shell command in arguments.
        # Do not log provider stderr: it may include private transfer details.
        try:
            r=self.runner([str(self.cli),*args],capture_output=True,text=True,timeout=timeout,check=False)
        except (subprocess.TimeoutExpired,OSError):raise ValueError("TRANSFER_UNAVAILABLE") from None
        if r.returncode:raise ValueError("TRANSFER_UNAVAILABLE")
        return r.stdout
    def probe(self):
        help=self.run(["global-volume","--help"],15)
        if not re.search(r"(?m)^\s+download\s+",help):
            raise ValueError("GLOBAL_VOLUME_DOWNLOAD_UNSUPPORTED")
    def fetch(self,remote,local,max_size,expected_sha=None,exact_size=None):
        if not re.fullmatch(r"[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*",remote) or any(part in (".","..") for part in remote.split("/")):
            raise ValueError("INVALID_REMOTE_PATH")
        local=pathlib.Path(local)
        if local.exists() or local.is_symlink():raise ValueError("TRANSFER_DESTINATION_EXISTS")
        if shutil.disk_usage(local.parent).free<max_size+64*1024*1024:raise ValueError("INSUFFICIENT_DISK")
        self.run(["global-volume","download",VOLUME,remote,str(local)],300)
        # Exit zero is not success: unsupported subcommands may print help.
        if local.is_symlink() or not local.is_file():raise ValueError("MISSING_TRANSFER")
        n=local.stat().st_size
        if not 0<n<=max_size or exact_size is not None and n!=exact_size:raise ValueError("TRANSFER_SIZE_MISMATCH")
        if expected_sha and checksum(local)!=expected_sha:raise ValueError("TRANSFER_DIGEST_MISMATCH")
        local.chmod(0o600)
    def media(self,spool,destination,owner,job):
        spool=private_dir(spool);destination=private_dir(destination)
        if job.get("state")!="completed" or job.get("engine")=="frank":raise ValueError("INVALID_JOB")
        ident=job["id"]
        if not re.fullmatch(r"[a-f0-9]{32}",ident):raise ValueError("INVALID_JOB")
        result=validate_output(job["engine"],job["version"],ident,job["result"])
        self.probe()
        with tempfile.TemporaryDirectory(dir=spool,prefix="pull-") as tmp:
            root=pathlib.Path(tmp)
            for a in result["artifacts"]:
                local=root/a["path"];local.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
                self.fetch(a["path"],local,a["bytes"],a["sha256"],a["bytes"])
            return stage_media(root,destination,owner,job)
    def backup_frank(self,spool,destination):
        spool=private_dir(spool);destination=pathlib.Path(destination)
        private_dir(destination.parent)
        if destination.exists() or destination.is_symlink():raise ValueError("BACKUP_EXISTS")
        self.probe()
        with tempfile.TemporaryDirectory(dir=spool,prefix="frank-pull-") as tmp:
            root=pathlib.Path(tmp)
            self.fetch(FRANK_PATH+"/adapter_config.json",root/"adapter_config.json",MAX_CONFIG)
            self.fetch(FRANK_PATH+"/adapter_model.safetensors",root/"adapter_model.safetensors",FRANK_BYTES,EXPECTED_SHA,FRANK_BYTES)
            return create_backup(root,destination)
