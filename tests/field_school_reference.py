"""Independent full-ellipse integration and black/white pixel checks for FieldSchool."""
import argparse
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image

# Integrate a dense closed polyline. The shader instead stores 65 inverse
# values for one quadrant, built from speed at interval midpoints.
THETA = np.linspace(0, math.tau, 131073)
CURVE = np.stack([485*np.sin(THETA), -210*np.cos(THETA)], axis=1)
ARC = np.r_[0., np.cumsum(np.linalg.norm(np.diff(CURVE,axis=0),axis=1))]
ARC /= ARC[-1]
SAMPLES = np.linspace(0.,1.,257)
TABLE = np.interp(SAMPLES,ARC,THETA)
TIMES = [0,42,96,42]


def noise(x,y,seed):
    # Evaluate the gradient at each corner independently, using a direction angle.
    value = 0.
    for i in (math.floor(x),math.floor(x)+1):
        for j in (math.floor(y),math.floor(y)+1):
            n = ((i ^ seed)*1000003+(j+65537)*1000033) & 0xffffffff
            for shift, prime in [(16,1000037),(13,1000039)]:
                n = ((n ^ (n >> shift))*prime) & 0xffffffff
            angle = ((n ^ (n >> 16))%8)*math.pi/4
            dx, dy = x-i, y-j
            def falloff(t):
                return 1-10*abs(t)**3+15*t**4-6*abs(t)**5
            value += (math.cos(angle)*dx+math.sin(angle)*dy)*falloff(dx)*falloff(dy)
    return np.clip(.5+.5*value,0,1)


def objects(frame, *, size=(1280,672), count=16, speed=.25, offset=0., radius=640.,
            focus=(.76,.32), path_scale=1., turn=32., seed=7, delay=.125, phase=0.,
            fade=.3, off='', exact=False):
    w,h = size
    result=[]
    for i in range(count):
        s = (i/count+frame/24*speed+offset)%1
        theta = np.interp(s,ARC,THETA) if exact else np.interp(s,SAMPLES,TABLE)
        x,y = w/2+485*math.sin(theta)*path_scale,h/2-210*math.cos(theta)*path_scale
        base = math.degrees(math.atan2(210*math.sin(theta),485*math.cos(theta)))
        t = min(1.,math.hypot(x-w*focus[0],y-h*focus[1])/radius)
        radial = 1-3*t**2+2*t**3
        jitter = noise(x/h*3.5,y/h*3.5,seed)
        wave = .5+.5*math.sin((frame/24-i*delay)*math.pi+math.radians(phase))
        angle = base+(0 if off=='rotate' else turn*jitter)
        scale = 1 if off in ['scale','distance'] else 1+.46*radial
        tint = 0 if off in ['tint','distance'] else radial
        ink = [a+(b-a)*tint for a,b in zip([.13,.72,.94],[1,.13,.42])]
        opacity = 1 if off=='opacity' else 1+(fade-1)*wave
        result.append(dict(id=i,s=s,center=[x,y],tangent=base,angle=angle,scale=scale,
                           rgb=ink,alpha=opacity,radial=radial,noise=jitter,wave=wave))
    return result


def raster(items, size=(1280,672), divisor=1, white=False):
    w,h = [math.ceil(n/divisor) for n in size]
    pixels = np.full((h,w,3),float(white))
    for item in items:
        cx,cy = item['center']
        a = math.radians(item['angle'])
        # Rasterize only the bounding region. Positive angles are clockwise on screen.
        rect = np.s_[max(0,int((cy-54)/divisor)):min(h,math.ceil((cy+54)/divisor)),
                     max(0,int((cx-54)/divisor)):min(w,math.ceil((cx+54)/divisor))]
        y,x = np.ogrid[rect]
        dx,dy = (x+.5)*divisor-cx,(y+.5)*divisor-cy
        u = dx*math.cos(a)+dy*math.sin(a)
        v = dy*math.cos(a)-dx*math.sin(a)
        # Intersect the five inward-facing half planes of the arrow.
        k = item['scale']
        distance = np.minimum.reduce([30*k+u,12*k+v,12*k-v,
                                      (30*k-u-2*v)/math.sqrt(5),(30*k-u+2*v)/math.sqrt(5)])
        alpha = np.clip(.5+distance/divisor,0.,1.)[:,:,None]*item['alpha']
        pixels[rect] += alpha*(np.array(item['rgb'])-pixels[rect])
    return np.rint(pixels*255).astype('uint8')


def resize_area(image, width, height):
    if (width,height)==(image.shape[1],image.shape[0]):
        return image
    for axis,n in [(0,height),(1,width)]:
        p=image.swapaxes(0,axis)
        edges=np.linspace(0,len(p),n+1)
        j=np.minimum(edges.astype(int),len(p)-1)
        prefix=np.concatenate([np.zeros_like(p[:1]),np.cumsum(p,axis=0,dtype=float)])
        sums=prefix[j]+(edges-j)[:,None,None]*p[j]
        image=(np.diff(sums,axis=0)*n/len(p)).swapaxes(0,axis)
    return np.floor(image+.5).astype('uint8')


def check(folder,out):
    out.mkdir(parents=True,exist_ok=False)
    report=dict(samples={},alpha={},cases={})
    def load(tag):
        return np.asarray(Image.open(folder/(tag+'.png')).convert('RGB'),dtype=np.int16)

    def compare(tag,frame,white=False,size=(1280,672),d=1,**kwargs):
        items=objects(frame,size=size,**kwargs)
        exact=objects(frame,size=size,exact=True,**kwargs)
        drift=max(math.dist(a['center'],b['center']) for a,b in zip(items,exact))
        assert drift < .07, (tag,drift)
        w,h = [math.floor(n/d+.5) for n in size]
        k=min(size[0]//w,size[1]//h)
        expected=resize_area(raster(items,size,k,white),w,h)
        actual=load(tag)
        err=np.abs(actual-expected).max(axis=2)
        peak=int(err.max())
        y,x=np.unravel_index(err.argmax(),err.shape)
        rec=dict(max_error=peak,above2=int((err>2).sum()),center_drift=drift,
                 worst=[int(x),int(y)],actual=actual[y,x].tolist(),expected=expected[y,x].tolist())
        report['cases'][tag]=rec
        if peak>2:
            print('difference',tag,rec,flush=True)
        if tag=='FieldSchool-1':
            Image.fromarray(expected).save(out/'reference.png')
            seam = np.zeros(err.shape,dtype=bool)
            for dim,n in [(0,5),(1,10)]:
                for line in np.arange(1,n)*err.shape[dim]/n:
                    seam.swapaxes(0,dim)[int(line)-1:int(line)+1] = True
            lit = seam & (expected.max(axis=2)>16)
            assert lit.sum()>0
            report['former_grid']=dict(covered=int(lit.sum()),max_error=int(err[lit].max()))
        return items

    for tag,off in [('FieldSchool',''),('Scale-Off','scale'),('Tint-Off','tint'),
                    ('Rotate-Off','rotate'),('Opacity-Off','opacity'),('Distance-Off','distance')]:
        report['samples'][tag]=[compare(f'{tag}-{i}',f,off=off) for i,f in enumerate(TIMES)]
        assert report['samples'][tag][1]==report['samples'][tag][3]
    compare('off-between',19,off='opacity')
    for n in [1,7,28,16]:
        items=compare(f'count-{n}',42,count=n)
        arc=np.sort([v['s'] for v in items])
        assert np.allclose(np.diff(np.r_[arc,arc[0]+1]),1/n)
        assert len({tuple(v['center']) for v in items})==n
    for tag,opts in [('route_offset',dict(offset=-.117)),('route_speed',dict(speed=-.25)),
                     ('radial_radius',dict(radius=320)),('jitter_seed',dict(seed=18)),
                     ('timing_phase',dict(phase=90)),('timing_delay',dict(delay=0))]:
        compare(tag,42,**opts)
    for fade,prefix,frames in [(.3,'',[0,12,24,36,48]),(0,'zero-',[12,24])]:
        for f in frames:
            a,b = f'{prefix}black-{f}',f'{prefix}white-{f}'
            items=compare(a,f,fade=fade)
            compare(b,f,fade=fade,white=True)
            alpha=255-load(b)+load(a)
            observed=[]
            for item in items:
                x,y=map(int,item['center'])
                value=alpha[y,x]
                observed.append(float(value.mean()/255))
                assert max(abs(value-item['alpha']*255))<=2,(f,item,value)
            report['alpha'][prefix+str(f)]=observed
    for i,f in [(0,12),(4,24)]:
        assert abs(report['alpha'][str(f)][i]-.3)<.008
        assert report['alpha']['zero-'+str(f)][i]==0
    params=dict(path_scale=.075,focus=(.52,.5),radius=48)
    overlap=compare('overlap-black',42,**params)
    compare('overlap-white',42,white=True,**params)
    reversed_diff=np.abs(load('overlap-black')-raster(reversed(overlap))).max(axis=2)
    report['overlap']=dict(reverse_peak=int(reversed_diff.max()),reverse_above2=int((reversed_diff>2).sum()))
    assert reversed_diff.max()>20
    for d in [1,2,4]:
        for i,f in enumerate(TIMES):
            compare(f'odd-{d}-{i}',f,size=(1283,675),d=d)
    report['max_error']=max(v['max_error'] for v in report['cases'].values())
    report['max_drift']=max(v['center_drift'] for v in report['cases'].values())
    (out/'reference.json').write_text(json.dumps(report,indent=2),'utf8')
    print(len(report['cases']),report['max_error'],report['max_drift'],report['overlap'],report['former_grid'])
    assert report['max_error']<=2


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--captured',type=Path,required=True)
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args()
    check(args.captured,args.out)
