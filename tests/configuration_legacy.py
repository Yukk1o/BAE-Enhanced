"""Exercise the previous desktop's actual Vortex project without editing it."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess

from PIL import Image
from compare_controls import delta, host
from configuration_ports import (COMMAND, EDIT_SOURCE, LOOK, check_look,
                                 source_fields, EDITED, COOL, SPEEDS, BASE)
from effect_modules import TIMES, capture, changed_pixels, expect_error, inspect
from effect_nodes import RATE, SPEED, check, keys, save

COMP = '/comps/Vortex'
LAYER = COMP + '/layers/Sparks'
FX = LAYER + '/effects/CC_Particle_Systems_II'
ATTRS = [RATE, SPEED, 'param:0018', 'param:0025']


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def compare(left, right):
    pairs = list(zip(left, right, strict=True))
    return dict(changed=[changed_pixels(a, b) for a, b in pairs],
                max_rgba=[delta(a, b) for a, b in pairs])


def check_reference(call, fx=FX, aep=False):
    tol = 1e-4 if aep else 1e-6
    check_look(call, fx, EDITED, 1 / 255 + 1e-5 if aep else tol)
    return dict(rate=check(call, fx, RATE, COOL, tol), speed=check(call, fx, SPEED, SPEEDS, tol))


def attributes(call, path):
    return call('prim_get', path=path)['attributes']


def snapshot(call):
    stack = LAYER + '/effects'
    paths = [LAYER, stack] + [stack + '/' + n for n in call('prim_get', path=stack)['children']]
    return dict(prims={p: call('prim_get', path=p) for p in paths},
                canvas=call('node_graph_canvas', comp=COMP), catalog=call('effect_node_describe', effect=FX))


def reject(call, report, label, **args):
    before = snapshot(call)
    report['rejected'][label] = expect_error(call, COMMAND, effect=FX, **args)
    assert snapshot(call) == before, label


def run(exe, reference, out):
    out.mkdir(parents=True)
    env = dict(os.environ, BAE_HOME=str(out / 'home'), BAE_AEX_ONLY_PLUGIN_PATH='1')
    report = dict(host='BAE desktop MCP', exe=str(exe), sha256=digest(exe), frames=TIMES,
                  reference=str(reference), inputs={}, rejected={}, comparisons={})
    for suffix in ['bae', 'aep']:
        src = reference / ('Direct-Reference.' + suffix)
        copy = out / src.name
        shutil.copyfile(src, copy)
        assert digest(src) == digest(copy)
        report['inputs'][str(copy)] = digest(src)
    linked = out / 'Reference-Connected.bae'
    independent = out / 'Independent.bae'
    manual = out / 'Manual-Expression.bae'
    decl = out / 'Input-Only.bae'
    cmp = report['comparisons']
    with host(exe, env, out / 'Direct-Reference.bae', True, reopen=True) as call:
        report['old_project'] = check_reference(call)
        original = attributes(call, FX)
        curves = {p: original[p]['keyframes'] for p in ATTRS}
        assert all('expression' not in original[p] for p in ATTRS)
        assert [m['inputs'] for m in inspect(call, FX)['modules']] == [[1, 10], [18, 25]]
        direct = capture(call, COMP, out, 'reopened-direct')
        cmp['vs_previous_desktop'] = compare([Image.open(reference / f'control-{i}.png') for i in range(4)], direct)
        reject(call, report, 'namespace', group=1, action='create', key='NotNamespaced')
        call(COMMAND, effect=FX, group=1, action='declare', key='bae.builtin:Cafe\u0301')
        save(call, COMP, decl)
    with host(exe, env, decl, True, reopen=True) as call:
        assert inspect(call, FX)['modules'][0]['configuration'] == {'key': 'bae.builtin:Café'}
        check_reference(call)
        reject(call, report, 'same_key_other_fields', group=2, action='create', key='bae.builtin:Café')
        a = call(COMMAND, effect=FX, group=1, action='create')
        b = call(COMMAND, effect=FX, group=2, action='create', key=LOOK)
        report['sources'] = [a, b]
        check_reference(call)
        initial = capture(call, COMP, out, 'connected')
        cmp['direct_vs_connected'] = compare(direct, initial)
        assert all(attributes(call, FX)[p]['keyframes'] == curves[p] for p in ATTRS)
        call(EDIT_SOURCE, layer=LAYER, id=a, name='Custom emitter')
        call('effect_node_module', effect=FX, id=1, name='Renamed group', inputs=[10, 1],
             aliases={'10': 'Initial speed', '1': 'Rate'})
        check_reference(call)
        assert inspect(call, FX)['modules'][0]['configuration']['source'] == a
        fields = {**source_fields(call, FX, a), **source_fields(call, FX, b)}
        report['controls'] = fields
        report['bindings'] = {p: attributes(call, FX)[p]['expression'] for p in ATTRS}
        save(call, COMP, linked)
    with host(exe, env, linked, True, reopen=True) as call:
        assert call('effect_node_describe', effect=FX)['configurations'][0]['name'] == 'Custom emitter'
        assert inspect(call, FX)['modules'][0]['inputs'] == [10, 1]
        check_reference(call)
        cmp['rename_reorder_reopen'] = compare(direct, capture(call, COMP, out, 'renamed'))
        clone, = call('layer_duplicate', layers=[LAYER])['paths']
        other = FX.replace(LAYER, clone, 1)
        copy_fields = source_fields(call, other, a)
        assert all(path.startswith(clone + '/effects/') for path in copy_fields.values())
        keys(call, copy_fields[1], RATE, BASE)
        keys(call, fields[10], RATE, COOL)
        report['copy'] = dict(layer=clone, fx=other, fields=copy_fields)
        save(call, COMP, independent)
    with host(exe, env, independent, True, reopen=True) as call:
        for path, rate, speed in ((FX, COOL, COOL), (other, BASE, SPEEDS)):
            report['copy'][path] = dict(rate=check(call, path, RATE, rate), speed=check(call, path, SPEED, speed))
        call(COMMAND, effect=FX, group=1, action='disconnect')
        reject(call, report, 'wrong_type', group=1, action='connect', source=dict(layer=LAYER, id=b))
        reject(call, report, 'cross_layer', group=1, action='connect', source=dict(layer=clone, id=a))
        check(call, FX, SPEED, SPEEDS)
        call('history_undo')
        check(call, FX, SPEED, COOL)
        call('history_redo')
        check(call, FX, SPEED, SPEEDS)
        call(COMMAND, effect=FX, group=1, action='connect', source=dict(layer=LAYER, id=a))
        call('attr_set_expression', path=FX, attr=RATE, source='value + 0.123;', enabled=True)
        reject(call, report, 'manual_edit', group=1, action='disconnect')
        call(COMMAND, effect=FX, group=1, action='recover')
        reject(call, report, 'occupied', group=1, action='connect', source=dict(layer=LAYER, id=a))
        save(call, COMP, manual)
    with host(exe, env, manual, True, reopen=True) as call:
        attrs = attributes(call, FX)
        assert attrs[RATE]['expression'] == {'source': 'value + 0.123;', 'enabled': True}
        assert all(attrs[p]['keyframes'] == curves[p] for p in ATTRS)
        report['manual'] = check(call, FX, RATE, [x + .123 for x in COOL])
        check(call, FX, SPEED, SPEEDS)
        check(call, other, RATE, BASE)
    aep = linked.with_suffix('.aep')
    result = subprocess.run([exe, '--safe-mode', 'export-aep', linked, '--out', aep],
                            capture_output=True, check=True, timeout=120, env=env)
    report['warning'] = result.stderr.decode('utf8', 'replace')
    for path, name in [(out / 'Direct-Reference.aep', 'old-aep'), (aep, 'connected-aep')]:
        with host(exe, env, path, True, reopen=True) as call:
            report[name] = check_reference(call, aep=True)
            samples = capture(call, COMP, out, name)
            cmp[name + '_vs_direct'] = compare(direct, samples)
            if name == 'old-aep':
                control = samples
            else:
                cmp['old_aep_vs_connected_aep'] = compare(control, samples)
    for path, expected in report['inputs'].items():
        assert digest(Path(path)) == expected == digest(reference / Path(path).name)
    (out / 'checks.json').write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding='utf8')
    print(json.dumps(cmp))
    assert 'Configuration types' in report['warning'] or '配置类型' in report['warning']
    for label in ['direct_vs_connected', 'rename_reorder_reopen', 'old_aep_vs_connected_aep']:
        assert not any(cmp[label]['changed']), label


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('enhanced', 'reference', 'out'):
        parser.add_argument('--' + name, type=Path, required=True)
    args = parser.parse_args()
    run(args.enhanced.resolve(strict=True), args.reference.resolve(strict=True), args.out.resolve())
