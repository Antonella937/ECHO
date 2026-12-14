"""Runpod asynchronous API adapter. No automatic POST retries, redirects or URLs from users."""
import json, urllib.request, re

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

class Runpod:
    def __init__(self,token):
        if not token:
            raise ValueError("RUNPOD_KEY_REQUIRED")
        self.token=token
        self.opener=urllib.request.build_opener(NoRedirect())
    def request(self,endpoint,path,body=None):
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,100}",endpoint):
            raise ValueError("INVALID_ENDPOINT")
        req=urllib.request.Request("https://api.runpod.ai/v2/"+endpoint+path,
            data=json.dumps(body).encode() if body is not None else None,
            headers={"Authorization":"Bearer "+self.token,"Content-Type":"application/json"})
        with self.opener.open(req,timeout=15) as response:
            raw=response.read(2_200_001)
            if len(raw)>2_200_000:
                raise ValueError("RESPONSE_LIMIT")
            return json.loads(raw)
    def balance(self):
        req=urllib.request.Request("https://api.runpod.io/v2/billing/balance",headers={"Authorization":"Bearer "+self.token,"Accept":"application/json"})
        with self.opener.open(req,timeout=10) as response:
            raw=response.read(4097)
            if len(raw)>4096:raise ValueError("BALANCE_RESPONSE_LIMIT")
            return json.loads(raw)
    def workers(self,endpoint):
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,100}",endpoint):
            raise ValueError("INVALID_ENDPOINT")
        req=urllib.request.Request("https://api.runpod.io/v2/serverless/"+endpoint+"/workers",
            headers={"Authorization":"Bearer "+self.token,"Accept":"application/json"})
        with self.opener.open(req,timeout=10) as response:
            raw=response.read(262145)
            if len(raw)>262144:raise ValueError("WORKER_RESPONSE_LIMIT")
            return json.loads(raw)
    def health(self,endpoint):
        return self.request(endpoint,"/health")
    def submit(self,endpoint,payload):
        return self.request(endpoint,"/run",{"input":payload})["id"]
    def status(self,endpoint,remote):
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,200}",remote):
            raise ValueError("INVALID_REMOTE")
        return self.request(endpoint,"/status/"+remote)
