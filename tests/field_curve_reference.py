"""Read the original path atlas, independently locate each chord and rasterize arrows."""
import argparse
import io
import json
import math
from pathlib import Path
import zipfile

import numpy as np
from PIL import Image
from field_curve import CASES, FRAMES, MAIN, SIZE, digest
from field_school_reference import noise, raster


def atlas(original, shader):
    with zipfile.ZipFile(original) as z:
        with Image.open(io.BytesIO(z.read('assets/graph-paths.png'))) as im:
            data=np.array(im)[:2,:,:3]
    axes=(data @ [1,256,65536]).T.astype('f')/np.float32(524287)-16
    assert round(axes[1024,0]*256)==256 and axes[1024,1]>.5
    extent=np.array([485,210],dtype='f')
    points=(axes[:257]*2-1)*extent
    arc=axes[512:769,0]
    vector=axes[1025:1282]*extent
    normals=np.stack([-vector[:,1],vector[:,0]],axis=1)/np.linalg.norm(vector,axis=1)[:,None]
    text=shader.read_text('utf8')
    a=text.split('const curve_arc = array<f32,257>(')[1].split(');')[0]
    p=text.split('const curve_points = array<vec4f,257>(\n')[1].split(');')[0]
    emitted=np.array([np.fromstring(line[6:-2],sep=',',dtype='f') for line in p.splitlines()])
    assert np.array_equal(np.fromstring(a,sep=',',dtype='f'),arc)
    assert np.array_equal(emitted[:,:2],points)
    normal_error=float(np.max(np.abs(emitted[:,2:]-normals)))
    assert normal_error < 2e-7
    return (arc.astype(float),points.astype(float),normals.astype(float)),dict(
        count=len(arc), position_error=0, arc_error=0, normal_error=normal_error,
        msfx=digest(original), shader=digest(shader))


def sample(table,frame,params,*,count=16,fps=24,pulse_delay=.125,turn=32):
    arc,points,normals=table
    height,speed,delay=params
    time=frame/fps
    travel=time*speed%1
    warped=points+normals*(height*np.sin(math.tau*(arc*4+travel)))[:,None]
    result=[]
    for i in range(count):
        s=(i/count+travel-i*delay*speed/fps)%1
        lo=int(np.searchsorted(arc,s,side='right'))-1
        b=warped[lo+1]-warped[lo]
        fraction=(s-arc[lo])/(arc[lo+1]-arc[lo])
        x,y=np.array(SIZE)*.5+warped[lo]+fraction*b
        chord=math.degrees(math.atan2(b[1],b[0]))
        t=min(1,math.hypot(x-SIZE[0]*.76,y-SIZE[1]*.32)/640)
        radial=(1-t)**2*(1+2*t)
        jitter=noise(x/SIZE[1]*3.5,y/SIZE[1]*3.5,7)
        wave=.5+.5*math.sin(math.pi*(time-i*pulse_delay))
        rgb=[a+(b-a)*radial for a,b in zip([.13,.72,.94],[1,.13,.42])]
        result.append(dict(id=i,s=s,segment=lo,center=[x,y],chord=chord,
                           angle=chord+turn*jitter,scale=1+.46*radial,alpha=1-.7*wave,
                           rgb=rgb,noise=jitter,wave=wave,radial=radial))
    return result


def audit(original,shader,folder,out):
    table,summary=atlas(original,shader)
    out.mkdir(exist_ok=False,parents=True)
    result=dict(atlas=summary,cases={},centers={})
    def compare(key,f,params=CASES[MAIN],**options):
        objects=sample(table,f,params,**options)
        ref=raster(objects)
        with Image.open(folder/(key+'.png')) as im:
            src=np.asarray(im.convert('RGB'),dtype=int)
        err=np.max(np.abs(src-ref),axis=2)
        y,x=np.unravel_index(err.argmax(),err.shape)
        peak=int(err.max())
        row=dict(peak=peak,over2=int((err>2).sum()),worst=[int(x),int(y)])
        if peak>2:
            print(key,row,flush=True)
        result['cases'][key]=row
        result['centers'][key]=objects
        if key==MAIN+'-1':
            Image.fromarray(ref).save(out/'reference.png')
        return objects

    for key,params in CASES.items():
        seq=[compare(f'{key}-{i}',f,params) for i,f in enumerate(FRAMES)]
        assert seq[1]==seq[3]
        if params[1]==0:
            assert all(a['center']==b['center'] for a,b in zip(seq[0],seq[1]))
    slot=result['centers']['h0-v0-d0-0'][2]
    assert math.dist(slot['center'],[920.10,164.55])<.02 and abs(slot['chord']-16.71)<.02
    result['slot2']=slot
    for tag in ['FieldCurve','Chord']:
        for i,f in enumerate(FRAMES):
            compare(f'{tag}-{i}',f,turn=0 if tag=='Chord' else 32)
    for i in range(6):
        compare(f'edit-{i}',42,turn=0 if i%2==0 else 32)
    before=compare('seam-95',95)[0]
    top=result['centers'][MAIN+'-2'][0]
    after=compare('seam-97',97)[0]
    result['seam']=[before,top,after]
    assert before['s']>.98 and top['s']==0 and 0<after['s']<.02
    assert max(math.dist(a['center'],b['center']) for a,b in [(before,top),(top,after)])<32
    assert np.allclose(table[1][0],table[1][-1]) and np.allclose(table[2][0],table[2][-1])
    for n in [20,16]:
        compare(f'count-{n}',42,count=n)
    no_pulse=compare('no-pulse-delay',42,pulse_delay=0)
    assert [v['center'] for v in no_pulse]==[v['center'] for v in result['centers'][MAIN+'-1']]
    for f in [0,42]:
        compare(f'fps30-{f}',f,fps=30)
    result['maximum']=max(row['peak'] for row in result['cases'].values())
    (out/'reference.json').write_text(json.dumps(result,indent=2),'utf8')
    print(summary,'slot2',slot['center'],slot['chord'],'images',len(result['cases']),'peak',result['maximum'])
    assert result['maximum']<=2


if __name__=='__main__':
    p=argparse.ArgumentParser()
    for k in ['original','shader','captured','out']:
        p.add_argument('--'+k,required=True,type=Path)
    args=p.parse_args()
    audit(args.original,args.shader,args.captured,args.out)
