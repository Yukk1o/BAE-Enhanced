"""Build the Stardust group in desktop BAE and check the underlying animated inputs."""
import argparse
from copy import deepcopy
import json
import os
from pathlib import Path
import tempfile

from compare_controls import delta, host
from effect_controls import COLOR, EDITED, SHAPE, animate, attr, read
from effect_nodes import RATE, SPEED, check, keys, save
from node_canvas import STRENGTH, build, sample, values

TIMES = [0, 24, 48, 24]
VELOCITY = [.48, .73, .47]


def interface(layer, fx, image, source, color):
    particle = f'effect:{fx}'
    graph = f'image:{image}:'
    ports = [('image', '源图像'), (RATE, '发射量'), (SPEED, '初速度'),
             (attr(COLOR), '星光色'), (attr(SHAPE), '粒子类型')]
    inputs = [dict(node=particle, port=key, name=name) for key, name in ports]
    inputs += [dict(node=graph + 'filter', port=key, name=name)
               for key, name in [('gain', '亮度'), ('tint', '着色')]]
    positions = {f'layer:{layer}': [-560, 0], particle: [-202, 0],
                 f'effect:{source}': [-560, 104], f'effect:{color}': [-560, 208]}
    group = dict(name='星尘', members=[particle] + [graph + key for key in
                 ('image', 'uv', 'sample', 'filter', 'output')], collapsed=True, inputs=inputs,
                 outputs=[dict(node=graph + 'output', port='image', name='粒子画面')])
    return dict(groups=[group], positions=positions, compact=[particle])


def compare_frames(call, comp, reference):
    changes = [delta(reference[n], sample(call, comp, n)) for n in TIMES]
    assert all(not any(d) for d in changes), changes
    return changes


def edit_interface(call, comp, state):
    def expect(old):
        assert call('node_graph_canvas', comp=comp) == old

    def write(new):
        call('node_graph_canvas', comp=comp, state=new)
        expect(new)

    renamed = deepcopy(state)
    renamed['groups'][0]['inputs'][2]['name'] = '喷射速度'
    write(renamed)
    call('history_undo')
    expect(state)
    call('history_redo')
    expect(renamed)
    call('history_undo')
    for expanded in (True, False):
        changed = deepcopy(state)
        if expanded:
            changed['groups'][0]['collapsed'] = False
        else:
            changed['groups'] = []
        write(changed)
        call('history_undo')
        expect(state)

    for key in ('param:9999', RATE):
        invalid = deepcopy(state)
        invalid['groups'][0]['inputs'][2]['port'] = key
        try:
            call('node_graph_canvas', comp=comp, state=invalid)
        except RuntimeError:
            expect(state)
        else:
            raise AssertionError(f'Accepted invalid input {key}')


def author(call, project, linked, report):
    comp, layer, fx, image, fields = build(call)
    gain, tint = fields['gain'], fields['tint']
    call('effect_node_inputs', effect=fx, inputs=[1, 10, COLOR, SHAPE])
    animate(call, fx, SHAPE, SHAPE, EDITED[SHAPE])
    driver = call('effect_node_connect', effect=fx, input=1)
    call('effect_node_disconnect', effect=fx, input=1)
    call('attr_set', path=driver, attr='name', value=dict(type='string', value='Strength'))
    call('effect_node_connect', effect=fx, input=1, source=driver)
    keys(call, driver, RATE, STRENGTH)
    call('node_graph_set_mode', effect=fx, input=1, mode='direct')
    call('node_graph_bind', effect=image, input=gain, source=dict(type='controller', effect=driver))
    color = call('effect_node_connect', effect=fx, input=COLOR)
    animate(call, color, 1, COLOR, EDITED[COLOR])
    colors = read(call, color, 1, TIMES)
    before = {n: sample(call, comp, n) for n in sorted(set(TIMES))}
    state = call('node_graph_canvas', comp=comp)
    state.update(interface(layer, fx, image, driver, color))
    call('node_graph_canvas', comp=comp, state=state)
    report['fold'] = compare_frames(call, comp, before)
    edit_interface(call, comp, state)
    report['edit_undo'] = compare_frames(call, comp, before)
    call('node_graph_unbind', effect=image, input=gain)
    check(call, fx, RATE, STRENGTH)
    check(call, image, attr(gain), [1.] * 3)
    call('history_undo')
    report['values'] = values(call, fx, image, gain, STRENGTH)
    try:
        call('node_graph_bind', effect=fx, input=10, source=dict(type='controller', effect=color))
    except RuntimeError:
        check(call, fx, SPEED, VELOCITY)
    else:
        raise AssertionError('Connected a color to speed')
    assert call('node_graph_canvas', comp=comp) == state
    assert read(call, fx, COLOR, TIMES) == colors != read(call, image, tint, TIMES)
    save(call, comp, project)
    call('node_graph_bind', effect=image, input=tint, source=dict(type='controller', effect=color))
    assert read(call, image, tint, TIMES) == read(call, fx, COLOR, TIMES) == colors
    after = {n: sample(call, comp, n) for n in sorted(set(TIMES))}
    report['tint_change'] = [delta(before[n], after[n]) for n in sorted(before)]
    assert all(max(d[:3]) > 1 for d in report['tint_change'])
    call('history_undo')
    report['disconnect'] = compare_frames(call, comp, before)
    call('history_redo')
    save(call, comp, linked)
    for prefix, series in [('stardust', before), ('tinted', after)]:
        for n, pic in series.items():
            pic.save(project.parent / f'{prefix}-{n}.png')
    report.update(interface=state['groups'][0], colors=colors, fields=fields)
    return comp, fx, image, state, before, after


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True, help='A new folder for reports and examples')
    args = parser.parse_args()
    exe = args.enhanced.resolve(strict=True)
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    project, linked = folder / 'Grouped-Inputs.bae', folder / 'Grouped-Linked.bae'
    report = dict(frames=TIMES)
    with tempfile.TemporaryDirectory() as home:
        env = dict(os.environ, BAE_HOME=home, BAE_AEX_ONLY_PLUGIN_PATH='1')
        with host(exe, env, project, True) as call:
            comp, fx, image, state, before, after = author(call, project, linked, report)
        for path, pictures in [(project, before), (linked, after)]:
            with host(exe, env, path, True, reopen=True) as call:
                assert call('node_graph_canvas', comp=comp) == state
                assert read(call, fx, COLOR, TIMES) == report['colors']
                tint = read(call, image, report['fields']['tint'], TIMES)
                assert (tint == report['colors']) == (path == linked)
                assert [v['value'] for v in read(call, fx, SHAPE)] == EDITED[SHAPE]
                check(call, fx, SPEED, VELOCITY)
                values(call, fx, image, report['fields']['gain'], STRENGTH)
                report[path.stem] = compare_frames(call, comp, pictures)
    (folder / 'checks.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n',
                                        encoding='utf8')
    print('Stardust inputs, aliases, animation, undo, redo and reopen passed.')


if __name__ == '__main__':
    main()
