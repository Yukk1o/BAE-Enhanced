"""Capture real desktop projects, structural edits and strict same-order regressions."""
import argparse
import copy
import json
import os
from pathlib import Path
import shutil

import numpy as np
from PIL import Image
from effect_modules import expect_error
from field_curve import (FRAMES, GRAPH as CURVE, SIZE, TICKS, apply, change, difference,
                         digest, host, layer, render, save, state, unplug)
from field_school import ROOT

BASE = json.loads((ROOT/'examples/field-shapes.baegraph').read_text('utf8'))
LEGACY = [0, 24, 48, 24]


def variant(count=3, swap=False, same=False, fixed=False, drop=(), direct=False):
    g = copy.deepcopy(BASE)
    node = next(n for n in g['nodes'] if n['id'] == 'list')
    node['operation']['count'] = count
    for w in g['connections'][:]:
        if w['to']['node'] == 'list':
            port = w['to']['port']
            if port in drop or (port == 'c' and count == 2):
                g['connections'].remove(w)
            elif swap and port in ('a', 'b'):
                w['from']['node'] = {'a':'dot', 'b':'arrow'}[port]
            elif same and port == 'b':
                w['from']['node'] = 'arrow'
            elif fixed and port == 'index':
                w['from']['node'] = 'selection'
        if direct and w['to'] == dict(node='path',port='shape'):
            w['from']['node'] = 'arrow'
    if direct:
        g['nodes'].remove(node)
        g['connections'] = [w for w in g['connections'] if w['to']['node'] != 'list']
    return g


def load(path):
    with Image.open(path) as im:
        return im.convert('RGBA')


def run(exe, out, previous, school, oracle):
    out.mkdir(parents=True,exist_ok=False)
    data = dict(build=digest(exe), checks={}, rejected={}, graphs={}, projects={}, frames=FRAMES)

    def store():
        (out/'capture.json').write_text(json.dumps(data,indent=2,ensure_ascii=False),'utf8')

    def check(key, actual, expected):
        diff = difference(actual, expected)
        data['checks'][key] = diff
        if diff['peak']:
            y,x = np.where(np.any(np.asarray(actual)!=np.asarray(expected), axis=2))
            diff['coords'] = list(zip(x.tolist(),y.tolist()))[:32]
            print(key,diff,flush=True)
        store()

    def capture(tag, comp, frames=FRAMES):
        images = []
        for j,f in enumerate(frames):
            img = render(call,comp,f)
            img.save(out/f'{tag}-{j}.png')
            images.append(img)
        if len(images)==4:
            check(tag+'-seek',images[3],images[1])
            if frames==FRAMES:
                check(tag+'-cycle',images[2],images[0])
        return images

    def compare(key,a,b):
        for i,(left,right) in enumerate(zip(a,b,strict=True)):
            check(f'{key}-{i}',left,right)

    def env(name):
        return dict(os.environ,BAE_HOME=str(out/('home-'+name)))

    def replace(g):
        info = call('node_graph_apply',layer=target,effect=fx,source=json.dumps(g,ensure_ascii=False))
        assert controls=={p['node']+'.'+p['port']:p['attr'] for p in info['parameters']}
        assert state(call,fx)==g

    def project(name,graph):
        filename = out/(name+'.bae')
        save(call,comp,filename)
        data['projects'][name] = digest(filename)
        data['graphs'][name] = graph
        (out/(name+'.baegraph')).write_text(json.dumps(graph,ensure_ascii=False,indent=2),'utf8')
        store()

    src = previous/'FieldCurve.bae'
    data['baseline'] = dict(exe=digest(previous/'bae.exe'),project=digest(src))
    old = out/src.name
    shutil.copyfile(src,old)
    for tag,binary in [('before',previous/'bae.exe'),('after',exe)]:
        with host(binary,env(tag),old,True,reopen=True) as call:
            comp = '/comps/FieldCurve'
            assert state(call,comp+'/layers/Arrows/effects/Image_Graph')==CURVE
            v = capture(tag,comp,LEGACY)
            f = capture(tag+'-path',comp)
            if tag=='before':
                legacy,arrows=v,f
            else:
                compare('v10',v,legacy)
                compare('v10-path',f,arrows)
    assert digest(old)==digest(src)==data['baseline']['project']
    print('v10 same-order comparison complete',flush=True)

    main = out/'FieldShapes.bae'
    with host(exe,env('create'),main,True) as call:
        comp = call('comp_create',name='FieldShapes',width=SIZE[0],height=SIZE[1],
                    fps=24,duration=5*TICKS)['path']
        target = layer(call,comp,'Prototypes',SIZE,[0,0,0,1])
        fx,controls = apply(call,target,BASE)
        assert state(call,fx)==BASE and len(controls)==20,controls
        data.update(controls=controls,fx=fx)
        project('FieldShapes',BASE)
        base = capture('base',comp)
        for key,g in [('noB',variant(drop=['b'])),('none',variant(drop='abc')),
                      ('zero',variant(0)),('one',variant(1)),('four',variant(4)),
                      ('noIndex',variant(drop=['index']))]:
            message = expect_error(call,'node_graph_apply',layer=target,effect=fx,
                                   source=json.dumps(g,ensure_ascii=False))
            data['rejected'][key] = message[:500]
            assert state(call,fx)==BASE
            check('preserved-'+key,render(call,comp,42),base[1])
        print('rejected and retained',data['rejected'],flush=True)
        series = {'FieldShapes':base}
        for key,g in [('Swap',variant(swap=True)),('Pair',variant(2)),
                      ('Same',variant(2,same=True)),('Direct',variant(direct=True)),
                      ('Unplug',unplug(BASE,'rotate'))]:
            replace(g)
            project(key,g)
            pics = capture(key,comp)
            series[key]=pics
            if key in ('Same','Direct'):
                compare(key+'-arrows',pics,arrows)
                compare(key+'-legacy',capture(key+'-legacy',comp,LEGACY),legacy)
            else:
                assert difference(pics[1],base[1])['peak']>20
            for step,(action,expected,ref) in enumerate([
                    ('history_undo',BASE,base),('history_redo',g,pics),('wire',BASE,base),
                    ('history_undo',g,pics),('history_redo',BASE,base)]):
                if action=='wire':
                    replace(BASE)
                else:
                    call(action)
                assert state(call,fx)==expected,(key,step)
                check(f'{key}-history-{step}',render(call,comp,42),ref[1])
            print(key,'complete',flush=True)
        change(call,fx,controls,selection_seed=6)
        assert difference(capture('seed6',comp,[42])[0],base[1])['peak']>20
        change(call,fx,controls,selection_seed=5)
        check('seed-restored',render(call,comp,42),base[1])
        fixed = variant(fixed=True)
        replace(fixed)
        project('Fixed',fixed)
        series['Fixed'] = capture('Fixed',comp)
        for tag,value in [('three',3),('negative',-1),('fraction',1.9),('below',-.1)]:
            change(call,fx,controls,selection_index=value)
            pics = capture(tag,comp)
            if tag=='three':
                compare('wrap-direct',pics,arrows)
            elif tag=='negative':
                diamonds=pics
            elif tag=='fraction':
                compare('fixed-dot',pics,series['Fixed'])
            else:
                compare('wrap-diamond',pics,diamonds)
    for name,expected in series.items():
        path=out/(name+'.bae')
        with host(exe,env('reopen-'+name),path,True,reopen=True) as call:
            assert state(call,fx)==data['graphs'][name]
            compare('reopen-'+name,capture('open-'+name,comp),expected)
        assert digest(path)==data['projects'][name]
        print('reopen',name,flush=True)

    reference=json.loads((oracle/'item70_results.json').read_text('utf-8-sig'))
    assert data['baseline']['exe']==reference['hashes_before']['new_v10\\bae.exe']
    data['v9_order']={}
    for name in ('FieldSchool','Opacity-Off'):
        project_path=out/(name+'.bae')
        shutil.copyfile(school/project_path.name,project_path)
        expected_hash=reference['hashes_before']['old_v9\\'+project_path.name]
        assert digest(project_path)==expected_hash
        pair=[]
        for order,frames in [('direct42',[42]),('0to42',[0,42])]:
            key=name+'-'+order
            prefix='new_v10__'+name
            ref=oracle/prefix/(prefix+'_R1_'+order+'.png')
            shutil.copyfile(ref,out/('oracle-'+key+'.png'))
            with host(exe,env(key),project_path,True,reopen=True) as call:
                image=capture(key,'/comps/FieldSchool',frames)[-1]
                pair.append(image)
                check('same-order-'+key,image,load(ref))
        assert digest(project_path)==expected_hash
        y,x=np.where(np.any(np.asarray(pair[0])!=np.asarray(pair[1]),axis=2))
        coords=[[int(i),int(j)] for i,j in zip(x,y)]
        diff=difference(*pair)
        data['v9_order'][name]=dict(diff,coords=coords,project=expected_hash)
        store()
        assert coords==reference['v9_baseline_order_diff'][name]['coords'] and diff['peak']==1
    failures=[key for key,row in data['checks'].items() if row['peak']]
    print('strict',len(data['checks']),'failed',failures,flush=True)
    assert not failures,failures


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    for key in ['exe','out','previous','school','oracle']:
        parser.add_argument('--'+key,required=True,type=Path)
    run(**{k:v.resolve() for k,v in vars(parser.parse_args()).items()})
