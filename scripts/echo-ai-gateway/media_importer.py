"""Private verified media staging. The transport and ECHO publication are separate."""
import os, stat, hashlib, secrets, re
from pathlib import Path
from contextlib import contextmanager
from model_registry import validate_output

DIRFLAGS=os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW
FILEFLAGS=os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK

@contextmanager
def directory(parent,name,create=False):
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}",name):
        raise ValueError("INVALID_DIRECTORY")
    if create:
        try: os.mkdir(name,0o700,dir_fd=parent)
        except FileExistsError: pass
    fd=os.open(name,DIRFLAGS,dir_fd=parent)
    try: yield fd
    finally: os.close(fd)

def signature_ok(mime,head):
    if mime=="image/png": return head.startswith(b"\x89PNG\r\n\x1a\n")
    if mime=="image/jpeg": return head.startswith(b"\xff\xd8\xff")
    if mime=="image/webp": return head[:4]==b"RIFF" and head[8:12]==b"WEBP"
    if mime=="image/gif": return head.startswith((b"GIF87a",b"GIF89a"))
    if mime=="audio/wav": return head[:4]==b"RIFF" and head[8:12]==b"WAVE"
    if mime=="audio/flac": return head.startswith(b"fLaC")
    if mime=="audio/mpeg": return head.startswith(b"ID3") or len(head)>1 and head[0]==255 and head[1]&224==224
    if mime=="video/mp4": return head[4:8]==b"ftyp"
    if mime=="video/webm": return head.startswith(b"\x1a\x45\xdf\xa3")
    return False

def verify(fd,a,target=None):
    s=os.fstat(fd)
    if not stat.S_ISREG(s.st_mode) or s.st_size!=a["bytes"]:
        raise ValueError("ARTIFACT_SIZE_OR_TYPE")
    total=0; h=hashlib.sha256(); head=b""
    while True:
        data=os.read(fd,1024*1024)
        if not data:break
        total+=len(data)
        if total>a["bytes"]:raise ValueError("ARTIFACT_SIZE_OR_TYPE")
        if len(head)<32:head=(head+data)[:32]
        h.update(data)
        if target is not None:
            view=memoryview(data)
            while view:
                n=os.write(target,view)
                if n<=0:raise OSError("WRITE_FAILED")
                view=view[n:]
    if total!=a["bytes"] or h.hexdigest()!=a["sha256"]:raise ValueError("ARTIFACT_DIGEST_MISMATCH")
    if not signature_ok(a["mime"],head):raise ValueError("ARTIFACT_SIGNATURE_MISMATCH")

def stage_media(source_root,dest_root,owner,job):
    """Job must be obtained from the authenticated owner's DB lookup, never client JSON.
    Roots are trusted operator paths with protected ancestors. Destination must be
    private to the service. Source is a locally available volume or transfer spool.
    No URL fetching, no public file registration, no deletion of source.
    """
    if not isinstance(owner,str) or not 1<=len(owner)<=120 or job.get("state")!="completed":
        raise ValueError("INVALID_IMPORT_SCOPE")
    ident=job["id"]; engine=job["engine"]
    if not re.fullmatch(r"[a-f0-9]{32}",ident) or engine=="frank":raise ValueError("INVALID_IMPORT_JOB")
    output=validate_output(engine,job["version"],ident,job["result"])
    scope=hashlib.sha256(owner.encode()).hexdigest()
    sroot=os.open(source_root,DIRFLAGS)
    try:
        droot=os.open(dest_root,DIRFLAGS)
        try:
            rootstat=os.fstat(droot)
            if rootstat.st_uid!=os.getuid() or rootstat.st_mode & 0o077:raise ValueError("PRIVATE_DESTINATION_REQUIRED")
            with directory(sroot,"echo-ai-results") as results, directory(results,ident) as src, directory(droot,scope,True) as own, directory(own,ident,True) as dst:
                for a in output["artifacts"]:
                    name=Path(a["path"]).name
                    source=os.open(name,FILEFLAGS,dir_fd=src)
                    temp=".stage-"+secrets.token_hex(16)
                    try:
                        target=os.open(temp,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=dst)
                        try:
                            verify(source,a,target);os.fsync(target)
                        finally:os.close(target)
                        try:os.link(temp,name,src_dir_fd=dst,dst_dir_fd=dst,follow_symlinks=False)
                        except FileExistsError:
                            old=os.open(name,FILEFLAGS,dir_fd=dst)
                            try:verify(old,a)
                            finally:os.close(old)
                        os.fsync(dst)
                    finally:
                        os.close(source)
                        try:os.unlink(temp,dir_fd=dst)
                        except FileNotFoundError:pass
        finally:os.close(droot)
    finally:os.close(sroot)
    return {"job_id":ident,"engine":engine,"state":"verified_staging","artifacts":[{"key":scope+"/"+ident+"/"+Path(a["path"]).name,"mime":a["mime"],"bytes":a["bytes"],"sha256":a["sha256"]} for a in output["artifacts"]]}
