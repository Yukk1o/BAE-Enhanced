"""Check installed Particular controls against direct keys, repeat reads and AEP export."""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import subprocess

from PIL import ImageChops

from compare_controls import TICKS, delta
from compare_hosts import Client
from effect_controls import attr, read
from effect_nodes import save

TIMES = [0, 24, 48, 24]
CURVES = {146: (100, 600, 100), 11: (100, 180, 100), 2: (3, 3, 3), 27: (5, 8, 5)}


@contextmanager
def session(exe, env, folder, label, project=None):
    args = [exe, 'mcp', '--no-autosave', '--name', label]
    if project:
        args.append(project)
    with (folder / (label + '.log')).open('wb') as log:
        with subprocess.Popen(args, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              encoding='utf8', stderr=log) as process:
            try:
                yield Client(process).call
            finally:
                process.stdin.close()
                process.wait(timeout=45)
        assert process.returncode == 0, (label, process.returncode)


def build(call, linked):
    comp = call('comp_create', name='Replay', width=640, height=360, fps=24,
                duration=3 * TICKS)['path']
    layer = call('layer_create', comp=comp, name='Particles', kind='solid', size=[640, 360],
                 color=[0, 0, 0, 1])['path']
    fx, = call('effect_apply', layers=[layer], match_name='tc Particular')['effects']
    ports = {p['param']['id']: p for p in call('effect_node_describe', effect=fx)['ports']}
    if linked:
        call('effect_node_inputs', effect=fx, inputs=list(CURVES))
    targets = {}
    for pin, levels in CURVES.items():
        port = ports[pin]
        assert port['param']['match_name'] == f'tc Particular-{pin:04}' and port['connectable']
        if linked:
            ctrl = call('effect_node_connect', effect=fx, input=pin)
            call('node_graph_set_mode', effect=fx, input=pin, mode='direct')
            path, key, kind = ctrl, attr(1), 'float'
        else:
            path, key, kind = fx, attr(pin), 'int' if port['kind']['integer'] else 'float'
        targets[pin] = path
        for frame, value in zip(TIMES[:3], levels, strict=True):
            call('key_set', path=path, attr=key, time=frame*TICKS//24,
                 keyframe=dict(value=dict(type=kind, value=value), interp_out='linear'))
    return comp, fx, targets


def pixels(a, b):
    channels = ImageChops.difference(a, b).split()
    mask = channels[0]
    for channel in channels[1:]:
        mask = ImageChops.lighter(mask, channel)
    return dict(pixels=mask.width*mask.height-mask.histogram()[0], rgba=delta(a, b))


def readback(exe, env, project):
    """Parse BAE's fresh AEP import. Count real effect objects, not match-name tags."""
    out = project.with_suffix('.json')
    subprocess.run([exe, 'export-json', project, '--compact', '-o', out], env=env,
                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=120, check=True)
    pending = json.loads(out.read_text('utf8'))['prims']
    effects, sliders = [], {}
    while pending:
        obj = pending.pop()
        pending.extend(obj.get('children', []))
        attrs = obj.get('attrs', {})
        match = attrs.get('match_name', {}).get('value', {}).get('value')
        if match == 'tc Particular':
            effects.append(attrs)
        if match == 'ADBE Slider Control':
            name = attrs['name']['value']['value']
            assert name not in sliders, name
            keys = attrs[attr(1)]['keyframes']
            assert sorted(map(int, keys)) == [0, TICKS, TICKS * 2]
            sliders[name] = [keys[str(n * TICKS)]['value']['value'] for n in range(3)]
    assert len(effects) == 1 and len(sliders) == 4, (len(effects), len(sliders))
    connections = {}
    for pin, values in CURVES.items():
        expr = effects[0][attr(pin)]['expression']
        assert expr['enabled']
        name, = [k for k in sliders if expr['source'] ==
                 f'effect({json.dumps(k, ensure_ascii=False)})(1).value;']
        assert sliders[name] == list(values), (pin, sliders[name], values)
        connections[pin] = name
    assert len(set(connections.values())) == 4
    return dict(effects=len(effects), sliders=sliders, connections=connections)


def render(call, comp, fx, folder, label, report):
    frames = []
    for i, n in enumerate(TIMES):
        im = call('render_frame', comp=comp, frame=n, scale=1)
        assert im.size == (640, 360)
        im.save(folder / f'{label}-{n}{"-back" if i==3 else ""}.png')
        frames.append(im)
    stats = dict(replay=pixels(frames[1], frames[3]), animated=pixels(frames[0], frames[1]))
    assert stats['animated']['pixels'] > 0, label
    stats['values'] = {}
    for pin, curve in CURVES.items():
        samples = [s['value'] for s in read(call, fx, pin, [0, 12, 24, 36, 48])]
        expected = [curve[0], sum(curve[:2])/2, curve[1], sum(curve[1:])/2, curve[2]]
        assert all(abs(a-b)<1e-5 for a,b in zip(samples,expected,strict=True)), (pin,samples,expected)
        stats['values'][pin] = samples
    report[label] = stats
    print(label, 'back to frame 24', stats['replay'], flush=True)
    return frames


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', required=True, type=Path)
    parser.add_argument('--plugin', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--baseline', action='store_true', help='Record known differences before a fix')
    args = parser.parse_args()
    exe = args.enhanced.resolve(strict=True)
    plugin = args.plugin.resolve(strict=True)
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    env = dict(os.environ, BAE_LANG='en', BAE_HOME=str(folder/'home'), BAE_AEX_ONLY_PLUGIN_PATH='1',
               BAE_AEX_PLUGIN_PATH=str(plugin.parent))
    report = {'frames':TIMES}
    for linked in (False, True):
        name = 'Linked' if linked else 'Direct'
        project = folder / (name + '.bae')
        with session(exe, env, folder, name) as call:
            comp, fx, targets = build(call, linked)
            report[name + '_targets'] = targets
            save(call, comp, project)
            pictures = render(call, comp, fx, folder, name, report)
            save(call, comp, folder / (name+'-session.aep'))
        if not linked:
            ref = pictures
        else:
            report['match_direct'] = [pixels(x,y) for x,y in zip(ref,pictures,strict=True)]
            print('Direct vs linked', report['match_direct'], flush=True)
        with session(exe, env, folder, name+'-reopen', project) as call:
            back = render(call, comp, fx, folder, name+'-reopen', report)
            report[name+'_reopen'] = [pixels(x,y) for x,y in zip(pictures,back,strict=True)]
    out = folder / 'Linked-cli.aep'
    p = subprocess.run([exe, 'export-aep', project, '-o', out], env=env,
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=120, check=True)
    (folder/'export.log').write_bytes(p.stdout)
    counts = {}
    for filename in ['Linked-session.aep', 'Linked-cli.aep']:
        data = (folder/filename).read_bytes()
        # A fast structural check. AE readback is verified separately.
        counts[filename] = {s:data.count(s.encode('ascii'))
                            for s in ['tc Particular', 'ADBE Slider Control']}
    report['effect_names'] = counts
    print('AEP match names', counts, flush=True)
    if not args.baseline:
        report['aep_readback'] = {name: readback(exe, env, folder / name) for name in counts}
        actual, expected = report['aep_readback'].values()
        assert actual == expected
    (folder/'checks.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
    if not args.baseline:
        assert counts['Linked-session.aep'] == counts['Linked-cli.aep']
        assert min(counts['Linked-cli.aep'].values()) > 0
        for label in ['Direct', 'Linked', 'Direct-reopen', 'Linked-reopen']:
            assert not report[label]['replay']['pixels'], label
        for group in ['Direct_reopen', 'Linked_reopen', 'match_direct']:
            assert not any(row['pixels'] for row in report[group]), group


if __name__ == '__main__':
    main()
