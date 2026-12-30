"""Check one installed Particular via an isolated BAE MCP host. Requires Pillow."""
import argparse
import json
import os
from pathlib import Path
import subprocess

from compare_hosts import Client
from compare_controls import TICKS, delta


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('exe', type=Path)
    parser.add_argument('plugin', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    folder = args.output.resolve()
    folder.mkdir(parents=True)
    plugin = args.plugin.resolve(strict=True)
    env = dict(os.environ, BAE_HOME=str(folder / 'home'), BAE_AEX_ONLY_PLUGIN_PATH='1',
               BAE_AEX_PLUGIN_PATH=str(plugin.parent))
    project = folder / 'Particle.bae'
    for reopen in (False, True):
        command = [args.exe.resolve(strict=True), 'mcp', '--no-autosave', '--name', 'ParticleTest']
        if reopen:
            command.append(project)
        with subprocess.Popen(command, env=env, stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE, encoding='utf8') as proc:
            try:
                client = Client(proc)
                call = client.call
                if not reopen:
                    comp = call('comp_create', name='Particle', width=640, height=360,
                                fps=24, duration=3 * TICKS)['path']
                    layer = call('layer_create', comp=comp, name='Particles', kind='solid',
                                 size=[640, 360], color=[0, 0, 0, 1])['path']
                    fx = call('effect_apply', layers=[layer], match_name='tc Particular')['effects'][0]
                    ports = call('effect_node_describe', effect=fx)['ports']
                    (folder / 'ports.json').write_text(json.dumps(ports, ensure_ascii=False), 'utf8')
                    rate, = [p for p in ports if p['param'].get('match_name') == 'tc Particular-0146']
                    assert rate['param']['id'] == 146 and rate['kind']['type'] == 'number'
                    print('ports', len(ports), rate['param']['name'], flush=True)

                def picture(label):
                    im = call('render_frame', comp=comp, frame=24, scale=1)
                    assert im.size == (640, 360)
                    im.save(folder / (label + '.png'))
                    print(label, im.getextrema(), flush=True)
                    return im

                def read():
                    rows = call('attribute_evaluate', prim=fx, attr='param:0146', frames=[0, 24, 48])
                    values = [row['value']['value'] for row in rows['values']]
                    print('rate', values, flush=True)
                    return values

                if not reopen:
                    assert read() == [100] * 3
                    base = picture('base')
                    for value, label in [(600, 'high'), (100, 'restore')]:
                        call('attr_set', path=fx, attr='param:0146', value=dict(type='float', value=value))
                        assert read() == [value] * 3
                        difference = delta(base, picture(label))
                        print('delta', difference, flush=True)
                        if value == 600:
                            assert max(difference[:3]) > 10
                        else:
                            assert not any(difference)
                    for frame, value in [(0, 100), (24, 600), (48, 100)]:
                        call('key_set', path=fx, attr='param:0146', time=frame * TICKS // 24,
                             keyframe=dict(value=dict(type='float', value=value), interp_out='linear'))
                    assert read() == [100, 600, 100]
                    keyed = picture('keyed')
                    path = json.dumps(project.as_posix())
                    call('script_run', active_comp=comp, source=f'app.project.save(new File({path}));')
                    assert project.is_file()
                else:
                    assert read() == [100, 600, 100]
                    assert not any(delta(keyed, picture('reopened')))
                    print('PASS static change, restore and keyed reopen')
            finally:
                proc.stdin.close()


if __name__ == '__main__':
    main()
