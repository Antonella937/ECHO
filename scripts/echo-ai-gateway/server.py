"""Local-only Unix socket API and single dispatcher. Explicit opt-in required."""
import argparse, fcntl, json, os, pathlib, re, signal, socketserver, stat, threading
from http.server import BaseHTTPRequestHandler
from gateway import Gateway, MAX_PAYLOAD
from runpod_provider import Runpod
from balance_guard import BalanceGuard

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self,status,value):
        data=json.dumps(value,ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type","application/json")
        self.send_header("Cache-Control","no-store")
        self.send_header("Content-Length",str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def do_POST(self):
        # Only the trusted API service gets filesystem access to this socket.
        if self.server.status_only:
            self.reply(403,{"error":"STATUS_ONLY"});return
        try:
            n=int(self.headers.get("Content-Length","0"))
            if not 1<=n<=MAX_PAYLOAD+2048: raise ValueError("SIZE_LIMIT")
            p=json.loads(self.rfile.read(n))
            if not isinstance(p,dict): raise ValueError("INVALID_REQUEST")
            g=self.server.gateway
            if self.path=="/v1/jobs":
                if set(p)!={"owner","idempotency_key","engine","payload"}: raise ValueError("INVALID_REQUEST")
                self.reply(202,g.submit(p["owner"],p["idempotency_key"],p["engine"],p["payload"]))
            elif self.path=="/v1/jobs/get":
                if set(p)!={"owner","id"}: raise ValueError("INVALID_REQUEST")
                result=g.get(p["owner"],p["id"])
                self.reply(200 if result else 404,result or {"error":"NOT_FOUND"})
            elif self.path=="/v1/jobs/cancel":
                if set(p)!={"owner","id"}: raise ValueError("INVALID_REQUEST")
                self.reply(200,{"cancelled":g.cancel(p["owner"],p["id"])})
            else: self.reply(404,{"error":"NOT_FOUND"})
        except (ValueError,TypeError,KeyError):
            self.reply(400,{"error":"INVALID_OR_UNAVAILABLE_REQUEST"})
        except Exception:
            self.reply(503,{"error":"GATEWAY_UNAVAILABLE"})
    def do_GET(self):
        if self.path=="/v1/status": self.reply(200,self.server.gateway.status())
        else: self.reply(404,{"error":"NOT_FOUND"})

class Server(socketserver.UnixStreamServer):
    def get_request(self):
        sock,addr=super().get_request(); sock.settimeout(5); return sock,addr

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--config",required=True)
    p.add_argument("--state-dir",required=True)
    p.add_argument("--socket",required=True)
    p.add_argument("--status-only",action="store_true",help="Empty registry, no credentials, no dispatcher or provider calls")
    args=p.parse_args()
    if os.environ.get("ECHO_AI_GATEWAY_ENABLED")!="true":
        raise SystemExit("Gateway disabled")
    os.umask(0o077)
    state=pathlib.Path(args.state_dir)
    if not state.is_absolute() or state.is_symlink(): raise SystemExit("Invalid state directory")
    state.mkdir(mode=0o700,parents=True,exist_ok=True)
    if state.stat().st_mode & 0o077 or state.stat().st_uid!=os.getuid(): raise SystemExit("Private state directory required")
    with open(state/"gateway.lock","a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        config=json.loads(pathlib.Path(args.config).read_text())
        if args.status_only and config.get("engines"):
            raise SystemExit("Status-only mode requires an empty engine registry")
        floor=os.environ.get("ECHO_AI_BALANCE_FLOOR_MICROS")
        if config.get("engines") and not floor:raise SystemExit("Balance protection required for enabled engines")
        guard=BalanceGuard(int(floor)) if floor else None
        g=Gateway(str(state/"jobs.db"),config,balance_guard=guard)
        if args.status_only:
            if g.status()["counts"]:
                raise SystemExit("Status-only mode requires an isolated fresh database")
            provider=None
        else:
            provider=Runpod(os.environ.get("RUNPOD_API_KEY"));g.recover()
        path=pathlib.Path(args.socket)
        if not path.is_absolute() or path.is_symlink(): raise SystemExit("Invalid socket")
        # Never remove arbitrary files or a live socket. Operator removes stale socket.
        if path.exists(): raise SystemExit("Socket already exists")
        with Server(str(path),Handler) as server:
            server.gateway=g
            server.status_only=args.status_only
            os.chmod(path,0o660)
            stop=threading.Event()
            def worker():
                while not stop.is_set():
                    try: g.tick(provider)
                    except Exception: pass # next iteration retries local reads only
                    stop.wait(2)
            t=None
            if not args.status_only:
                t=threading.Thread(target=worker,daemon=True);t.start()
            def finish(*_): stop.set()
            signal.signal(signal.SIGTERM,finish); signal.signal(signal.SIGINT,finish)
            server.timeout=0.5
            try:
                while not stop.is_set(): server.handle_request()
            finally:
                stop.set()
                if t is not None:t.join(timeout=20)
                if path.exists() and stat.S_ISSOCK(path.lstat().st_mode): path.unlink()

if __name__=="__main__": main()
