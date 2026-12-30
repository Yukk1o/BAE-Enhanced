"""Exercise desktop effect nodes, native controls and their AEP export (Pillow)."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

from PIL import Image, ImageChops

from compare_controls import SIZE, TICKS, delta, host

COMP = 'Vortex'
RATE = 'param:0001'
SPEED = 'param:0010'
FRAMES = [0, 24, 48]
BASE = [.19, .29, .18]
OFFSET = [.01, .20, .12]
SUM = [x + y for x, y in zip(BASE, OFFSET)]


def keys(call, path, attr, levels):
    # Key times are layer-relative. The layer starts 36 frames before the comp.
    for frame, value in zip(FRAMES, levels, strict=True):
        call('key_set', path=path, attr=attr, time=(frame + 36) * TICKS // 24,
             keyframe=dict(value=dict(type='float', value=value), interp_out='linear'))


def check(call, path, attr, expected, tolerance=1e-6):
    result = call('attribute_evaluate', prim=path, attr=attr, frames=FRAMES)
    values = [v['value']['value'] for v in result['values']]
    assert all(abs(a - b) <= tolerance for a, b in zip(values, expected, strict=True)), (
        path, attr, values, expected)
    return values


def save(call, comp, project):
    path = json.dumps(project.as_posix())
    call('script_run', active_comp=comp, source=f'app.project.save(new File({path}));')
    assert project.is_file()


def frame(call, comp, path):
    image = call('render_frame', comp=comp, frame=36, scale=1)
    assert image.size == SIZE
    image.save(path)
    return image


def particles(call, *, parameters=None, speed=BASE):
    comp = call('comp_create', name=COMP, width=SIZE[0], height=SIZE[1],
                fps=24, duration=4 * TICKS)['path']
    call('layer_create', comp=comp, name='Background', kind='solid', size=list(SIZE),
         color=[.012, .022, .043, 1])
    layer = call('layer_create', comp=comp, name='Sparks', kind='solid', size=list(SIZE),
                 color=[0, 0, 0, 1], start=-3 * TICKS // 2, duration=11 * TICKS // 2)['path']
    fx = call('effect_apply', layers=[layer], match_name='CC Particle Systems II')['effects'][0]
    ports = call('effect_node_describe', effect=fx)['ports']
    by_id = {row['param']['id']: row for row in ports}
    assert by_id[1]['offset'] and by_id[10]['offset']
    assert not by_id[2]['offset'] and by_id[25]['kind']['type'] == 'color'
    values = {
        1: .6, 2: 1.45, 5: 1., 6: 1., 9: 3, 11: 0., 12: .02, 15: 1.,
        18: 1, 19: .038, 20: .012, 21: .6, 23: .95,
        25: [1., .94, .61, 1.], 26: [1., .18, .06, 1.],
    }
    for number, value in (values | (parameters or {})).items():
        kind = {int: 'int', float: 'float', list: 'color'}[type(value)]
        call('attr_set', path=fx, attr=f'param:{number:04}', value=dict(type=kind, value=value))
    keys(call, fx, SPEED, speed)
    check(call, fx, SPEED, speed)
    return comp, layer, fx


def author(call, project):
    comp, _, fx = particles(call)
    before = frame(call, comp, project.with_name('original.png'))
    call('effect_node_inputs', effect=fx, inputs=[1, 10, 2, 25])
    assert not any(delta(before, frame(call, comp, project.with_name('exposed.png'))))
    rate, speed = [call('effect_node_connect', effect=fx, input=i) for i in (1, 10)]
    check(call, fx, SPEED, BASE)
    # A birth-rate expression can trigger the host's integrated sampling path.
    neutral = frame(call, comp, project.with_name('neutral.png'))
    assert max(delta(before, neutral)) <= 1
    call('attr_set', path=rate, attr=RATE, value=dict(type='float', value=1.4))
    keys(call, speed, RATE, OFFSET)
    check(call, fx, RATE, [2.] * 3)
    check(call, speed, RATE, OFFSET)
    check(call, fx, SPEED, SUM)
    linked = frame(call, comp, project.with_name('linked.png'))
    assert max(delta(before, linked)) > 10
    save(call, comp, project)
    return comp, fx, rate, speed, before, linked


def reopen(call, sample, direct):
    comp, fx, rate, speed, before, linked = sample
    node = call('effect_node_describe', effect=fx)['node']
    assert [i['id'] for i in node['inputs']] == [1, 10, 2, 25]
    assert [bool(i['link']) for i in node['inputs']] == [True, True, False, False]
    check(call, fx, SPEED, SUM)
    assert not any(delta(linked, frame(call, comp, direct.with_name('reopened.png'))))
    call('effect_node_disconnect', effect=fx, input=10)
    check(call, fx, SPEED, BASE)
    check(call, speed, RATE, OFFSET)
    call('history_undo')
    check(call, fx, SPEED, SUM)
    call('history_redo')
    check(call, fx, SPEED, BASE)
    call('effect_node_disconnect', effect=fx, input=1)
    assert not any(delta(before, frame(call, comp, direct.with_name('restored.png'))))
    # An independent project with the resulting keys and no node metadata.
    call('effect_node_inputs', effect=fx, inputs=[])
    call('effect_remove', effects=[rate, speed])
    call('attr_set', path=fx, attr=RATE, value=dict(type='float', value=2.))
    keys(call, fx, SPEED, SUM)
    check(call, fx, SPEED, SUM)
    save(call, comp, direct)


def after_effects(exe, project, template):
    stem = project.stem
    pattern = project.with_name(stem + '-[#####].psd')
    with project.with_suffix('.log').open('wb') as log:
        subprocess.run([exe, '-project', project, '-comp', COMP, '-s', '36', '-e', '36',
                        '-close', 'DO_NOT_SAVE_CHANGES', '-mfr', 'OFF', '25', '-sound', 'OFF',
                        '-OMtemplate', template, '-output', pattern], check=True, timeout=300,
                       stdout=log, stderr=subprocess.STDOUT)
    with Image.open(project.with_name(stem + '-00036.psd')) as image:
        assert image.size == SIZE
        return image.convert('RGB')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path, help='New directory for projects and frames')
    parser.add_argument('--aerender', type=Path, help='Optional AE executable for the two AEPs')
    parser.add_argument('--template', default='Photoshop', help='PSD sequence output module')
    args = parser.parse_args()
    exe = args.enhanced.resolve(strict=True)
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    project = folder / 'EffectNodes.bae'
    direct = folder / 'Direct.bae'
    with tempfile.TemporaryDirectory() as home:
        env = dict(os.environ, BAE_HOME=home, BAE_AEX_ONLY_PLUGIN_PATH='1')
        with host(exe, env, project, True) as call:
            sample = author(call, project)
        with host(exe, env, project, True, reopen=True) as call:
            reopen(call, sample, direct)
        print('BAE: exposed inputs, offsets, original keys, undo, redo and reopening passed')
        for source in (project, direct):
            aep = source.with_suffix('.aep')
            subprocess.run([exe, '--safe-mode', 'export-aep', source, '--out', aep],
                           env=env, check=True, timeout=120)
            with host(exe, env, aep, True, reopen=True) as call:
                check(call, sample[1], RATE, [2.] * 3, tolerance=1e-4)
                check(call, sample[1], SPEED, SUM, tolerance=1e-4)
            print(aep.name, 'BAE readback passed')
    if args.aerender:
        ae = args.aerender.resolve(strict=True)
        a, b = [after_effects(ae, f.with_suffix('.aep'), args.template) for f in (project, direct)]
        assert a.getextrema() != [(0, 0)] * 3 and ImageChops.difference(a, b).getbbox() is None
        print('AE: exported controls and direct keys give the same frame')
    else:
        print('AE not checked. AEP readback in BAE does not verify the .aex editor.')


if __name__ == '__main__':
    main()
