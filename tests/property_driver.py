"""Optional property-link experiment for the desktop enhanced host (requires Pillow)."""
import argparse
import json
import os
from pathlib import Path
import tempfile

from compare_controls import ROOT, SIZE, TICKS, delta, host


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--enhanced', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path, help='New directory for a sample and frames')
    args = parser.parse_args()
    exe = args.enhanced.resolve(strict=True)
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    project = folder / 'Tidal-Driver.bae'
    graph = ROOT / 'examples' / 'tidal-light.baegraph'
    samples = [*range(0, 144, 12), 143]
    with tempfile.TemporaryDirectory() as home:
        env = dict(os.environ, BAE_HOME=home, BAE_AEX_ONLY_PLUGIN_PATH='1')
        with host(exe, env, project, True) as call:
            comp = call('comp_create', name='Tidal Driver', width=SIZE[0], height=SIZE[1],
                        fps=24, duration=6 * TICKS)['path']

            def layer(name):
                return call('layer_create', comp=comp, name=name, kind='solid',
                            size=list(SIZE), color=[0, 0, 0, 1])['path']

            driver, ring = layer('Driver'), layer('Ring')
            result = call('node_graph_apply', layer=ring, source=graph.read_text('utf8'))
            effect = result['effects'][0]
            params = {(p['node'], p['port']): p['attr'] for p in result['parameters']}
            radius, gain = params['orbit', 'radius'], params['light', 'gain']
            opacity = 'transform:opacity'

            def key(path, attr, second, value):
                call('key_set', path=path, attr=attr, time=second * TICKS,
                     keyframe=dict(value=dict(type='float', value=value), interp_out='linear'))

            for second in range(7):
                key(driver, opacity, second, 100 * (second % 2))
            for second, value in [(0, .245), (2, .285), (4, .232), (6, .245)]:
                key(effect, radius, second, value)

            def values(client):
                def series(prim, attr):
                    read = client('attribute_evaluate', prim=prim, attr=attr, frames=samples)
                    assert [v['frame'] for v in read['values']] == samples
                    return [v['value']['value'] for v in read['values']]
                return dict(driver=series(driver, opacity), radius=series(effect, radius),
                            gain=series(effect, gain))

            def keys(client):
                return client('prim_get', path=effect)['attributes'][radius]['keyframes']

            def still(client):
                return client('render_frame', comp=comp, frame=24, scale=1)

            original, authored = values(call), keys(call)
            assert len(authored) == 4
            before = still(call)
            source = 'thisComp.layer("Driver").transform.opacity'
            items = [dict(path=effect, attr=attr, enabled=True,
                          source=f'value + linear({source}, 0, 100, {low}, {high});')
                     for attr, low, high in [(radius, -.04, .06), (gain, -.45, .95)]]
            call('attr_set_expressions', items=items)
            driven = values(call)
            for i, amount in enumerate(driven['driver']):
                for attr, offset, slope in [('radius', -.04, .1), ('gain', -.45, 1.4)]:
                    expected = original[attr][i] + offset + slope * amount / 100
                    assert abs(driven[attr][i] - expected) < 1e-5
            call('history_undo')
            assert values(call) == original
            call('history_redo')
            assert values(call) == driven and keys(call) == authored
            # A failed second binding must also leave the first one alone.
            try:
                call('attr_set_expressions', items=[{**items[0], 'source': 'value;'},
                     {**items[1], 'path': comp + '/layers/Deleted'}])
            except RuntimeError as error:
                assert 'Deleted' in str(error), error
            else:
                raise AssertionError('Missing target accepted')
            assert values(call) == driven
            after = still(call)
            assert max(delta(before, after)[:3]) > 30
            call('script_run', active_comp=comp, source='app.project.save(new File('
                 + json.dumps(project.as_posix()) + '));')
            assert project.is_file()

        with host(exe, env, project, True, reopen=True) as call:
            assert values(call) == driven and keys(call) == authored
            assert max(delta(still(call), after)) == 0

    before.save(folder / 'before.png')
    after.save(folder / 'driven.png')
    (folder / 'values.json').write_text(json.dumps(dict(frames=samples, before=original,
                                        after=driven), indent=2), encoding='utf8')
    print('Property links, keys, undo, rollback and saved frame OK')


if __name__ == '__main__':
    main()
