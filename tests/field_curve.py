"""Live BAE captures. No generated previews are used as render evidence."""
import argparse
import json
import os
from pathlib import Path
import shutil

from PIL import Image
import numpy as np
from field_school import (FRAMES, GRAPH as OLD, ROOT, SIZE, TICKS, apply, change,
                          digest, host, layer, render, save, state, unplug)

GRAPH = json.loads((ROOT/'examples/field-curve.baegraph').read_text('utf8'))
TANGENT = unplug(GRAPH, 'rotate')
CASES = {f'h{h}-v{v}-d{d}': (h,v/100,d)
         for h in [0,25] for v in [0,25] for d in [0,2]}
MAIN = 'h25-v25-d2'


def difference(a, b):
    d = np.abs(np.asarray(a,dtype=int)-np.asarray(b,dtype=int))
    return dict(peak=int(d.max()), pixels=int(np.any(d,axis=2).sum()))


def run(exe, out, previous):
    out.mkdir(parents=True,exist_ok=False)
    env = dict(os.environ,BAE_HOME=str(out/'home'))
    data = dict(build=digest(exe), frames=FRAMES, cases={}, checks={}, projects={})
    def store():
        (out/'capture.json').write_text(json.dumps(data,indent=2),'utf8')
    def compare(key,a,b):
        result = difference(a,b)
        data['checks'][key] = result
        if result['peak']:
            print(key,result,flush=True)
    def archived(name):
        with Image.open(out/(name+'.png')) as image:
            return image.convert('RGBA')
    def picture(tag,frame,scene):
        image = render(call,scene,frame)
        image.save(out/(tag+'.png'))
        return image
    def make(name, fps, graph):
        comp = call('comp_create',name=name,width=SIZE[0],height=SIZE[1],fps=fps,
                    duration=5*TICKS)['path']
        target = layer(call,comp,'Arrows',SIZE,[0,0,0,1])
        fx, controls = apply(call,target,graph)
        assert state(call,fx)==graph and len(controls)==18
        return comp,target,fx,controls
    main = out/'FieldCurve.bae'
    straight = out/'Chord.bae'
    info = json.loads((previous/'验证/实渲/capture.json').read_text('utf8'))
    with host(exe,env,main,True) as call:
        comp,target,fx,controls = make('FieldCurve',24,GRAPH)
        data['controls']=controls
        assert all(controls[k]==v for k,v in info['controls'].items())
        save(call,comp,main)
        for key,(height,speed,delay) in CASES.items():
            change(call,fx,controls,route_height=height,route_speed=speed,route_delay_frames=delay)
            pics=[picture(f'{key}-{i}',frame,comp) for i,frame in enumerate(FRAMES)]
            compare('seek-'+key,pics[1],pics[3])
            if speed==0 and delay==2:
                for i,image in enumerate(pics):
                    compare(f'still-{height}-{i}',image,archived(f'h{height}-v0-d0-{i}'))
            data['cases'][key]=dict(height=height,speed=speed,frames_delay=delay,
                                    cycle=difference(pics[0],pics[2]))
            store()
            print(key,data['cases'][key],flush=True)
        baseline=archived(MAIN+'-1')
        for f in [95,97]:
            picture(f'seam-{f}',f,comp)
        for n in [20,16]:
            change(call,fx,controls,route_copies=n)
            im=picture(f'count-{n}',42,comp)
            if n==16:
                compare('count-restored',im,baseline)
            else:
                assert difference(im,baseline)['peak']>20
        change(call,fx,controls,timing_delay=0)
        pulse=picture('no-pulse-delay',42,comp)
        assert difference(pulse,baseline)['peak']>20
        change(call,fx,controls,timing_delay=.125)
        compare('pulse-restored',render(call,comp,42),baseline)
        for i,(action,g) in enumerate([('wire',TANGENT),('history_undo',GRAPH),
                                       ('history_redo',TANGENT),('wire',GRAPH),
                                       ('history_undo',TANGENT),('history_redo',GRAPH)]):
            if action=='wire':
                call('node_graph_apply',layer=target,effect=fx,source=json.dumps(g,ensure_ascii=False))
            else:
                call(action)
            assert state(call,fx)==g
            frame=picture(f'edit-{i}',42,comp)
            if i==0:
                chord=frame
                assert difference(frame,baseline)['peak']>20
                save(call,comp,straight)
            else:
                compare(f'history-{i}',frame,chord if g==TANGENT else baseline)
        store()
        other,_,_,_=make('Thirty',30,GRAPH)
        for f in [0,42]:
            picture(f'fps30-{f}',f,other)
    for project,graph in [(main,GRAPH),(straight,TANGENT)]:
        before=digest(project)
        with host(exe,env,project,True,reopen=True) as call:
            assert state(call,fx)==graph
            for i,frame in enumerate(FRAMES):
                pic=picture(f'{project.stem}-{i}',frame,comp)
                if graph==GRAPH:
                    compare(f'reopen-{i}',pic,archived(f'{MAIN}-{i}'))
                elif i in [1,3]:
                    compare(f'chord-reopen-{i}',pic,chord)
            compare('seek-'+project.stem,archived(project.stem+'-1'),archived(project.stem+'-3'))
        assert before==digest(project)
        data['projects'][project.name]=before
        store()
        print('reopened',project.name,flush=True)
    old=out/'FieldSchool.bae'
    shutil.copyfile(previous/old.name,old)
    before=digest(old)
    with host(exe,env,old,True,reopen=True) as call:
        assert state(call,'/comps/FieldSchool/layers/School/effects/Image_Graph')==OLD
        for i,f in enumerate(FRAMES):
            pic=picture(f'legacy-{i}',f,'/comps/FieldSchool')
            with Image.open(previous/f'验证/实渲/FieldSchool-{i}.png') as ref:
                compare(f'legacy-{i}',pic,ref)
        compare('seek-legacy',archived('legacy-1'),archived('legacy-3'))
    assert before==digest(old)
    data['projects'][old.name]=before
    store()
    failures=[name for name,row in data['checks'].items() if row['peak']]
    print('strict checks',len(data['checks']),'nonzero',failures,flush=True)
    assert not failures, failures


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    for k in ['exe','out','previous']:
        parser.add_argument('--'+k,required=True,type=Path)
    args=parser.parse_args()
    run(args.exe.resolve(),args.out.resolve(),args.previous.resolve())
