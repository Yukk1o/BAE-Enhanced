"""Author one effect with independent module cards in a real BAE desktop host."""
import argparse
import json
import os
from pathlib import Path

from PIL import ImageChops

from compare_controls import host
from effect_controls import attr, read
from effect_nodes import RATE, check, keys, save
from node_canvas import STRENGTH
from node_glow import GRAPH, setup

TIMES = [0, 24, 48, 24]


def inspect(call, fx):
    return call('effect_node_describe', effect=fx)['node']


def expect_error(call, command, **values):
    try:
        call(command, **values)
    except RuntimeError as error:
        return str(error)
    raise AssertionError((command, values))


def capture(call, comp, folder, prefix):
    frames = []
    for i, frame in enumerate(TIMES):
        image = call('render_frame', comp=comp, frame=frame, scale=1)
        image.save(folder / f'{prefix}-{i}.png')
        frames.append(image)
    return frames


def changed_pixels(a, b):
    assert a.mode == b.mode == 'RGBA' and a.size == b.size
    red, green, blue, alpha = ImageChops.difference(a, b).split()
    mask = ImageChops.lighter(ImageChops.lighter(red, green), ImageChops.lighter(blue, alpha))
    return mask.width * mask.height - mask.histogram()[0]


def equal(before, after):
    changes = [changed_pixels(a, b) for a, b in zip(before, after, strict=True)]
    assert not any(changes), changes
    return changes


def split(call, comp, fx, modules, layout, report):
    initial = inspect(call, fx)['inputs']
    for expected_id, (name, ports) in enumerate(modules, 1):
        call('effect_node_module', effect=fx, name=name, inputs=ports)
        current = inspect(call, fx)['modules'][-1]
        assert current == dict(name=name, inputs=ports, id=expected_id), current
    state = call('node_graph_canvas', comp=comp)
    state.update(layout)
    call('node_graph_canvas', comp=comp, state=state)
    authored = inspect(call, fx)
    exposed = {p['id']: p for p in authored['inputs']}
    assert len(exposed) == len(authored['inputs'])
    assert all(exposed[p['id']] == p for p in initial)
    assert all(pin in exposed for _, pins in modules for pin in pins)
    assert authored['modules'] == [
        dict(id=i, name=name, inputs=pins) for i, (name, pins) in enumerate(modules, 1)
    ]
    call('effect_node_module', effect=fx, id=1, name='Main')
    assert inspect(call, fx)['modules'][0]['name'] == 'Main'
    call('history_undo')
    assert inspect(call, fx) == authored
    call('effect_node_module', effect=fx, id=1, remove=True)
    assert inspect(call, fx)['inputs'] == authored['inputs']
    assert f'module:{fx}:1' not in call('node_graph_canvas', comp=comp)['positions']
    call('history_undo')
    assert inspect(call, fx) == authored
    assert call('node_graph_canvas', comp=comp) == state
    call('history_redo')
    call('history_undo')
    expect_error(call, 'effect_node_module', effect=fx, name='Conflict', inputs=modules[0][1])
    expect_error(call, 'effect_node_inputs', effect=fx, inputs=modules[0][1])
    assert inspect(call, fx) == authored
    report['modules'] = authored['modules']
    return authored


def reuse(call, comp, fx, report, match):
    layer = call('layer_create', name='Second', comp=comp, kind='solid',
                 color=[0, 0, 0, 1], size=[640, 360])['path']
    other, = call('effect_apply', layers=[layer], match_name=match)['effects']
    source = dict(effect=fx, id=1)
    module = inspect(call, fx)['modules'][0]
    first = module['inputs'][0]
    call('attr_set', path=other, attr=attr(first), value=dict(type='float', value=9.))
    call('effect_node_module', effect=other, source=source)
    target = inspect(call, other)
    assert target['modules'] == [module]
    assert all(not p.get('link') for p in target['inputs'])
    expect_error(call, 'effect_node_module', effect=other, source=source)
    call('history_undo')
    assert inspect(call, other) is None
    call('history_redo')
    call('effect_node_module', effect=other, id=1, name='Second emitter')
    assert inspect(call, fx)['modules'][0] == module
    assert inspect(call, other)['modules'][0]['name'] == 'Second emitter'
    report['independent'] = [p['value'] for p in read(call, other, first)]
    assert report['independent'] == [9.] * 3


def native(exe, folder, env, report):
    project = folder / 'Particle-Modules.bae'
    with host(exe, env, project, True) as call:
        comp, layer, fx, image, gain = setup(call)
        call('effect_node_inputs', effect=fx, inputs=[1, 10, 25])
        ctrl = call('effect_node_connect', effect=fx, input=1)
        keys(call, ctrl, RATE, STRENGTH)
        call('node_graph_set_mode', effect=fx, input=1, mode='direct')
        call('node_graph_bind', effect=image, input=gain, source=dict(type='controller', effect=ctrl))
        check(call, fx, RATE, STRENGTH)
        reference = capture(call, comp, folder, 'plain')
        modules = [('发射器', [1, 10, 2]), ('动力', [9, 11, 12]), ('粒子外观', [18, 19, 20, 25, 26])]
        positions = {f'layer:{layer}': [-620, -90], f'effect:{ctrl}': [-886, 0],
                     f'effect:{fx}': [-314, -28], f'module:{fx}:1': [-620, 0],
                     f'module:{fx}:2': [-620, 128], f'module:{fx}:3': [-620, 256]}
        prefix = f'image:{image}:'
        graph = json.loads(GRAPH.read_text('utf8'))
        glow = dict(name='辉光', collapsed=True, members=[prefix+n['id'] for n in graph['nodes']],
                    inputs=[dict(node=prefix+'image', port='image', name='源图像'),
                            dict(node=prefix+'glow', port='gain', name='强度')],
                    outputs=[dict(node=prefix+'output', port='image', name='图像')])
        authored = split(call, comp, fx, modules, dict(positions=positions, groups=[glow]), report)
        report['split'] = equal(reference, capture(call, comp, folder, 'cards'))
        save(call, comp, project)
        reuse(call, comp, fx, report, 'CC Particle Systems II')
        save(call, comp, folder / 'Particle-Modules-Copy.bae')
    with host(exe, env, project, True, reopen=True) as call:
        assert inspect(call, fx) == authored
        state = call('node_graph_canvas', comp=comp)
        assert state['groups'] == [glow]
        report['reopen'] = equal(reference, capture(call, comp, folder, 'reopen'))
        state['groups'][0]['collapsed'] = False
        call('node_graph_canvas', comp=comp, state=state)
        report['expanded'] = equal(reference, capture(call, comp, folder, 'expanded'))
        check(call, fx, RATE, STRENGTH)
        check(call, image, attr(gain), STRENGTH)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    exe = args.enhanced.resolve(strict=True)
    env = dict(os.environ, BAE_LANG='en', BAE_HOME=str(folder / 'home'), BAE_AEX_ONLY_PLUGIN_PATH='1')
    report = dict(frames=TIMES)
    try:
        native(exe, folder, env, report)
    finally:
        result = json.dumps(report, ensure_ascii=False, indent=2)
        (folder / 'checks.json').write_text(result + '\n', encoding='utf8')
        print(result)


if __name__ == '__main__':
    main()
