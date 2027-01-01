"""Boundary probes for the native grid. The host returns composited 8-bit RGB."""
import argparse
import copy
import json
import math
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from instance_transform import GRAPH, SIZE, audit, composition, host, render, unplug


def source_half():
    graph = copy.deepcopy(GRAPH)
    for e in graph['connections']:
        if e['to'] == dict(node='opacity', port='instances'):
            e['from']['node'] = 'source_alpha'
    for name, kind, args in [('one', 'float', dict(value=1)), ('half', 'float', dict(value=.5)),
                             ('uniform', 'as_field', {}), ('source_alpha', 'instance_opacity', {})]:
        graph['nodes'].append(dict(id=name, version=1, operation=dict(kind=kind, **args),
                                   position=[1400, 640]))
    for src, key, dst, port in [('one', 'value', 'uniform', 'weight'),
                                ('uniform', 'field', 'source_alpha', 'field'),
                                ('half', 'value', 'source_alpha', 'opacity'),
                                ('rotate', 'instances', 'source_alpha', 'instances')]:
        graph['connections'].append({'from': dict(node=src, port=key),
                                     'to': dict(node=dst, port=port)})
    return graph


def change(call, effect, attrs, **values):
    for key, value in values.items():
        kind = 'color' if isinstance(value, list) else 'float'
        call('attr_set', path=effect, attr=attrs[key.replace('_', '.', 1)],
             value=dict(type=kind, value=value))


def probe(call, info, constant, degrees, opacity, factor=1, **extra):
    comp, _, effect, attrs = info
    change(call, effect, attrs, settings_degrees=degrees, settings_factor=factor,
           settings_opacity=opacity, remap_out_low=constant, remap_out_high=constant)
    pic = render(call, comp, 0)
    result = audit(pic, constant=constant, degrees=degrees, opacity=opacity, factor=factor, **extra)
    return pic, dict(errors=result['errors'], first=result['objects'][0])


def centres(pic):
    return np.asarray(pic.convert('RGB'), dtype=int)[54::108, 48::96, :]


def check(exe, out):
    out.mkdir(parents=True, exist_ok=False)
    env = dict(os.environ, BAE_HOME=str(out/'home'))
    report = dict(geometry={}, alpha={}, layers={})
    tiles = []
    with host(exe, env, out/'probes.bae', True) as call:
        main = composition(call, 'Angles')
        for key, size, angle, alpha in [
            ('Positive', SIZE, 45, 1), ('Negative', SIZE, -45, 1),
            ('Wide', SIZE, math.degrees(math.atan(1/3)), 1),
            ('Tall', (400, 1000), 90, 1), ('Invisible', SIZE, 45, 0),
            ('Half', SIZE, 45, .5), ('Zero', SIZE, 0, 1)
        ]:
            info = main if size == SIZE else composition(call, key, size=size)
            pic, result = probe(call, info, 1, angle, alpha, 1.75)
            if key in ('Wide', 'Tall'):
                assert 0 < result['first']['fit'] < 1
            if not alpha:
                assert pic.convert('RGB').getbbox() is None
            pic.save(out/f'{key}.png')
            w, h = size[0]//10, size[1]//5
            grid = np.asarray(pic.convert('RGB'), dtype=int).reshape(5, h, 10, w, 3)
            result['max_cell_delta'] = int(np.abs(grid-grid[0, :, 0][:, None, :, :]).max())
            assert result['max_cell_delta'] <= 1
            report['geometry'][key] = result
            print(key, result, flush=True)
            if key in ('Positive', 'Negative', 'Wide', 'Tall'):
                tiles.append(pic.crop((0, 0, 2*w, 2*h)))
        # Measure coverage from the difference of two composites. Neither screenshot
        # exposes a raw alpha channel and no matte is substituted for the instances.
        graph = source_half()
        black = composition(call, 'Black', graph)
        white = composition(call, 'White', graph, white=True)
        for key, weight, expected in [('Full', 1, .2), ('Mid', .5, .35), ('None', 0, .5),
                                      ('Unplugged', 1, .5)]:
            off = 'opacity' if key == 'Unplugged' else None
            images = []
            for bg, info in enumerate((black, white)):
                if off:
                    call('node_graph_apply', layer=info[1], effect=info[2],
                         source=json.dumps(unplug(graph, off), ensure_ascii=False))
                pic, result = probe(call, info, weight, 32, .4, incoming=.5, off=off, background=bg)
                pic.save(out/f'{key}-{bg}.png')
                images.append(pic)
                report['alpha'][key+str(bg)] = result
            a = 1-(centres(images[1])-centres(images[0]))/255
            assert abs(a-expected).max() <= 1.1/255
            report['alpha'][key] = dict(expected=expected, min=float(a.min()), max=float(a.max()))
            print(key, report['alpha'][key], flush=True)
            if key in ('Full', 'Mid'):
                tiles.extend(pic.crop((0, 0, 192, 216)) for pic in images)
        comp, target, effect, attrs = main
        change(call, effect, attrs, settings_degrees=32, settings_opacity=.5,
               settings_factor=1, settings_tint=[1, 1, 1, 1])
        duplicate, = call('layer_duplicate', layers=[target])['paths']
        top = effect.replace(target, duplicate, 1)
        red, blue = [1, 0, 0, 1], [0, 0, 1, 1]
        for name, colors, rgb in [('WhitePair', None, [191]*3), ('RedAbove', (red, blue), [128, 0, 64]),
                                  ('BlueAbove', (blue, red), [64, 0, 128])]:
            if colors:
                for path, color in zip((top, effect), colors):
                    change(call, path, attrs, settings_tint=color)
            picture = render(call, comp, 0)
            picture.save(out/f'{name}.png')
            values = centres(picture)
            assert np.abs(values-rgb).max() <= 1, (name, values[0, 0], rgb)
            report['layers'][name] = dict(expected=rgb, actual=values[0, 0].tolist(),
                                          centers=50, spread=int(np.ptp(values, axis=(0, 1)).max()))
            print(name, report['layers'][name], flush=True)
    (out/'edges.json').write_text(json.dumps(report, indent=2), 'utf8')
    sheet = Image.new('RGB', (1280, 800), '#16212d')
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 19)
    labels = ['+45°', '−45°', '横向适配 18.435°', '纵向画布 90°',
              '黑底 · Alpha 0.20', '白底 · Alpha 0.20', '黑底 · Alpha 0.35', '白底 · Alpha 0.35']
    for i, (tile, label) in enumerate(zip(tiles, labels, strict=True)):
        x, y = 320*(i % 4), 400*(i//4)
        draw.text((x+16, y+10), label, font=font, fill='#deedf6')
        scale = min(304/tile.width, 344/tile.height)
        tile = tile.resize((round(scale*tile.width), round(scale*tile.height)), Image.Resampling.NEAREST)
        sheet.paste(tile, (x+(320-tile.width)//2, y+44+(344-tile.height)//2))
    sheet.save(out/'edges.png')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    check(args.enhanced.resolve(), args.out.resolve())
