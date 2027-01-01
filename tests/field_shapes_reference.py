"""Classify complete connected outlines in rendered frames, independent of the selector."""
import argparse
import json
import math
from pathlib import Path
import numpy as np
from PIL import Image
from field_curve_reference import atlas, sample
from field_shapes import FRAMES, SIZE, load

# Item 66, measured with seed 5. The first prototype is the BAE arrow.
ORDER = 'AAADAACCAACADAAC'
KINDS = 'ACD'


def components(mask):
    """Flood fill *all* visible pixels using eight neighbours, without cropping."""
    y,x = np.where(mask)
    pending = set(zip(x.tolist(),y.tolist()))
    while pending:
        part=[pending.pop()]
        for x,y in part:
            for j in (y-1,y,y+1):
                for i in (x-1,x,x+1):
                    if (i,j) in pending:
                        pending.remove((i,j))
                        part.append((i,j))
        yield np.array(part)


def local(item,x,y):
    a=math.radians(item['angle'])
    dx=x+.5-item['center'][0]
    dy=y+.5-item['center'][1]
    return (dx*math.cos(a)+dy*math.sin(a), dy*math.cos(a)-dx*math.sin(a))


def masks(item,rect):
    y,x=np.ogrid[rect]
    u,v=local(item,x,y)
    k=item['scale']
    distances=[
        np.minimum.reduce([30*k+u,12*k+v,12*k-v,
                           (30*k-u-2*v)/math.sqrt(5),(30*k-u+2*v)/math.sqrt(5)]),
        12*k-np.hypot(u,v),
        np.minimum.reduce([(24*k+i*u+j*2*v)/math.sqrt(5) for i in (-1,1) for j in (-1,1)])]
    return [np.clip(.5+d,0,1)[:,:,None]*item['alpha'] for d in distances]


def classify(rgb,items):
    visible=rgb.max(axis=2)>10
    labels=np.zeros(visible.shape,dtype='uint8')
    seen=set()
    for part in components(visible):
        x,y=part.mean(axis=0)
        ids=[]
        for item in items:
            u,v=local(item,x,y)
            if abs(u)<=48 and abs(v)<=25:
                ids.append(item['id'])
        assert len(ids)==1 and ids[0] not in seen,(ids,x,y,len(part))
        seen.add(ids[0])
        labels[part[:,1],part[:,0]]=1+ids[0]
    assert seen==set(range(16))
    reference=np.zeros(rgb.shape,dtype=float)
    slots=[]
    for item in items:
        i=item['id']
        x,y=map(int,item['center'])
        rect=np.s_[y-55:y+56,x-55:x+56]
        outlines=masks(item,rect)
        ink=np.array(item['rgb'])*255
        actual=labels[rect]==i+1
        assert actual.sum()==np.count_nonzero(labels==i+1)
        errors=[int(np.count_nonzero(actual!=(np.rint(a*ink).max(axis=2)>10))) for a in outlines]
        winner=int(np.argmin(errors))
        assert sorted(errors)[1]>100 and errors[winner]<=10,(i,errors)
        slots.append(dict(item,shape=KINDS[winner],pixels=int(actual.sum()),xor_ACD=errors))
        reference[rect]+=outlines[winner]*(ink-reference[rect])
    diff=np.abs(np.rint(reference).astype(int)-rgb).max(axis=2)
    order=''.join(s['shape'] for s in slots)
    return dict(sequence=order,counts=[order.count(k) for k in KINDS],slots=slots,
                peak=int(diff.max()),above2=int((diff>2).sum()),unassigned=int((visible&(labels==0)).sum()))


def audit(original,shader,captured,out):
    table,source=atlas(original,shader)
    out.mkdir(parents=True,exist_ok=False)
    results=dict(source=source,frames={},key=dict(A='arrow',C='circle',D='diamond'))
    cases=dict(base=ORDER,Swap=ORDER.translate(str.maketrans('AC','CA')),
               Pair=ORDER.replace('D','A'),Unplug=ORDER,Same='A'*16,Direct='A'*16,
               three='A'*16,negative='D'*16,fraction='C'*16,below='D'*16)
    assert [ORDER.count(k) for k in KINDS]==[10,4,2]
    for j,f in enumerate(FRAMES):
        for tag,expected in cases.items():
            path=captured/f'{tag}-{j}.png'
            items=sample(table,f,(25,.25,2),turn=0 if tag=='Unplug' else 32)
            rgb=np.array(load(path).convert('RGB'),dtype=int)
            assert rgb.shape[:2]==tuple(reversed(SIZE))
            row=classify(rgb,items)
            results['frames'][path.stem]=row
            print(path.stem,row['sequence'],row['counts'],row['peak'],flush=True)
            assert row['sequence']==expected and row['peak']<=2 and row['unassigned']==0,(tag,j)
    results['peak']=max(v['peak'] for v in results['frames'].values())
    results['slots']=sum(len(v['slots']) for v in results['frames'].values())
    (out/'outlines.json').write_text(json.dumps(results,indent=2),'utf8')
    print('classified',results['slots'],'peak',results['peak'])


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    for key in ['original','shader','captured','out']:
        parser.add_argument('--'+key,required=True,type=Path)
    audit(**vars(parser.parse_args()))
