"""Isolate the continuity flag from edits to one temporal influence at a time."""
from copy import deepcopy
import json
import os
from pathlib import Path
import shutil
import sys
import traceback

from PIL import Image
from compare_controls import host
from handle_reference import MID, OLD
from influence_reference import FRAMES, SIDES, verify
from legacy_tracks import BUILD, ROTATION, RADIUS, delta, sha, dump
from legacy_tracks_audit import read

COMP = '/comps/FieldShapes'
FX = COMP+'/layers/Prototypes/effects/Image_Graph'
ALL = list(range(97))
KEY = dict(path=FX,attr=ROTATION,time=int(MID))


def exercise(exe, inputs, plan, out, name, log):
    folder = out/name
    folder.mkdir()
    (folder/'empty').mkdir()
    setup = name == 'mode'
    continuous = name.startswith('continuous')
    side = 'ease_in' if name.endswith('_in') else 'ease_out'
    source = out/'mode/enabled/FieldShapes.bae' if continuous else inputs/'FieldShapes.bae'
    original = folder/source.name
    shutil.copyfile(source,original)
    assert sha(original) == sha(source)
    log.update(source=sha(source),actions=[],states={},comparisons={},projects={original.name:sha(source)})
    prior = read(inputs/'base.json')
    states = {}

    def launch(path,tag):
        env = dict(os.environ,BAE_HOME=str(folder/('home-'+tag)),BAE_GPU_BACKEND='dx12',
                   BAE_GPU_ADAPTER='4070',BAE_REQUIRE_GPU='1',BAE_LANG='en',
                   BAE_AEX_ONLY_PLUGIN_PATH='1',BAE_AEX_PLUGIN_PATH=str(folder/'empty'))
        return host(exe,env,path,True,reopen=True)

    def request(patch):
        action = dict(key_edit=[dict(key=KEY,**patch)])
        log['actions'].append(action)
        action['response'] = call('key_edit',edits=action['key_edit'])
        assert action['response']['keys'] == [KEY]

    def save(tag):
        p = folder/tag/source.name
        p.parent.mkdir()
        call('script_run',active_comp=COMP,
             source='app.project.save(new File('+json.dumps(p.as_posix())+'));')
        assert p.stat().st_size
        log['projects'][p.relative_to(folder).as_posix()] = sha(p)
        return p

    def capture(tag,changed=False,ref=None):
        enabled = continuous or (setup and changed)
        pred = plan['cases'][side if changed and not setup else 'base']
        attrs = call('prim_get',path=FX)['attributes']
        samples = {a:call('attribute_evaluate',prim=FX,attr=a,frames=ALL)['values']
                   for a in (RADIUS,ROTATION)}
        snap = states[tag] = dict(attributes=attrs,samples=samples)
        dump(folder/(tag+'.json'),snap)
        keys = attrs[ROTATION]['keyframes']
        flags = keys[MID].get('flags',{})
        diff_frames = [f for f in ALL if samples[ROTATION][f] != prior['samples'][ROTATION][f]]
        errors = [abs(samples[ROTATION][f]['value']['value']-pred['values'][f]['degrees']) for f in ALL]
        log['states'][tag] = dict(flags=flags,changed=diff_frames,max_error_deg=max(errors),
            radius_preserved=samples[RADIUS] == prior['samples'][RADIUS],
            handles={k:keys[MID][k] for k in SIDES})
        assert flags.get('temporal_continuous',False) is enabled and not flags.get('temporal_auto_bezier')
        expected = deepcopy(prior['attributes'])
        expected[ROTATION]['keyframes'] = deepcopy(pred['keys'])
        if enabled:
            assert {k for k,v in flags.items() if v} == {'temporal_continuous'}
            expected[ROTATION]['keyframes'][MID]['flags'] = flags
        assert attrs == expected and samples[RADIUS] == prior['samples'][RADIUS], tag
        assert all([s['frame'] for s in v] == ALL for v in samples.values())
        assert diff_frames == pred['changed'] and max(errors) <= plan['tolerance_degrees']
        if ref:
            assert snap == states[ref]
        if continuous and tag == 'base':
            assert snap == read(out/'mode/reopen.json')
        if tag == 'base' and not continuous:
            assert snap == prior
        for f in FRAMES:
            image = call('render_frame',comp=COMP,frame=f,scale=1)
            assert image.mode == 'RGBA' and image.size == (1280,672)
            image.save(folder/f'{tag}-{f}.png')
            if tag == 'base':
                if continuous:
                    p = out/'mode'/f'reopen-{f}.png'
                elif f in OLD:
                    p = inputs/f'base-{f}.png'
                else:
                    continue
            else:
                p = folder/f'{ref or "base"}-{f}.png'
            with Image.open(p) as before:
                d = delta(image,before)
            log['comparisons'][f'{tag}@{f}'] = d
            if not (tag == 'edit' and f in diff_frames):
                assert not d['pixels'], (name,tag,f,d)
            elif f in (18,60):
                assert d['pixels'] > 0
        print(name,tag,flags,len(diff_frames),max(errors),flush=True)

    def apply(changed):
        if setup:
            request(dict(continuous=changed))
        else:
            key = plan['cases'][side if changed else 'base']['keys'][MID]
            request({side:key[side]})

    with launch(original,'start') as call:
        capture('base')
        apply(True)
        capture('edit',True)
        log['actions'].append(dict(undo=call('history_undo')))
        capture('undo',ref='base')
        log['actions'].append(dict(redo=call('history_redo')))
        capture('redo',True,'edit')
        saved = save('enabled' if setup else 'edited')
    with launch(saved,'edited') as call:
        capture('reopen',True,'edit')
        apply(False)
        capture('restore',ref='base')
        restored = save('restored')
    with launch(restored,'final') as call:
        capture('final',ref='base')
    assert all(sha(folder/k) == h for k,h in log['projects'].items())
    log['complete'] = True


def run(exe,inputs,expected,out):
    if not __debug__:
        raise RuntimeError('Run without -O')
    assert sha(exe) == BUILD
    verify(inputs,expected)
    plan = read(expected)
    out.mkdir(parents=True,exist_ok=False)
    report = dict(build=BUILD,plan=sha(expected),cases={},failures={})
    for name in ['mode','explicit_in','explicit_out','continuous_in','continuous_out']:
        if name.startswith('continuous') and not report['cases']['mode'].get('complete'):
            continue
        log = report['cases'][name] = {}
        try:
            exercise(exe,inputs,plan,out,name,log)
        except Exception:
            report['failures'][name] = traceback.format_exc()
            print(report['failures'][name],flush=True)
        finally:
            dump(out/'report.json',report)
            assert sha(exe) == BUILD and sha(expected) == report['plan']
            verify(inputs,expected)
    assert not report['failures'],report['failures'].keys()


if __name__ == '__main__':
    run(*(Path(p).resolve() for p in sys.argv[1:]))
