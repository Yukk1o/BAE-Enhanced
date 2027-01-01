"""Render one v5 field and bake its sample at each object's centre to real BAE layers."""
import argparse
import json
import math
import os
from pathlib import Path

from PIL import Image

from compare_controls import ROOT, SIZE, TICKS, delta, host
from effect_nodes import save
from procedural_field import FRAMES, render

GRAPH = json.loads((ROOT / 'examples/local-fields.baegraph').read_text('utf8'))
DEFAULTS = {n['id']: {p['key']: p['default'] for p in n['operation'].get('inputs', [])
                      if 'default' in p} for n in GRAPH['nodes']}
RADII = [175, DEFAULTS['radial']['radius'], 515]
CENTRES = [(x + .5, y + .5) for y in range(54, 540, 108) for x in range(48, 960, 96)]


def clamp(t):
    return min(1, max(0, t))


def smooth(t):
    t = clamp(t)
    return t * t * (3 - 2 * t)


def weight(point, radius, mode='multiply'):
    """Independent reference in logical pixels, using the example's normalized handles."""
    def pixels(v):
        return [x * n for x, n in zip(v, SIZE, strict=True)]

    radial = 1 - smooth(math.dist(point, pixels(DEFAULTS['radial']['focus'])) / max(radius, 1e-5))
    start, end = (pixels(DEFAULTS['linear'][key]) for key in ('start', 'end'))
    axis = [b - a for a, b in zip(start, end)]
    linear = clamp(sum((x - a) * d for x, a, d in zip(point, start, axis))
                   / max(1e-8, sum(d * d for d in axis)))
    mixed = clamp({'multiply': radial * linear, 'union': max(radial, linear),
                   'subtract': radial - linear, 'minimum': min(radial, linear),
                   'add': radial + linear}[mode])
    p = DEFAULTS['remap']
    span = p['high'] - p['low']
    t = smooth((mixed - p['low']) / math.copysign(max(abs(span), 1e-6), span))
    return clamp(p['out_low'] + (p['out_high'] - p['out_low']) * t)


def layer(call, comp, name, size, color):
    return call('layer_create', comp=comp, kind='solid', name=name,
                size=list(size), color=color)['path']


def apply(call, target, graph):
    result = call('node_graph_apply', layer=target, source=json.dumps(graph, ensure_ascii=False))
    effect, = result['effects']
    attrs = {p['node'] + '.' + p['port']: p['attr'] for p in result['parameters']}
    assert len(set(attrs.values())) == len(result['parameters'])
    return effect, attrs


def animate(call, path, attr, kind, series):
    for t, v in enumerate(series):
        call('key_set', path=path, attr=attr, time=t * TICKS,
             keyframe=dict(value=dict(type=kind, value=v), interp_out='linear'))
    return dict(path=path, attr=attr, values=series)


def verify(call, tracks):
    for track in tracks:
        rows = call('attribute_evaluate', prim=track['path'], attr=track['attr'],
                    frames=list(FRAMES[:3]))['values']
        for row, expected in zip(rows, track['values'], strict=True):
            actual = row['value']['value']
            error = (math.dist(actual, expected) if isinstance(expected, list)
                     else abs(actual - expected))
            assert error < 0.0001, (track, actual)


def pixels(call, comp, report, out, matte=False):
    graph = json.loads(json.dumps(GRAPH))
    if matte:
        graph['connections'][-1]['from']['port'] = 'matte'
    target = layer(call, comp, 'Field', SIZE, [0, 0, 0, 1])
    effect, attrs = apply(call, target, graph)
    assert len(attrs) == 11
    report['attrs'] = attrs
    if matte:
        errors = {}
        for mode in ('union', 'subtract', 'minimum', 'add', 'multiply'):
            edge = next(e for e in graph['connections'] if e['to']['node'] == 'remap')
            edge['from']['port'] = mode
            # Start each probe on the same bare layer.
            call('history_undo')
            effect, attrs = apply(call, target, graph)
            pic = render(call, comp, 0)
            errors[mode] = sample_error(pic, RADII[1], mode)
            pic.save(out / f'mode-{mode}.png')
        report['mode_errors'] = errors
    else:
        base = render(call, comp, 0)
        call('attr_set', path=effect, attr=attrs['radial.focus'],
             value=dict(type='vec2', value=[.19, .81]))
        assert max(delta(base, render(call, comp, 0))) > 40
        call('history_undo')
        assert not any(delta(base, render(call, comp, 0)))
        report['undo'] = True
    return [animate(call, effect, attrs['radial.radius'], 'float', RADII)]


def sample_error(pic, radius, mode):
    error = max(abs(pic.getpixel((int(x), int(y)))[0] - 255 * weight((x, y), radius, mode))
                for x, y in CENTRES)
    assert error <= 1.1, (mode, radius, error)
    return error


def objects(call, comp, report):
    # One constant colour control per object. No pixel mask is attached to any object.
    ink = dict(format='baegraph', format_version=5, id='object_ink', name='对象颜色',
               english_name='Object Ink', working_space='srgb', alpha_mode='straight',
               nodes=[dict(id='ink', version=1, position=[0, 0], operation=dict(
                   kind='wgsl', inputs=[dict(key='paint', type='color', name='颜色',
                                             english_name='Paint', default=[1, 1, 1, 1])],
                   outputs=[dict(key='color', type='color', expression='paint')])),
                   dict(id='output', version=1, position=[230, 0], operation=dict(kind='color_output'))],
               connections=[{'from': dict(node='ink', port='color'),
                             'to': dict(node='output', port='color')}], public_parameters=[])
    layer(call, comp, 'Backdrop', SIZE, [0.025, 0.045, 0.105, 1])
    tracks = []
    report['objects'] = []
    for index, (x, y) in enumerate(CENTRES):
        path = layer(call, comp, f'Tile_{index:02}', [54, 18], [1, 1, 1, 1])
        call('attr_set', path=path, attr='transform:position',
             value=dict(type='vec3', value=[x, y, 0]))
        effect, attrs = apply(call, path, ink)
        weights = [weight((x, y), r) for r in RADII]
        report['objects'].append(dict(layer=path, centre=[x, y], weights=weights))
        colors = [[.15 + .85*w, .78 - .65*w, .94 - .52*w, 1] for w in weights]
        tracks.extend([
            animate(call, path, 'transform:scale', 'vec3',
                    [[100 + 46*w, 100 + 46*w, 100] for w in weights]),
            animate(call, path, 'transform:rotation', 'float', [32*w for w in weights]),
            animate(call, path, 'transform:opacity', 'float', [100 - 70*w for w in weights]),
            animate(call, effect, attrs['ink.paint'], 'color', colors),
        ])
    assert len({row['layer'] for row in report['objects']}) == len(CENTRES)
    return tracks


def run(exe, out):
    out.mkdir(parents=True, exist_ok=False)
    env = dict(os.environ, BAE_HOME=str(out / 'home'), BAE_AEX_ONLY_PLUGIN_PATH='1',
               BAE_AEX_PLUGIN_PATH=str(out / 'empty'))
    results = dict(frames=FRAMES, radii=RADII)
    sheet = Image.new('RGB', (3 * 480, 3 * 270))
    for row, name in enumerate(('Weights', 'Local-Fields', 'Field-Objects')):
        path = out / f'{name}.bae'
        report = results[name] = {}
        with host(exe, env, path, True) as call:
            comp = call('comp_create', name=name, width=SIZE[0], height=SIZE[1],
                        fps=24, duration=3 * TICKS)['path']
            tracks = (objects(call, comp, report) if row == 2 else
                      pixels(call, comp, report, out, matte=row == 0))
            report.update(comp=comp, tracks=tracks)
            verify(call, tracks)
            pics = [render(call, comp, frame) for frame in FRAMES]
            assert not any(delta(pics[1], pics[3]))
            assert all(max(delta(a, b)) > 20 for a, b in zip(pics, pics[1:]))
            if row == 0:
                report['sample_errors'] = [sample_error(pic, r, 'multiply')
                                           for pic, r in zip(pics[:3], RADII, strict=True)]
            for col, (frame, pic) in enumerate(zip(FRAMES[:3], pics)):
                pic.save(out / f'{name}-{frame}.png')
                sheet.paste(pic.resize((480, 270), Image.Resampling.LANCZOS), (480*col, 270*row))
            save(call, comp, path)
        with host(exe, env, path, True, reopen=True) as call:
            verify(call, tracks)
            report['reopen'] = [delta(pic, render(call, comp, f))
                                for pic, f in zip(pics, FRAMES, strict=True)]
            assert not any(map(any, report['reopen'])), report['reopen']
        print(name, comp, len(tracks), report['reopen'], flush=True)
        (out / 'checks.json').write_text(json.dumps(results, indent=2), 'utf8')
    sheet.save(out / 'comparison.png')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    options = parser.parse_args()
    run(options.enhanced.resolve(), options.out.resolve())
