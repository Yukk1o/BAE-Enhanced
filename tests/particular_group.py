"""Build and replay folded Particular inputs in an isolated desktop BAE (Pillow)."""
import argparse
from contextlib import contextmanager
from copy import deepcopy
import os
from pathlib import Path
import subprocess

from compare_controls import TICKS, delta
from compare_hosts import Client
from effect_nodes import check, save


INPUTS = {
    146: ('发射量', [100., 600., 100.]),
    11: ('速度', [100., 180., 100.]),
    2: ('寿命', [3., 3., 3.]),
    27: ('大小', [5., 8., 5.]),
}


def attr(number):
    return f'param:{number:04}'


def set_values(call, effect, number, values):
    if len(set(values)) == 1:
        call('attr_set', path=effect, attr=attr(number), value=dict(type='float', value=values[0]))
        return
    for second, value in enumerate(values):
        call('key_set', path=effect, attr=attr(number), time=second * TICKS,
             keyframe=dict(value=dict(type='float', value=value), interp_out='linear'))


def verify(call, effect, peak=600):
    for number, (_, values) in INPUTS.items():
        check(call, effect, attr(number), [100, peak, 100] if number == 146 else values)
    # The auxiliary system has another Particles/sec with a different identity.
    check(call, effect, attr(149), [10, 10, 10])


def group(effect, name):
    node = 'effect:' + effect
    return dict(name=name, members=[node], collapsed=True,
                inputs=[dict(node=node, port=attr(k), name=v[0]) for k, v in INPUTS.items()],
                outputs=[dict(node=node, port='image', name='粒子画面')])


def frames(call, comp, folder, label, reference=None):
    images = {}
    for frame in (0, 24, 48, 24):
        image = call('render_frame', comp=comp, frame=frame, scale=1)
        assert image.size == (640, 360)
        suffix = '-return' if frame in images else ''
        image.save(folder / f'{label}-{frame}{suffix}.png')
        for expected in (reference, images):
            if expected is not None and frame in expected:
                diff = delta(image, expected[frame])
                assert not any(diff), (label, frame, suffix, diff)
        images[frame] = image
    assert max(hi for _, hi in images[24].getextrema()[:3]) > 30, 'Empty preview'
    return images


def edit_group(call, comp, state):
    for edit in ('alias', 'expand', 'ungroup'):
        changed = deepcopy(state)
        if edit == 'alias':
            changed['groups'][0]['inputs'][1]['name'] = '初速度'
        elif edit == 'expand':
            changed['groups'][0]['collapsed'] = False
        else:
            changed['groups'] = []
        call('node_graph_canvas', comp=comp, state=changed)
        assert call('node_graph_canvas', comp=comp) == changed
        for action, expected in [('history_undo', state), ('history_redo', changed),
                                 ('history_undo', state)]:
            call(action)
            assert call('node_graph_canvas', comp=comp) == expected


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('exe', type=Path)
    parser.add_argument('plugin', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    exe = args.exe.resolve(strict=True)
    plugin = args.plugin.resolve(strict=True)
    folder = args.output.resolve()
    folder.mkdir(parents=True)
    env = dict(os.environ, BAE_HOME=str(folder / 'home'), BAE_AEX_ONLY_PLUGIN_PATH='1',
               BAE_AEX_PLUGIN_PATH=str(plugin.parent))
    single, pair = folder / 'P-Folded.bae', folder / 'P-Pair.bae'

    @contextmanager
    def host(project=None):
        command = [exe, 'mcp', '--no-autosave', '--name', 'ParticleGroup']
        if project:
            command.append(project)
        with subprocess.Popen(command, env=env, stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE, encoding='utf8') as proc:
            try:
                yield Client(proc).call
            finally:
                proc.stdin.close()
        assert proc.returncode == 0, proc.returncode

    with host() as call:
        comp = call('comp_create', name='Particle', width=640, height=360,
                    fps=24, duration=3 * TICKS)['path']
        layer = call('layer_create', comp=comp, name='Particles', kind='solid',
                     size=[640, 360], color=[0, 0, 0, 1])['path']
        fx, = call('effect_apply', layers=[layer], match_name='tc Particular')['effects']
        ports = call('effect_node_describe', effect=fx)['ports']
        for number, (_, values) in INPUTS.items():
            key = f'tc Particular-{number:04}'
            port, = [p for p in ports if p['param'].get('match_name') == key]
            assert port['param']['id'] == number and port['kind']['type'] == 'number', port
            assert port['offset'] and port['param']['default']['value'] == values[0], port
            set_values(call, fx, number, values)
        verify(call, fx)
        reference = frames(call, comp, folder, 'native')
        call('effect_node_inputs', effect=fx, inputs=list(INPUTS))
        state = call('node_graph_canvas', comp=comp)
        state.update(compact=['effect:' + fx], groups=[group(fx, 'P 粒子')],
                     positions={f'layer:{layer}': [32, -228], f'effect:{fx}': [381, -228]})
        call('node_graph_canvas', comp=comp, state=state)
        assert call('node_graph_canvas', comp=comp) == state
        frames(call, comp, folder, 'folded', reference)
        edit_group(call, comp, state)
        call('script_run', active_comp=comp, source='app.project.activeItem.time = 1;')
        save(call, comp, single)

    with host(single) as call:
        assert call('node_graph_canvas', comp=comp) == state
        verify(call, fx)
        frames(call, comp, folder, 'reopened', reference)
        ctrl = call('effect_node_connect', effect=fx, input=146)
        set_values(call, ctrl, 1, [100.] * 3)
        check(call, fx, attr(146), [200, 700, 200])
        check(call, fx, attr(11), INPUTS[11][1])
        call('effect_node_disconnect', effect=fx, input=146)
        verify(call, fx)
        assert call('node_graph_canvas', comp=comp)['groups'] == state['groups']
        frames(call, comp, folder, 'detached', reference)

    with host(single) as call:
        copy, = call('layer_duplicate', layers=[layer])['paths']
        call('attr_set', path=copy, attr='name', value=dict(type='string', value='Particles Copy'))
        other = fx.replace(layer, copy, 1)
        set_values(call, other, 146, [100., 300., 100.])
        verify(call, fx)
        verify(call, other, 300)
        canvas = call('node_graph_canvas', comp=comp)
        print('Groups immediately after layer duplication:', len(canvas['groups']), flush=True)
        # Explicitly author both interfaces. Layer duplication can leave only the first one.
        canvas.update(groups=[group(fx, 'P 粒子 · A'), group(other, 'P 粒子 · B')],
                      compact=['effect:' + fx, 'effect:' + other],
                      positions={f'layer:{layer}': [32, -406], f'effect:{fx}': [381, -406],
                                 f'layer:{copy}': [32, -218], f'effect:{other}': [381, -218]})
        call('node_graph_canvas', comp=comp, state=canvas)
        assert call('node_graph_canvas', comp=comp) == canvas
        save(call, comp, pair)
        both = frames(call, comp, folder, 'pair')

    with host(pair) as call:
        assert call('node_graph_canvas', comp=comp) == canvas
        verify(call, fx)
        verify(call, other, 300)
        frames(call, comp, folder, 'reopened-pair', both)
        set_values(call, other, 2, [.2] * 3)
        check(call, other, attr(2), [.2] * 3)
        verify(call, fx)
    print('PASS folded Particular inputs, history, frame replay and independent layers')


if __name__ == '__main__':
    main()
