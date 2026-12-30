"""Probe tiny highlights at each render density in a real BAE desktop host."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

from PIL import Image

from compare_controls import SIZE, TICKS, host
from effect_controls import attr
from effect_nodes import save
from effect_tint import diff
from node_canvas import GRAPH as TINT
from node_glow import DOTS, apply_glow, dots

CASES = ('raw', 'bypass', 'tint', 'glow', 'chain', 'lit')
GRID = [(80 + 81 * i, 80 + 81 * j) for i in range(4) for j in range(4)]
SCALES = {'quarter': 4, 'full': 1, 'third': 3, 'half': 2}


def author(call, project):
    src = project.with_suffix('.png')
    image = dots()
    for position in GRID:
        image.putpixel(position, (255, 255, 255, 255))
    image.save(src)

    def comp(name):
        return call('comp_create', name=name, width=SIZE[0], height=SIZE[1],
                    fps=24, duration=TICKS)['path']

    item = call('item_import', files=[dict(path=src.as_posix())], comp=comp('Source'))['items'][0]
    target = comp('Grid')
    for i, name in enumerate(CASES):
        layer = call('layer_create', comp=target, kind='footage', name=name, source=item,
                     start=i * TICKS // 24)['path']
        # Still footage can extend to the end of its comp. Isolate each case.
        end = (i + 1) * TICKS // 24
        call('layer_trim', layers=[layer], out_point=end)
        attrs = call('prim_get', path=layer)['attributes']
        assert attrs['out_point']['value']['value'] == end
        if name in ('tint', 'chain'):
            call('node_graph_apply', layer=layer, source=TINT.read_text('utf8'))
        if name in ('bypass', 'glow', 'chain', 'lit'):
            shader, gain = apply_glow(call, layer, False)
            if name == 'bypass':
                call('effect_set_enabled', effects=[shader], enabled=False)
            elif name == 'lit':
                call('attr_set', path=shader, attr=attr(gain), value=dict(type='float', value=.8))
    save(call, target, project)


def render(exe, env, project, res, depth, roi=None):
    base = project.parent
    name = f'{res}-{depth}'
    if roi:
        args = ['--frame', str(CASES.index('lit')), '--roi', ','.join(map(str, roi))]
        output = base / (name + '-crop.png')
    else:
        args = ['--frames', f'0-{len(CASES)-1}']
        output = base / (name + '-frame####.png')
    run = subprocess.run([exe, '--safe-mode', 'render', project, '--comp', 'Grid',
                          '--resolution', res, '--alpha', 'straight', '--depth', str(depth),
                          *args, '--out', output, '--json'], env=env, check=True,
                         stdout=subprocess.PIPE, timeout=120)
    info = json.loads(run.stdout)
    assert not info['failed_effects'] and not info['failed_footage']
    files = [output] if roi else sorted(base.glob(name + '-frame*.png'))
    images = []
    for file in files:
        with Image.open(file) as im:
            assert im.mode == 'RGBA'
            images.append(im.copy())
    return images[0] if roi else dict(zip(CASES, images, strict=True))


def measure(pic, factor):
    alpha = pic.getchannel('A')

    def at(points):
        return [alpha.getpixel((x // factor, y // factor)) for x, y in points]

    return dict(dots=at(DOTS), grid=at(GRID), nonzero=sum(alpha.histogram()[1:]))


def compare(pic, ref):
    def premul(image):
        return Image.composite(image.convert('RGB'), Image.new('RGB', image.size), image.getchannel('A'))
    return dict(alpha=diff(pic.getchannel('A'), ref.getchannel('A'))['max'],
                premultiplied=diff(premul(pic), premul(ref))['max'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True, help='New directory')
    parser.add_argument('--depth', type=int, choices=[8, 16, 32], default=8)
    args = parser.parse_args()
    exe = args.enhanced.resolve(strict=True)
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    project = folder / 'Grid.bae'
    checks = {}
    with tempfile.TemporaryDirectory() as tmp:
        env = dict(os.environ, BAE_HOME=tmp, BAE_AEX_ONLY_PLUGIN_PATH='1')
        with host(exe, env, project, True) as call:
            author(call, project)
        for res, factor in SCALES.items():
            pics = render(exe, env, project, res, args.depth)
            raw = pics['raw']
            assert raw.size == tuple(n // factor for n in SIZE)
            row = {name: {**measure(pic, factor), **compare(pic, raw)}
                   for name, pic in pics.items() if name != 'lit'}
            if res in ('full', 'quarter'):
                roi = (482, 270, 8, 7) if factor == 1 else (484, 268, 16, 12)
                x, y, width, height = [n // factor for n in roi]
                bounds = (x, y, x + width, y + height)
                crop = render(exe, env, project, res, args.depth, roi)
                if crop.size == raw.size:
                    crop = crop.crop(bounds)
                assert crop.size == (width, height), crop.size
                row['crop'] = compare(crop, pics['lit'].crop(bounds))
                row['crop']['first'] = crop.getpixel((0, 0))[3]
            checks[res] = row
            print(res, {k: (v['dots'], v['nonzero'], v['alpha'], v['premultiplied'])
                        for k, v in row.items() if k != 'crop'}, row.get('crop', {}), flush=True)
    (folder / 'checks.json').write_text(json.dumps(checks, indent=2) + '\n', encoding='utf8')
    for res, row in checks.items():
        for name, values in row.items():
            if name == 'crop':
                assert values['first'] > 0 and values['alpha'] == values['premultiplied'] == 0
                if res == 'full':
                    assert values['first'] == 35
                continue
            assert values['nonzero'] == len(GRID) + len(DOTS), (res, name, values)
            assert max(values['alpha'], values['premultiplied']) <= 1, (res, name, values)
            if res == 'quarter':
                assert values['dots'] == [16, 8, 16] and values['grid'] == [16] * 16, values
    print('PASS neutral graphs, chained effects and cropped glow at reduced resolution')


if __name__ == '__main__':
    main()
