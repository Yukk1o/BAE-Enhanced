"""Build camera-driven native and plugin projects in isolated BAE homes."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from PIL import ImageChops

from compare_hosts import Client, ROOT

GRAPH = ROOT / 'examples/camera-halo.baegraph'
TICKS = 705_600_000
FRAMES = (0, 48, 96, 144)


def make_project(exe, env, path, plugin=None):
    cmd = [exe] + ([] if plugin else ['--safe-mode']) + ['mcp', '--no-autosave', '--name', path.stem]
    with subprocess.Popen(cmd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          encoding='utf8') as process:
        try:
            client = Client(process)
            has_graphs = any(t['name'] == 'node_graph_apply'
                             for t in client.send('tools/list', {})['tools'])
            if has_graphs != (plugin is None):
                raise RuntimeError('Use BAE without the graph editor for --bae and the native branch for --enhanced')
            call = client.call
            comp = call('comp_create', name=path.stem, width=960, height=640, fps=24,
                        duration=8 * TICKS)['path']
            layer = call('layer_create', comp=comp, name='Halo', kind='solid',
                         size=[960, 640], color=[0, 0, 0, 1])['path']
            if plugin:
                result = call('effect_apply', layers=[layer], match_name=plugin)
            else:
                result = call('node_graph_apply', layer=layer, source=GRAPH.read_text('utf8'))
            effect = result['effects'][0]
            target = call('layer_create', comp=comp, name='Beacon', kind='null')['path']
            call('layer_set_attr', layers=[target], attr='three_d', value=dict(type='bool', value=True))
            call('attr_set', path=target, attr='transform:position',
                 value=dict(type='vec3', value=[480, 320, 650]))
            camera = call('layer_create', comp=comp, kind='camera', name='Camera',
                          camera=dict(camera_type='two_node', zoom=1200),
                          point_of_interest=[480, 320, 0], position_3d=[50, 320, -1200])['path']
            for second, x, y, zoom in [(0, 50, 200, 840), (2, 480, 620, 1280), (4, 910, 160, 1590),
                                       (6, 480, 60, 1060), (8, 50, 200, 840)]:
                for attr, ty, v in [('transform:position', 'vec3', [x, y, -1200]),
                                    ('camera:zoom', 'float', zoom)]:
                    call('key_set', path=camera, attr=attr, time=second * TICKS,
                         keyframe=dict(value=dict(type=ty, value=v)))
            # The effect operates on a 2D layer exactly filling the comp. Its
            # points and the camera projection are in the same pixel space.
            point = 'var p = thisComp.layer("Beacon").toComp([0,0,0]); '
            call('attr_set_expression', path=effect, attr='param:0003', source=point + '[p[0], p[1]];')
            call('attr_set_expression', path=effect, attr='param:0004',
                 source=point + '[p[0] + thisComp.activeCamera.zoom * 0.16, p[1]];')
            call('script_run', active_comp=comp,
                 source='app.project.save(new File(' + json.dumps(path.as_posix()) + '));')
            if not path.exists():
                raise RuntimeError('BAE did not save the camera project')
        finally:
            process.stdin.close()

    # Reopen to catch missing expressions and parameter IDs after persistence.
    with subprocess.Popen(cmd + [path], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          encoding='utf8') as process:
        try:
            call = Client(process).call
            return [call('render_frame', comp=comp, frame=i, scale=1) for i in FRAMES]
        finally:
            process.stdin.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ['compiler', 'bae', 'enhanced']:
        parser.add_argument('--' + name, type=Path, required=True)
    parser.add_argument('--out', type=Path, help='New folder to keep both projects and the plugin')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder).resolve()
        env = dict(os.environ, BAE_HOME=str(root / 'stock'), BAE_AEX_ONLY_PLUGIN_PATH='1')
        native = dict(env, BAE_HOME=str(root / 'native'))
        package = root / 'CameraHalo.baeplugin'
        command = [args.compiler, 'export', GRAPH, '-o', package, '--bae', args.bae,
                   '--id', 'com.yukk1o.camerahalo']
        plugin = subprocess.check_output(command, env=env, encoding='utf8', timeout=120).split(' -> ', 1)[0]
        subprocess.run([args.bae, 'plugin', 'install', package, '--json'], env=env,
                       check=True, stdout=subprocess.DEVNULL, timeout=120)
        a, b = root / 'CameraHalo.bae', root / 'CameraPlugin.bae'
        expected = make_project(args.enhanced, native, a)
        actual = make_project(args.bae, env, b, plugin)
        centers, radii = set(), set()
        for n, ref, test in zip(FRAMES, expected, actual):
            # Avoid a false pass if both hosts rendered an unbound, static halo.
            bounds = ref.getchannel('B').point(lambda x: 255 if x > 192 else 0).getbbox()
            if not bounds or ref.size != test.size:
                raise AssertionError(f'Frame {n}: missing halo or size mismatch')
            left, top, right, bottom = bounds
            centers.add(((left + right) // 2, (top + bottom) // 2))
            radii.add((right - left) // 2)
            delta = [hi for lo, hi in ImageChops.difference(ref, test).getextrema()]
            print(n, bounds, delta)
            if max(delta[:3]) > 1 or delta[3] != 0:
                raise AssertionError(f'Frame {n}: RGBA mismatch')
        if len(centers) != len(FRAMES) or len(radii) != len(FRAMES):
            raise AssertionError('Camera position and zoom must both affect the graph')
        if args.out:
            args.out.mkdir(parents=True, exist_ok=False)
            for item in [a, b, package, GRAPH]:
                shutil.copy2(item, args.out / item.name)


if __name__ == '__main__':
    main()
