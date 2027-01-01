"""Exercise one-sided key_edit requests on separate copies of the saved two-track graph."""
from copy import deepcopy
import json
import os
from pathlib import Path
import shutil
import sys
import traceback

from PIL import Image
from compare_controls import host
from handle_reference import FRAMES, OLD, SPEED, MID, PROJECT, verify
from legacy_tracks import BUILD, ROTATION, RADIUS, delta, sha, dump
from legacy_tracks_audit import read

COMP = '/comps/FieldShapes'
FX = COMP+'/layers/Prototypes/effects/Image_Graph'
ALL = list(range(97))


def exercise(exe, inputs, plan, side, folder, result):
    folder.mkdir()
    (folder/'empty').mkdir()
    original = folder/'FieldShapes.bae'
    shutil.copyfile(inputs/original.name, original)
    assert sha(original) == PROJECT
    baseline = read(inputs/'base.json')
    states = {}
    result.update(actions=[], states={}, comparisons={}, projects={original.name:PROJECT})

    def launch(path, tag):
        env = dict(os.environ, BAE_HOME=str(folder/('home-'+tag)), BAE_GPU_BACKEND='dx12',
                   BAE_GPU_ADAPTER='4070', BAE_REQUIRE_GPU='1', BAE_LANG='en',
                   BAE_AEX_ONLY_PLUGIN_PATH='1', BAE_AEX_PLUGIN_PATH=str(folder/'empty'))
        return host(exe, env, path, True, reopen=True)

    def edit(which):
        handle = plan['cases'][which]['keys'][MID][side]
        entry = dict(key_edit=[{'key':dict(path=FX, attr=ROTATION, time=int(MID)), side:handle}])
        result['actions'].append(entry)
        entry['response'] = call('key_edit', edits=entry['key_edit'])

    def save(tag):
        p = folder/tag/original.name
        p.parent.mkdir()
        call('script_run', active_comp=COMP,
             source='app.project.save(new File('+json.dumps(p.as_posix())+'));')
        assert p.stat().st_size
        result['projects'][p.relative_to(folder).as_posix()] = sha(p)
        return p

    def capture(tag, which, reference=None):
        pred = plan['cases'][which]
        attrs = call('prim_get', path=FX)['attributes']
        samples = {k:call('attribute_evaluate', prim=FX, attr=k, frames=ALL)['values']
                   for k in [ROTATION,RADIUS]}
        current = states[tag] = dict(attributes=attrs, samples=samples)
        dump(folder/(tag+'.json'),current)
        expected = deepcopy(baseline['attributes'])
        expected[ROTATION]['keyframes'] = pred['keys']
        assert all([s['frame'] for s in samples[k]] == ALL for k in samples)
        degrees = [s['value']['value'] for s in samples[ROTATION]]
        changed = [f for f in ALL if samples[ROTATION][f] != baseline['samples'][ROTATION][f]]
        other = 'ease_out' if side == 'ease_in' else 'ease_in'
        stat = result['states'][tag] = dict(
            other_handle_unchanged=attrs[ROTATION]['keyframes'][MID][other] ==
                baseline['attributes'][ROTATION]['keyframes'][MID][other],
            radius_unchanged=attrs[RADIUS] == baseline['attributes'][RADIUS] and
                samples[RADIUS] == baseline['samples'][RADIUS],
            changed=changed, max_error_deg=max(abs(degrees[f]-pred['degrees'][f]) for f in ALL))
        assert attrs == expected and stat['radius_unchanged'] and stat['other_handle_unchanged'], tag
        assert stat['max_error_deg'] <= plan['reference_degrees'] and changed == pred['changed'], stat
        if reference:
            assert current == states[reference], (tag, reference)
        if which == 'base':
            assert current == baseline
        for f in FRAMES:
            im = call('render_frame', comp=COMP, frame=f, scale=1)
            assert im.mode == 'RGBA' and im.size == (1280,672)
            im.save(folder/f'{tag}-{f}.png')
            if tag == 'base' and f not in OLD:
                continue
            ref = reference or ('prior' if tag == 'base' else 'base')
            path = inputs/f'base-{f}.png' if ref == 'prior' else folder/f'{ref}-{f}.png'
            with Image.open(path) as prev:
                diff = delta(im,prev)
            key = f'{tag}/{ref}@{f}'
            result['comparisons'][key] = diff
            if tag != 'edit' or f not in changed:
                assert diff['pixels'] == 0, (key,diff)
            elif f in (18,60):
                assert diff['pixels'] > 0, (key,diff)
        print(side,tag,len(changed),stat['max_error_deg'],flush=True)

    with launch(original,'start') as call:
        capture('base','base')
        edit(side)
        capture('edit',side)
        result['actions'].append(dict(undo=call('history_undo')))
        capture('undo','base','base')
        result['actions'].append(dict(redo=call('history_redo')))
        capture('redo',side,'edit')
        saved = save('edited')
    with launch(saved,'edited') as call:
        capture('reopen',side,'edit')
        edit('base')
        capture('restore','base','base')
        restored = save('restored')
    with launch(restored,'final') as call:
        capture('final','base','base')
    assert all(sha(folder/k) == v for k,v in result['projects'].items())
    result['complete'] = True


def run(exe, inputs, expected, out):
    if not __debug__:
        raise RuntimeError('Do not run with -O')
    assert sha(exe) == BUILD
    verify(inputs,expected)
    plan = read(expected)
    out.mkdir(parents=True,exist_ok=False)
    report = dict(build=BUILD, plan=sha(expected), cases={}, failures={})
    for side in SPEED:
        state = report['cases'][side] = {}
        try:
            exercise(exe,inputs,plan,side,out/side,state)
        except Exception:
            report['failures'][side] = traceback.format_exc()
            print(report['failures'][side],flush=True)
        finally:
            dump(out/'report.json',report)
            assert sha(exe) == BUILD and sha(expected) == report['plan']
            verify(inputs,expected)
    assert not report['failures'], report['failures'].keys()


if __name__ == '__main__':
    run(*(Path(arg).resolve() for arg in sys.argv[1:]))
