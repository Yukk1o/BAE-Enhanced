"""Check texture sequencing, editable sources and a plain AEP without third-party effects."""
import argparse
import json
import os
from pathlib import Path
import subprocess

from compare_controls import TICKS, host
from effect_modules import changed_pixels, equal, expect_error
from effect_nodes import save


def render(call, comp, frame=0):
    return call('render_frame', comp=comp, frame=frame, scale=1)


def drawings(call):
    def comp(name):
        return call('comp_create', name=name, width=128, height=128, fps=24,
                    duration=3*TICKS)['path']

    star, ring = comp('Star'), comp('Ring')
    shape = call('shape_add', comp=star, name='Amber', kind='star', points=4, outer_radius=62,
                 inner_radius=20, inner_roundness=18, fill=dict(color=[1., .46, .07, 1.]))['layer']
    call('shape_add', layer=shape, kind='star', points=4, outer_radius=40, inner_radius=12,
         fill=dict(color=[1., .9, .57, 1.]))
    call('shape_add', comp=ring, name='Ice', kind='ellipse', size=[96, 96],
         stroke=dict(color=[.08, .82, 1., 1.], width=18))
    return (star, ring), shape


def verify(call, sources, sequence, folder, label):
    originals = [render(call, src) for src in sources]
    assert changed_pixels(*originals) > 0
    frames = [render(call, sequence, i) for i in range(2)]
    for i, frame in enumerate(frames):
        frame.save(folder / f'{label}-{i}.png')
    return equal(originals, frames)


def run(exe, folder):
    env = dict(os.environ, BAE_HOME=str(folder / 'home'), BAE_AEX_ONLY_PLUGIN_PATH='1')
    path = folder / 'Texture-Sequence.bae'
    result = {}
    with host(exe, env, path, True) as call:
        comp = call('comp_create', name='Drawings', width=640, height=360, fps=24,
                    duration=3*TICKS)['path']
        sources, shape = drawings(call)
        layers = []
        for source, x in zip(sources, [215, 425], strict=True):
            layer = call('layer_create', comp=comp, kind='pre_comp', name=source.rsplit('/', 1)[1],
                         source=source)['path']
            call('attr_set', path=layer, attr='transform:position',
                 value=dict(type='vec3', value=[x, 180, 0]))
            layers.append(layer)
        state = call('node_graph_canvas', comp=comp)
        state['textures'] = layers
        call('node_graph_canvas', comp=comp, state=state)
        reference = render(call, comp)
        reference.save(folder / 'drawings.png')
        params = dict(comp=comp, name='Sprites')
        extra = call('layer_create', comp=comp, kind='solid', name='Other', size=[42, 42],
                     color=[0, 0, 0, 1])['path']
        for invalid in ([layers[0], extra], [layers[0]] * 2):
            expect_error(call, 'node_graph_texture_sequence', **params, layers=invalid)
        call('history_undo')
        assert call('node_graph_canvas', comp=comp) == state
        reversed_pair = call('node_graph_texture_sequence', **params, layers=layers[::-1])
        result['reverse'] = verify(call, sources[::-1], reversed_pair['comp'], folder, 'reverse')
        call('history_undo')
        assert call('node_graph_canvas', comp=comp) == state
        new = call('node_graph_texture_sequence', **params, layers=layers)
        sequence, bank = new['comp'], new['layer']
        extended = call('node_graph_canvas', comp=comp)
        assert extended['textures'] == [*layers, bank]
        call('history_undo')
        assert call('node_graph_canvas', comp=comp) == state
        call('history_redo')
        assert call('node_graph_canvas', comp=comp) == extended
        attrs = call('prim_get', path=bank)['attributes']
        for key, value in [('enabled', False), ('shy', True), ('audio_enabled', False),
                           ('solo', False), ('source', sequence)]:
            assert attrs[key]['value']['value'] == value, key
        result['created'] = verify(call, sources, sequence, folder, 'created')
        assert not changed_pixels(reference, render(call, comp))
        original = render(call, sequence)
        call('attr_set', path=shape + '/contents/Polystar_1/contents/Polystar_Path_1',
             attr='points', value=dict(type='float', value=8.))
        result['edited_pixels'] = changed_pixels(original, render(call, sequence))
        assert result['edited_pixels'] > 0
        call('history_undo')
        assert not changed_pixels(original, render(call, sequence))
        save(call, comp, path)
    with host(exe, env, path, True, reopen=True) as call:
        assert call('node_graph_canvas', comp=comp) == extended
        result['reopen'] = verify(call, sources, sequence, folder, 'reopen')
        assert not changed_pixels(reference, render(call, comp))
    aep = path.with_suffix('.aep')
    subprocess.run([exe, '--safe-mode', 'export-aep', path, '--out', aep],
                   env=env, check=True, timeout=120)
    with host(exe, env, aep, True, reopen=True) as call:
        # Compare the two drawings with the sequence within the same import.
        result['aep_readback'] = verify(call, sources, sequence, folder, 'aep')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    report = run(args.enhanced.resolve(strict=True), folder)
    text = json.dumps(report, indent=2)
    (folder / 'checks.json').write_text(text + '\n', encoding='utf8')
    print(text)


if __name__ == '__main__':
    main()
