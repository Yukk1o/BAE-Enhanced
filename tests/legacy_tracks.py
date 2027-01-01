"""Exercise saved Hold and temporal Bezier tracks using the item 75 desktop host."""
import argparse
from copy import deepcopy
import hashlib
import json
import os
from pathlib import Path
import shutil
import traceback

from PIL import ImageChops
from compare_controls import TICKS, host


BUILD = '0551115ea16b403826cf9baecea65e82a2760bb4c482c7e82edea0b7513d6514'
SOURCES = {
    'Direct-Reference': '2b8bcec9d7a15bd4752524632496349f39b7c971f018b243bec57236b5d370b3',
    'FieldShapes': '3eb6ecb06363e5364ad4e351e45dcc59cfaafd2ab9c22311ae35af6afdd6cd16',
}
ROTATION = 'param:1656472081'
RADIUS = 'param:2094577169'
RATE = 'param:0001'
SHAPE = 'param:0018'
TICK = TICKS // 24
# frame, degrees, incoming/outgoing (degrees per second, influence percent)
HANDLES = [(0, -25, (3, 13), (12, 47)), (36, 60, (7, 23), (-19, 21)),
           (84, -10, (-4, 53), (5, 32))]


def sha(p):
    with p.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def dump(p, data):
    p.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False), 'utf8')


def delta(a, b):
    assert a.size == b.size and a.mode == b.mode == 'RGBA'
    bands = ImageChops.difference(a, b).split()
    mask = bands[0]
    for band in bands[1:]:
        mask = ImageChops.lighter(mask, band)
    return dict(pixels=a.width*a.height-mask.histogram()[0],
                peak_rgba=[band.getextrema()[1] for band in bands])


def rotation_keys():
    def ease(pair):
        return [dict(speed=pair[0], influence=pair[1])]
    return {str(f*TICK): dict(value=dict(type='float', value=value),
                              interp_in='bezier', interp_out='bezier',
                              ease_in=ease(incoming), ease_out=ease(outgoing))
            for f, value, incoming, outgoing in HANDLES}


def exercise(exe, src, folder, data):
    particle = src.stem == 'Direct-Reference'
    if particle:
        fx = '/comps/Vortex/layers/Sparks/effects/CC_Particle_Systems_II'
        frames, size = [0, 12, 23, 24, 36, 47, 48], (960, 540)
        target, middle, offset, old, new = RATE, 24, 36, .81, .13
        tracks = [RATE, 'param:0010', SHAPE, 'param:0025']
    else:
        fx = '/comps/FieldShapes/layers/Prototypes/effects/Image_Graph'
        frames, size = [0, 18, 36, 42, 60, 84, 96], (1280, 672)
        target, middle, offset, old, new = RADIUS, 42, 0, .75, 1.125
        tracks = [RADIUS, ROTATION]
    comp = fx.split('/layers/')[0]
    time = str((middle+offset)*TICK)
    sample_frames = list(range(frames[-1]+1))
    data.update(fx=fx, frames=frames, target=target, time=time, old=old, new=new,
                actions=[], comparisons={}, projects={}, images={})
    folder.mkdir()
    original = folder/src.name
    shutil.copyfile(src, original)
    assert sha(original) == SOURCES[src.stem]
    data['projects'][src.name] = sha(original)
    states, images = {}, {}

    def open_copy(path, tag):
        env = dict(os.environ, BAE_HOME=str(folder/('home-'+tag)),
                   BAE_AEX_ONLY_PLUGIN_PATH='1', BAE_AEX_PLUGIN_PATH=str(folder/'empty'),
                   BAE_GPU_BACKEND='dx12', BAE_GPU_ADAPTER='4070', BAE_REQUIRE_GPU='1', BAE_LANG='en')
        return host(exe, env, path, True, reopen=True)

    def save(stage):
        path = folder/stage/src.name
        path.parent.mkdir()
        call('script_run', active_comp=comp,
             source='app.project.save(new File('+json.dumps(path.as_posix())+'));')
        assert path.stat().st_size
        data['projects'][path.relative_to(folder).as_posix()] = sha(path)
        return path

    def grab(tag, ref=None):
        attrs = call('prim_get', path=fx)['attributes']
        evaluated = {k: call('attribute_evaluate', prim=fx, attr=k, frames=sample_frames)['values']
                     for k in tracks}
        state = states[tag] = dict(attributes=attrs, samples=evaluated)
        dump(folder/(tag+'.json'), state)
        assert {k for k,v in attrs.items() if v.get('keyframes')} == set(tracks)
        for samples in evaluated.values():
            assert [s['frame'] for s in samples] == sample_frames
        if particle:
            assert all(attrs[k]['key_frames'] == [36, 60, 84] for k in tracks)
            assert all(key['interp_out'] == 'hold' for key in attrs[SHAPE]['keyframes'].values())
            assert [s['value']['value'] for s in evaluated[SHAPE]] == [2]*24+[4]*24+[5]
        else:
            assert attrs[ROTATION]['keyframes'] == rotation_keys()
            assert attrs[ROTATION]['key_frames'] == [0, 36, 84]
            assert attrs[RADIUS]['key_frames'] == [0, 42, 96]
            degrees = [s['value']['value'] for s in evaluated[ROTATION]]
            assert [degrees[i] for i in (0, 36, 84, 96)] == [-25, 60, -10, -10]
            assert degrees[18] != 17.5 and degrees[60] != 25
        if ref:
            assert state == states[ref], (tag, ref, 'authored or evaluated state differs')
        if tag == 'edit':
            expected = deepcopy(states['base']['attributes'])
            expected[target]['keyframes'][time]['value']['value'] = new
            assert attrs == expected
            for k in tracks[1:]:
                assert evaluated[k] == states['base']['samples'][k], k
            assert evaluated[target][middle]['value']['value'] == new
        images[tag] = {}
        data['images'][tag] = {}
        for f in frames:
            im = call('render_frame', comp=comp, frame=f, scale=1)
            assert im.mode == 'RGBA' and im.size == size
            im.save(folder/f'{tag}-{f}.png')
            data['images'][tag][f] = hashlib.sha256(im.tobytes()).hexdigest()
            images[tag][f] = im
            if ref or tag == 'edit':
                against = ref or 'base'
                key = f'{tag}/{against}@{f}'
                diff = delta(im, images[against][f])
                data['comparisons'][key] = diff
                if ref:
                    assert not diff['pixels'], (key, diff)
                elif f == middle:
                    assert diff['pixels'], key
        print(src.stem, tag, ref, flush=True)
        return attrs

    def replace(value):
        key = deepcopy(states['base']['attributes'][target]['keyframes'][time])
        assert key['value']['value'] == old
        key['value']['value'] = value
        call('key_set', path=fx, attr=target, time=int(time), keyframe=key)
        data['actions'].append(dict(key_set=target, time=time, value=value))

    project = original
    (folder/'empty').mkdir()
    if not particle:
        with open_copy(original, 'prepare') as call:
            prior = call('prim_get', path=fx)['attributes']
            assert 'keyframes' not in prior[ROTATION] and prior[RADIUS]['keyframes']
            prior_image = call('render_frame', comp=comp, frame=18, scale=1)
            prior_image.save(folder/'source-18.png')
            for tick, key in rotation_keys().items():
                call('key_set', path=fx, attr=ROTATION, time=int(tick), keyframe=key)
            prepared = grab('prepared')
            assert {k for k in prepared.keys() | prior.keys() if prepared.get(k) != prior.get(k)} == {ROTATION}
            data['rotation_effect'] = delta(images['prepared'][18], prior_image)
            assert data['rotation_effect']['pixels']
            project = save('prepared')
    with open_copy(project, 'start') as call:
        grab('base', None if particle else 'prepared')
        replace(new)
        grab('edit')
        data['actions'].append(dict(undo=call('history_undo')))
        grab('undo', 'base')
        data['actions'].append(dict(redo=call('history_redo')))
        grab('redo', 'edit')
        edited = save('edited')
    with open_copy(edited, 'edited') as call:
        grab('reopen', 'edit')
        replace(old)
        grab('restore', 'base')
        restored = save('restored')
    with open_copy(restored, 'restored') as call:
        grab('final', 'base')
    assert all(sha(folder/name) == digest for name,digest in data['projects'].items())
    data['complete'] = True


def run(exe, inputs, out, cases):
    if not __debug__:
        raise RuntimeError('Run without -O to enforce all checks')
    assert sha(exe) == BUILD
    out.mkdir(parents=True, exist_ok=False)
    report = dict(build=BUILD, cases={}, failures={})
    for name in cases:
        src = inputs/(name+'.bae')
        assert sha(src) == SOURCES[name]
        case = report['cases'][name] = dict(input=sha(src))
        try:
            exercise(exe, src, out/name, case)
        except Exception:
            report['failures'][name] = traceback.format_exc()
            print(report['failures'][name], flush=True)
        finally:
            case['after'] = sha(src)
            dump(out/'report.json', report)
            assert case['after'] == case['input'] and sha(exe) == BUILD
    assert not report['failures'], report['failures'].keys()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for arg in ('exe', 'inputs', 'out'):
        parser.add_argument(arg, type=Path)
    parser.add_argument('--case', choices=SOURCES, action='append')
    args = parser.parse_args()
    run(args.exe.resolve(), args.inputs.resolve(), args.out.resolve(), args.case or list(SOURCES))
