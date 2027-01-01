"""Run the packaged project from disk, retaining exact cross-process differences."""
import argparse
import json
import os
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image
from field_curve import GRAPH, MAIN, FRAMES, difference, digest, host, render, state


def check(package, captured, out):
    info = json.loads((captured/'capture.json').read_text('utf8'))
    exe = package/'bae.exe'
    project = package/'FieldCurve.bae'
    assert digest(exe) == info['build']
    for p in [project, package/'Chord.bae']:
        assert digest(p) == info['projects'][p.name]
        with zipfile.ZipFile(p) as z:
            assert z.testzip() is None
    out.mkdir(parents=True, exist_ok=False)
    rows = {}

    def compare(key, a, b):
        row = rows[key] = difference(a, b)
        if row['pixels']:
            diff = np.any(np.asarray(a) != np.asarray(b), axis=2)
            row['examples'] = [dict(x=int(x), y=int(y), actual=a.getpixel((x,y)),
                                    reference=b.getpixel((x,y)))
                               for y,x in np.argwhere(diff)[:20]]

    env = dict(os.environ, BAE_HOME=str(out/'home'))
    comp = '/comps/FieldCurve'
    with host(exe, env, project, True, reopen=True) as call:
        assert state(call, comp+'/layers/Arrows/effects/Image_Graph') == GRAPH
        images = []
        for i, f in enumerate([*FRAMES, 0]):
            image = render(call, comp, f)
            image.save(out/f'{i}-frame-{f}.png')
            images.append(image)
            for name in [MAIN, 'FieldCurve']:
                with Image.open(captured/f'{name}-{i%4}.png') as ref:
                    compare(f'{i}-vs-{name}', image, ref.convert('RGBA'))
        compare('seek42', images[3], images[1])
        compare('seek0', images[4], images[0])
        compare('cycle', images[2], images[0])
    assert digest(project) == info['projects'][project.name]
    (out/'delivery.json').write_text(json.dumps(rows, indent=2), 'utf8')
    failures = {k:v['pixels'] for k,v in rows.items() if v['pixels']}
    print('Strict checks',len(rows),'nonzero',failures,flush=True)
    assert not failures, failures


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for name in ['package', 'captured', 'out']:
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    check(args.package.resolve(), args.captured.resolve(), args.out.resolve())
