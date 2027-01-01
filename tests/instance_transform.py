"""Desktop v8 graph, frame history and per-cell raster checks. Requires NumPy and Pillow."""
import argparse
import copy
import json
import math
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from instance_field import (FRAMES, RADII, ROOT, SIZE, TICKS, animate, apply, delta,
                            expect_error, host, layer, render, save, state, verify, weight)

GRAPH = json.loads((ROOT/'examples/instance-transform.baegraph').read_text('utf8'))
ANGLES = [-45, 32, 78]
ALPHAS = [.5, .3, 0]


def reference(size, degrees, opacity, factor=1.46, radius=330, constant=None,
              off=None, incoming=1, background=0):
    """Project rotated corners and invert the rigid transform at pixel centres."""
    width, height = size
    cx, cy = width//10, height//5
    assert (cx*10, cy*5) == size
    yy, xx = np.mgrid[:cy, :cx]
    offsets = np.stack([xx+.5-cx/2, yy+.5-cy/2], axis=-1)
    expected = np.zeros((height, width, 3))
    objects = []
    for index in range(50):
        x, y = (index % 10)*cx, (index//10)*cy
        centre = (x+cx/2, y+cy/2)
        w = weight(centre, radius) if constant is None else constant
        scale = 1 if off == 'scale' else 1+(factor-1)*w
        t = 0 if off == 'tint' else w
        rgb = np.array([.15+.85*t, .78-.65*t, .94-.52*t])
        angle = 0 if off == 'rotate' else degrees*w
        alpha = incoming * (1 if off == 'opacity' else 1+w*(opacity-1))
        c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
        rotation = np.array([[c, -s], [s, c]])
        half = np.array([cx*9/32, cy/12])*scale
        fit = 1
        if angle and scale:
            corners = [[a, b] for a in (-1, 1) for b in (-1, 1)]
            bounds = np.max(np.abs((corners*half) @ rotation.T), axis=0)
            margin = np.max(np.abs(np.array(corners) @ rotation.T), axis=0)*.5
            fit = min(1, *(((cx/2, cy/2)-margin)/bounds))
        coverage = np.clip(half*fit+.5-np.abs(offsets @ rotation), 0, 1).prod(axis=2)
        a = coverage[:, :, None]*alpha
        expected[y:y+cy, x:x+cx] = rgb*a + background*(1-a)
        objects.append(dict(index=index, center=centre, weight=w, degrees=angle,
                            scale=scale, fit=float(fit), rgb=rgb.tolist(), alpha=alpha))
    return np.rint(expected*255).astype(int), objects


def audit(pic, **params):
    expected, objects = reference(pic.size, **params)
    diff = np.abs(np.asarray(pic.convert('RGB'), dtype=int)-expected).max(axis=2)
    h, w = diff.shape
    y, x = np.mgrid[:h, :w]
    outer = (x == 0) | (x == w-1) | (y == 0) | (y == h-1)
    seams = ((x % (w//10) == 0) | ((x+1) % (w//10) == 0) |
             (y % (h//5) == 0) | ((y+1) % (h//5) == 0)) & ~outer
    errors = dict(max=int(diff.max()), outer=int(diff[outer].max()), seam=int(diff[seams].max()))
    j, i = np.unravel_index(diff.argmax(), diff.shape)
    assert errors['max'] <= 2, (params, errors, i, j, pic.getpixel((int(i), int(j))), expected[j, i])
    return dict(errors=errors, objects=objects)


def unplug(graph, node):
    g = copy.deepcopy(graph)
    g['connections'] = [e for e in g['connections'] if e['to'] != dict(node=node, port='field')]
    assert len(g['connections']) == len(graph['connections'])-1
    return g


def composition(call, name, graph=GRAPH, size=SIZE, white=False):
    comp = call('comp_create', name=name, width=size[0], height=size[1],
                fps=24, duration=3*TICKS)['path']
    if white:
        layer(call, comp, 'Background', size, [1, 1, 1, 1])
    target = layer(call, comp, 'Field', size, [0, 0, 0, 1])
    effect, attrs = apply(call, target, graph)
    return comp, target, effect, attrs


def check(exe, out):
    out.mkdir(parents=True, exist_ok=False)
    env = dict(os.environ, BAE_HOME=str(out/'home'))
    report = dict(frames=FRAMES, projects={}, rejected=[])
    pictures = {}
    path = out/'Orientation.bae'
    with host(exe, env, path, True) as call:
        comp, target, effect, attrs = composition(call, 'Field Instances')
        assert len(attrs) == 12 and state(call, effect) == GRAPH
        report.update(attrs=attrs, effect=effect)
        manual = render(call, comp, 0)
        report['manual'] = audit(manual, degrees=32, opacity=.3, radius=RADII[1])
        save(call, comp, out/'Manual.bae')
        for node in ('rotate', 'opacity'):
            bad = copy.deepcopy(GRAPH)
            edge = next(e for e in bad['connections'] if e['to'] == dict(node=node, port='field'))
            edge['from'] = dict(node='grid', port='instances')
            report['rejected'].append(expect_error(call, 'node_graph_apply', layer=target,
                                                   effect=effect, source=json.dumps(bad)))
            assert state(call, effect) == GRAPH and not any(delta(manual, render(call, comp, 0)))
        tracks = [animate(call, effect, attrs[key], 'float', vals) for key, vals in
                  [('radial.radius', RADII), ('settings.degrees', ANGLES), ('settings.opacity', ALPHAS)]]
        report['tracks'] = tracks

        def replace(graph):
            result = call('node_graph_apply', layer=target, effect=effect,
                          source=json.dumps(graph, ensure_ascii=False))
            assert result['effects'] == [effect]
            assert {p['node']+'.'+p['port']: p['attr'] for p in result['parameters']} == attrs

        for off in (None, 'rotate', 'opacity', 'scale', 'tint'):
            name = off.title()+'-Off' if off else path.stem
            graph = unplug(GRAPH, off) if off else GRAPH
            if off:
                replace(graph)
            assert state(call, effect) == graph
            verify(call, tracks)
            pics = [render(call, comp, f) for f in FRAMES]
            assert not any(delta(pics[1], pics[3]))
            checks = [audit(pic, degrees=ANGLES[i], opacity=ALPHAS[i], radius=RADII[i], off=off)
                      for i, pic in zip((0, 1, 2, 1), pics)]
            assert checks[1] == checks[3]
            pictures[name] = (pics, graph)
            report['projects'][name] = dict(wires=len(graph['connections']), samples=checks)
            for f, pic in zip(FRAMES[:3], pics):
                pic.save(out/f'{name}-{f}.png')
            save(call, comp, out/f'{name}.bae')
            if off:
                orig = pictures[path.stem][0][1]
                assert max(delta(orig, pics[1])) > 15
                for action, expected, image in [
                    ('history_undo', GRAPH, orig), ('history_redo', graph, pics[1]),
                    ('reconnect', GRAPH, orig), ('history_undo', graph, pics[1]),
                    ('history_redo', GRAPH, orig)
                ]:
                    if action == 'reconnect':
                        replace(GRAPH)
                    else:
                        call(action)
                    assert state(call, effect) == expected
                    verify(call, tracks)
                    assert not any(delta(image, render(call, comp, 24)))
                report['projects'][name]['undo_redo_disconnect_and_reconnect'] = True
            print(name, [v['errors'] for v in checks], flush=True)
        save(call, comp, path)
    with host(exe, env, out/'Manual.bae', True, reopen=True) as call:
        assert state(call, effect) == GRAPH
        report['manual_reopen'] = [delta(manual, render(call, comp, f)) for f in FRAMES]
        assert not any(map(any, report['manual_reopen']))
    sheet = Image.new('RGB', (1440, 5*306), '#16212d')
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 18)
    for row, (name, (pics, graph)) in enumerate(pictures.items()):
        with host(exe, env, out/f'{name}.bae', True, reopen=True) as call:
            assert state(call, effect) == graph
            verify(call, tracks)
            diffs = [delta(pic, render(call, comp, f)) for pic, f in zip(pics, FRAMES)]
            assert not any(map(any, diffs)), diffs
            report['projects'][name]['reopen_rgba'] = diffs
            print('reopen', name, diffs, flush=True)
        for col, pic in enumerate(pics[:3]):
            x, y = col*480, row*306
            label = ['全部连接', '断开朝向', '断开不透明度', '断开缩放', '断开着色'][row]
            text = f'{label}    帧 {FRAMES[col]}    {ANGLES[col]:+}°    目标 {ALPHAS[col]:.0%}'
            draw.text((x+12, y+5), text, font=font, fill='#deedf6')
            sheet.paste(pic.resize((480, 270), Image.Resampling.LANCZOS), (x, y+36))
    sheet.save(out/'comparison.png')
    (out/'checks.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), 'utf8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    check(args.enhanced.resolve(), args.out.resolve())
