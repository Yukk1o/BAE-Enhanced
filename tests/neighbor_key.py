"""Change one neighbor of a Bezier key through the desktop MCP interface."""
import json
import os
from pathlib import Path
import shutil
import sys
import traceback

from PIL import Image
from compare_controls import host
from legacy_tracks import BUILD, RADIUS, ROTATION, TICK, delta, dump, sha
from legacy_tracks_audit import read

COMP = '/comps/FieldShapes'
FX = COMP + '/layers/Prototypes/effects/Image_Graph'
MID = str(36*TICK)
SOURCE = dict(path=FX, attr=ROTATION, time=84*TICK)
FRAMES = [18, 35, 36, 37, 60, 72, 84]
ALL = list(range(97))
MODES = ('auto', 'fixed', 'manual')
OPS = ('time', 'angle')


def validate(root):
    for file, record in read(root/'before.json')['copies'].items():
        assert sha(root/file) == record['sha256'], file


def exercise(exe, src, folder, op, log):
    folder.mkdir()
    (folder/'empty').mkdir()
    project = folder/'FieldShapes.bae'
    shutil.copyfile(src/project.name, project)
    prior = read(src/'reopen.json')
    log.update(project=sha(project), comparisons={}, commands=[])
    states = {}

    def launch(path, stage):
        env = dict(os.environ, BAE_HOME=str(folder/('home-'+stage)), BAE_GPU_BACKEND='dx12',
                   BAE_GPU_ADAPTER='4070', BAE_REQUIRE_GPU='1', BAE_LANG='en',
                   BAE_AEX_ONLY_PLUGIN_PATH='1', BAE_AEX_PLUGIN_PATH=str(folder/'empty'))
        return host(exe, env, path, True, reopen=True)

    def command(name, **params):
        record = dict(name=name, params=params)
        log['commands'].append(record)
        try:
            record['reply'] = call(name, **params)
            return record['reply']
        except RuntimeError as exc:
            record['error'] = str(exc)
            raise
        finally:
            dump(folder/'commands.json', log['commands'])

    def capture(tag, match=None):
        attrs = call('prim_get', path=FX)['attributes']
        samples = {a: call('attribute_evaluate', prim=FX, attr=a, frames=ALL)['values']
                   for a in (ROTATION, RADIUS)}
        snap = states[tag] = dict(attributes=attrs, samples=samples)
        dump(folder/(tag+'.json'), snap)
        assert all([s['frame'] for s in v] == ALL for v in samples.values())
        assert attrs[RADIUS] == prior['attributes'][RADIUS]
        assert samples[RADIUS] == prior['samples'][RADIUS]
        if tag == 'base':
            assert snap == prior
        if match:
            assert snap == states[match]
        for f in FRAMES:
            im = call('render_frame', comp=COMP, frame=f, scale=1)
            assert im.mode == 'RGBA' and im.size == (1280, 672)
            im.save(folder/f'{tag}-{f}.png')
            ref = src/f'reopen-{f}.png' if tag == 'base' else folder/f'{match or "base"}-{f}.png'
            if tag == 'base' and f in (72, 84):
                continue
            with Image.open(ref) as other:
                diff = delta(im, other)
            log['comparisons'][f'{tag}@{f}'] = diff
            if tag != 'edit':
                assert diff['pixels'] == 0, (folder.name, tag, f, diff)
        key = attrs[ROTATION]['keyframes'][MID]
        print(folder.name, tag, key['ease_in'][0]['speed'], key['ease_out'][0]['speed'],
              key.get('flags'), flush=True)

    with launch(project, 'start') as call:
        capture('base')
        patch = dict(time=72*TICK) if op == 'time' else dict(value=dict(type='float', value=20))
        reply = command('key_edit', edits=[dict(key=SOURCE, **patch)])
        assert reply['keys'] == [dict(SOURCE, time=(72 if op == 'time' else 84)*TICK)]
        capture('edit')
        assert command('history_undo')['ok']
        capture('undo', 'base')
        assert command('history_redo')['ok']
        capture('redo', 'edit')
        saved = folder/'saved'/project.name
        saved.parent.mkdir()
        command('script_run', active_comp=COMP,
                source='app.project.save(new File('+json.dumps(saved.as_posix())+'));')
        log['saved'] = sha(saved)
    with launch(saved, 'reopen') as call:
        capture('reopen', 'edit')
    assert sha(project) == sha(src/project.name) == log['project'] and sha(saved) == log['saved']
    log['complete'] = True


def run(exe, root, out):
    if not __debug__:
        raise RuntimeError('Assertions required')
    validate(root)
    assert sha(exe) == BUILD
    out.mkdir(parents=True)
    report = dict(build=BUILD, cases={}, failures={})
    for op in OPS:
        for mode in MODES:
            name = mode+'_'+op
            log = report['cases'][name] = {}
            try:
                exercise(exe, root/'inputs'/mode, out/name, op, log)
            except Exception:
                report['failures'][name] = traceback.format_exc()
                print(report['failures'][name], flush=True)
            finally:
                dump(out/'report.json', report)
                validate(root)
                assert sha(exe) == BUILD
    assert not report['failures'], report['failures'].keys()


if __name__ == '__main__':
    run(*(Path(p).resolve() for p in sys.argv[1:]))
