"""Compare independent first requests on saved v9 projects, without a warm-up."""
import os, json, argparse
from pathlib import Path
import numpy as np
from PIL import Image
from field_curve import digest, host, render

EXPECTED = {'item72_zero_0':7, 'rotate_off_zero':0, 'FieldSchool':5,
            'Opacity-Off':6, 'neg_32':7}


def diff(a,b):
    a,b=np.asarray(a,dtype=int),np.asarray(b,dtype=int)
    d=np.abs(a-b)
    xy=np.argwhere(d.any(axis=2))
    return dict(pixels=len(xy),peak=int(d.max()),points=[
        [int(x),int(y),a[y,x].tolist(),b[y,x].tolist()] for y,x in xy[:32]])


def run(exe,inputs,out,mode):
    out.mkdir(parents=True)
    report=dict(build=digest(exe),mode=mode,cases={})
    failures=[]
    for name,count in EXPECTED.items():
        project=inputs/(name+'.bae')
        row=report['cases'][name]=dict(project=digest(project),sessions={})
        results={}
        orders=['direct42','0to42']
        if mode=='fixed':
            orders+=['reverse-0to42','reverse-direct42']
        for order in orders:
            suffix=order.split('-')[-1]
            folder=out/name/order
            folder.mkdir(parents=True)
            env=dict(os.environ,BAE_HOME=str(folder/'home'))
            if mode=='trace':
                env['BAE_CURVE_TRACE']=str(folder)
            frames=[42] if suffix=='direct42' else [0,42]
            if mode=='fixed':
                frames.extend([96,42,0,42])
            session=row['sessions'][order]=[]
            with host(exe,env,project,True,reopen=True) as call:
                for i,frame in enumerate(frames):
                    before=set(folder.glob('*.bin'))
                    im=render(call,'/comps/FieldSchool',frame)
                    im.save(folder/f'{i}-{frame}.png')
                    entry=dict(frame=frame,dispatch=[dict(file=b.name,uniforms=digest(b),shader=digest(b.with_suffix('.wgsl')))
                        for b in sorted(set(folder.glob('*.bin'))-before)])
                    session.append(entry)
                    if frame==42 and order not in results:
                        results[order]=im
                        with Image.open(inputs/f'{name}-{suffix}.png') as ref:
                            entry['vs_previous']=diff(ref.convert('RGBA'),im)
                        if mode!='fixed' and entry['vs_previous']['pixels']:
                            failures.append((name,order,'baseline'))
                    if mode=='fixed':
                        entry['vs_first']=diff(results.setdefault(frame,im),im)
                        if entry['vs_first']['pixels']:
                            failures.append((name,order,i,frame))
            assert row['project']==digest(project)
            print(name,order,session[-1]['frame'],flush=True)
        row['order']=diff(results['direct42'],results['0to42'])
        if mode=='fixed':
            row['cycle_0_to_96']=diff(results[0],results[96])
        if row['order']['pixels']!=(0 if mode=='fixed' else count) or row['order']['peak']>1:
            failures.append((name,'order'))
        if mode=='trace':
            a,b=[row['sessions'][k][-1]['dispatch'] for k in orders]
            for key in ('uniforms','shader'):
                assert len(a)==len(b)==1 and a[0][key]==b[0][key],(a,b)
        print(name,row['order']['pixels'],failures,flush=True)
        report['failures']=failures
        (out/'report.json').write_text(json.dumps(report,indent=2),'utf8')
    if mode=='fixed':
        for order in orders:
            for i,entry in enumerate(report['cases']['item72_zero_0']['sessions'][order]):
                f=entry['frame']
                def read(name):
                    with Image.open(out/name/order/f'{i}-{f}.png') as image:
                        return image.convert('RGBA')
                entry['vs_disconnected']=diff(read('item72_zero_0'),read('rotate_off_zero'))
                if entry['vs_disconnected']['pixels']:
                    failures.append(('connected-vs-disconnected',order,i,f))
        (out/'report.json').write_text(json.dumps(report,indent=2),'utf8')
    assert not failures,failures


if __name__=='__main__':
    p=argparse.ArgumentParser()
    for k in ('exe','inputs','out'):
        p.add_argument(k,type=Path)
    p.add_argument('mode',choices=['before','trace','fixed'])
    a=p.parse_args()
    run(a.exe.resolve(),a.inputs.resolve(),a.out.resolve(),a.mode)
