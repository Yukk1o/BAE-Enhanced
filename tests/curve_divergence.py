"""Separate project persistence, render order, and the curve's periodicity."""
import argparse
import json
import os
import shutil
import struct
from pathlib import Path

from PIL import Image
from field_curve import GRAPH, MAIN, SIZE, TICKS, apply, change, difference, digest, host, layer, render, save, state


POINTS = [(1071, 215), (1093, 256)]
COMP = '/comps/FieldCurve'
FX = COMP + '/layers/Arrows/effects/Image_Graph'


def dump(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), 'utf8')


def uniforms(blob):
    def fields(offset, fmt):
        return struct.unpack_from('<'+fmt, blob, offset)
    return dict(roi=fields(160,'4i'), layer=fields(176,'4i'), store=fields(204,'I')[0],
                scale=fields(208,'f')[0], time=fields(212,'f')[0], fps=fields(216,'f')[0],
                slots=[fields(224+i*16,'4f') for i in range(24)])


def decode(image):
    records = []
    for y in range(2):
        line = [image.getpixel((i,y))[0] for i in range(1024)]
        assert set(line)=={0,255}, set(line)
        bits = [sum((line[j+k]//255)<<k for k in range(32)) for j in range(0,1024,32)]
        values = struct.unpack('<32f',struct.pack('<32I',*bits))
        assert values[-1]==17.0
        records.append(dict(words=['%08x'%v for v in bits],
                            **{key:values[i*4:i*4+4] for i,key in enumerate(
                                ['before_store','stored','center_angle','phase','weights','extent_alpha','ink','clock'])}))
    return records


def check(exe, package, out, mode):
    out.mkdir(parents=True, exist_ok=False)
    refs = package/'验证/实渲'
    info = json.loads((refs/'capture.json').read_text('utf8'))
    controls = info['controls']
    report = dict(build=digest(exe), mode=mode, states={}, samples={}, checks={})
    project = out/'FieldCurve.bae'
    images = {}
    if mode == 'original':
        assert report['build']==info['build']
    def store():
        dump(out/'checks.json', report)
    def snapshot(tag):
        assert state(call,FX)==GRAPH
        values = {key:call('attribute_evaluate',prim=FX,attr=attr,frames=[0,96])['values']
                  for key,attr in controls.items()}
        dump(out/(tag+'.json'), values)
        report['states'][tag]=digest(out/(tag+'.json'))
        store()
    def sample(tag,frame):
        prior = set(folder.glob('*.bin'))
        im = render(call, COMP, frame)
        im.save(out/f'{tag}.png')
        row = dict(frame=frame, rgba=[im.getpixel(p) for p in POINTS])
        if mode=='probe':
            row['probe']=decode(im)
        im = im.crop((0,2,*SIZE)) if mode=='probe' else im
        images[tag]=im
        for key in [MAIN, 'FieldCurve']:
            index={0:0,42:1,96:2}[frame]
            with Image.open(refs/f'{key}-{index}.png') as base:
                base=base.convert('RGBA')
                row[key]=difference(im,base.crop((0,2,*SIZE)) if mode=='probe' else base)
        row['dispatch']=[]
        for f in sorted(set(folder.glob('*.bin'))-prior):
            row['dispatch'].append(dict(file=f.relative_to(out).as_posix(),payload=digest(f),
                                        shader=digest(f.with_suffix('.wgsl')),
                                        metadata=f.with_suffix('.txt').read_text('utf8'),
                                        uniforms=uniforms(f.read_bytes())))
        report['samples'][tag]=row
        print(tag, row['rgba'],row[MAIN],len(row['dispatch']),flush=True)
        store()
    def compare(a,b):
        report['checks'][a+' vs '+b]=difference(images[a],images[b])
    for stage in ['fresh','open']:
        folder=out/stage
        folder.mkdir()
        env=dict(os.environ,BAE_HOME=str(out/'home'))
        if mode!='original':
            env['BAE_CURVE_TRACE']=str(folder)
        if mode=='probe':
            shutil.copyfile(Path(__file__).with_suffix('.wgsl'),folder/'probe.wgsl')
        with host(exe,env,project,True,reopen=stage=='open') as call:
            if stage=='fresh':
                comp=call('comp_create',name='FieldCurve',width=SIZE[0],height=SIZE[1],fps=24,
                          duration=5*TICKS)['path']
                target=layer(call,comp,'Arrows',SIZE,[0,0,0,1])
                assert apply(call,target,GRAPH)==(FX,controls)
                snapshot('before')
                sample('before',0)
                save(call,comp,project)
                report['project']=digest(project)
                snapshot('saved')
                sample('saved',0)
            else:
                snapshot('open')
                sample('open',0)
            sample(stage+'96',96)
            sample(stage+'42',42)
            sample(stage+'back',0)
            change(call,FX,controls,route_delay_frames=0)
            render(call,COMP,0)
            change(call,FX,controls,route_delay_frames=2)
            snapshot(stage+'Reset')
            sample(stage+'Reset',0)
            sample(stage+'Reset96',96)
            sample(stage+'Reset42',42)
            sample(stage+'ResetBack',0)
        assert digest(project)==report['project']
        first='before' if stage=='fresh' else 'open'
        compare(first,stage+'96')
        compare(first,stage+'back')
        compare(first,stage+'Reset')
        compare(stage+'Reset',stage+'Reset96')
        compare(stage+'Reset',stage+'ResetBack')
        store()
    for a,b in [('before','saved'),('before','open'),('fresh96','open96'),
                ('fresh42','open42'),('freshReset','openReset')]:
        compare(a,b)
    store()
    assert len(set(report['states'].values()))==1,report['states']


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    for name in ['exe','package','out']:
        parser.add_argument(name,type=Path)
    parser.add_argument('mode',choices=['original','trace','probe'])
    args=parser.parse_args()
    check(args.exe.resolve(),args.package.resolve(),args.out.resolve(),args.mode)
