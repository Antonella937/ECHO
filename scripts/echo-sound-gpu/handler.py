"""Isolated queue worker; no CPU fallback. No account identifiers required."""
import base64, hashlib, inspect, tempfile, time, wave, re
from pathlib import Path
import runpod, torch, soundfile as sf
from acestep.handler import AceStepHandler
from acestep.llm_inference import LLMHandler
from acestep.inference import GenerationParams, GenerationConfig, generate_music
CHUNK=384*1024
ROOT=Path('/app')
models=None
def initialize():
    global models
    if models is not None: return models
    if not torch.cuda.is_available(): raise RuntimeError('CUDA required')
    dit=AceStepHandler(); llm=LLMHandler()
    kw=dict(project_root=str(ROOT),config_path='acestep-v15-turbo',device='cuda')
    for k,v in dict(use_flash_attention=False,compile_model=False,offload_to_cpu=False,offload_dit_to_cpu=False,quantization=None).items():
        if k in inspect.signature(dit.initialize_service).parameters: kw[k]=v
    result=dit.initialize_service(**kw)
    if isinstance(result,tuple) and any(x is False for x in result): raise RuntimeError('Initialization failed')
    models=dit,llm
    return models
def handler(event):
    d=event['input']; duration=d['duration']; bpm=d['bpm']; instrumental=d['instrumental']
    if type(duration) is not int or not 15<=duration<=180 or type(bpm) is not int or not 40<=bpm<=240 or type(instrumental) is not bool: raise ValueError('Invalid settings')
    caption=d['caption']; lyrics=d['lyrics']; key=d['keyscale']
    if not isinstance(caption,str) or len(caption)>2000 or not isinstance(lyrics,str) or len(lyrics)>5000 or not re.fullmatch(r'[A-G](?:#|b)? (?:minor|major)',key): raise ValueError('Invalid text')
    yield {'kind':'stage','stage':'loading'}
    start=time.monotonic(); dit,llm=initialize(); load=time.monotonic()-start
    with tempfile.TemporaryDirectory(prefix='echo-sound-') as td:
        p=Path(td); extra={}
        if d.get('reference_b64'):
            raw=base64.b64decode(d['reference_b64'],validate=True)
            if len(raw)>2880100 or instrumental: raise ValueError('Invalid reference')
            ref=p/'reference.wav'; ref.write_bytes(raw)
            with wave.open(str(ref),'rb') as w:
                if (w.getnchannels(),w.getsampwidth(),w.getframerate())!=(1,2,48000) or not 720000<=w.getnframes()<=1440000 or len(w.readframes(w.getnframes()))!=w.getnframes()*2: raise ValueError('Invalid reference')
            extra={'reference_audio':str(ref),'task_type':'text2music'}
            if d.get('vocalDescription'): caption=caption[:1350]+', vocal timbre and performance: '+d['vocalDescription'][:600]
        yield {'kind':'stage','stage':'generating'}
        torch.cuda.reset_peak_memory_stats(); start=time.monotonic()
        params=GenerationParams(caption=caption,lyrics='[Instrumental]' if instrumental else lyrics,bpm=bpm,duration=duration,vocal_language='en',keyscale=key,timesignature='4',thinking=False,inference_steps=8,shift=3.0,**extra)
        result=generate_music(dit,llm,params,GenerationConfig(batch_size=1,audio_format='wav'),save_dir=td)
        if not result.success or len(result.audios)!=1: raise RuntimeError('Generation failed')
        output=Path(result.audios[0]['path']).resolve()
        if output.parent!=p.resolve(): raise RuntimeError('Unexpected output')
        info=sf.info(str(output)); size=output.stat().st_size
        if abs(info.duration-duration)>=3 or info.frames<=0 or not 0<size<50*1024*1024: raise RuntimeError('Invalid audio')
        metrics=dict(duration=info.duration,generationSeconds=round(time.monotonic()-start,2),loadSeconds=round(load,2),gpuPeakMiB=round(torch.cuda.max_memory_allocated()/1024**2,1),gpu=torch.cuda.get_device_name(0),backend='runpod')
        sha=hashlib.sha256()
        yield {'kind':'stage','stage':'transferring'}
        with output.open('rb') as f:
            for idx,raw in enumerate(iter(lambda:f.read(CHUNK),b'')):
                sha.update(raw)
                yield {'kind':'audio','index':idx,'data':base64.b64encode(raw).decode('ascii')}
        yield {'kind':'manifest','size':size,'sha256':sha.hexdigest(),'chunks':(size+CHUNK-1)//CHUNK,'metrics':metrics}
if __name__=='__main__':
    runpod.serverless.start({'handler':handler,'return_aggregate_stream':False})
