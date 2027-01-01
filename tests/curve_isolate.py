"""One-factor substitutions for the original 16-instance, 24 fps frame pair."""
import json
from pathlib import Path
import sys
import numpy as np
from curve_replay import replace,run


def isolate(t,shader):
    src=shader.read_text('utf8')
    data=json.loads((t/'stages/analysis.json').read_text())['stages']
    pairs=np.array(data['center_extent']['second'],dtype='<f4')[:,:2]
    def scalar(v):
        return repr(float(np.float32(v)))
    def table(array):
        return 'array<vec2f,16>('+','.join('vec2f('+scalar(x)+','+scalar(y)+')' for x,y in array)+')[id]'
    def check(name,body):
        file=t/(name+'-source.wgsl')
        with file.open('x',encoding='utf8') as f:
            f.write(body)
        print(name,flush=True)
        run(t/'replay.exe',file,t/'trace/fresh',t/name,'float')
    coord='uv*size/max(1.0,size.y)*scale+vec2f(u.time*speed,0.0)'
    sample='object_noise(graph_uv,v17_0,v17_1,v17_2)'
    assert src.count(sample)==2
    # Only modify the per-instance sample, not the canvas fallback.
    uv=table(pairs/np.array([1280,672],dtype='<f4')).replace('[id]','[graph_index]')
    check('fixed-uv',src.replace(sample,sample.replace('graph_uv',uv),1))
    check('pixel-frequency',replace(src,coord,'(uv*size)*(scale/max(1.0,size.y))+vec2f(u.time*speed,0.0)'))
    check('fade-symmetric',replace(src,'let w = d*d*d*(d*(d*6.0-15.0)+10.0);',
        '''let k = min(d,1.0-d);
    let f = k*k*k*(k*(k*6.0-15.0)+10.0);
    let w = select(f,1.0-f,d>vec2f(0.5));'''))


if __name__=='__main__':
    isolate(Path(sys.argv[1]),Path(sys.argv[2]))
