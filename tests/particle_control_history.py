"""Verify three linked birth controls before and after a plain AEP export (Pillow)."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

from PIL import Image

from compare_controls import SIZE, TICKS, delta, host
from effect_controls import attr, project_depth, read
from effect_nodes import save
from particle_history import COMP, EFFECT, RED, digest, keys


ORDER = [15, 4, 9, 19, 27, 43, 15]
PROBES = [0, 4, 6, 9, 12, 15, 18, 19, 24, 27, 43, 48]
LATE = {10: .98, 18: 1, 25: RED}


def key(call, path, number, frame, value):
    kind = {int: 'int', float: 'float', list: 'color'}[type(value)]
    call('key_set', path=path, attr=attr(number), time=(frame + 36) * TICKS // 24,
         keyframe=dict(value=dict(type=kind, value=value), interp_out='hold'))


def capture(call, out, label):
    assert project_depth(call, COMP) == 16
    values = {n: [v['value'] for v in read(call, EFFECT, n, PROBES)] for n in (1, 10, 18, 25)}
    for frame in ORDER:
        image = call('render_frame', comp=COMP, frame=frame, scale=1).convert('RGBA')
        assert image.size == SIZE
        path = out / f'{label}-{frame}.png'
        if path.exists():
            with Image.open(path) as previous:
                assert image.tobytes() == previous.tobytes(), (label, frame, 'seek')
        else:
            image.save(path)
    return values


def differences(out, left, right):
    result = {}
    for n in sorted(set(ORDER)):
        with Image.open(out / f'{left}-{n}.png') as a, Image.open(out / f'{right}-{n}.png') as b:
            result[n] = delta(a, b)
    return result


def author(call, out):
    samples = {}
    for number, frame, value, _ in keys('burst', 'Base'):
        key(call, EFFECT, number, frame, value)
    samples['Still'] = capture(call, out, 'Still')
    for n, value in LATE.items():
        key(call, EFFECT, n, 12, value)
    save(call, COMP, out / 'Direct.bae')
    samples['Direct'] = capture(call, out, 'Direct')
    call('effect_node_inputs', effect=EFFECT, inputs=list(LATE))
    sources = {n: call('effect_node_connect', effect=EFFECT, input=n) for n in LATE}
    save(call, COMP, out / 'Linked.bae')
    samples['Linked'] = capture(call, out, 'Linked')
    assert samples['Linked'] == samples['Direct']
    # Velocity adds an offset to the original .48. The other two sources replace the value.
    key(call, sources[10], 1, 12, 0.)
    for n, value in (LATE | {10: .50}).items():
        key(call, sources[n], 1, 0, value)
    save(call, COMP, out / 'Early.bae')
    samples['Early'] = capture(call, out, 'Early')
    for n, value in LATE.items():
        assert samples['Early'][n][0] == samples['Direct'][n][PROBES.index(15)] == value
        first = PROBES.index(12)
        assert samples['Early'][n][first:] == samples['Direct'][n][first:]
    return samples


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--enhanced', type=Path, required=True)
    p.add_argument('--project', type=Path, required=True, help='Color-Direct.bae from effect_controls.py')
    p.add_argument('--out', type=Path, required=True, help='A new test directory')
    args = p.parse_args()
    exe = args.enhanced.resolve(strict=True)
    project = args.project.resolve(strict=True)
    before = digest(project)
    out = args.out.resolve()
    out.mkdir(parents=True)
    pairs = [('Direct', 'Still'), ('Direct', 'Linked'), ('LinkedAEP', 'DirectAEP')]
    hashes = {}
    with tempfile.TemporaryDirectory() as home:
        env = dict(os.environ, BAE_HOME=home, BAE_AEX_ONLY_PLUGIN_PATH='1')
        with host(exe, env, project, True, reopen=True) as call:
            samples = author(call, out)
        for name in ['Direct', 'Linked', 'Early']:
            native = out / (name + '.bae')
            aep = native.with_suffix('.aep')
            subprocess.run([exe, '--safe-mode', 'export-aep', native, '--out', aep],
                           check=True, env=env, timeout=120)
            for path, suffix in [(native, 'Reopen'), (aep, 'AEP')]:
                label = name + suffix
                hashes[path.name] = digest(path)
                with host(exe, env, path, True, reopen=True) as call:
                    samples[label] = capture(call, out, label)
                assert digest(path) == hashes[path.name]
                for number, series in samples[name].items():
                    for value, actual in zip(series, samples[label][number], strict=True):
                        error = (max(abs(x - y) for x, y in zip(value, actual, strict=True))
                                 if number == 25 else abs(value - actual))
                        assert error < 1e-6, (path.name, number, value, actual)
                pairs.append((name, label))
    assert digest(project) == before
    checks = {f'{a}-{b}': differences(out, a, b) for a, b in pairs}
    changed = differences(out, 'Early', 'Linked')
    report = dict(schedule=ORDER, probes=PROBES, samples=samples, comparisons=checks,
                  first_key=changed, sha256=hashes)
    (out / 'checks.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
    assert all(max(row) <= 1 for group in checks.values() for row in group.values()), checks
    assert all(max(changed[n]) > 15 for n in [4, 9, 15, 19, 27]), changed
    assert max(changed[43]) == 0, changed
    print('Linked particle birth controls passed.')


if __name__ == '__main__':
    main()
