"""Observe enabling temporal auto-Bezier separately from the first manual edit."""
from copy import deepcopy
import json
import os
from pathlib import Path
import shutil
import sys
import traceback

from PIL import Image
from compare_controls import host
from handle_reference import MID, verify
from legacy_tracks import BUILD, ROTATION, RADIUS, delta, sha, dump
from legacy_tracks_audit import read

COMP = '/comps/FieldShapes'
FX = COMP+'/layers/Prototypes/effects/Image_Graph'
KEY = dict(path=FX,attr=ROTATION,time=int(MID))
FRAMES = [18,35,36,37,60]
ALL = list(range(97))
CASES = ['enable','explicit_in','auto_in','explicit_out','auto_out']


def without_handles(attrs):
    result = deepcopy(attrs)
    for key in result[ROTATION]['keyframes'].values():
        for field in ('flags','ease_in','ease_out'):
            key.pop(field,None)
    return result


def exercise(exe,inputs,out,name,log,baseline=None):
    folder = out/name
    folder.mkdir()
    (folder/'empty').mkdir()
    auto = name.startswith('auto_')
    if auto:
        baseline = out/'enable'
    initial = baseline/'saved/FieldShapes.bae' if baseline else inputs/'FieldShapes.bae'
    project = folder/initial.name
    shutil.copyfile(initial,project)
    assert sha(project) == sha(initial)
    log.update(project=sha(project),states={},comparisons={},actions=[])
    original = read(inputs/'base.json')
    prior = read(baseline/'reopen.json') if baseline else original
    states = {}

    def launch(p,stage):
        env = dict(os.environ,BAE_HOME=str(folder/('home-'+stage)),BAE_GPU_BACKEND='dx12',
                   BAE_GPU_ADAPTER='4070',BAE_REQUIRE_GPU='1',BAE_LANG='en',
                   BAE_AEX_ONLY_PLUGIN_PATH='1',BAE_AEX_PLUGIN_PATH=str(folder/'empty'))
        return host(exe,env,p,True,reopen=True)

    def capture(tag,match=None):
        attrs = call('prim_get',path=FX)['attributes']
        samples = {a:call('attribute_evaluate',prim=FX,attr=a,frames=ALL)['values']
                   for a in (ROTATION,RADIUS)}
        snap = states[tag] = dict(attributes=attrs,samples=samples)
        dump(folder/(tag+'.json'),snap)
        k = attrs[ROTATION]['keyframes'][MID]
        changed = [f for f in ALL if samples[ROTATION][f] != prior['samples'][ROTATION][f]]
        log['states'][tag] = dict(flags=k.get('flags',{}),ease_in=k.get('ease_in'),
            ease_out=k.get('ease_out'),changed=changed,radius_same=samples[RADIUS]==prior['samples'][RADIUS])
        assert all([s['frame'] for s in v] == ALL for v in samples.values())
        assert without_handles(attrs) == without_handles(original['attributes'])
        assert samples[RADIUS] == original['samples'][RADIUS]
        if tag == 'base':
            assert snap == prior
        if match:
            assert snap == states[match]
        for f in FRAMES:
            im = call('render_frame',comp=COMP,frame=f,scale=1)
            assert im.mode == 'RGBA' and im.size == (1280,672)
            im.save(folder/f'{tag}-{f}.png')
            if tag == 'base':
                ref = baseline/f'reopen-{f}.png' if baseline else inputs/f'prior-base-{f}.png'
            else:
                ref = folder/f'{match or "base"}-{f}.png'
            with Image.open(ref) as other:
                diff = delta(im,other)
            log['comparisons'][f'{tag}@{f}'] = diff
            if tag != 'edit':
                assert not diff['pixels'],(name,tag,f,diff)
        print(name,tag,k.get('flags',{}),len(changed),flush=True)

    with launch(project,'start') as call:
        capture('base')
        if name == 'enable':
            patch = dict(auto_bezier=True)
        elif name == 'disable':
            patch = dict(auto_bezier=False)
        else:
            side = 'ease_'+name.split('_')[1]
            handle, = prior['attributes'][ROTATION]['keyframes'][MID][side]
            patch = {side:[dict(speed=85 if side=='ease_in' else -100,influence=handle['influence'])]}
        request = dict(edits=[dict(key=KEY,**patch)])
        log['request'] = request
        dump(folder/'request.json',request)
        try:
            log['reply'] = call('key_edit',**request)
        except RuntimeError as e:
            log['reply'] = dict(rejected=str(e))
            dump(folder/'reply.json',log['reply'])
            capture('rejected','base')
            raise
        dump(folder/'reply.json',log['reply'])
        assert log['reply']['keys'] == [KEY]
        capture('edit')
        log['actions'].append(dict(undo=call('history_undo')))
        capture('undo','base')
        log['actions'].append(dict(redo=call('history_redo')))
        capture('redo','edit')
        saved = folder/'saved'/project.name
        saved.parent.mkdir()
        call('script_run',active_comp=COMP,
             source='app.project.save(new File('+json.dumps(saved.as_posix())+'));')
        log['saved'] = sha(saved)
    with launch(saved,'reopen') as call:
        capture('reopen','edit')
    assert sha(saved)==log['saved'] and sha(project)==log['project']
    log['complete'] = True


def run(exe,inputs,expected,out):
    if not __debug__:
        raise RuntimeError('Do not disable assertions')
    assert sha(exe)==BUILD
    verify(inputs,expected)
    out.mkdir(parents=True,exist_ok=False)
    report = dict(build=BUILD,reference=sha(expected),cases={},failures={})
    for name in CASES:
        if name.startswith('auto_') and not report['cases']['enable'].get('complete'):
            continue
        log = report['cases'][name] = {}
        try:
            exercise(exe,inputs,out,name,log)
        except Exception:
            report['failures'][name] = traceback.format_exc()
            print(report['failures'][name],flush=True)
        finally:
            dump(out/'report.json',report)
            verify(inputs,expected)
            assert sha(exe)==BUILD
    assert not report['failures'],report['failures'].keys()


if __name__ == '__main__':
    run(*(Path(p).resolve() for p in sys.argv[1:]))
