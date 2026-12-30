"""Check disabled, shy, shared texture layers in BAE, AEP and optionally AE (Pillow)."""

import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

from PIL import Image, ImageChops

from compare_controls import TICKS, host

NAME = 'TextureShared'
SIZE = (320, 180)
FRAMES = 48


def build(call, folder):
    def comp(name):
        return call('comp_create', name=name, width=SIZE[0], height=SIZE[1],
                    fps=24, duration=2 * TICKS)['path']

    def solid(parent, name, color, size=SIZE, **options):
        return call('layer_create', comp=parent, name=name, kind='solid',
                    color=[*color, 1], size=list(size), **options)['path']

    def write(path, attr, kind, value):
        call('attr_set', path=path, attr=attr, value=dict(type=kind, value=value))

    source = comp('TextureSource')
    solid(source, 'Base', (0, 0, 0))
    solid(source, 'Left', (1, 1, 1), (128, 180), position=[64, 90], duration=TICKS)
    solid(source, 'Right', (1, 1, 1), (72, 180), position=[284, 90],
          start=TICKS, duration=TICKS)

    main = comp(NAME)
    solid(main, 'Background', (0, 0, 0))
    lower = solid(main, 'Heart', (1, 0, 0))
    upper = solid(main, 'Leaf', (0, 1, 0), (320, 90), position=[160, 45])
    helper = call('layer_create', comp=main, name='Texture',
                  kind='pre_comp', source=source)['path']
    write(helper, 'enabled', 'bool', False)
    write(helper, 'shy', 'bool', True)
    effects = []
    for layer in (lower, upper):
        fx = call('effect_apply', layers=[layer], match_name='ADBE Set Matte3')['effects'][0]
        write(fx, 'param:0001', 'prim_ref', helper)
        write(fx, 'param:0002', 'int', 5)  # Luminance
        effects.append(fx)
    for hidden in (False, True):
        write(main, 'hide_shy_layers', 'bool', hidden)
        name = NAME if hidden else 'ShowLayers'
        path = json.dumps((folder / (name + '.bae')).as_posix())
        call('script_run', active_comp=main, source=f'app.project.save(new File({path}));')
    return main, helper, effects


def verify(call, paths, hidden, frames):
    main, helper, effects = paths

    def read(path, attr):
        attrs = call('prim_get', path=path, include_defaults=True)['attributes']
        return attrs[attr]['value']['value']

    assert read(main, 'hide_shy_layers') is hidden
    assert read(helper, 'enabled') is False and read(helper, 'shy') is True
    for fx in effects:
        assert read(fx, 'param:0001') == helper
    for frame in frames:
        image = call('render_frame', comp=main, frame=frame, scale=1).convert('RGB')
        assert image.size == SIZE
        lit, dark = (40, 289) if frame < 24 else (289, 40)
        for y, color in [(30, (0, 255, 0)), (140, (255, 0, 0))]:
            assert image.getpixel((lit, y)) == color, (frame, lit, y)
            assert image.getpixel((dark, y)) == (0, 0, 0), (frame, dark, y)
        yield image


def compare(frames, reference, name):
    for frame, (actual, original) in enumerate(zip(frames, reference, strict=True)):
        assert actual.size == original.size, (name, frame, actual.size)
        assert not ImageChops.difference(actual, original).getbbox(), (name, frame)
    print(name, len(reference), 'RGB frames identical')


def after_effects(exe, project, template):
    folder = project.parent
    pattern = folder / 'AE-[#####].psd'
    with (folder / 'aerender.log').open('wb') as log:
        subprocess.run([exe, '-project', project, '-comp', NAME, '-s', '0',
                        '-e', str(FRAMES - 1), '-close', 'DO_NOT_SAVE_CHANGES',
                        '-OMtemplate', template, '-output', pattern],
                       check=True, timeout=600, stdout=log, stderr=subprocess.STDOUT)
    # aerender sometimes reports a template error with a successful process exit.
    for frame in range(FRAMES):
        path = folder / f'AE-{frame:05}.psd'
        if not path.is_file():
            raise RuntimeError(f'No {path.name}. Check the Photoshop template and aerender.log')
        with Image.open(path) as image:
            yield image.convert('RGB')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path, help='New folder for projects and frames')
    parser.add_argument('--aerender', type=Path, help='Optional local AE renderer')
    parser.add_argument('--template', default='Photoshop', help='PSD sequence output module')
    args = parser.parse_args()
    exe = args.enhanced.resolve(strict=True)
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    project = folder / (NAME + '.bae')
    with tempfile.TemporaryDirectory() as home:
        env = dict(os.environ, BAE_HOME=home, BAE_AEX_ONLY_PLUGIN_PATH='1')
        with host(exe, env, project, True) as call:
            paths = build(call, folder)
        with host(exe, env, project, True, reopen=True) as call:
            original = list(verify(call, paths, True, range(FRAMES)))
        for hidden in (False, True):
            bae = project if hidden else folder / 'ShowLayers.bae'
            aep = bae.with_suffix('.aep')
            subprocess.run([exe, '--safe-mode', 'export-aep', bae, '--out', aep],
                           env=env, check=True, timeout=120)
            samples = range(FRAMES) if hidden else (0, 23, 24, 47)
            with host(exe, env, aep, True, reopen=True) as call:
                compare(verify(call, paths, hidden, samples),
                        [original[f] for f in samples], aep.name)
        if args.aerender:
            frames = after_effects(args.aerender.resolve(strict=True),
                                   project.with_suffix('.aep'), args.template)
            compare(frames, original, 'After Effects')
        else:
            print('AE not checked. Supply --aerender for a native comparison.')


if __name__ == '__main__':
    main()
