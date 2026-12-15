import tempfile,wave,hashlib
from pathlib import Path
from array import array
from repaint_local import splice
with tempfile.TemporaryDirectory() as td:
    root=Path(td)
    def make(name,value):
        p=root/name
        with wave.open(str(p),"wb") as w:
            w.setparams((2,2,48000,0,"NONE","not compressed"))
            w.writeframes(array("h",[value]*(48000*2*3)).tobytes())
        return p
    src=make("source.wav",1000);gen=make("generated.wav",-1000)
    oldsha=hashlib.sha256(src.read_bytes()).hexdigest()
    out=root/"result.wav"
    result=splice(src,gen,out,1,2)
    with wave.open(str(out),"rb") as w:
        assert w.getnframes()==3*48000
        before=w.readframes(48000);mid=w.readframes(48000);after=w.readframes(48000)
    assert before==after==array("h",[1000]*(48000*2)).tobytes()
    vals=array("h");vals.frombytes(mid)
    assert vals[0]==1000 and vals[48000]==-1000 and vals[-1]==1000
    assert result["duration"]==3
    assert hashlib.sha256(src.read_bytes()).hexdigest()==oldsha
    try:splice(src,gen,out,1,4)
    except ValueError:pass
    else:raise AssertionError("Accepted invalid interval")
    assert hashlib.sha256(out.read_bytes()).hexdigest()==result["sha256"]
    print("PASS: exact PCM preservation outside region, crossfade, original retained, same duration, invalid interval rejected")
