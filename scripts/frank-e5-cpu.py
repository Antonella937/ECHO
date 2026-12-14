"""Private HTTP wrapper around the previously validated LocalEmbedding.
No download, database, or external API. Start only with a verified lab directory.
"""
import argparse
import json
import sys
from collections import OrderedDict
from pathlib import Path
from http.server import HTTPServer, BaseHTTPRequestHandler

def handler_for(embedding, model_id):
    cache = OrderedDict()
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args): pass
        def respond(self, code, value):
            data=json.dumps(value,ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type","application/json")
            self.send_header("Cache-Control","no-store")
            self.send_header("Content-Length",str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        def do_GET(self):
            if self.path=="/health":
                self.respond(200,{"ready":True,"model":model_id,"dimensions":384})
            else: self.respond(404,{"error":"NOT_FOUND"})
        def do_POST(self):
            if self.path!="/v1/embeddings":
                self.respond(404,{"error":"NOT_FOUND"}); return
            try:
                size=int(self.headers.get("Content-Length","0"))
                if not 0<size<=160000: raise ValueError()
                body=json.loads(self.rfile.read(size))
                if body.get("model")!=model_id or body.get("encoding_format","float")!="float": raise ValueError()
                items=body["input"]
                if not isinstance(items,list) or not 1<=len(items)<=16: raise ValueError()
                if any(not isinstance(x,str) or len(x)>4100 or not x.startswith(("query: ","passage: ")) for x in items): raise ValueError()
            except (ValueError,TypeError,KeyError,AttributeError):
                self.respond(400,{"error":"INVALID_EMBEDDING_REQUEST"}); return
            try:
                import hashlib
                data=[]
                for i,item in enumerate(items):
                    query=item.startswith("query: ")
                    key=hashlib.sha256(item.encode()).digest()
                    # Cache only passage vectors, never raw text or queries. Authorization
                    # is performed by the calling repository before sending candidates.
                    vector=cache.get(key) if not query else None
                    if vector is None:
                        vector=embedding.encode(item.split(": ",1)[1],query)
                        if len(vector)!=384: raise ValueError()
                        if not query:
                            cache[key]=vector
                            if len(cache)>1024: cache.popitem(last=False)
                    else: cache.move_to_end(key)
                    data.append({"index":i,"embedding":vector,"object":"embedding"})
                self.respond(200,{"object":"list","model":model_id,"data":data})
            except (BrokenPipeError,ConnectionResetError): return
            except Exception: self.respond(503,{"error":"EMBEDDING_UNAVAILABLE"})
    return Handler

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--lab-root",required=True)
    p.add_argument("--port",type=int,default=17992)
    args=p.parse_args()
    root=Path(args.lab_root).resolve()
    sys.path.insert(0,str(root))
    from semantic import LocalEmbedding
    embedding=LocalEmbedding(root/"embedding-model")
    with HTTPServer(("127.0.0.1",args.port),handler_for(embedding,embedding.identity)) as server:
        server.serve_forever()

if __name__=="__main__": main()
