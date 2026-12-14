"""Create/verify an independent, private adapter backup from mounted local files.
No network, no deletion of originals, no model execution, no credential transfer.
"""
import argparse, hashlib, json, os, pathlib, shutil, tempfile, stat

EXPECTED_SHA="44f5180add87a60ff6ffe5ec29438bc72cb9efb0f532218d827d8b03676bff7d"
FILES=("adapter_model.safetensors","adapter_config.json")
def digest(p):
    if p.is_symlink() or not p.is_file():raise ValueError("NOT_REGULAR_FILE")
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def verify(root,expected=EXPECTED_SHA):
    root=pathlib.Path(root)
    if root.is_symlink() or not root.is_dir():raise ValueError("INVALID_BACKUP")
    manifest=root/"manifest.json"
    if manifest.is_symlink():raise ValueError("INVALID_MANIFEST")
    data=json.loads(manifest.read_text())
    if data.get("base_revision")!="c202236235762e1c871ad0ccb60c8ee5ba337b9a" or set(data.get("files",{}))!=set(FILES):raise ValueError("INVALID_MANIFEST")
    for name in FILES:
        p=root/name; row=data["files"][name]
        if digest(p)!=row["sha256"] or p.stat().st_size!=row["bytes"]:raise ValueError("BACKUP_CHECKSUM_MISMATCH")
    if data["files"][FILES[0]]["sha256"]!=expected:raise ValueError("ADAPTER_MISMATCH")
    return data
def create(source,destination,expected=EXPECTED_SHA):
    source=pathlib.Path(source);destination=pathlib.Path(destination)
    if source.is_symlink() or not source.is_dir() or destination.exists() or destination.is_symlink():raise ValueError("INVALID_BACKUP_PATH")
    parent=destination.parent
    if parent.is_symlink() or not parent.is_dir() or parent.stat().st_uid!=os.getuid() or parent.stat().st_mode&0o077:raise ValueError("PRIVATE_BACKUP_PARENT_REQUIRED")
    if digest(source/FILES[0])!=expected:raise ValueError("ADAPTER_MISMATCH")
    old=os.umask(0o077)
    try:
        with tempfile.TemporaryDirectory(dir=parent,prefix=".backup-") as tmp:
            stage=pathlib.Path(tmp)/"payload";stage.mkdir(mode=0o700)
            data={"model":"frank-a10","base_revision":"c202236235762e1c871ad0ccb60c8ee5ba337b9a","files":{}}
            for name in FILES:
                p=source/name;before=digest(p)
                shutil.copyfile(p,stage/name);(stage/name).chmod(0o600)
                after=digest(stage/name)
                if before!=after:raise ValueError("SOURCE_CHANGED")
                data["files"][name]={"sha256":after,"bytes":(stage/name).stat().st_size}
            (stage/"manifest.json").write_text(json.dumps(data,indent=2)+"\n")
            verify(stage,expected)
            # Reserve a new destination without overwriting any existing backup.
            destination.mkdir(mode=0o700)
            for name in (*FILES,"manifest.json"):
                os.link(stage/name,destination/name,follow_symlinks=False)
            return verify(destination,expected)
    finally:os.umask(old)
def main():
    p=argparse.ArgumentParser()
    sub=p.add_subparsers(dest="mode",required=True)
    c=sub.add_parser("create");c.add_argument("source");c.add_argument("destination")
    v=sub.add_parser("verify");v.add_argument("destination")
    a=p.parse_args()
    print(json.dumps(create(a.source,a.destination) if a.mode=="create" else verify(a.destination),indent=2))
if __name__=="__main__":main()
