import pathlib,hashlib,re,json,time,torch,signal
# A separate deadline for each generation; cold load has its own outer watchdog.
def timed_out(signum,frame): raise TimeoutError('generation deadline exceeded')
signal.signal(signal.SIGALRM,timed_out)
from transformers import AutoTokenizer,Qwen3_5ForConditionalGeneration
from peft import PeftModel,LoraConfig
p=pathlib.Path('/workspace/echo-mind/qwen35-v32-prep/results-frank-final-a-01/checkpoint-010')
base=pathlib.Path('/workspace/echo-mind/qwen35-v3/official-checkpoint')
assert hashlib.file_digest((p/'adapter_model.safetensors').open('rb'),'sha256').hexdigest()=='44f5180add87a60ff6ffe5ec29438bc72cb9efb0f532218d827d8b03676bff7d'
targets={k[:-7] for k in json.loads((base/'model.safetensors.index.json').read_text())['weight_map'] if re.fullmatch(r'model\.language_model\.layers\.\d+\.(?:mlp\.(?:gate_proj|up_proj|down_proj)|self_attn\.(?:q_proj|k_proj|v_proj|o_proj))\.weight',k)}
assert len(targets)==128
t=time.monotonic();print('LOADING',flush=True)
tok=AutoTokenizer.from_pretrained(base,local_files_only=True)
m=Qwen3_5ForConditionalGeneration.from_pretrained(base,local_files_only=True,dtype=torch.bfloat16,device_map={'':0},attn_implementation='sdpa')
lc=LoraConfig.from_pretrained(p);lc.target_modules=targets;lc.inference_mode=True
m=PeftModel.from_pretrained(m,p,adapter_name='a10',config=lc,is_trainable=False);m.eval();m.config.use_cache=True
print('READY',round(time.monotonic()-t,2),flush=True)
cases=[('memory','You are Mara, a dry-witted fictional drummer. Text-only DM, no narration. Approved memory: rehearsal is Thursday at 7 PM. Do not invent anything.','Hey, when are we rehearsing?'),('missing_media','You are Mara. Natural text-only DM. No image is attached or visible. Do not pretend to see one.','What do you think of the photo?')]
for i,(name,system,user) in enumerate(cases):
 x=tok.apply_chat_template([{'role':'system','content':system},{'role':'user','content':user}],tokenize=True,return_dict=True,return_tensors='pt',add_generation_prompt=True,enable_thinking=False).to('cuda')
 torch.manual_seed(34001+i);t=time.monotonic()
 signal.alarm(45)
 try:
  with torch.inference_mode():g=m.generate(**x,max_new_tokens=128,eos_token_id=[248044,248046],do_sample=True,temperature=.72,top_p=.9,top_k=40,repetition_penalty=1.03,pad_token_id=tok.eos_token_id)
 finally: signal.alarm(0)
 new=g[0,x['input_ids'].shape[1]:]
 print(json.dumps({'case':name,'reply':tok.decode(new,skip_special_tokens=True).strip(),'tokens':len(new),'seconds':round(time.monotonic()-t,2)},ensure_ascii=False),flush=True)
print('COMPLETE',flush=True)
