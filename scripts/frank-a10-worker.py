"""A10 inference worker. Run only with an operator-provided local base and adapter.
The endpoint is loopback-only and does not access ECHO history or write actions.
"""
import argparse
import hashlib
import json
import pathlib
import re
import time
from http.server import HTTPServer, BaseHTTPRequestHandler

EXPECTED_SHA = '44f5180add87a60ff6ffe5ec29438bc72cb9efb0f532218d827d8b03676bff7d'
MODEL_ID = 'frank-a10'

def load(base, adapter):
    import torch
    from transformers import AutoTokenizer, Qwen3_5ForConditionalGeneration
    from peft import PeftModel, LoraConfig
    if hashlib.file_digest((adapter/'adapter_model.safetensors').open('rb'),'sha256').hexdigest()!=EXPECTED_SHA:
        raise ValueError('A10 checksum mismatch')
    weights=json.loads((base/'model.safetensors.index.json').read_text())['weight_map']
    targets={k[:-7] for k in weights if re.fullmatch(r'model\.language_model\.layers\.\d+\.(?:mlp\.(?:gate_proj|up_proj|down_proj)|self_attn\.(?:q_proj|k_proj|v_proj|o_proj))\.weight',k)}
    if len(targets)!=128: raise ValueError('Base architecture mismatch')
    tokenizer=AutoTokenizer.from_pretrained(base,local_files_only=True)
    model=Qwen3_5ForConditionalGeneration.from_pretrained(base,local_files_only=True,dtype=torch.bfloat16,device_map={'':0},attn_implementation='sdpa')
    config=LoraConfig.from_pretrained(adapter);config.target_modules=targets;config.inference_mode=True
    model=PeftModel.from_pretrained(model,adapter,adapter_name='a10',config=config,is_trainable=False)
    model.eval();model.config.use_cache=True
    return model,tokenizer

def create_handler(model,tokenizer):
    import torch
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def reply(self,status,payload):
            body=json.dumps(payload,ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header('Content-Type','application/json')
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Length',str(len(body)))
            self.end_headers();self.wfile.write(body)
        def do_GET(self):
            if self.path=='/health': self.reply(200,{'ready':True,'model':MODEL_ID,'adapter_sha256':EXPECTED_SHA})
            else: self.reply(404,{'error':'NOT_FOUND'})
        def do_POST(self):
            if self.path!='/v1/chat/completions': self.reply(404,{'error':'NOT_FOUND'});return
            try:
                size=int(self.headers.get('Content-Length','0'))
                if not 0<size<=160000: raise ValueError()
                data=json.loads(self.rfile.read(size))
                if data.get('model')!=MODEL_ID or data.get('stream',False): raise ValueError()
                msgs=data['messages'];cap=data.get('max_tokens',512)
                if not isinstance(msgs,list) or len(msgs)!=2 or [m.get('role') for m in msgs]!=['system','user']: raise ValueError()
                if any(not isinstance(m.get('content'),str) for m in msgs): raise ValueError()
                if type(cap) is not int or not 1<=cap<=512: raise ValueError()
                x=tokenizer.apply_chat_template(msgs,tokenize=True,return_dict=True,return_tensors='pt',add_generation_prompt=True,enable_thinking=False)
                if x['input_ids'].shape[1]>8192: raise ValueError()
            except (ValueError,TypeError,KeyError,AttributeError):
                self.reply(400,{'error':'INVALID_FRANK_REQUEST'});return
            try:
                x=x.to('cuda')
                with torch.inference_mode():
                    g=model.generate(**x,max_new_tokens=cap,eos_token_id=[248044,248046],do_sample=True,temperature=.72,top_p=.9,top_k=40,repetition_penalty=1.03,pad_token_id=tokenizer.eos_token_id,max_time=60)
                new=g[0,x['input_ids'].shape[1]:]
                closed=any(int(t) in (248044,248046) for t in new[-3:])
                text=tokenizer.decode(new,skip_special_tokens=True).strip()
                self.reply(200,{'model':MODEL_ID,'choices':[{'message':{'content':text},'finish_reason':'stop' if closed else 'length'}]})
            except (BrokenPipeError,ConnectionResetError): return
            except Exception: self.reply(503,{'error':'FRANK_INFERENCE_FAILED'})
    return Handler

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--base',type=pathlib.Path,required=True)
    p.add_argument('--adapter',type=pathlib.Path,required=True)
    p.add_argument('--port',type=int,default=17993)
    a=p.parse_args();start=time.monotonic()
    model,tokenizer=load(a.base,a.adapter)
    print('READY',round(time.monotonic()-start,2),flush=True)
    with HTTPServer(('127.0.0.1',a.port),create_handler(model,tokenizer)) as server:
        server.serve_forever()

if __name__=='__main__': main()
