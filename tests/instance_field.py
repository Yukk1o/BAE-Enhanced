"""Exercise a live typed instance graph in BAE, with an independent CPU oracle."""
import argparse
import base64
import copy
import json
import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from compare_controls import ROOT, SIZE, TICKS, delta, host
from effect_modules import expect_error
from effect_nodes import save
from local_fields import RADII, animate, apply, layer, verify, weight
from procedural_field import FRAMES, render

GRAPH = json.loads((ROOT / 'examples/instance-field.baegraph').read_text('utf8'))
CENTRES = [(x, y) for y in range(54, 540, 108) for x in range(48, 960, 96)]


def check_objects(pic, radius, off):
    pixels = pic.load()
    errors = []
    for x, y in CENTRES:
        w = weight((x, y), radius)
        t = 0 if off == 'tint' else w
        rgb = [round(255 * v) for v in (.15 + .85*t, .78 - .65*t, .94 - .52*t)]
        factor = 1 if off == 'scale' else 1 + .46*w
        width = sum(max(pixels[i, y][:3]) > 80 for i in range(x-48, x+48))
        height = sum(max(pixels[x, j][:3]) > 80 for j in range(y-54, y+54))
        color = max(abs(actual - expected) for actual, expected in zip(pixels[x, y], rgb))
        err = [color, abs(width - 54*factor), abs(height - 18*factor)]
        assert max(err) <= 2, (x, y, radius, off, err, pixels[x, y], rgb, width, height)
        errors.append(err)
    return [round(max(channel), 5) for channel in zip(*errors)]


def state(call, effect):
    raw = call('prim_get', path=effect)['attributes']['state']['value']['value']
    return json.loads(base64.b64decode(raw))


def check(exe, out):
    out.mkdir(parents=True, exist_ok=False)
    env = dict(os.environ, BAE_HOME=str(out/'home'), BAE_AEX_ONLY_PLUGIN_PATH='1',
               BAE_AEX_PLUGIN_PATH=str(out/'empty'))
    report = dict(frames=FRAMES, radii=RADII, objects=len(CENTRES), rejected=[], projects={})
    path = out/'Field-Instances.bae'
    pictures = {}
    with host(exe, env, path, True) as call:
        comp = call('comp_create', name='Field Instances', width=960, height=540,
                    fps=24, duration=3*TICKS)['path']
        target = layer(call, comp, 'Field', SIZE, [0, 0, 0, 1])
        effect, attrs = apply(call, target, GRAPH)
        assert len(attrs) == 10 and state(call, effect) == GRAPH
        report.update(attrs=attrs, effect=effect)
        default = render(call, comp, 0)
        check_objects(default, RADII[1], None)
        call('attr_set', path=effect, attr=attrs['radial.radius'], value=dict(type='float', value=175))
        smaller = render(call, comp, 0)
        check_objects(smaller, 175, None)
        assert max(delta(smaller, default)) > 40
        call('history_undo')
        assert not any(delta(default, render(call, comp, 0)))
        for node, port, src, key in [('scale', 'field', 'grid', 'instances'),
                                     ('scale', 'field', 'remap', 'smooth'),
                                     ('scale', 'instances', 'field', 'field')]:
            bad = copy.deepcopy(GRAPH)
            wire = next(w for w in bad['connections'] if w['to'] == dict(node=node, port=port))
            wire['from'] = dict(node=src, port=key)
            msg = expect_error(call, 'node_graph_apply', layer=target, effect=effect,
                               source=json.dumps(bad, ensure_ascii=False))
            report['rejected'].append([src, key, node, port, msg])
            assert state(call, effect) == GRAPH and not any(delta(default, render(call, comp, 0)))
        manual = out/'Manual.bae'
        save(call, comp, manual)
        tracks = [animate(call, effect, attrs['radial.radius'], 'float', RADII)]
        report['tracks'] = tracks

        def replace(graph):
            result = call('node_graph_apply', layer=target, effect=effect,
                          source=json.dumps(graph, ensure_ascii=False))
            assert result['effects'] == [effect]
            assert {p['node']+'.'+p['port']: p['attr'] for p in result['parameters']} == attrs

        def capture(name, graph, off):
            assert state(call, effect) == graph
            verify(call, tracks)
            pics = [render(call, comp, f) for f in FRAMES]
            assert not any(delta(pics[1], pics[3]))
            assert all(max(delta(a, b)) > 20 for a, b in zip(pics, pics[1:]))
            errors = [check_objects(pic, r, off) for pic, r in zip(pics, RADII + RADII[1:2])]
            pictures[name] = (pics, graph)
            report['projects'][name] = dict(wires=len(graph['connections']),
                                             max_error_rgb_width_height=errors)
            for f, pic in zip(FRAMES[:3], pics):
                pic.save(out/f'{name}-{f}.png')
            save(call, comp, out/f'{name}.bae')

        capture(path.stem, GRAPH, None)
        for off in ('scale', 'tint'):
            graph = copy.deepcopy(GRAPH)
            graph['connections'] = [e for e in graph['connections']
                                    if e['to'] != dict(node=off, port='field')]
            replace(graph)
            name = off.title()+'-Off'
            capture(name, graph, off)
            original = pictures[path.stem][0][1]
            changed = pictures[name][0][1]
            assert max(delta(original, changed)) > 40
            replace(GRAPH)
            for command, expected, image in [(None, GRAPH, original),
                                             ('history_undo', graph, changed),
                                             ('history_redo', GRAPH, original)]:
                if command:
                    call(command)
                assert state(call, effect) == expected
                verify(call, tracks)
                assert not any(delta(image, render(call, comp, 24)))
            report['projects'][name]['reconnect_undo_redo'] = True
        save(call, comp, path)
    adjusted = out/'home'/'Adjusted.bae'
    with host(exe, env, manual, True, reopen=True) as call:
        assert state(call, effect) == GRAPH
        report['manual_reopen_rgba'] = [delta(default, render(call, comp, f)) for f in FRAMES]
        assert not any(map(any, report['manual_reopen_rgba']))
        call('attr_set', path=effect, attr=attrs['radial.radius'], value=dict(type='float', value=515))
        edited = render(call, comp, 24)
        check_objects(edited, 515, None)
        save(call, comp, adjusted)
        call('history_undo')
        assert not any(delta(default, render(call, comp, 24)))
    with host(exe, env, adjusted, True, reopen=True) as call:
        assert state(call, effect) == GRAPH
        report['manual_515_reopen_rgba'] = delta(edited, render(call, comp, 24))
        assert not any(report['manual_515_reopen_rgba'])
    sheet = Image.new('RGB', (1440, 3*306), '#16212d')
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 18)
    for row, (name, (pics, graph)) in enumerate(pictures.items()):
        with host(exe, env, out/f'{name}.bae', True, reopen=True) as call:
            assert state(call, effect) == graph
            verify(call, tracks)
            diffs = [delta(pic, render(call, comp, f)) for pic, f in zip(pics, FRAMES)]
            assert not any(map(any, diffs)), diffs
            report['projects'][name]['reopen_rgba'] = diffs
            print(name, diffs, flush=True)
        for col, (pic, radius) in enumerate(zip(pics, RADII)):
            x, y = col*480, row*306
            label = ['缩放 + 着色', '只着色 · 缩放断开', '只缩放 · 着色断开'][row]
            draw.text((x+12, y+5), f'{label}     帧 {FRAMES[col]}    半径 {radius:g}',
                      font=font, fill='#deedf6')
            sheet.paste(pic.resize((480, 270), Image.Resampling.LANCZOS), (x, y+36))
    sheet.save(out/'comparison.png')
    (out/'checks.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), 'utf8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    check(args.enhanced.resolve(), args.out.resolve())
