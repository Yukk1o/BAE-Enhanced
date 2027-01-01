"""Check the native graph preview while the pointer is still held down."""
import argparse
import json
import os
from pathlib import Path
import subprocess

from PIL import Image, ImageChops


def run(exe, project, out, transform=False):
    out.mkdir(exist_ok=False, parents=True)
    select = 'smoke.select{"layers":["/comps/Field_Instances/layers/Field"]}|smoke.time{"frame":24}'
    size = '1420x830'

    def shot(name, events):
        bmp = out/(name+'.bmp')
        env = dict(os.environ, BAE_HOME=str(out/('home-'+name)), BAE_LANG='zh',
                   BAE_SMOKE_SCREENSHOT=str(bmp), BAE_SMOKE_INVOKE=select,
                   BAE_SMOKE_PANELS='node_graph@'+size, BAE_SMOKE_SIZE=size,
                   BAE_SMOKE_POINTER='|||'+events+'||||||||||')
        with (out/(name+'.log')).open('wb') as log:
            subprocess.run([exe, '--safe-mode', '--headless', '--smoke-test', '105', project],
                           cwd=exe.parent, env=env, stdout=log, stderr=subprocess.STDOUT,
                           timeout=90, check=True, creationflags=subprocess.CREATE_NO_WINDOW)
        pic = Image.open(bmp).convert('RGB')
        pic.save(out/(name+'.png'))
        return pic.crop((1042, 88, 1412, 296))

    def click(x, y):
        p = f'{x},{y}'
        return f'{p}|{p},down|{p},up|||||||'

    base = click(1376, 813)
    if transform:
        shot('menu', base+click(221, 16)+click(227, 284))
        base += click(532, 459)
        before = shot('controls', base)
        changes = {}
        for name, x, y, finish in [('angle', 1212, 603, 1120), ('opacity', 1132, 671, 1300)]:
            drag = f'{x},{y}|{x},{y},down|{(x+finish)//2},{y}|{finish},{y}|{finish},{y}'
            during = shot(name+'-held', base+drag)
            after = shot(name+'-released', base+drag+f'|{finish},{y},up')
            diff = ImageChops.difference(before, during)
            changes[name] = sum(max(diff.getpixel((i, j))) > 20
                                for j in range(diff.height) for i in range(diff.width))
            assert changes[name] > 100, changes
            assert ImageChops.difference(during, after).getbbox() is None
        (out/'preview.json').write_text(json.dumps(changes, indent=2), 'utf8')
        print(changes)
        return
    before = shot('loaded', base)
    drag = '1071,618|1071,618,down|1090,618|1115,618|1115,618'
    during = shot('dragging', base+drag)
    after = shot('released', base+drag+'|1115,618,up')
    shot('menu', base+click(165, 16)+click(167, 284))
    changes = {}
    for tag, image in [('held', during), ('released', after)]:
        diff = ImageChops.difference(before, image)
        changes[tag] = sum(max(diff.getpixel((x, y))) > 20
                           for y in range(diff.height) for x in range(diff.width))
        assert changes[tag] > 1000, changes
    assert ImageChops.difference(during, after).getbbox() is None
    (out/'preview.json').write_text(json.dumps(changes, indent=2), 'utf8')
    print(changes)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--enhanced', required=True, type=Path)
    parser.add_argument('--project', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--transform', action='store_true')
    args = parser.parse_args()
    run(args.enhanced.resolve(), args.project.resolve(), args.out.resolve(), args.transform)
