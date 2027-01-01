"""Capture desktop path instances, edits, graph history and saved projects."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import zipfile

from PIL import Image
from instance_transform import TICKS, apply, delta, host, layer, render, save, state, unplug
from instance_edges import change

ROOT = Path(__file__).resolve().parents[1]
GRAPH = json.loads((ROOT/'examples/field-school.baegraph').read_text('utf8'))
FRAMES = [0, 42, 96, 42]
PROBES = [0, 12, 24, 36, 48]
SIZE = [1280, 672]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fixture(call, name, size=SIZE, white=False):
    comp = call('comp_create', name=name, width=size[0], height=size[1], fps=24,
                duration=5*TICKS)['path']
    if white:
        layer(call, comp, 'White', size, [1, 1, 1, 1])
    target = layer(call, comp, 'School', size, [0, 0, 0, 1])
    effect, attrs = apply(call, target, GRAPH)
    assert state(call, effect) == GRAPH and len(attrs) == 16
    return comp, target, effect, attrs


def capture(exe, out):
    out.mkdir(parents=True, exist_ok=False)
    env = dict(os.environ, BAE_HOME=str(out/'home'))
    report = dict(exe=digest(exe), frames=FRAMES, projects={}, history={}, controls={}, edits={})
    records = report['projects']
    main = out/'FieldSchool.bae'
    with host(exe, env, main, True) as call:
        comp, target, effect, attrs = fixture(call, 'FieldSchool')
        report['controls'] = attrs

        def picture(name, frame=42, scale=1, scene=comp):
            im = render(call, scene, frame, scale)
            im.save(out/(name+'.png'))
            return im

        def replace(graph):
            info = call('node_graph_apply', layer=target, effect=effect,
                        source=json.dumps(graph, ensure_ascii=False))
            assert {p['node']+'.'+p['port']: p['attr'] for p in info['parameters']} == attrs
            assert state(call, effect) == graph

        def project(name, graph):
            images = [picture(f'{name}-{i}', f) for i, f in enumerate(FRAMES)]
            assert not any(delta(images[1], images[3]))
            # Different timestamps may round to adjacent 8-bit levels. Seeking
            # back to the identical timestamp above must still match exactly.
            loop_delta = delta(images[0], images[2])
            assert max(loop_delta) <= 1, (name, loop_delta)
            # At frame 42 each arrow has advanced exactly seven slots.
            # Without index-based opacity this merely permutes identical arrows.
            if name == 'Opacity-Off':
                assert max(delta(images[0],images[1])) <= 2
                assert max(delta(images[0],picture('off-between',19))) > 20
            else:
                assert max(delta(images[0], images[1])) > 20
            save(call, comp, out/(name+'.bae'))
            records[name] = dict(wires=len(graph['connections']), rewind=True, loop_delta=loop_delta)
            print('captured', name, flush=True)
            return images[1]

        baseline = project('FieldSchool', GRAPH)
        variants = {'FieldSchool':GRAPH}
        for off in ['rotate', 'opacity', 'tint', 'scale', 'distance']:
            g = unplug(unplug(GRAPH, 'scale'), 'tint') if off == 'distance' else unplug(GRAPH, off)
            name = off.title()+'-Off'
            variants[name] = g
            replace(g)
            image = project(name, g)
            diff = delta(image, baseline)
            assert max(diff) > 12, (off, diff)
            changes = []
            for action, expected, ref in [('history_undo', GRAPH, baseline), ('history_redo', g, image),
                                          ('wire', GRAPH, baseline), ('history_undo', g, image),
                                          ('history_redo', GRAPH, baseline)]:
                if action == 'wire':
                    replace(GRAPH)
                else:
                    call(action)
                assert state(call, effect) == expected
                changes.append(delta(render(call, comp, 42), ref))
            report['history'][off] = dict(operations=changes, delta=diff)
            print('history',off,changes,flush=True)

        for n in [1, 7, 28, 16]:
            change(call, effect, attrs, route_copies=n)
            im = picture(f'count-{n}')
            if n == 16:
                assert not any(delta(im, baseline))
        report['edits']['roundtrip'] = [16, 1, 7, 28, 16]
        for key, value, default in [('route_offset', -.117, 0), ('route_speed', -.25, .25),
                                    ('radial_radius', 320, 640), ('jitter_seed', 18, 7),
                                    ('timing_phase', 90, 0), ('timing_delay', 0, .125)]:
            change(call, effect, attrs, **{key:value})
            im = picture(key)
            diff = delta(baseline, im)
            assert max(diff) > 5, (key, diff)
            change(call, effect, attrs, **{key:default})
            assert not any(delta(baseline,render(call,comp,42)))
            report['edits'][key] = dict(value=value, delta=diff, restored=True)
        for f in PROBES:
            picture(f'black-{f}', f)
        white, _, white_fx, white_attrs = fixture(call, 'WhiteSchool', white=True)
        for f in PROBES:
            picture(f'white-{f}', f, scene=white)
        for path, controls, scene, tag in [(effect, attrs, comp, 'black'), (white_fx, white_attrs, white, 'white')]:
            change(call, path, controls, settings_opacity=0)
            for f in (12, 24):
                picture(f'zero-{tag}-{f}', f, scene=scene)
            change(call, path, controls, settings_opacity=.3, route_radius_scale=.075, radial_radius=48)
            call('attr_set', path=path, attr=controls['radial.focus'],
                 value=dict(type='vec2', value=[.52,.5]))
            picture(f'overlap-{tag}', scene=scene)
        save(call, comp, out/'Overlap.bae')
        odd, _, _, _ = fixture(call, 'OddSchool', [1283, 675])
        for d in [1,2,4]:
            for i,f in enumerate(FRAMES):
                im = picture(f'odd-{d}-{i}',f,1/d,odd)
                if i == 1:
                    anchor = im
                if i == 3:
                    assert not any(delta(anchor,im))
        print('field edits, overlap, odd sizes captured',flush=True)
    for name, graph in variants.items():
        path = out/(name+'.bae')
        before = digest(path)
        with host(exe, env, path, True, reopen=True) as call:
            assert state(call,effect) == graph
            diffs = []
            for i,f in enumerate(FRAMES):
                with Image.open(out/f'{name}-{i}.png') as pic:
                    diffs.append(delta(pic,render(call,comp,f)))
            records[name].update(reopen=diffs,sha256=before)
        assert digest(path)==before
        print('reopened',name,diffs,flush=True)
    with host(exe, env, out/'Overlap.bae', True, reopen=True) as call:
        for scene, tag in [(comp,'black'),(white,'white')]:
            with Image.open(out/f'overlap-{tag}.png') as pic:
                assert not any(delta(pic, render(call, scene,42)))
    report['overlap_reopen'] = True
    (out/'capture.json').write_text(json.dumps(report,indent=2),'utf8')
    assert not any(any(v) for h in report['history'].values() for v in h['operations'])
    assert not any(any(v) for p in records.values() for v in p['reopen'])


def legacy(exe, previous, out):
    out.mkdir(exist_ok=False,parents=True)
    env = dict(os.environ,BAE_HOME=str(out/'home'))
    path = out/'Sampling.bae'
    shutil.copyfile(previous/'Sampling.bae',path)
    before = digest(path)
    report = {}
    with zipfile.ZipFile(previous/'验证/采样原始数据.zip') as z, host(exe,env,path,True,reopen=True) as call:
        runs = json.loads(z.read('after/capture.json'))['runs']
        for name,run in runs.items():
            d = int(name.split('-')[1][1:])
            diffs = []
            for i,f in enumerate(run['frames']):
                with z.open(f'after/{name}-{i}.png') as data:
                    diffs.append(delta(render(call,run['comp'],f,1/d),Image.open(data).convert('RGBA')))
            assert not any(map(any,diffs)), (name,diffs)
            report[name] = diffs
    assert digest(path)==before
    print('legacy identical',len(report),sum(map(len,report.values())),flush=True)
    (out/'grid.json').write_text(json.dumps(report,indent=2),'utf8')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--enhanced',required=True,type=Path)
    parser.add_argument('--out',required=True,type=Path)
    parser.add_argument('--grid',type=Path)
    args=parser.parse_args()
    if args.grid:
        legacy(args.enhanced.resolve(),args.grid.resolve(),args.out.resolve())
    else:
        capture(args.enhanced.resolve(),args.out.resolve())
