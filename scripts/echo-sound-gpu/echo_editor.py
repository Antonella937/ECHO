"""Pure editor request validation; no storage credentials or public source URLs."""
import base64, math
TRACKS={"woodwinds","brass","fx","synth","strings","percussion","keyboard","guitar","bass","drums","backing_vocals","vocals"}
ADVANCED={"extract","lego","complete"}
MODES={"text2music","repaint","cover","extend"}|ADVANCED
MAX_SOURCE=6*1024*1024

def number(v,lo,hi):
    if type(v) not in (int,float) or not math.isfinite(v) or not lo<=v<=hi:
        raise ValueError("Invalid editor numeric option")
    return float(v)

def plan(d):
    mode=d.get("mode","text2music")
    if mode not in MODES: raise ValueError("Invalid mode")
    if mode=="text2music":
        if "source_b64" in d: raise ValueError("Unexpected source")
        return {"task":"text2music","model":"turbo","params":{},"source":None}
    if d.get("reference_b64"):raise ValueError("Separate vocal reference unsupported in edits")
    encoded=d.get("source_b64")
    if not isinstance(encoded,str) or len(encoded)>4*((MAX_SOURCE+2)//3):raise ValueError("Source too large or missing")
    raw=base64.b64decode(encoded,validate=True)
    if not raw or len(raw)>MAX_SOURCE:raise ValueError("Invalid source")
    seconds=number(d.get("source_seconds"),10,180)
    duration=d["duration"]
    params={}
    task=mode
    if mode=="extend":
        if duration<=seconds:raise ValueError("Extension must increase duration")
        task="repaint"
        params.update(repainting_start=seconds,repainting_end=duration,instruction="Repaint the mask area based on the given conditions:")
    elif abs(duration-seconds)>=1:
        raise ValueError("Editing must preserve source length")
    if mode=="repaint":
        a=number(d.get("start"),0,seconds);b=number(d.get("end"),0,seconds)
        if b-a<1:raise ValueError("Edit region must be at least one second")
        params.update(repainting_start=a,repainting_end=b,instruction="Repaint the mask area based on the given conditions:")
    if mode=="cover":
        params.update(audio_cover_strength=number(d.get("strength",0.75),0,1),instruction="Generate audio semantic tokens based on the given conditions:")
    if mode in ("extract","lego"):
        track=d.get("track")
        if track not in TRACKS:raise ValueError("Invalid instrument")
        params["instruction"]=("Extract the "+track+" track from the audio:" if mode=="extract" else "Generate the "+track+" track based on the audio context:")
    if mode=="complete":
        tracks=d.get("tracks")
        if not isinstance(tracks,list) or not 1<=len(tracks)<=12 or any(not isinstance(t,str) or t not in TRACKS for t in tracks) or len(set(tracks))!=len(tracks):raise ValueError("Invalid tracks")
        params["instruction"]="Complete the input track with "+", ".join(tracks)+":"
    return {"task":task,"model":"base" if mode in ADVANCED else "turbo","params":params,"source":raw,"source_seconds":seconds}
