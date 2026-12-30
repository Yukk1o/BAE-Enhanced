"""Compare CC Particle Systems II to same-host references after a seek (Pillow)."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

from PIL import Image, ImageChops

from compare_controls import SIZE, TICKS, host
from effect_controls import attr, project_depth, read
from effect_nodes import save


COMP = '/comps/Vortex'
EFFECT = COMP + '/layers/Sparks/effects/CC_Particle_Systems_II'
BLUE, RED = [.07, .61, 1., 1.], [1., 0., 0., 1.]
SINGLE = {'Direct': {}, 'Shape': {18: 4}, 'Color': {25: RED}, 'Speed': {10: .015}}
BURST = ['Base', 'Off', 'High', 'Early', 'Pulse', 'Shape', 'Color', 'Line', 'LinePulse', 'StarPulse']
SCHEDULE = {'single': [36, 10, 24, 48, 60, 84, 36], 'burst': [15, 4, 10, 21, 30, 44, 15]}


def keys(group, case):
    if group == 'single':
        for number, value in SINGLE[case].items():
            yield number, 0, value, 'hold' if number == 18 else 'linear'
        return
    for frame, value in [(-1, 0.), (0, 0. if case == 'Off' else 1.32), (6, 0.)]:
        yield 1, frame, value, 'hold'
    for frame in [0, 12, 18, 24, 48]:
        high = case == 'High' or (case == 'Early' and frame == 0) or (case == 'Pulse' and frame == 12)
        shape = 1 if case in ('Line', 'StarPulse') else 2
        if frame == 12:
            shape = {'Shape': 4, 'LinePulse': 1, 'StarPulse': 2}.get(case, shape)
        yield 10, frame, .98 if high else .48, 'hold'
        yield 18, frame, shape, 'hold'
        yield 25, frame, RED if case == 'Color' and frame == 12 else BLUE, 'hold'


def export(exe, env, project, group, case, path):
    native = path.with_suffix('.bae')
    with host(exe, env, project, True, reopen=True) as call:
        for number, frame, value, interpolation in keys(group, case):
            kind = {18: 'int', 25: 'color'}.get(number, 'float')
            call('key_set', path=EFFECT, attr=attr(number), time=(36 + frame) * TICKS // 24,
                 keyframe=dict(value=dict(type=kind, value=value), interp_out=interpolation))
        save(call, COMP, native)
    subprocess.run([exe, '--safe-mode', 'export-aep', native, '--out', path],
                   env=env, check=True, timeout=120)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def render(exe, env, path, group, case, folder):
    before = digest(path)
    schedule = SCHEDULE[group]
    frames = sorted(set(schedule) | {0, 12, 18, 24, 48})
    with host(exe, env, path, True, reopen=True) as call:
        assert project_depth(call, COMP) == 16, path
        controls = {number: [v['value'] for v in read(call, EFFECT, number, frames)]
                    for number in (1, 10, 18, 25)}
        for number, frame, expected, _ in keys(group, case):
            if frame in frames:
                actual = controls[number][frames.index(frame)]
                error = (max(abs(a - b) for a, b in zip(actual, expected, strict=True))
                         if number == 25 else abs(actual - expected))
                assert error < 1e-6, (case, number, frame, actual, expected)
        for n in schedule:
            image = call('render_frame', comp=COMP, frame=n, scale=1).convert('RGBA')
            assert image.size == SIZE
            dest = folder / f'{case}-{n}.png'
            if dest.exists():
                with Image.open(dest) as previous:
                    assert previous.tobytes() == image.tobytes(), (case, n, 'seek')
            else:
                image.save(dest)
    assert digest(path) == before
    return dict(sha256=before, frames=frames, controls=controls)


def changed(folder, case, ref, n):
    with Image.open(folder / f'{case}-{n}.png') as a, Image.open(folder / f'{ref}-{n}.png') as b:
        channels = ImageChops.difference(a, b).split()
        mask = channels[0]
        for channel in channels[1:]:
            mask = ImageChops.lighter(mask, channel)
        return a.width * a.height - mask.histogram()[0]


def check(folder, group, cases):
    frames = sorted(set(SCHEDULE[group]))
    if group == 'single':
        for name, sample in cases.items():
            for number, values in sample['controls'].items():
                for n, frame in enumerate(sample['frames']):
                    if frame >= 24:
                        assert values[n] == cases['Direct']['controls'][number][n], (name, number, frame)
        comparisons = [(name, 'Direct', 48) for name in SINGLE if name != 'Direct']
    else:
        comparisons = [('Base', 'Off', 30), ('High', 'Base', 30), ('Line', 'Base', 30),
                       ('Early', 'High', 0), ('Pulse', 'Base', 0), ('Shape', 'Base', 0),
                       ('Color', 'Base', 0), ('LinePulse', 'Base', 0), ('StarPulse', 'Line', 0)]
    counts, failures = {}, []
    for case, ref, through in comparisons:
        result = {n: changed(folder, case, ref, n) for n in frames}
        counts[f'{case}-{ref}'] = result
        for n, count in result.items():
            if (count > 0) != (n <= through):
                failures.append((group, case, ref, n, count))
    return dict(samples=cases, changed=counts, failures=failures)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', type=Path, required=True)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--project', type=Path, help='Color-Direct.bae from effect_controls.py')
    source.add_argument('--fixtures', type=Path, help='Saved single/ and burst/ AEP directories')
    parser.add_argument('--out', required=True, type=Path, help='A new output directory')
    args = parser.parse_args()
    exe = args.enhanced.resolve(strict=True)
    out = args.out.resolve()
    out.mkdir(parents=True)
    project = args.project.resolve(strict=True) if args.project else None
    before = digest(project) if project else None
    report = {}
    with tempfile.TemporaryDirectory() as home:
        env = dict(os.environ, BAE_HOME=home, BAE_AEX_ONLY_PLUGIN_PATH='1')
        for group, names in [('single', SINGLE), ('burst', BURST)]:
            dest = out / group
            dest.mkdir()
            cases = {}
            for name in names:
                print(group, name, flush=True)
                if project:
                    path = dest / f'{name}.aep'
                    export(exe, env, project, group, name, path)
                else:
                    path = (args.fixtures / group / f'{name}.aep').resolve(strict=True)
                cases[name] = render(exe, env, path, group, name, dest)
            report[group] = check(dest, group, cases)
    if project:
        assert digest(project) == before
    (out / 'results.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
    failures = [failure for group in report.values() for failure in group['failures']]
    if failures:
        raise SystemExit(f'Unexpected frame comparisons: {failures}')
    print('Particle history checks passed.')


if __name__ == '__main__':
    main()
