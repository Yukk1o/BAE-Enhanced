"""Isolate each boundary rectangle without changing its own field value."""
import argparse
import json
import os
from pathlib import Path

import numpy as np
from PIL import Image

from instance_sampling import change, composition, host, render
from instance_sampling_reference import area, solid_coverage, weights
from instance_transform import TICKS, layer


def check(exe, captured, out):
    out.mkdir(parents=True, exist_ok=False)
    env = dict(os.environ, BAE_HOME=str(out/'home'))
    report = {}
    with host(exe, env, out/'probe.bae', True) as call:
        comp, _, effect, attrs = composition(call, 'Isolate')
        change(call, effect, attrs, radial_radius=75, settings_factor=1.75,
               settings_degrees=0, settings_opacity=.5)
        for row, col in [(1, 6), (2, 6), (2, 7)]:
            t = weights(960, 540, 515)[row, col]
            # A smaller field excludes every neighbour. Its peak is set to
            # the original sample, with the linear component saturated.
            call('attr_set', path=effect, attr=attrs['radial.focus'],
                 value=dict(type='vec2', value=[(col+.5)/10, (row+.5)/5]))
            change(call, effect, attrs, remap_high=.5, remap_out_high=float(t))
            gap = (96-54*(1+.75*t))/2
            rgb = np.array([.15+.85*t, .78-.65*t, .94-.52*t])
            for d in (1, 2, 4):
                tag = f'r{row}c{col}-d{d}'
                pic = render(call, comp, 24, 1/d)
                pic.save(out/f'{tag}.png')
                isolated = np.asarray(pic)[:, :, :3].astype(int)
                original = np.asarray(Image.open(captured/f'touch-0-d{d}.png'))[:, :, :3].astype(int)
                x, y, w, h = col*96//d, row*108//d, 96//d, 108//d
                mid = y+h//2
                region = np.s_[y:y+h, x:x+w]
                own = int(np.abs(isolated[region]-original[region]).max())
                outside = int(isolated[y:y+h, [x-1, x+w]].max())
                edge = isolated[mid, [x, x+w-1]]
                coverage = 1-gap/d
                expected = np.rint(rgb*255*coverage*(1-.5*t)).astype(int)
                assert own <= 1 and outside == 0 and np.abs(edge-expected).max() <= 1, (
                    tag, own, outside, edge, expected)
                report[tag] = dict(logical_gap=gap, weight=t, coverage=coverage,
                                   left_right=[x, x+w-1], y=mid, observed=edge.tolist(),
                                   predicted=expected.tolist(), outside=outside, cell_delta=own)
                print(tag, edge[0], 'outside', outside, 'cell delta', own, flush=True)
        comp = call('comp_create', name='Plain', width=965, height=545, fps=24,
                    duration=3*TICKS)['path']
        layer(call, comp, 'Solid', (965,545), [1,1,1,1])
        pic = render(call, comp, 24, .25)
        pic.save(out/'plain-white.png')
        target = area(np.rint(solid_coverage((965,545),4)*255), *pic.size)
        rgb = np.asarray(pic)[:, :, :3].astype(int)
        error = int(np.abs(rgb-target).max())
        report['plain_white'] = dict(max_error=error, corner=rgb[-1,-1].tolist(),
                                     right=rgb[0,-1].tolist(), bottom=rgb[-1,0].tolist())
        assert error <= 1, report['plain_white']
    (out/'touch.json').write_text(json.dumps(report, indent=2), 'utf8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for flag in ('enhanced', 'captured', 'out'):
        parser.add_argument('--'+flag, type=Path, required=True)
    args = parser.parse_args()
    check(args.enhanced.resolve(), args.captured.resolve(), args.out.resolve())
