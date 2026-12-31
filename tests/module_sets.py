"""Apply a user's complete module interface to another animated built-in effect."""
import argparse
import json
import os
from pathlib import Path
import subprocess

from compare_controls import SIZE, TICKS, host
from effect_controls import COLOR, EDITED, ORIGINAL, animate, attr, read
from effect_modules import TIMES, capture, changed_pixels, equal, expect_error, inspect
from effect_nodes import BASE, RATE, SPEED, check, keys, particles, save


CARDS = [
    ('发射器', {1: '发射率', 10: '初速度', 2: '寿命'}),
    ('动力', {9: '运动方式', 12: '重力', 13: '阻力'}),
    ('粒子外观', {18: '形状', 19: '初始大小', 20: '结束大小', 25: '初始颜色', 26: '结束颜色'}),
]
WARM = [.34, 1.05, .55]
COOL = [.42, .81, .37]
SPEEDS = [.29, .38, .27]


def connect(call, fx, ports, curve):
    params = call('effect_node_describe', effect=fx)['ports']
    names = {p['param']['id']: p['param']['name'] for p in params}
    assert [names[i] for i in CARDS[1][1]] == ['Animation', 'Gravity', 'Resistance']
    call('effect_node_inputs', effect=fx, inputs=ports)
    driver = call('effect_node_connect', effect=fx, input=1)
    keys(call, driver, RATE, curve)
    call('node_graph_set_mode', effect=fx, input=1, mode='direct')
    check(call, fx, RATE, curve)
    return driver


def build(call):
    comp, layer, source = particles(call)
    animate(call, source, COLOR, COLOR, ORIGINAL[COLOR])
    first = connect(call, source, [pin for _, ports in CARDS for pin in ports], WARM)
    for name, ports in CARDS:
        call('effect_node_module', effect=source, name=name, inputs=list(ports), aliases=ports)

    other = call('layer_create', comp=comp, name='Second', kind='solid', size=list(SIZE),
                 color=[0, 0, 0, 1], start=-3*TICKS//2, duration=11*TICKS//2)['path']
    for path, x in ((layer, 350), (other, 610)):
        call('attr_set', path=path, attr='transform:position', value=dict(type='vec3', value=[x, 270, 0]))
    target, = call('effect_apply', layers=[other], match_name='CC Particle Systems II')['effects']
    for number, value in {
        1: .16, 2: 1.62, 5: 1., 6: 1., 9: 3, 11: 0., 12: .04, 15: 1., 18: 1,
        19: .049, 20: .012, 21: .55, 23: .91, 26: [.21, .16, .93, 1.],
    }.items():
        kind = {int: 'int', float: 'float', list: 'color'}[type(value)]
        call('attr_set', path=target, attr=attr(number), value=dict(type=kind, value=value))
    animate(call, target, COLOR, COLOR, EDITED[COLOR])
    keys(call, target, SPEED, SPEEDS)
    second = connect(call, target, [1, COLOR], COOL)
    layout = call('node_graph_canvas', comp=comp)
    layout['positions'] = {
        f'layer:{layer}': [-1500, -88], f'effect:{first}': [-1752, 0],
        f'effect:{source}': [-1190, -88], f'module:{source}:1': [-1500, 0],
        f'module:{source}:2': [-1500, 130], f'module:{source}:3': [-1500, 260],
        f'layer:{other}': [-637, -88], f'effect:{second}': [-893, 0],
        f'effect:{target}': [-327, -88],
    }
    call('node_graph_canvas', comp=comp, state=layout)
    return comp, source, target


def exported(exe, env, project, comp, source, target):
    """Read native effects and curves through BAE's importer, without using node metadata."""
    aep = project.with_suffix('.aep')
    subprocess.run([exe, '--safe-mode', 'export-aep', project, '--out', aep],
                   env=env, check=True, timeout=120)
    with host(exe, env, aep, True, reopen=True) as call:
        for fx, rate, speed in ((source, WARM, BASE), (target, COOL, SPEEDS)):
            stack = fx.rsplit('/', 1)[0]
            children = call('prim_get', path=stack)['children']
            assert len(children) == 2
            slider = stack + '/' + children[1]
            attrs = call('prim_get', path=slider)['attributes']
            assert attrs['match_name']['value']['value'] == 'ADBE Slider Control'
            check(call, slider, RATE, rate, tolerance=1e-4)
            check(call, fx, RATE, rate, tolerance=1e-4)
            check(call, fx, SPEED, speed, tolerance=1e-4)
        return capture(call, comp, project.parent, project.stem + '-aep')


def verify(exe, folder):
    env = dict(os.environ, BAE_HOME=str(folder / 'home'), BAE_AEX_ONLY_PLUGIN_PATH='1')
    start, finish = (folder / name for name in ('Apply-Modules.bae', 'Module-Set.bae'))
    report = dict(frames=TIMES)
    with host(exe, env, start, True) as call:
        comp, source, target = build(call)
        save(call, comp, start)

    with host(exe, env, start, True, reopen=True) as call:
        original, before = inspect(call, source), inspect(call, target)
        assert len(original['modules']) == len(CARDS)
        for m, (name, ports) in zip(original['modules'], CARDS, strict=True):
            assert m['name'] == name and m['inputs'] == list(ports)
            assert m['aliases'] == {str(i): label for i, label in ports.items()}
        assert not before.get('modules')
        drivers = [call('effect_node_describe', effect=fx)['sources'] for fx in (source, target)]
        assert drivers[0][0]['path'] != drivers[1][0]['path']
        canvas = call('node_graph_canvas', comp=comp)
        colors = [read(call, fx, COLOR, TIMES) for fx in (source, target)]
        assert colors[0] != colors[1]
        reference = capture(call, comp, folder, 'before')
        assert changed_pixels(reference[0], reference[1]) > 0
        assert changed_pixels(reference[1], reference[3]) == 0
        # Prove the target actually contributes pixels to the reference.
        call('attr_set', path=target.split('/effects/')[0], attr='enabled',
             value=dict(type='bool', value=False))
        muted = call('render_frame', comp=comp, frame=24, scale=1)
        report['target_pixels'] = changed_pixels(reference[1], muted)
        assert report['target_pixels'] > 0
        call('history_undo')

        args = dict(effect=target, source=source)
        call('effect_node_module', effect=target, name='已占用', inputs=[COLOR])
        occupied = inspect(call, target)
        error = expect_error(call, 'effect_node_apply_modules', **args)
        assert '粒子外观' in error, error
        assert inspect(call, target) == occupied
        report['conflict'] = '粒子外观'
        call('history_undo')
        assert inspect(call, target) == before

        ids = call('effect_node_apply_modules', **args)
        assert ids == [1, 2, 3], ids
        after = inspect(call, target)
        assert after['modules'] == original['modules']
        inputs = {p['id']: p for p in after['inputs']}
        assert all(inputs[p['id']] == p for p in before['inputs'])
        assert {pin for _, ports in CARDS for pin in ports} == set(inputs)
        report['modules'] = after['modules']

        def confirm(client, name, node):
            assert inspect(client, source) == original and inspect(client, target) == node
            assert client('node_graph_canvas', comp=comp) == canvas
            for i, (fx, rate, speed) in enumerate(((source, WARM, BASE), (target, COOL, SPEEDS))):
                check(client, fx, RATE, rate)
                check(client, fx, SPEED, speed)
                assert read(client, fx, COLOR, TIMES) == colors[i]
                assert client('effect_node_describe', effect=fx)['sources'] == drivers[i]
            report[name] = equal(reference, capture(client, comp, folder, name))

        confirm(call, 'apply', after)
        expect_error(call, 'effect_node_apply_modules', **args)
        call('history_undo')
        confirm(call, 'undo', before)
        call('history_redo')
        confirm(call, 'redo', after)
        save(call, comp, finish)

    with host(exe, env, finish, True, reopen=True) as call:
        confirm(call, 'reopen', after)
        # Direct wires are stored separately from additive input links.
        call('node_graph_unbind', effect=target, input=1)
        check(call, target, RATE, [.16] * 3)
        check(call, source, RATE, WARM)
        call('history_undo')
        check(call, target, RATE, COOL)
        call('effect_node_module', effect=target, id=1, name='第二发射器', aliases={1: '数量'})
        assert inspect(call, target)['modules'][0]['name'] == '第二发射器'
        assert inspect(call, source) == original
        call('history_undo')
        assert inspect(call, target) == after
        report['independent'] = True
    report['aep_before_after'] = equal(
        exported(exe, env, start, comp, source, target),
        exported(exe, env, finish, comp, source, target),
    )
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True, help='New folder for projects and frames')
    args = parser.parse_args()
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    report = verify(args.enhanced.resolve(strict=True), folder)
    text = json.dumps(report, ensure_ascii=False, indent=2)
    (folder / 'checks.json').write_text(text + '\n', encoding='utf8')
    print(text)


if __name__ == '__main__':
    main()
