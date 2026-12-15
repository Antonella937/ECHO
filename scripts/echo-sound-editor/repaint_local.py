"""Host-side audio preparation and non-destructive splicing for Repaint."""
import base64, hashlib, math, os, shutil, subprocess, wave
from array import array
from pathlib import Path
MAX_SOURCE=6*1024*1024
def metadata(path):
    with wave.open(str(path),"rb") as w:
        return w.getnchannels(),w.getsampwidth(),w.getframerate(),w.getnframes()
def payload_for(job,d):
    source=job/"source.wav"
    if not source.is_file():raise ValueError("Original audio copy unavailable")
    channels,width,rate,frames=metadata(source)
    seconds=frames/rate
    a,b=d["repaintStart"],d["repaintEnd"]
    if not 15<=seconds<=180 or not 0<=a<b<=seconds or b-a<1 or abs(d["duration"]-seconds)>=1:
        raise ValueError("Invalid source interval or length")
    if channels not in (1,2) or width!=2:raise ValueError("Repaint currently requires 16-bit PCM mono/stereo")
    target=job/"source-transfer.mp3"
    try:
        subprocess.run(["ffmpeg","-nostdin","-v","error","-y","-i",str(source),"-map","0:a:0","-ar","48000","-ac","2","-b:a","192k","-f","mp3",str(target)],check=True,timeout=90,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        size=target.stat().st_size
        if not 0<size<=MAX_SOURCE:raise ValueError("Encoded source exceeds transfer limit")
        return dict(mode="repaint",source_b64=base64.b64encode(target.read_bytes()).decode("ascii"),source_seconds=seconds,start=a,end=b)
    finally:
        target.unlink(missing_ok=True)
def splice(source,generated,out,start,end):
    channels,width,rate,frames=metadata(source)
    if width!=2:raise ValueError("Unsupported PCM format")
    temp=out.with_name("repaint-normalized.wav")
    final=out.with_name("repaint-final.tmp")
    try:
        a,b=round(start*rate),round(end*rate)
        if not 0<=a<b<=frames:raise ValueError("Invalid splice range")
        if metadata(generated)[:3]==(channels,width,rate):
            normalized=generated
        else:
            subprocess.run(["ffmpeg","-nostdin","-v","error","-y","-i",str(generated),"-map","0:a:0","-ac",str(channels),"-ar",str(rate),"-c:a","pcm_s16le",str(temp)],check=True,timeout=90,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            normalized=temp
        with wave.open(str(source),"rb") as src,wave.open(str(normalized),"rb") as new,wave.open(str(final),"wb") as dst:
            if new.getnframes()<b:raise ValueError("Generated audio does not cover selected region")
            dst.setparams(src.getparams())
            def copy(n):
                while n:
                    k=min(n,16384);data=src.readframes(k)
                    if len(data)!=k*channels*width:raise ValueError("Truncated source")
                    dst.writeframesraw(data);n-=k
            copy(a)
            new.setpos(a)
            fade=min(round(rate*0.02),(b-a)//2)
            left=b-a;offset=0
            while left:
                n=min(left,16384)
                old=src.readframes(n); replacement=new.readframes(n)
                if len(old)!=n*channels*2 or len(replacement)!=len(old):raise ValueError("Truncated repaint")
                original=array("h");original.frombytes(old)
                edited=array("h");edited.frombytes(replacement)
                for frame in range(n):
                    pos=offset+frame
                    alpha=min(1,pos/max(1,fade),(b-a-1-pos)/max(1,fade))
                    if alpha<1:
                        for ch in range(channels):
                            i=frame*channels+ch;edited[i]=round(original[i]*(1-alpha)+edited[i]*alpha)
                dst.writeframesraw(edited.tobytes());left-=n;offset+=n
            copy(frames-b)
        if metadata(final)!=(channels,width,rate,frames):raise ValueError("Unexpected splice format")
        if final.stat().st_size>=50*1024*1024:raise ValueError("Edited audio too large")
        os.replace(final,out)
        return {"duration":frames/rate,"sha256":hashlib.sha256(out.read_bytes()).hexdigest(),"bytes":out.stat().st_size}
    finally:
        temp.unlink(missing_ok=True);final.unlink(missing_ok=True)
