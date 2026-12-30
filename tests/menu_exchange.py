"""Verify the menu-to-slider boundary in a plain AEP reopened by BAE."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

from compare_controls import TICKS, delta, host
from effect_controls import ORIGINAL, SHAPE, animate, attr, project_depth, read
from effect_nodes import FRAMES, particles, save

PROBES = [0, 12, 24, 36, 48]
VALID = [4, 5, 21]
SEPARATORS = [3, 8, 16]
INVALID = [0, 4.5, 22]


def steps(levels):
    a, b, c = levels
    return [a, a, b, b, c]


def values(call, path, number):
    return [sample['value'] for sample in read(call, path, number, PROBES)]


def change_slider(call, source, levels):
    for when, value in zip(FRAMES, levels, strict=True):
        call('key_set', path=source, attr=attr(1), time=(when + 36) * TICKS // 24,
             keyframe=dict(value=dict(type='float', value=value), interp_out='hold'))
    assert values(call, source, 1) == steps(levels)


def pictures(call, comp):
    return [call('render_frame', comp=comp, frame=n, scale=1) for n in FRAMES]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True, help='New directory')
    args = parser.parse_args()
    exe = args.enhanced.resolve(strict=True)
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    project = folder / 'Menu-Exchange.bae'
    direct = folder / 'Menu-Direct.bae'
    fallback = folder / 'Menu-Original.bae'
    aep = project.with_suffix('.aep')
    result = dict(probes=PROBES)
    with tempfile.TemporaryDirectory() as tmp:
        env = dict(os.environ, BAE_HOME=tmp, BAE_AEX_ONLY_PLUGIN_PATH='1')
        with host(exe, env, project, True) as call:
            comp, layer, effect = particles(call, parameters={19: .27, 20: .03})
            result['depth'] = project_depth(call, comp)
            animate(call, effect, SHAPE, SHAPE, VALID)
            save(call, comp, direct)
            animate(call, effect, SHAPE, SHAPE, ORIGINAL[SHAPE])
            save(call, comp, fallback)
            call('effect_node_inputs', effect=effect, inputs=[SHAPE])
            source = call('effect_node_connect', effect=effect, input=SHAPE)
            animate(call, source, 1, SHAPE, VALID)
            result['dropdown'] = values(call, source, 1)
            result['native'] = values(call, effect, SHAPE)
            save(call, comp, project)
        for file in (project, direct, fallback):
            subprocess.run([exe, '--safe-mode', 'export-aep', file, '--out', file.with_suffix('.aep')],
                           env=env, check=True, timeout=120)
        # Give both hosts the same two expression-free reference projects.
        references = {}
        for file, levels in [(direct, VALID), (fallback, ORIGINAL[SHAPE])]:
            with host(exe, env, file.with_suffix('.aep'), True, reopen=True) as call:
                assert project_depth(call, comp) == result['depth']
                assert len(call('prim_get', path=layer + '/effects')['children']) == 1
                assert values(call, effect, SHAPE) == steps(levels)
                references[file] = pictures(call, comp)
        assert any(max(delta(a, b)) > 1 for a, b in zip(
            references[direct], references[fallback], strict=True
        )), 'The two references must be visually distinct'
        with host(exe, env, aep, True, reopen=True) as call:
            assert project_depth(call, comp) == result['depth']
            parent = layer + '/effects'
            children = call('prim_get', path=parent)['children']
            assert len(children) == 2
            slider = parent + '/' + children[1]
            source = call('prim_get', path=slider)['attributes']
            assert source['match_name']['value']['value'] == 'ADBE Slider Control'
            result['slider'] = values(call, slider, 1)
            for label, levels in [('valid', VALID), ('separators', SEPARATORS), ('invalid', INVALID)]:
                if label != 'valid':
                    change_slider(call, slider, levels)
                result[label] = values(call, effect, SHAPE)
                reference = references[direct if label == 'valid' else fallback]
                result[label + '_delta'] = [
                    delta(a, b) for a, b in zip(reference, pictures(call, comp), strict=True)
                ]
    print(json.dumps(result))
    (folder / 'checks.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
    for label in ('dropdown', 'native', 'slider', 'valid'):
        assert result[label] == steps(VALID), (label, result[label])
    for label in ('separators', 'invalid'):
        assert result[label] == steps(ORIGINAL[SHAPE]), (label, result[label])
    for label in ('valid', 'separators', 'invalid'):
        assert all(max(d) <= 1 for d in result[label + '_delta']), label
    print('PASS menu exchange in BAE. Opening this AEP in After Effects remains a separate check.')


if __name__ == '__main__':
    main()
