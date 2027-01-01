"""Capture native layer renders separately from node monitor texture readbacks."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil

from PIL import Image

from instance_transform import (ALPHAS, ANGLES, FRAMES, GRAPH, RADII, animate,
                                composition, delta, host, render, save, state, verify)
from instance_edges import change

SIZES = [(960, 540), (965, 545), (963, 543), (480, 270), (240, 135)]


def capture(exe, out, manual):
    out.mkdir(parents=True, exist_ok=False)
    env = dict(os.environ, BAE_HOME=str(out/'home'))
    report = dict(exe=hashlib.sha256(exe.read_bytes()).hexdigest(), frames=FRAMES, runs={})
    sha = hashlib.sha256(manual.read_bytes()).hexdigest()
    assert sha == '419ed9b7aebc09dd5942fc4b9d2c49c32bb387184c7a3a56d55acb56cb1e605d'
    report['manual_sha256'] = sha
    copy = out/'Manual.bae'
    shutil.copyfile(manual, copy)
    with host(exe, env, copy, True, reopen=True) as call:
        comp = '/comps/Field_Instances'
        effect = comp+'/layers/Field/effects/Image_Graph'
        assert state(call, effect) == GRAPH
        attrs = {'radial.radius': 'param:1363714440', 'settings.degrees': 'param:1656472081',
                 'settings.factor': 'param:1483254315', 'settings.opacity': 'param:1304246221'}
        for angle in [0, 45, 90]:
            change(call, effect, attrs, radial_radius=515, settings_degrees=angle,
                   settings_factor=1.75, settings_opacity=.5 if not angle else 1.)
            for divisor in [1, 2, 4]:
                render(call, comp, 24, 1/divisor).save(out/f'touch-{angle}-d{divisor}.png')
    project = out/'Sampling.bae'
    saved = []
    with host(exe, env, project, True) as call:
        for size in SIZES:
            w, h = size
            for mode in (['motion', 'white', 'fit'] if w >= 960 else ['motion']):
                tag = f'{w}x{h}-{mode}'
                comp, _, effect, attrs = composition(call, 'Grid '+tag, size=size, white=mode == 'white')
                assert state(call, effect) == GRAPH
                if mode == 'fit':
                    change(call, effect, attrs, settings_degrees=18.43495, settings_factor=1.75,
                           settings_opacity=1, remap_out_low=1)
                else:
                    tracks = [animate(call, effect, attrs[key], 'float', vals) for key, vals in
                              [('radial.radius', RADII), ('settings.degrees', ANGLES),
                               ('settings.opacity', ALPHAS)]]
                    verify(call, tracks)
                for divisor in ([1, 2, 4] if w >= 960 else [1]):
                    name = f'{w}x{h}-d{divisor}-{mode}'
                    frames = [0] if mode == 'fit' else FRAMES
                    pics = [render(call, comp, f, 1/divisor) for f in frames]
                    if len(pics) > 1:
                        assert not any(delta(pics[1], pics[3]))
                    for step, pic in enumerate(pics):
                        pic.save(out/f'{name}-{step}.png')
                    report['runs'][name] = dict(comp=comp, size=pics[0].size, frames=frames)
                    if mode == 'motion':
                        saved.append((name, comp, effect, tracks, divisor))
                print(tag, [r['size'] for r in report['runs'].values() if r['comp']==comp], flush=True)
        save(call, saved[0][1], project)
    with host(exe, env, project, True, reopen=True) as call:
        for name, comp, effect, tracks, divisor in saved:
            assert state(call, effect) == GRAPH
            verify(call, tracks)
            diffs = []
            for step, f in enumerate(FRAMES):
                with Image.open(out/f'{name}-{step}.png') as before:
                    diffs.append(delta(before, render(call, comp, f, 1/divisor)))
            assert not any(map(any, diffs)), (name, diffs)
            report['runs'][name]['reopen'] = diffs
    (out/'capture.json').write_text(json.dumps(report, indent=2), 'utf8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--manual', type=Path, required=True)
    args = parser.parse_args()
    capture(args.enhanced.resolve(), args.out.resolve(), args.manual.resolve())
