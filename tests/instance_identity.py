"""Audit stable grid IDs against recorded frames and exercise removal on a copy."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil

from PIL import Image

from instance_field import CENTRES, FRAMES, GRAPH, RADII, TICKS, delta, expect_error, host
from instance_field import render, save, state, verify, weight


def audit(proof, checks):
    shader = (proof/'final-instances.wgsl').read_text('utf8')
    args = re.search(r'return ObjectSamples\(([^)]+)\);', shader)[1].split(',')
    assert args[0] == args[2] and shader.count('let samples = object_sample(') == 1
    assert 'object_grid(graph_uv).center' in shader
    assert 'let index = u32(cell.y)*10u + u32(cell.x)' in shader
    assert [w['to']['node'] for w in GRAPH['connections']
            if w['from'] == dict(node='field', port='field')] == ['scale', 'tint']
    assert all(all(not any(row) for row in entry['reopen_rgba'])
               for entry in checks['projects'].values())
    # The original run checked the return to frame 24 byte for byte before
    # keeping one PNG per unique time. Reuse that result for the return sample.
    data = {}
    for frame, radius in zip(FRAMES, RADII+RADII[1:2], strict=True):
        full, size, color = [Image.open(proof/f'{name}-{frame}.png').convert('RGB')
                             for name in ('Field-Instances', 'Tint-Off', 'Scale-Off')]
        for index, (x, y) in enumerate(CENTRES):
            assert (x, y) == (48+96*(index % 10), 54+108*(index // 10))
            rgb = color.getpixel((x, y))
            assert full.getpixel((x, y)) == rgb
            assert size.getpixel((x, y)) == (38, 199, 240)
            # Integrate antialiased coverage in the blue channel of the
            # untinted rectangle. Independently invert the red tint curve.
            def extent(pic, channel, peak):
                return [sum(pic.getpixel((i, y))[channel] for i in range(x-48, x+48))/peak,
                        sum(pic.getpixel((x, j))[channel] for j in range(y-54, y+54))/peak]

            width, height = extent(size, 2, 240)
            best = rgb.index(max(rgb))
            both = extent(full, best, rgb[best])
            assert abs(both[0]-width) < .04 and abs(both[1]-height) < .04
            assert extent(color, best, rgb[best]) == [54, 18]
            scale = width/54
            w = weight((x, y), radius)
            ws, wc = (scale-1)/.46, (rgb[0]/255-.15)/.85
            assert abs(ws-w) < .001 and abs(wc-w) < .004 and abs(ws-wc) < .004
            assert abs(height/18-scale) < .001
            crop = full.crop((x-48, y-54, x+48, y+54))
            key = f'grid/{index:02}'
            entry = data.setdefault(key, dict(center=[x, y], samples=[]))
            entry['samples'].append(dict(frame=frame, weight=w, weight_from_scale=ws,
                                         weight_from_color=wc, scale=scale, rgb=rgb,
                                         cell_sha256=hashlib.sha256(crop.tobytes()).hexdigest()))
    exits = []
    for key, entry in data.items():
        first, middle, last, back = entry['samples']
        assert back == middle
        if last['weight'] > 0 and back['weight'] == 0:
            assert back['scale'] == 1 and back['rgb'] == (38, 199, 240)
            assert first['cell_sha256'] == back['cell_sha256']
            exits.append(key)
    assert len(exits) == 14
    return dict(logical_ids=data, exit_ids=exits, shared_shader_input=args[0],
                sample_order=FRAMES, return_uses_verified_frame24=True)


def remove_tint(exe, env, package, checks, out):
    path = out/'Source.bae'
    shutil.copyfile(package/'Field-Instances.bae', path)
    comp = '/comps/Field_Instances'
    effect = checks['effect']
    layer = effect.split('/effects/')[0]
    graph = json.loads(json.dumps(GRAPH))
    graph['nodes'] = [n for n in graph['nodes'] if n['id'] != 'tint']
    graph['connections'] = [e for e in graph['connections']
                            if 'tint' not in (e['from']['node'], e['to']['node'])]
    args = dict(layer=layer, effect=effect)
    report = {}
    with host(exe, env, path, True, reopen=True) as call:
        report['raw_delete_error'] = expect_error(call, 'node_graph_apply', **args,
                                                 source=json.dumps(graph))
        assert state(call, effect) == GRAPH
        graph['connections'].append({'from': dict(node='scale', port='instances'),
                                     'to': dict(node='draw', port='instances')})
        call('node_graph_apply', **args, source=json.dumps(graph))
        for label, expected, ref in [('bypass', graph, 'Tint-Off'),
                                     ('undo', GRAPH, 'Field-Instances')]:
            if label == 'undo':
                call('history_undo')
            assert state(call, effect) == expected
            verify(call, checks['tracks'])
            diffs = []
            for frame in FRAMES:
                with Image.open(package/'验证'/f'{ref}-{frame}.png') as image:
                    diffs.append(delta(image.convert('RGBA'), render(call, comp, frame)))
            assert not any(map(any, diffs)), diffs
            report[label] = dict(reference=ref, rgba=diffs, wires=len(expected['connections']))
        call('history_redo')
        assert state(call, effect) == graph
        save(call, comp, out/'No-Tint.bae')
    report['reopen_rgba'] = check_removed(exe, env, package, checks, out)
    return report


def check_removed(exe, env, package, checks, out):
    diffs = []
    with host(exe, env, out/'No-Tint.bae', True, reopen=True) as call:
        graph = state(call, checks['effect'])
        assert not any(n['id'] == 'tint' for n in graph['nodes'])
        assert any(e['from'] == dict(node='scale', port='instances') and
                   e['to'] == dict(node='draw', port='instances') for e in graph['connections'])
        verify(call, checks['tracks'])
        for frame in FRAMES:
            with Image.open(package/'验证'/f'Tint-Off-{frame}.png') as image:
                diffs.append(delta(image.convert('RGBA'), render(call, '/comps/Field_Instances', frame)))
    assert not any(map(any, diffs)), diffs
    return diffs


def legacy(exe, env, prior, out):
    original = prior/'Field-Objects.bae'
    path = out/original.name
    shutil.copyfile(original, path)
    old = json.loads((prior/'验证/checks.json').read_text('utf8'))['Field-Objects']
    tracks = old['tracks']
    keys = {str(i*TICKS) for i in range(3)}
    with host(exe, env, path, True, reopen=True) as call:
        attrs = {}
        for track in tracks:
            name = track['path']
            if name not in attrs:
                attrs[name] = call('prim_get', path=name)['attributes']
            assert set(attrs[name][track['attr']]['keyframes']) == keys
        verify(call, tracks)
    assert len(tracks) == 200 and len(old['objects']) == 50
    assert original.read_bytes() == path.read_bytes()
    return dict(layers=50, tracks=200, keys=600, unchanged=True,
                sha256=hashlib.sha256(path.read_bytes()).hexdigest())


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--package', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    package, out = args.package.resolve(), args.out.resolve()
    out.mkdir(parents=True, exist_ok=False)
    exe = package/'bae.exe'
    env = dict(os.environ, BAE_HOME=str(out/'home'))
    checks = json.loads((package/'验证/checks.json').read_text('utf8'))
    report = audit(package/'验证', checks)
    print('Restored', report['exit_ids'], flush=True)
    report['removal'] = remove_tint(exe, env, package, checks, out)
    print(report['removal'], flush=True)
    report['legacy'] = legacy(exe, env, package.parent/'场节点', out)
    print(report['legacy'], flush=True)
    (out/'identities.json').write_text(json.dumps(report, indent=2), 'utf8')
