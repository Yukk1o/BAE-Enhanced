"""Exercise typed controls in desktop BAE and compare two plain AEP exports."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

from PIL import Image

from compare_controls import TICKS, delta, host
from effect_nodes import FRAMES, frame, particles, save

# CC Particle Systems II disk IDs in the common Vortex fixture.
COLOR, END, SHAPE, SWITCH = 25, 26, 18, 29
TYPES = {COLOR: 'color', END: 'color', SHAPE: 'int', SWITCH: 'bool'}
ORIGINAL = {
    COLOR: [[1., .94, .61, 1.], [1., .7, .34, 1.], [1., .33, .09, 1.]],
    SHAPE: [1, 2, 1],
    SWITCH: [False, True, False],
}
EDITED = {
    COLOR: [[.07, .61, 1., 1.], [.08, 1., .92, 1.], [.84, .32, 1., 1.]],
    SHAPE: [2, 4, 5],  # 3 is a separator, 4 and 5 must not be renumbered.
    SWITCH: [True, False, True],
}
SOURCE_MATCHES = ['ADBE Color Control', 'ADBE Slider Control', 'ADBE Checkbox Control']
END_COLOR = [.49, .08, .97, 1.]


def attr(number):
    return f'param:{number:04}'


def animate(call, path, number, original_id, levels):
    kind = TYPES[original_id]
    for when, value in zip(FRAMES, levels, strict=True):
        key = dict(value=dict(type=kind, value=value),
                   interp_out='linear' if kind == 'color' else 'hold')
        call('key_set', path=path, attr=attr(number), time=(when + 36) * TICKS // 24, keyframe=key)


def read(call, path, number, frames=FRAMES):
    samples = call('attribute_evaluate', prim=path, attr=attr(number), frames=frames)['values']
    assert [s['frame'] for s in samples] == frames
    return [s['value'] for s in samples]


def check(call, fx, curves, tolerance=1e-6, frames=FRAMES):
    for number, expected in curves.items():
        series = read(call, fx, number, frames)
        assert all(s['type'] == TYPES[number] for s in series), (number, series)
        values = [s['value'] for s in series]
        if number in (COLOR, END):
            for a, b in zip(values, expected, strict=True):
                assert max(abs(x-y) for x, y in zip(a, b, strict=True)) <= tolerance, (a, b)
        else:
            assert values == expected, (number, values, expected)


def check_animation(call, fx, curves, tolerance=1e-6):
    check(call, fx, curves, tolerance)
    # A slider in an AEP must keep the steps of a menu between its keys.
    colors = curves[COLOR]
    halfway = [[(a+b) / 2 for a, b in zip(start, end, strict=True)]
               for start, end in zip(colors[:-1], colors[1:], strict=True)]
    check(call, fx, {COLOR: halfway, SHAPE: curves[SHAPE][:-1], SWITCH: curves[SWITCH][:-1]},
          tolerance, frames=[12, 36])


def compare(a, b, tolerance=0):
    diff = delta(a, b)
    assert max(diff) <= tolerance, diff
    return diff


def exchange_samples(call, comp, fx):
    # Exercise both ends of the animation, including a frame beyond the last key.
    # An opaque solid cannot reveal the checkbox state from pixels alone.
    frames = [10, 58]
    check(call, fx, {SHAPE: [2, 5], SWITCH: [True, True]}, frames=frames)
    return {n: call('render_frame', comp=comp, frame=n, scale=1) for n in frames}


def project_depth(call, comp):
    return call('script_run', active_comp=comp, source='app.project.bitsPerChannel;')['result']


def exchange_deltas(folder, linked, direct):
    results = {}
    for n in (10, 36, 58):
        name = 'linked.png' if n == 36 else f'frame-{n}.png'
        with Image.open(folder / name) as native:
            results[n] = dict(aep_delta=compare(linked[n], direct[n], tolerance=1),
                              round_trip=compare(native, linked[n], tolerance=1))
    return results


def create(call, project):
    # Keep changes in shape and color clearly visible at half resolution.
    parameters = {1: 1.32, 5: 8., 6: 3., 12: .05, 19: .27, 20: .03, 23: .81,
                  END: END_COLOR, 28: 2}
    comp, layer, fx = particles(call, parameters=parameters, speed=[.48, .73, .47])
    for number, levels in ORIGINAL.items():
        animate(call, fx, number, number, levels)
    check_animation(call, fx, ORIGINAL)
    before = frame(call, comp, project.with_name('original.png'))
    ports = {p['param']['id']: p for p in call('effect_node_describe', effect=fx)['ports']}
    assert all(ports[i]['connectable'] and not ports[i]['offset'] for i in TYPES)
    assert ports[SHAPE]['kind']['options'][2:4] == ['(-', 'Shaded Sphere']
    call('effect_node_inputs', effect=fx, inputs=list(TYPES))
    sources = {i: call('effect_node_connect', effect=fx, input=i) for i in ORIGINAL}
    check_animation(call, fx, ORIGINAL)
    for number, source in sources.items():
        assert read(call, fx, number) == read(call, source, 1)
    compare(before, frame(call, comp, project.with_name('neutral.png')), 1)
    # Verify evaluated source and target together. Checking stored keys alone
    # misses a clamp to the three placeholder entries at evaluation time.
    # A separator must fall back to the original shape, not another row.
    for levels, target in [([3, 8, 16], ORIGINAL[SHAPE]), ([4, 5, 21], [4, 5, 21])]:
        animate(call, sources[SHAPE], 1, SHAPE, levels)
        for frames in (FRAMES, [12, 36]):
            assert [s['value'] for s in read(call, sources[SHAPE], 1, frames)] == levels[:len(frames)]
            check(call, fx, {SHAPE: target[:len(frames)]}, frames=frames)
    for number, levels in EDITED.items():
        animate(call, sources[number], 1, number, levels)
    check_animation(call, fx, EDITED)
    # Reusing a color must not replace the second color's stored value.
    call('effect_node_connect', effect=fx, input=END, source=sources[COLOR])
    check(call, fx, {END: EDITED[COLOR]})
    call('effect_node_disconnect', effect=fx, input=END)
    check(call, fx, {END: [END_COLOR] * 3})
    linked = frame(call, comp, project.with_name('linked.png'))
    assert max(delta(before, linked)) > 10
    for when in (58, 10):
        image = call('render_frame', comp=comp, frame=when, scale=1)
        image.save(project.with_name(f'frame-{when}.png'))
    compare(linked, frame(call, comp, project.with_name('seek.png')))
    save(call, comp, project)
    return comp, layer, fx, sources, before, linked


def reopen(call, sample, direct):
    comp, _, fx, sources, before, linked = sample
    catalog = call('effect_node_describe', effect=fx)
    assert [p['id'] for p in catalog['node']['inputs'] if p['link']] == list(ORIGINAL)
    assert len(catalog['sources']) == 3 and all(s['available'] for s in catalog['sources'])
    check_animation(call, fx, EDITED)
    compare(linked, frame(call, comp, direct.with_name('reopened.png')))
    for number in sources:
        call('effect_node_disconnect', effect=fx, input=number)
    check_animation(call, fx, ORIGINAL)
    compare(before, frame(call, comp, direct.with_name('restored.png')))
    call('history_undo')
    check(call, fx, {SWITCH: EDITED[SWITCH]})
    call('history_redo')
    check(call, fx, ORIGINAL)
    call('effect_node_inputs', effect=fx, inputs=[])
    call('effect_remove', effects=list(sources.values()))
    for number, levels in EDITED.items():
        animate(call, fx, number, number, levels)
    check(call, fx, EDITED)
    compare(linked, frame(call, comp, direct.with_name('direct.png')), 1)
    save(call, comp, direct)


def copy_layer(call, sample, destination):
    comp, layer, fx, sources, _, _ = sample
    clone = call('layer_duplicate', layers=[layer])['paths'][0]
    other = fx.replace(layer, clone, 1)
    check(call, other, EDITED)
    for number, source in sources.items():
        animate(call, source.replace(layer, clone, 1), 1, number, ORIGINAL[number])
    check(call, other, ORIGINAL)
    check(call, fx, EDITED)
    save(call, comp, destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True, help='New directory')
    args = parser.parse_args()
    exe = args.enhanced.resolve(strict=True)
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    project, direct = folder / 'Color-Controls.bae', folder / 'Color-Direct.bae'
    with tempfile.TemporaryDirectory() as tmp:
        env = dict(os.environ, BAE_HOME=tmp, BAE_AEX_ONLY_PLUGIN_PATH='1')
        with host(exe, env, project, True) as call:
            sample = create(call, project)
            depth = project_depth(call, sample[0])
        print('Typed values, animation, matching controls and separators passed')
        with host(exe, env, project, True, reopen=True) as call:
            reopen(call, sample, direct)
        with host(exe, env, project, True, reopen=True) as call:
            copy_layer(call, sample, folder / 'Color-Copy.bae')
        print('Copy, reopen, undo, redo, disconnect and direct render passed')
        comp, _, fx, _, _, _ = sample
        images = []
        for source in (project, direct):
            aep = source.with_suffix('.aep')
            subprocess.run([exe, '--safe-mode', 'export-aep', source, '--out', aep],
                           env=env, check=True, timeout=120)
            with host(exe, env, aep, True, reopen=True) as call:
                actual = project_depth(call, comp)
                assert actual == depth, (source.name, depth, actual)
                check_animation(call, fx, EDITED, tolerance=1 / 255 + 1e-5)
                if source == project:
                    code = '''var g=app.project.activeItem.layer("Sparks").property("ADBE Effect Parade");
                        var names=[]; for(var i=1;i<=g.numProperties;i++) names.push(g.property(i).matchName);
                        names;'''
                    names = call('script_run', active_comp=comp, source=code)['result']
                    assert names == ['CC Particle Systems II', *SOURCE_MATCHES], names
                mid = frame(call, comp, source.with_suffix('.aep.png'))
                images.append({36: mid, **exchange_samples(call, comp, fx)})
        exchange = exchange_deltas(folder, *images)
        print('Plain AEP vs direct keys and native vs plain AEP in BAE', exchange)
        print('After Effects and dedicated AEX not tested')
        evidence = dict(frames=FRAMES, midpoints=[12, 36], original=ORIGINAL, edited=EDITED,
                        depth=depth, exchange=exchange, **exchange[36])
        (folder / 'checks.json').write_text(json.dumps(evidence, indent=2) + '\n', encoding='utf8')


if __name__ == '__main__':
    main()
