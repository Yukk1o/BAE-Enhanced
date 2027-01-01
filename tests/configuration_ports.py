"""Verify typed configuration ports with an animated, built-in particle effect."""
import argparse
from copy import deepcopy
import json
import os
from pathlib import Path
import subprocess

from compare_controls import host
from effect_controls import COLOR, EDITED, ORIGINAL, SHAPE, animate, check as check_typed, read
from effect_modules import TIMES, capture, changed_pixels, equal, expect_error, inspect
from effect_nodes import BASE, RATE, SPEED, check, keys, particles, save
from module_sets import WARM, COOL, SPEEDS

COMMAND = 'effect_node_configuration'
EDIT_SOURCE = 'effect_node_configuration_source'
EMITTER = 'bae.builtin:发射参数'
LOOK = 'bae.builtin:外观参数'
FIRST = {1: '发射率', 10: '初速度'}
SECOND = {18: '形状', 25: '初始颜色'}


def group(call, fx, name, fields):
    return call('effect_node_module', effect=fx, name=name, inputs=list(fields), aliases=fields)


def source_fields(call, fx, identifier):
    info = call('effect_node_describe', effect=fx)
    source, = [s for s in info['configurations'] if s['id'] == identifier]
    stack = fx.rsplit('/', 1)[0]
    return {f['input']['id']: stack + '/' + f['control']['sibling'] for f in source['fields']}


def check_look(call, fx, keys, tolerance=1e-6):
    check_typed(call, fx, {i: keys[i] for i in SECOND}, tolerance)
    halfway = [[(x + y) / 2 for x, y in zip(a, b, strict=True)]
               for a, b in zip(keys[COLOR][:-1], keys[COLOR][1:], strict=True)]
    check_typed(call, fx, {SHAPE: keys[SHAPE][:-1], COLOR: halfway}, tolerance, frames=[12, 36])


def exported(exe, env, project, comp, fx, name):
    aep = project.with_suffix('.aep')
    subprocess.run([exe, '--safe-mode', 'export-aep', project, '--out', aep],
                   env=env, check=True, timeout=120)
    with host(exe, env, aep, True, reopen=True) as call:
        samples = dict(rate=check(call, fx, RATE, COOL, tolerance=1e-4),
                       speed=check(call, fx, SPEED, SPEEDS, tolerance=1e-4),
                       shape=[v['value'] for v in read(call, fx, SHAPE)])
        # AE effect color streams may round each component to an 8-bit step.
        check_look(call, fx, EDITED, tolerance=1 / 255 + 1e-5)
        return samples, capture(call, comp, project.parent, name)


def check_published(call, comp, layer, fx, group_id, source_id):
    """Both ends may be published. A folded card cannot invent another type."""
    canvas = call('node_graph_canvas', comp=comp)
    origin, target = f'configuration:{layer}:{source_id}', f'effect:{fx}'
    canvas['groups'] = [
        dict(name='控制', members=[origin], collapsed=True,
             outputs=[dict(node=origin, port='configuration', name='喷射')]),
        dict(name='粒子', members=[target], collapsed=True, outputs=[],
             inputs=[dict(node=target, port=f'configuration:{group_id}', name='喷射配置')]),
    ]
    call('node_graph_canvas', comp=comp, state=canvas)
    assert call('node_graph_canvas', comp=comp)['groups'] == canvas['groups']
    for index, side, fake in ((0, 'outputs', 'image'), (1, 'inputs', 'configuration:99999')):
        invalid = deepcopy(canvas)
        invalid['groups'][index][side][0]['port'] = fake
        expect_error(call, 'node_graph_canvas', comp=comp, state=invalid)
    target = dict(effect=fx, group=group_id)
    call(COMMAND, **target, action='disconnect')
    expect_error(call, COMMAND, **target, action='clear')
    expect_error(call, EDIT_SOURCE, layer=layer, id=source_id, unpack=True)
    call(COMMAND, **target, action='connect', source=dict(layer=layer, id=source_id))
    check(call, fx, RATE, COOL)
    canvas['groups'] = []
    call('node_graph_canvas', comp=comp, state=canvas)


def check_copy(call, layer, fx, group_id, source_id):
    """Relative field identities survive duplication without sharing animation."""
    clone, = call('layer_duplicate', layers=[layer])['paths']
    other = fx.replace(layer, clone, 1)
    fields = source_fields(call, other, source_id)
    assert all(p.startswith(clone + '/effects/') for p in fields.values())
    check(call, other, RATE, COOL)
    keys(call, fields[1], RATE, BASE)
    check(call, other, RATE, BASE)
    check(call, fx, RATE, COOL)
    target = dict(effect=other, group=group_id)
    call(COMMAND, **target, action='disconnect')
    check(call, other, RATE, WARM)
    expect_error(call, COMMAND, **target, action='connect', source=dict(layer=layer, id=source_id))
    call(COMMAND, **target, action='connect', source=dict(layer=clone, id=source_id))
    check(call, other, RATE, BASE)
    check(call, fx, RATE, COOL)


def verify(exe, folder):
    env = dict(os.environ, BAE_HOME=str(folder / 'home'), BAE_AEX_ONLY_PLUGIN_PATH='1')
    start = folder / 'Parameter-Groups.bae'
    finish = folder / 'Configuration-Ports.bae'
    direct = folder / 'Direct-Keys.bae'
    report = dict(frames=TIMES)
    with host(exe, env, start, True) as call:
        comp, layer, fx = particles(call, parameters={5: 8., 6: 3., 19: .27, 20: .03, 23: .81, 28: 2})
        keys(call, fx, RATE, WARM)
        for field in (COLOR, SHAPE):
            animate(call, fx, field, field, ORIGINAL[field])
        first = group(call, fx, '发射器', FIRST)
        second = group(call, fx, '粒子外观', SECOND)
        layout = call('node_graph_canvas', comp=comp)
        layout['positions'] = {
            f'layer:{layer}': [-708, -144], f'effect:{fx}': [-315, -144],
            f'module:{fx}:{first}': [-708, -46], f'module:{fx}:{second}': [-708, 90],
        }
        call('node_graph_canvas', comp=comp, state=layout)
        save(call, comp, start)
        # A second ordinary project with the final values but no expressions.
        # This separates exporter rounding from any change in the port binding.
        keys(call, fx, RATE, COOL)
        keys(call, fx, SPEED, SPEEDS)
        for field in SECOND:
            animate(call, fx, field, field, EDITED[field])
        check_look(call, fx, EDITED)
        reference = capture(call, comp, folder, 'direct')
        save(call, comp, direct)

    emitter = dict(effect=fx, group=first)
    look = dict(effect=fx, group=second)
    with host(exe, env, start, True, reopen=True) as call:
        baseline = capture(call, comp, folder, 'original')
        assert changed_pixels(baseline[0], baseline[1]) > 0
        original = inspect(call, fx)
        expect_error(call, COMMAND, **emitter, action='create', key='MissingNamespace')
        assert inspect(call, fx) == original
        a = call(COMMAND, **emitter, action='create', key=EMITTER)
        inputs = source_fields(call, fx, a)
        assert set(inputs) == set(FIRST)
        check(call, inputs[1], RATE, WARM)
        check(call, inputs[10], RATE, BASE)
        expect_error(call, COMMAND, **look, action='create', key=EMITTER)
        b = call(COMMAND, **look, action='create', key=LOOK)
        assert a != b
        colors = source_fields(call, fx, b)
        assert set(colors) == set(SECOND)
        report['created'] = equal(baseline, capture(call, comp, folder, 'created'))
        check_look(call, fx, ORIGINAL)
        for field in (COLOR, SHAPE):
            assert read(call, fx, field) == read(call, colors[field], 1)
        keys(call, inputs[1], RATE, COOL)
        keys(call, inputs[10], RATE, SPEEDS)
        for field in (COLOR, SHAPE):
            animate(call, colors[field], 1, field, EDITED[field])
        check(call, fx, SPEED, SPEEDS)
        check(call, fx, RATE, COOL)
        check_look(call, fx, EDITED)
        updated = capture(call, comp, folder, 'edited')
        report['direct_vs_connected'] = [changed_pixels(x, y) for x, y in
                                         zip(reference, updated, strict=True)]
        report['changed_pixels'] = changed_pixels(baseline[1], updated[1])
        assert report['changed_pixels'] > 0
        assert changed_pixels(updated[1], updated[3]) == 0
        bound = inspect(call, fx)
        layout = call('node_graph_canvas', comp=comp)
        layout['positions'].update({
            f'configuration:{layer}:{a}': [-708, -46], f'configuration:{layer}:{b}': [-708, 90],
            f'module:{fx}:{first}': [-315, 0], f'module:{fx}:{second}': [-315, 120],
        })
        call('node_graph_canvas', comp=comp, state=layout)
        save(call, comp, finish)

    with host(exe, env, finish, True, reopen=True) as call:
        assert inspect(call, fx) == bound
        assert source_fields(call, fx, a) == inputs and source_fields(call, fx, b) == colors
        report['reopen'] = equal(updated, capture(call, comp, folder, 'reopen'))
        expect_error(call, EDIT_SOURCE, layer=layer, id=a, unpack=True)
        call(EDIT_SOURCE, layer=layer, id=a, name='主喷射')
        assert call('effect_node_describe', effect=fx)['configurations'][0]['name'] == '主喷射'
        assert inspect(call, fx) == bound
        check(call, fx, RATE, COOL)
        call(COMMAND, **emitter, action='disconnect')
        check(call, fx, SPEED, BASE)
        check(call, fx, RATE, WARM)
        check(call, inputs[1], RATE, COOL)
        unplugged = inspect(call, fx)
        expect_error(call, COMMAND, **emitter, action='connect', source=dict(layer=layer, id=b))
        assert inspect(call, fx) == unplugged
        call('history_undo')
        assert inspect(call, fx) == bound
        report['undo'] = equal(updated, capture(call, comp, folder, 'undo'))
        call('history_redo')
        assert inspect(call, fx) == unplugged
        call(EDIT_SOURCE, layer=layer, id=a, unpack=True)
        assert [c['id'] for c in call('effect_node_describe', effect=fx)['configurations']] == [b]
        check(call, inputs[1], RATE, COOL)
        assert f'configuration:{layer}:{a}' not in call('node_graph_canvas', comp=comp)['positions']
        call('history_undo')
        assert source_fields(call, fx, a) == inputs
        assert call('node_graph_canvas', comp=comp)['positions'] == layout['positions']
        report['rename_unpack_undo'] = True
        call(COMMAND, **look, action='disconnect')
        check_look(call, fx, ORIGINAL)
        report['restored'] = equal(baseline, capture(call, comp, folder, 'restored'))
        call(COMMAND, **emitter, action='connect', source=dict(layer=layer, id=a))
        call(COMMAND, **look, action='connect', source=dict(layer=layer, id=b))
        report['reconnected'] = equal(updated, capture(call, comp, folder, 'reconnected'))
        check(call, fx, RATE, COOL)
        check(call, fx, SPEED, SPEEDS)
        check_published(call, comp, layer, fx, first, a)
        report['published'] = True
        check_copy(call, layer, fx, first, a)
        report['independent_layer'] = True

        other, = call('effect_apply', layers=[layer], match_name='CC Particle Systems II')['effects']
        keys(call, other, SPEED, BASE)
        copied = call('effect_node_module', effect=other, source=dict(effect=fx, id=first))
        target = dict(effect=other, group=copied)
        check(call, other, SPEED, BASE)
        call(COMMAND, **target, action='connect', source=dict(layer=layer, id=a))
        check(call, other, SPEED, SPEEDS)
        call(COMMAND, **target, action='disconnect')
        check(call, other, SPEED, BASE)
        check(call, fx, SPEED, SPEEDS)
        report['shared_source'] = True

    # Exercise ordinary AEP in BAE without relying on editor metadata.
    report['aep'], imported = exported(exe, env, finish, comp, fx, 'aep')
    report['direct_aep'], control = exported(exe, env, direct, comp, fx, 'direct-aep')
    report['aep_vs_bae'] = [changed_pixels(x, y) for x, y in zip(updated, imported, strict=True)]
    report['aep_vs_direct'] = [changed_pixels(x, y) for x, y in zip(control, imported, strict=True)]
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    result = verify(args.enhanced.resolve(strict=True), folder)
    text = json.dumps(result, ensure_ascii=False, indent=2)
    (folder / 'checks.json').write_text(text + '\n', encoding='utf8')
    print(text)


if __name__ == '__main__':
    main()
