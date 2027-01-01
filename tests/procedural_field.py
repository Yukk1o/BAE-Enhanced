"""Exercise the portable field graph in a real BAE desktop process."""
import argparse
import json
import os
from pathlib import Path

from compare_controls import ROOT, SIZE, TICKS, delta, host
from effect_nodes import save

GRAPH = ROOT / 'examples' / 'procedural-field.baegraph'
FRAMES = (0, 24, 48, 24)


def render(call, comp, frame, scale=1):
    return call('render_frame', comp=comp, frame=frame, scale=scale).convert('RGBA')


def controls(call, effect, fields):
    return {key: call('attribute_evaluate', prim=effect, attr=attr,
                      frames=[0, 24, 48])['values'] for key, attr in fields.items()}


def check_copy(call, layer, effect, fields, original):
    duplicate, = call('layer_duplicate', layers=[layer])['paths']
    other = effect.replace(layer, duplicate, 1)
    assert other != effect and controls(call, other, fields) == original
    call('key_set', path=other, attr=fields['ring.peak'], time=TICKS,
         keyframe=dict(value=dict(type='float', value=0.16), interp_out='linear'))
    changed = controls(call, other, fields)
    assert [v['value']['value'] for v in changed['ring.peak']] == [0.28, 0.16, 0.32]
    assert controls(call, effect, fields) == original
    call('history_undo')
    assert controls(call, other, fields) == original
    call('history_redo')
    assert controls(call, other, fields) == changed
    assert controls(call, effect, fields) == original
    return other, changed


def check(exe, out):
    out.mkdir(parents=True, exist_ok=False)
    env = dict(os.environ, BAE_HOME=str(out / 'home'), BAE_AEX_ONLY_PLUGIN_PATH='1',
               BAE_AEX_PLUGIN_PATH=str(out / 'empty'))
    project = out / 'Wave-Field.bae'
    independent = out / 'Independent.bae'
    report = {'frames': FRAMES}
    with host(exe, env, project, True) as call:
        comp = call('comp_create', name='Wave Field', width=SIZE[0], height=SIZE[1],
                    fps=24, duration=3 * TICKS)['path']
        layer = call('layer_create', comp=comp, name='Field', kind='solid',
                     size=list(SIZE), color=[0, 0, 0, 1])['path']
        result = call('node_graph_apply', layer=layer, source=GRAPH.read_text('utf8'))
        effect, = result['effects']
        fields = {p['node'] + '.' + p['port']: p['attr'] for p in result['parameters']}
        assert len(set(fields.values())) == len(fields) == 11, fields
        report['fields'] = fields
        base = render(call, comp, 24)
        call('attr_set', path=effect, attr=fields['random.seed'],
             value={'type': 'float', 'value': 83})
        report['seed_delta'] = delta(base, render(call, comp, 24))
        assert max(report['seed_delta'][:3]) > 16
        call('history_undo')
        assert not any(delta(base, render(call, comp, 24)))
        for second, radius in enumerate([0.28, 0.42, 0.32]):
            call('key_set', path=effect, attr=fields['ring.peak'], time=second * TICKS,
                 keyframe=dict(value=dict(type='float', value=radius), interp_out='linear'))
        report['controls'] = controls(call, effect, fields)
        frames = [render(call, comp, frame) for frame in FRAMES]
        report['seek'] = delta(frames[1], frames[3])
        assert not any(report['seek'])
        assert all(max(delta(a, b)[:3]) > 32 for a, b in zip(frames, frames[1:]))
        assert max(delta(base, frames[1])[:3]) > 16
        for frame, pic in zip(FRAMES[:3], frames):
            pic.save(out / f'field-{frame}.png')
        save(call, comp, project)
        report['saved'] = [delta(pic, render(call, comp, frame))
                           for pic, frame in zip(frames, FRAMES, strict=True)]
    with host(exe, env, project, True, reopen=True) as call:
        assert controls(call, effect, fields) == report['controls']
        report['reopen'] = [delta(pic, render(call, comp, frame))
                            for pic, frame in zip(frames, FRAMES, strict=True)]
        report['scaled_seek'] = {}
        for scale in (0.5, 0.25):
            reduced = [render(call, comp, f, scale) for f in FRAMES]
            assert all(pic.size == tuple(int(n * scale) for n in SIZE) for pic in reduced)
            assert max(delta(reduced[0], reduced[1])[:3]) > 32
            diff = delta(reduced[1], reduced[3])
            assert not any(diff)
            report['scaled_seek'][str(scale)] = dict(size=reduced[0].size, delta=diff)
        other, changed = check_copy(call, layer, effect, fields, report['controls'])
        save(call, comp, independent)
    with host(exe, env, independent, True, reopen=True) as call:
        assert controls(call, effect, fields) == report['controls']
        assert controls(call, other, fields) == changed
        report['duplicate_peak'] = changed['ring.peak']
    (out / 'checks.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    print(json.dumps({k: v for k, v in report.items() if k != 'controls'}))
    assert all(not any(channels) for channels in report['saved'] + report['reopen'])


if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('--enhanced', required=True, type=Path)
    args.add_argument('--out', required=True, type=Path)
    opts = args.parse_args()
    check(opts.enhanced.resolve(), opts.out.resolve())
