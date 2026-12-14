"""ECHO AI Gateway pilot. Private local API; no provider calls unless configured."""
import json, os, re, sqlite3, time, uuid, hashlib, datetime
from contextlib import contextmanager

ENGINES = ("frank", "music", "images", "video", "gif")
ACTIVE = ("submitting", "running", "uncertain")
TERMINAL = ("completed", "failed", "budget_denied", "cancelled")
MAX_PAYLOAD = 160_000
MAX_OUTPUT = 2_000_000

def encode(value, limit):
    s = json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    if len(s.encode()) > limit:
        raise ValueError("SIZE_LIMIT")
    return s

class Gateway:
    def __init__(self, path, config, clock=time.time):
        self.path, self.clock = path, clock
        self.daily, self.monthly = config["daily_usd_micros"], config["monthly_usd_micros"]
        self.engines = config["engines"]
        for n in (self.daily, self.monthly):
            if type(n) is not int or n <= 0:
                raise ValueError("INVALID_BUDGET")
        for name, engine in self.engines.items():
            if name not in ENGINES or not isinstance(engine.get("version"), str) or not engine["version"]:
                raise ValueError("INVALID_ENGINE")
            if not re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", engine.get("endpoint", "")):
                raise ValueError("INVALID_ENDPOINT")
            if type(engine.get("reserve_usd_micros")) is not int or engine["reserve_usd_micros"] <= 0:
                raise ValueError("INVALID_RESERVE")
            if type(engine.get("timeout_seconds")) is not int or not 1 <= engine["timeout_seconds"] <= 3600:
                raise ValueError("INVALID_TIMEOUT")
        with self.tx() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS jobs (
            id TEXT PRIMARY KEY, owner TEXT NOT NULL, idem TEXT NOT NULL,
            engine TEXT NOT NULL, version TEXT NOT NULL, endpoint TEXT NOT NULL,
            payload TEXT, digest TEXT NOT NULL, state TEXT NOT NULL,
            reserve INTEGER NOT NULL, timeout INTEGER NOT NULL,
            created REAL NOT NULL, dispatched REAL, day TEXT, month TEXT,
            remote TEXT, result TEXT, error TEXT,
            UNIQUE(owner,idem))""")
            db.execute("CREATE INDEX IF NOT EXISTS jobs_state ON jobs(state,created)")
    @contextmanager
    def tx(self):
        db = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        db.row_factory = sqlite3.Row
        try:
            db.execute("BEGIN IMMEDIATE")
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()
    def submit(self, owner, idem, engine, payload):
        if not isinstance(owner,str) or not 1 <= len(owner) <= 120 or not isinstance(idem,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,120}",idem):
            raise ValueError("INVALID_SCOPE")
        if engine not in self.engines or not isinstance(payload,dict):
            raise ValueError("ENGINE_UNAVAILABLE")
        s = encode(payload,MAX_PAYLOAD)
        digest = hashlib.sha256(encode([engine,payload],MAX_PAYLOAD+200).encode()).hexdigest()
        e = self.engines[engine]
        with self.tx() as db:
            old = db.execute("SELECT * FROM jobs WHERE owner=? AND idem=?",(owner,idem)).fetchone()
            if old:
                if old["digest"] != digest:
                    raise ValueError("IDEMPOTENCY_CONFLICT")
                return self.public(old)
            if db.execute("SELECT count(*) FROM jobs WHERE state='queued'").fetchone()[0] >= 20:
                raise ValueError("QUEUE_FULL")
            ident = uuid.uuid4().hex
            db.execute("""INSERT INTO jobs(id,owner,idem,engine,version,endpoint,payload,digest,state,reserve,timeout,created)
                        VALUES(?,?,?,?,?,?,?,?,'queued',?,?,?)""",
                       (ident,owner,idem,engine,e["version"],e["endpoint"],s,digest,e["reserve_usd_micros"],e["timeout_seconds"],self.clock()))
            return self.public(db.execute("SELECT * FROM jobs WHERE id=?",(ident,)).fetchone())
    def public(self, r):
        return {k:r[k] for k in ("id","engine","version","state","created","error")} | {
            "reserved_usd_micros": r["reserve"] if r["dispatched"] is not None else 0,
            "result":json.loads(r["result"]) if r["result"] is not None else None}
    def get(self,owner,ident):
        with self.tx() as db:
            r=db.execute("SELECT * FROM jobs WHERE id=? AND owner=?",(ident,owner)).fetchone()
            return self.public(r) if r else None
    def cancel(self,owner,ident):
        with self.tx() as db:
            changed=db.execute("UPDATE jobs SET state='cancelled',payload=NULL WHERE id=? AND owner=? AND state='queued'",(ident,owner)).rowcount
            return bool(changed)
    def periods(self):
        dt=datetime.datetime.fromtimestamp(self.clock(),datetime.timezone.utc)
        return dt.date().isoformat(),dt.strftime("%Y-%m")
    def totals(self,db,day,month):
        return tuple(db.execute("SELECT coalesce(sum(reserve),0) FROM jobs WHERE dispatched IS NOT NULL AND "+col+"=?",(value,)).fetchone()[0] for col,value in (("day",day),("month",month)))
    def status(self):
        with self.tx() as db:
            d,m=self.totals(db,*self.periods())
            counts={r[0]:r[1] for r in db.execute("SELECT state,count(*) FROM jobs GROUP BY state")}
            return {"engines":{name:{"configured":name in self.engines,"version":self.engines.get(name,{}).get("version")} for name in ENGINES},
                    "daily_reserved_usd_micros":d,"monthly_reserved_usd_micros":m,
                    "daily_limit_usd_micros":self.daily,"monthly_limit_usd_micros":self.monthly,"counts":counts}
    def recover(self):
        # A crash between remote submission and saving its ID is ambiguous.
        with self.tx() as db:
            db.execute("UPDATE jobs SET state='uncertain',payload=NULL,error='SUBMIT_UNCONFIRMED' WHERE state='submitting'")
    def claim(self):
        with self.tx() as db:
            active=db.execute("SELECT * FROM jobs WHERE state IN ('submitting','running','uncertain') LIMIT 1").fetchone()
            if active:
                return dict(active) if active["state"]=="running" else None
            r=db.execute("SELECT * FROM jobs WHERE state='queued' ORDER BY CASE engine WHEN 'frank' THEN 0 ELSE 1 END,created,rowid LIMIT 1").fetchone()
            if not r:
                return None
            e=self.engines.get(r["engine"])
            if not e or any(r[col]!=e[key] for col,key in (("version","version"),("endpoint","endpoint"),("reserve","reserve_usd_micros"),("timeout","timeout_seconds"))):
                db.execute("UPDATE jobs SET state='failed',payload=NULL,error='CONFIG_CHANGED' WHERE id=?",(r["id"],))
                return None
            day,month=self.periods()
            d,m=self.totals(db,day,month)
            if d+r["reserve"]>self.daily or m+r["reserve"]>self.monthly:
                db.execute("UPDATE jobs SET state='budget_denied',payload=NULL,error='BUDGET_LIMIT' WHERE id=?",(r["id"],))
                return None
            db.execute("UPDATE jobs SET state='submitting',dispatched=?,day=?,month=? WHERE id=?",(self.clock(),day,month,r["id"]))
            return dict(db.execute("SELECT * FROM jobs WHERE id=?",(r["id"],)).fetchone())
    def update(self,ident,expected,state,remote=None,result=None,error=None):
        with self.tx() as db:
            db.execute("UPDATE jobs SET state=?,remote=coalesce(?,remote),result=?,error=?,payload=NULL WHERE id=? AND state=?",
                       (state,remote,result,error,ident,expected))
    def tick(self,provider):
        r=self.claim()
        if not r:
            return
        ident=r["id"]
        if r["state"]=="submitting":
            try:
                remote=provider.submit(r["endpoint"],{"engine":r["engine"],"version":r["version"],"request_id":ident,"payload":json.loads(r["payload"])})
                if not isinstance(remote,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,200}",remote):
                    raise ValueError("INVALID_REMOTE_ID")
                self.update(ident,"submitting","running",remote=remote)
            except Exception:
                # Never resend a POST when its outcome is unknown.
                self.update(ident,"submitting","uncertain",error="SUBMIT_UNCONFIRMED")
            return
        try:
            response=provider.status(r["endpoint"],r["remote"])
            state=response.get("status")
            if state=="COMPLETED":
                try:
                    result=encode(response["output"],MAX_OUTPUT)
                except (ValueError,KeyError,TypeError):
                    self.update(ident,"running","failed",error="INVALID_OUTPUT")
                    return
                self.update(ident,"running","completed",result=result)
                return
            if state in ("FAILED","CANCELLED","TIMED_OUT"):
                self.update(ident,"running","failed",error="REMOTE_"+state)
                return
        except Exception:
            pass
        if self.clock()-r["dispatched"]>=r["timeout"]:
            # Do not free capacity on a timeout unless termination is confirmed.
            self.update(ident,"running","uncertain",error="REMOTE_STATUS_UNCONFIRMED")
