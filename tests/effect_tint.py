"""Check straight PNG alpha and black/white composites separately (Pillow)."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

from PIL import Image, ImageChops

from compare_controls import TICKS, host
from effect_controls import COLOR, EDITED
from effect_nodes import save
from node_canvas import COPY, GRAPH

SIZE = 256, 128
CASES = {
    'neutral': (1., [1., 1., 1., 1.]),
    'zero': (0., EDITED[COLOR][1]),
    **{name: (gain, color) for name, gain, color in
       zip(('at0', 'at24', 'at48'), COPY, EDITED[COLOR], strict=True)},
}


def ramp():
    colors = [(255, 255, 255), (200, 100, 50), (15, 45, 230), (0, 0, 0)]
    im = Image.new('RGBA', SIZE)
    im.putdata([(*colors[y // 32], x if y % 32 < 16 else 255)
                for y in range(SIZE[1]) for x in range(SIZE[0])])
    return im


def read(path, mode='RGBA'):
    with Image.open(path) as im:
        assert im.size == SIZE
        if mode == 'RGBA':
            assert im.mode == 'RGBA', (path, im.mode)
        return im.convert(mode)


def diff(a, b):
    d = ImageChops.difference(a, b)
    channels = d.split()
    worst = channels[0]
    for channel in channels[1:]:
        worst = ImageChops.lighter(worst, channel)
    counts = worst.histogram()
    return dict(max=worst.getextrema()[1], changed=sum(counts[1:]), above_one=sum(counts[2:]))


def premultiply(image):
    # The frozen EdgeA references already contain premultiplied RGB.
    black = Image.new('RGB', SIZE)
    return Image.composite(image.convert('RGB'), black, image.getchannel('A'))


def expected_rgb(source, key):
    # An independent 8-bit reference, usable without the frozen AE frames.
    gain, tint = CASES.get(key, (1., [1.] * 4))
    bands = [channel.point(lambda value, weight=component: int(value * gain * weight + .5))
             for channel, component in zip(source.split()[:3], tint[:3], strict=True)]
    expected = Image.merge('RGB', bands)
    expected.putalpha(source.getchannel('A'))
    return premultiply(expected)


def build(call, project, src):
    def comp(name):
        return call('comp_create', name=name, width=SIZE[0], height=SIZE[1],
                    fps=24, duration=TICKS)['path']

    raw = comp('Raw')
    item = call('item_import', files=[dict(path=src.as_posix())], comp=raw)['items'][0]
    shader = GRAPH.read_text('utf8')
    for background in (None, 0, 1):
        path = comp('Tint' if background is None else f'Edge{background}')
        if background is not None:
            call('layer_create', comp=path, kind='solid', size=list(SIZE),
                 color=[background] * 3 + [1])
        layer = call('layer_create', comp=path, kind='footage', source=item)['path']

        def composite(key, frame):
            image = call('render_frame', comp=path, frame=frame, scale=1)
            image.save(project.parent / f'Edge{background}-{key}.png')

        if background is not None:
            composite('bypass', 0)
        result = call('node_graph_apply', layer=layer, source=shader)
        attrs = {p['port']: p['attr'] for p in result['parameters'] if p['node'] == 'filter'}
        assert set(attrs) == {'gain', 'tint'}
        for i, (gain, tint) in enumerate(CASES.values()):
            for port, kind, value in [('gain', 'float', gain), ('tint', 'color', tint)]:
                call('key_set', path=result['effects'][0], attr=attrs[port], time=i * TICKS // 24,
                     keyframe=dict(value=dict(type=kind, value=value), interp_out='linear'))
        if background is not None:
            for i, key in enumerate(CASES):
                composite(key, i)
    save(call, raw, project)


def render(exe, env, project):
    for comp, frames, destination in [('Raw', ['--frame', '0'], 'raw.png'),
                                      ('Tint', ['--frames', '0-4'], 'case####.png')]:
        run = subprocess.run([exe, '--safe-mode', 'render', project, '--comp', comp, *frames,
                              '--alpha', 'straight', '--depth', '8', '--out',
                              project.parent / destination, '--json'], env=env, timeout=120,
                             stdout=subprocess.PIPE, check=True)
        result = json.loads(run.stdout)
        assert not result['failed_effects'] and not result['failed_footage']


def measure(folder, ae):
    source = ramp()
    if ae:
        # Guard against different render queue output settings or source images.
        stored = read(ae / 'EdgeA-bypass.png')
        assert stored.getpixel((128, 37)) == (100, 50, 25, 128)
        assert not diff(premultiply(source), stored.convert('RGB'))['max']
    results = {}
    files = [folder / 'raw.png', *sorted(folder.glob('case*.png'))]
    for key, path in zip(('bypass', *CASES), files, strict=True):
        frame = read(path)
        row = results[key] = {'alpha': diff(frame.getchannel('A'), source.getchannel('A'))}
        rgb = premultiply(frame)
        row['formula'] = diff(rgb, expected_rgb(source, key))
        if ae:
            ref = read(ae / f'EdgeA-{key}.png')
            row['ae_alpha'] = diff(frame.getchannel('A'), ref.getchannel('A'))
            row['premultiplied'] = diff(rgb, ref.convert('RGB'))
        for bg in (0, 1):
            name = f'Edge{bg}-{key}.png'
            composite = read(folder / name, 'RGB')
            if ae:
                row[f'composite_{bg}'] = diff(composite, read(ae / name, 'RGB'))
            if key == 'neutral':
                row[f'neutral_{bg}'] = diff(composite, read(folder / f'Edge{bg}-bypass.png', 'RGB'))
        if key == 'at24':
            assert frame.getpixel((128, 37)) == (6, 40, 18, 128)
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True, help='New directory for samples')
    parser.add_argument('--ae-references', type=Path, help='Frozen EdgeA, Edge0 and Edge1 PNGs')
    args = parser.parse_args()
    exe = args.enhanced.resolve(strict=True)
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    src, project = folder / 'ramp.png', folder / 'Tint.bae'
    ramp().save(src)
    with tempfile.TemporaryDirectory() as home:
        env = dict(os.environ, BAE_HOME=home, BAE_AEX_ONLY_PLUGIN_PATH='1')
        with host(exe, env, project, True) as call:
            build(call, project, src)
        render(exe, env, project)
    rows = measure(folder, args.ae_references)
    (folder / 'checks.json').write_text(json.dumps(rows, indent=2) + '\n', encoding='utf8')
    for case, row in rows.items():
        print(case, {k: value['max'] for k, value in row.items()})
        assert not row['alpha']['max']
        assert row['formula']['max'] <= 1
        if args.ae_references:
            assert not row['ae_alpha']['max']
            assert row['premultiplied']['max'] <= 1
    assert max(rows['neutral'][f'neutral_{k}']['max'] for k in (0, 1)) <= 1


if __name__ == '__main__':
    main()
