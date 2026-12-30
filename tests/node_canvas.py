"""Build the shared Vortex fixture with a real desktop MCP host and compare frames."""
import argparse
import json
import os
from pathlib import Path
import tempfile

from PIL import ImageChops

from compare_controls import ROOT, SIZE, TICKS, delta, host
from effect_controls import COLOR, EDITED, animate, attr, read
from effect_nodes import RATE, check, keys, particles, save

GRAPH = ROOT / 'examples' / 'effect-tint.baegraph'
TIMES = [36, 0, 24, 12, 48]
STRENGTH = [.2, .8, .3]
COPY = [.2, .4, .3]
PARAMETERS = {1: .6, 5: 8., 6: 3., 12: .05, 19: .27, 20: .03, 23: .81, 28: 2}


def build(call):
    comp, layer, fx = particles(call, parameters=PARAMETERS, speed=[.48, .73, .47])
    result = call('node_graph_apply', layer=layer, source=GRAPH.read_text('utf8'), remember=True)
    image = result['effects'][0]
    fields = {p['port']: p['id'] for p in result['parameters'] if p['node'] == 'filter'}
    assert set(fields) == {'gain', 'tint'}, result
    check(call, fx, RATE, [.6] * 3)
    check(call, image, attr(fields['gain']), [1.] * 3)
    return comp, layer, fx, image, fields


def sample(call, comp, frame=36):
    frame = call('render_frame', comp=comp, frame=frame, scale=1)
    assert frame.size == SIZE
    return frame


def frames(call, comp, folder, prefix):
    series = {n: sample(call, comp, n) for n in TIMES}
    for n, pic in series.items():
        pic.save(folder / f'{prefix}-{n}.png')
    assert max(delta(series[0], series[24])[:3]) > 10, 'Expected distinct frames'
    return series


def compare(a, b):
    return {n: delta(a[n], b[n]) for n in TIMES}


def values(call, fx, image, gain, levels):
    first, mid, last = levels
    expected = [(mid + last) / 2, first, mid, (first + mid) / 2, last]
    result = {}
    for label, target, number in [('birth_rate', fx, 1), ('gain', image, gain)]:
        actual = [s['value'] for s in read(call, target, number, TIMES)]
        assert all(abs(x-y) <= 1e-5 for x, y in zip(actual, expected, strict=True)), (
            label, expected, actual)
        result[label] = actual
    return result


def author(call, project, report):
    comp, layer, fx, image, fields = build(call)
    report['fields'] = fields
    gain, tint = fields['gain'], fields['tint']
    initial = sample(call, comp)
    call('effect_set_enabled', effects=[image], enabled=False)
    report['identity_delta'] = delta(initial, sample(call, comp))
    call('history_undo')
    call('effect_node_inputs', effect=fx, inputs=[1, COLOR, 10])
    source = call('effect_node_connect', effect=fx, input=1)
    call('effect_node_disconnect', effect=fx, input=1)
    call('attr_set', path=source, attr='name', value=dict(type='string', value='Strength'))
    call('effect_node_connect', effect=fx, input=1, source=source)
    keys(call, source, RATE, STRENGTH)
    call('node_graph_bind', effect=image, input=gain, source=dict(type='controller', effect=source))
    offset = [.6 + x for x in STRENGTH]
    check(call, fx, RATE, offset)
    call('node_graph_set_mode', effect=fx, input=1, mode='direct')
    report['direct'] = values(call, fx, image, gain, STRENGTH)
    call('history_undo')
    report['offset'] = check(call, fx, RATE, offset)
    check(call, image, attr(gain), STRENGTH)
    call('history_redo')
    values(call, fx, image, gain, STRENGTH)
    call('node_graph_unbind', effect=fx, input=1)
    report['unbound'] = check(call, fx, RATE, [.6] * 3)
    check(call, image, attr(gain), STRENGTH)
    check(call, source, RATE, STRENGTH)
    call('history_undo')
    color = call('effect_node_connect', effect=fx, input=COLOR)
    animate(call, color, 1, COLOR, EDITED[COLOR])
    default_tint = read(call, image, tint, TIMES)
    call('node_graph_bind', effect=image, input=tint, source=dict(type='controller', effect=color))
    colors = read(call, color, 1, TIMES)
    assert default_tint != colors
    assert read(call, fx, COLOR, TIMES) == read(call, image, tint, TIMES) == colors
    call('node_graph_unbind', effect=image, input=tint)
    assert read(call, image, tint, TIMES) == default_tint
    assert read(call, fx, COLOR, TIMES) == read(call, color, 1, TIMES) == colors
    call('history_undo')
    assert read(call, image, tint, TIMES) == colors
    state = call('node_graph_canvas', comp=comp)
    assert state['image'] == image
    driver_key, color_key, effect_key = [f'effect:{p}' for p in (source, color, fx)]
    output_key = f'image:{image}:output'
    state['positions'] = {f'layer:{layer}': [-594, 0], effect_key: [-306, 0],
                          driver_key: [-594, 274], color_key: [-594, 394],
                          f'image:{image}:uv': [0, 78]}
    group = dict(name='Sparks', members=[driver_key, color_key, effect_key, output_key],
                 collapsed=False, outputs=[
                     dict(node=driver_key, port='value', name='Strength'),
                     dict(node=color_key, port='value', name='Tint'),
                     dict(node=output_key, port='image', name='Image')])
    group['members'].extend(f'image:{image}:{n}' for n in ('image', 'uv', 'sample', 'filter'))
    state['groups'] = [group]
    state['compact'] = [effect_key]
    call('node_graph_canvas', comp=comp, state=state)
    pics = frames(call, comp, project.parent, 'connected')
    group['collapsed'] = True
    call('node_graph_canvas', comp=comp, state=state)
    assert not any(delta(pics[36], sample(call, comp)))
    call('history_undo')
    group['collapsed'] = False
    assert call('node_graph_canvas', comp=comp) == state
    info = call('node_graph_check_input', target=image, source=fx)
    assert info['source_id'] and info['target_id'] and info['ready']
    assert call('node_graph_check_input', target=fx)['next_id'] == info['target_id']
    report['identities'] = {field: info[field] for field in ('source_id', 'target_id')}
    save(call, comp, project)
    return comp, layer, fx, image, fields, source, state, pics


def stack(call, layer, fx, image, comp, report):
    def inspect():
        return call('node_graph_check_input', target=image, source=fx,
                    match_name='CC Particle Systems II', time=36 * TICKS // 24)
    assert inspect()['ready'] and inspect()['reads_input']
    inv = call('effect_apply', layers=[layer], match_name='ADBE Invert')['effects'][0]
    after = sample(call, comp)
    assert inspect()['next'] == inv
    call('effect_reorder', effects=[inv], index=1)
    changed = inspect()
    assert changed['source'] == inv and not changed['ready'], changed
    before = sample(call, comp)
    report['order_delta'] = delta(after, before)
    assert max(report['order_delta'][:3]) > 10
    call('effect_set_enabled', effects=[inv], enabled=False)
    bypass = inspect()
    assert bypass['source'] == inv and not bypass['source_enabled'] and not bypass['ready']
    call('history_undo')
    call('node_graph_route_image', source=fx, target=image, confirmed_order=changed['order'])
    assert inspect()['ready'] and not any(delta(after, sample(call, comp)))
    call('history_undo')
    assert not inspect()['ready'] and not any(delta(before, sample(call, comp)))
    call('history_redo')
    assert inspect()['ready'] and not any(delta(after, sample(call, comp)))


def clone_and_save(call, original, folder, report):
    comp, layer, fx, image, fields, source, state, pics = original
    assert call('node_graph_canvas', comp=comp) == state
    assert call('node_graph_check_input', target=image, source=fx, **report['identities'])['ready']
    report['reopen_delta'] = compare(pics, frames(call, comp, folder, 'reopen'))
    gain, tint = fields['gain'], fields['tint']
    values(call, fx, image, gain, STRENGTH)
    call('node_graph_unbind', effect=image, input=tint)
    assert read(call, fx, COLOR, TIMES) != read(call, image, tint, TIMES)
    call('history_undo')
    assert read(call, fx, COLOR, TIMES) == read(call, image, tint, TIMES)
    copy = call('layer_duplicate', layers=[layer])['paths'][0]
    call('attr_set', path=copy, attr='name', value=dict(type='string', value='Sparks Copy'))
    other, shader, driver = [p.replace(layer, copy, 1) for p in (fx, image, source)]
    wrong = call('node_graph_check_input', target=shader, **report['identities'])
    assert not wrong['instance_matches'] and not wrong['target_matches'] and not wrong['ready']
    values(call, other, shader, gain, STRENGTH)
    call('key_set', path=driver, attr=RATE, time=60 * TICKS // 24,
         keyframe=dict(value=dict(type='float', value=COPY[1]), interp_out='linear'))
    report['copy'] = values(call, other, shader, gain, COPY)
    values(call, fx, image, gain, STRENGTH)
    call('history_undo')
    values(call, other, shader, gain, STRENGTH)
    call('history_redo')
    values(call, other, shader, gain, COPY)
    save(call, comp, folder / 'Two-Layers.bae')
    return other, shader, driver


def history(call, original, duplicate, folder, report):
    comp, layer, fx, image, fields, _, _, _ = original
    other, shader, driver = duplicate
    call('attr_set', path=layer, attr='enabled', value=dict(type='bool', value=False))
    before = sample(call, comp, 24)
    call('key_set', path=driver, attr=RATE, time=36 * TICKS // 24,
         keyframe=dict(value=dict(type='float', value=1.2), interp_out='linear'))
    values(call, other, shader, fields['gain'], [1.2, .4, .3])
    values(call, fx, image, fields['gain'], STRENGTH)
    after = sample(call, comp, 24)
    before.save(folder / 'history-before.png')
    after.save(folder / 'history-after.png')
    diff = ImageChops.difference(before.convert('RGB'), after.convert('RGB'))
    red, green, blue = diff.split()
    changed = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    report['history_pixels'] = SIZE[0] * SIZE[1] - changed.histogram()[0]
    for n in (0, 48):
        sample(call, comp, n)
    report['jump_delta'] = delta(after, sample(call, comp, 24))
    call('history_undo')
    report['undo_delta'] = delta(before, sample(call, comp, 24))
    call('history_redo')
    report['redo_delta'] = delta(after, sample(call, comp, 24))
    save(call, comp, folder / 'History.bae')
    return after


def property_links(call, folder, report):
    comp, layer, fx, image, fields = build(call)
    call('effect_node_inputs', effect=fx, inputs=[1])
    keys(call, layer, 'transform:opacity', [0., 100., 0.])
    for target, port in [(fx, 1), (image, fields['gain'])]:
        call('node_graph_bind', effect=target, input=port,
             source=dict(type='property', layer=layer, channel='opacity'))
    report['property'] = values(call, fx, image, fields['gain'], [0., 1., 0.])
    linked = frames(call, comp, folder, 'property')
    save(call, comp, folder / 'Property-Canvas.bae')
    copy = call('layer_duplicate', layers=[layer])['paths'][0]
    keys(call, copy, 'transform:opacity', [20., 40., 30.])
    values(call, fx.replace(layer, copy, 1), image.replace(layer, copy, 1), fields['gain'], COPY)
    values(call, fx, image, fields['gain'], [0., 1., 0.])
    return linked


def property_reference(call, folder, report, linked):
    comp, layer, fx, image, fields = build(call)
    # Keep the layer opacity animation, including its effect on compositing.
    keys(call, layer, 'transform:opacity', [0., 100., 0.])
    keys(call, fx, RATE, [0., 1., 0.])
    keys(call, image, attr(fields['gain']), [0., 1., 0.])
    direct = frames(call, comp, folder, 'property-keys')
    report['property_delta'] = compare(linked, direct)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True, help='New directory for reports and examples')
    args = parser.parse_args()
    exe = args.enhanced.resolve(strict=True)
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    project = folder / 'Mixed-Canvas.bae'
    direct = folder / 'Direct-Canvas.bae'
    report = dict(frames=TIMES)
    with tempfile.TemporaryDirectory() as home:
        env = dict(os.environ, BAE_HOME=home, BAE_AEX_ONLY_PLUGIN_PATH='1')
        with host(exe, env, project, True) as call:
            original = author(call, project, report)
            comp, layer, fx, image, fields, _, _, pics = original
            stack(call, layer, fx, image, comp, report)
        with host(exe, env, project, True, reopen=True) as call:
            duplicate = clone_and_save(call, original, folder, report)
        with host(exe, env, folder / 'Two-Layers.bae', True, reopen=True) as call:
            other, shader, _ = duplicate
            values(call, fx, image, fields['gain'], STRENGTH)
            values(call, other, shader, fields['gain'], COPY)
            assert call('node_graph_check_input', target=image, **report.pop('identities'))['ready']
            assert call('node_graph_check_input', target=shader, source=other)['ready']
            changed = history(call, original, duplicate, folder, report)
        with host(exe, env, folder / 'History.bae', True, reopen=True) as call:
            report['history_reopen_delta'] = delta(changed, sample(call, comp, 24))
        with host(exe, env, folder / 'Property-Canvas.bae', True) as call:
            linked = property_links(call, folder, report)
        with host(exe, env, folder / 'Property-Direct.bae', True) as call:
            property_reference(call, folder, report, linked)
        with host(exe, env, direct, True) as call:
            comp, _, fx, image, fields = build(call)
            keys(call, fx, RATE, STRENGTH)
            keys(call, image, attr(fields['gain']), STRENGTH)
            animate(call, fx, COLOR, COLOR, EDITED[COLOR])
            animate(call, image, fields['tint'], COLOR, EDITED[COLOR])
            values(call, fx, image, fields['gain'], STRENGTH)
            report['reference_delta'] = compare(pics, frames(call, comp, folder, 'keys'))
            save(call, comp, direct)
    (folder / 'checks.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
    print(json.dumps(report))
    assert max(report['identity_delta']) <= 1
    assert report['history_pixels'] > 0
    for key in ('jump_delta', 'undo_delta', 'redo_delta', 'history_reopen_delta'):
        assert not any(report[key]), (key, report[key])
    assert all(not any(d) for d in report['reopen_delta'].values())
    assert all(max(d) <= 1 for d in report['reference_delta'].values())
    assert all(max(d) <= 1 for d in report['property_delta'].values()), report['property_delta']


if __name__ == '__main__':
    main()
