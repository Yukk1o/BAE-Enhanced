"""Check the five-tap WGSL glow, then bind it and CC particles to one curve."""
import argparse
import json
from math import exp
import os
from pathlib import Path
import subprocess
import tempfile

from PIL import Image

from compare_controls import ROOT, SIZE, TICKS, delta, host
from effect_controls import attr
from effect_nodes import RATE, check, keys, particles, save
from effect_tint import diff
from node_canvas import COPY, PARAMETERS, STRENGTH, compare, frames, sample, values

GRAPH = ROOT / 'examples' / 'stardust-glow.baegraph'
DOTS = {(480, 270): (255, 128, 64, 255), (780, 394): (64, 173, 255, 128),
        (0, 0): (255, 255, 255, 255)}


def apply_glow(call, layer, remember=True):
    info = call('node_graph_apply', layer=layer, source=GRAPH.read_text('utf8'), remember=remember)
    fields = {(p['node'], p['port']): p['id'] for p in info['parameters']}
    assert set(fields) == {('glow', 'gain')}, fields
    return info['effects'][0], fields['glow', 'gain']


def dots():
    image = Image.new('RGBA', SIZE)
    for point, color in DOTS.items():
        image.putpixel(point, color)
    return image


def expected(gain):
    # The three test points are far apart. Each affected neighbour gets
    # light from exactly one tap. Compute in premultiplied space.
    result = Image.new('RGBA', SIZE)
    for (x, y), color in DOTS.items():
        alpha = color[3] / 255
        result.putpixel((x, y), (*[round(c * alpha) for c in color[:3]], color[3]))
        for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
            for distance, weight in [(1, .272), (2, .728)]:
                u, v = x + dx * distance, y + dy * distance
                if 0 <= u < SIZE[0] and 0 <= v < SIZE[1]:
                    light = gain * weight * alpha / 4
                    result.putpixel((u, v), tuple(round(255 * (1 - exp(-light * c / 255)))
                                                  for c in (*color[:3], 255)))
    return result


def test_dots(exe, env, folder):
    src = folder / 'input.png'
    dots().save(src)
    project = folder / 'Dots.bae'
    with host(exe, env, project, True) as call:
        def composition(name):
            return call('comp_create', name=name, width=SIZE[0], height=SIZE[1],
                        fps=24, duration=TICKS)['path']

        original = composition('Source')
        item = call('item_import', files=[dict(path=src.as_posix())], comp=original)['items'][0]
        comp = composition('Glow')
        layer = call('layer_create', comp=comp, kind='footage', source=item)['path']
        shader, gain = apply_glow(call, layer, False)
        for i, value in enumerate((0., .8)):
            call('key_set', path=shader, attr=attr(gain), time=i * TICKS // 24,
                 keyframe=dict(value=dict(type='float', value=value), interp_out='hold'))
        save(call, comp, project)
    run = subprocess.run([exe, '--safe-mode', 'render', project, '--comp', 'Glow',
                          '--frames', '0-1', '--alpha', 'straight', '--depth', '8',
                          '--out', folder / 'dot####.png', '--json'], env=env,
                         check=True, stdout=subprocess.PIPE, timeout=120)
    result = json.loads(run.stdout)
    assert not result['failed_effects'] and not result['failed_footage']
    checks = {}
    for level, path in zip((0., .8), sorted(folder.glob('dot*.png')), strict=True):
        with Image.open(path) as image:
            assert image.mode == 'RGBA' and image.size == SIZE
            alpha = image.getchannel('A')
            rgb = Image.composite(image.convert('RGB'), Image.new('RGB', SIZE), alpha)
            ref = expected(level)
            record = dict(alpha=diff(alpha, ref.getchannel('A')), rgb=diff(rgb, ref.convert('RGB')),
                          axis=[alpha.getpixel((480 + dx, 270)) for dx in range(4)])
            checks[str(level)] = record
            assert max(record[key]['max'] for key in ('alpha', 'rgb')) <= 1, record
    return checks


def setup(call):
    comp, layer, fx = particles(call, parameters=PARAMETERS, speed=[.48, .73, .47])
    image, gain = apply_glow(call, layer)
    assert call('node_graph_check_input', target=image, source=fx)['ready']
    return comp, layer, fx, image, gain


def author(call, folder, checks):
    comp, layer, fx, image, gain = setup(call)
    call('effect_node_inputs', effect=fx, inputs=[1])
    source = call('effect_node_connect', effect=fx, input=1)
    call('effect_node_disconnect', effect=fx, input=1)
    call('attr_set', path=source, attr='name', value=dict(type='string', value='Strength'))
    call('effect_node_connect', effect=fx, input=1, source=source)
    keys(call, source, RATE, STRENGTH)
    call('node_graph_set_mode', effect=fx, input=1, mode='direct')
    call('node_graph_bind', effect=image, input=gain, source=dict(type='controller', effect=source))
    state = call('node_graph_canvas', comp=comp)
    state['positions'] = {f'layer:{layer}': [-595, 0], f'effect:{fx}': [-327, 0],
                          f'effect:{source}': [-595, -148],
                          f'image:{image}:glow': [755, -86], f'image:{image}:output': [996, -86]}
    call('node_graph_canvas', comp=comp, state=state)
    checks['original'] = values(call, fx, image, gain, STRENGTH)
    pics = frames(call, comp, folder, 'glow')
    for target, port, default, name in [(image, gain, 0., 'no_glow'), (fx, 1, .6, 'no_emission_link')]:
        call('node_graph_unbind', effect=target, input=port)
        check(call, fx, RATE, STRENGTH if target == image else [default] * 3)
        check(call, image, attr(gain), STRENGTH if target == fx else [default] * 3)
        check(call, source, RATE, STRENGTH)
        current = sample(call, comp, 24)
        current.save(folder / f'{name}.png')
        record = diff(pics[24].convert('RGB'), current.convert('RGB'))
        checks[name] = record
        assert record['max'] > 10 and record['changed'] > 100, record
        if target == image:
            call('effect_set_enabled', effects=[image], enabled=False)
            checks['zero_vs_bypass'] = delta(current, sample(call, comp, 24))
            assert max(checks['zero_vs_bypass']) <= 1, checks['zero_vs_bypass']
            call('history_undo')
        call('history_undo')
        values(call, fx, image, gain, STRENGTH)
        assert not any(delta(pics[24], sample(call, comp, 24)))
    copy = call('layer_duplicate', layers=[layer])['paths'][0]
    call('attr_set', path=copy, attr='name', value=dict(type='string', value='Sparks Copy'))
    other, shader, driver = [p.replace(layer, copy, 1) for p in (fx, image, source)]
    call('key_set', path=driver, attr=RATE, time=60 * TICKS // 24,
         keyframe=dict(value=dict(type='float', value=COPY[1]), interp_out='linear'))
    checks['copy'] = values(call, other, shader, gain, COPY)
    values(call, fx, image, gain, STRENGTH)
    call('attr_set', path=layer, attr='enabled', value=dict(type='bool', value=False))
    copy_pic = sample(call, comp, 24)
    copy_pic.save(folder / 'glow-copy.png')
    assert max(delta(copy_pic, pics[24])) > 10
    call('history_undo')
    call('attr_set', path=copy, attr='enabled', value=dict(type='bool', value=False))
    assert not any(delta(pics[24], sample(call, comp, 24)))
    save(call, comp, folder / 'Stardust-Glow.bae')
    return comp, layer, fx, image, gain, copy, other, shader, pics, copy_pic


def verify_project(call, inputs, checks):
    comp, layer, fx, image, gain, copy, other, shader, pics, copy_pic = inputs
    values(call, fx, image, gain, STRENGTH)
    values(call, other, shader, gain, COPY)
    assert call('node_graph_check_input', target=image, source=fx)['ready']
    checks['reopen'] = delta(pics[24], sample(call, comp, 24))
    call('attr_set', path=layer, attr='enabled', value=dict(type='bool', value=False))
    call('attr_set', path=copy, attr='enabled', value=dict(type='bool', value=True))
    assert call('node_graph_check_input', target=shader, source=other)['ready']
    checks['copy_reopen'] = delta(copy_pic, sample(call, comp, 24))
    assert not any(checks['reopen'] + checks['copy_reopen'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True, help='New directory for samples')
    args = parser.parse_args()
    exe = args.enhanced.resolve(strict=True)
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    project = folder / 'Stardust-Glow.bae'
    with tempfile.TemporaryDirectory() as home:
        env = dict(os.environ, BAE_HOME=home, BAE_AEX_ONLY_PLUGIN_PATH='1')
        checks = dict(dots=test_dots(exe, env, folder))
        print('Isolated glow', checks['dots'], flush=True)
        with host(exe, env, project, True) as call:
            inputs = author(call, folder, checks)
        with host(exe, env, project, True, reopen=True) as call:
            verify_project(call, inputs, checks)
        with host(exe, env, folder / 'Glow-Direct.bae', True) as call:
            comp, _, fx, image, gain = setup(call)
            keys(call, fx, RATE, STRENGTH)
            keys(call, image, attr(gain), STRENGTH)
            direct = frames(call, comp, folder, 'direct-glow')
            checks['reference'] = compare(inputs[-2], direct)
            assert all(max(d) <= 1 for d in checks['reference'].values()), checks['reference']
    (folder / 'checks.json').write_text(json.dumps(checks, indent=2) + '\n', encoding='utf8')
    print(json.dumps(checks))


if __name__ == '__main__':
    main()
