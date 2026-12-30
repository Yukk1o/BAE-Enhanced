"""Exercise native WGSL controls and their exported plug-ins via isolated MCP hosts."""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import tomllib
import zipfile

from PIL import ImageChops

from compare_hosts import Client, ROOT

TICKS = 705_600_000
SIZE = (960, 540)
# Each distinct port is changed at a fixed time before its animation is authored.
# Entries are (BAE value type, probe value, values at seconds 0, 2, 4 and 6).
RATE = ('float', 3.5, [1.1, 1.75, 1.25, 2.25])
CASES = {
    'prism-dial': {
        'angle': ('float', 81, [-15, 23, 60, 115]),
        'flip': ('bool', True, [False, True, False, True]),
        'bands': ('int', 3, [1, 2, 3, 2]),
        'rate': RATE,
    },
    'pulse-ports': {
        'rate': RATE,
        'center': ('vec2', [.31, .7], [[.25, .68], [.47, .32], [.72, .51], [.53, .67]]),
        'phase': ('vec3', [2, 4, 0], [[0, 1.7, 3.5], [1, 2.9, 4.1], [3, 4.5, 1.2], [5, 2, 3]]),
        'tint': ('color', [.3, 1, .6, 1], [[.25, .9, 1, 1], [.85, .33, 1, 1],
                                         [1, .63, .21, 1], [.34, .85, 1, 1]]),
    },
}
SAMPLES = [(0, 1), (24, .5), (47, .25), (48, 1), (75, .5), (96, 1), (131, 1)]


@contextmanager
def host(exe, env, path, native, reopen=False):
    cmd = [exe] + (['--safe-mode'] if native else []) + ['mcp', '--no-autosave', '--name', path.stem]
    with subprocess.Popen(cmd + ([path] if reopen else []), env=env, stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, encoding='utf8') as process:
        try:
            client = Client(process)
            if not reopen:
                tools = {t['name'] for t in client.send('tools/list', {})['tools']}
                if ('node_graph_apply' in tools) != native:
                    raise RuntimeError('Use stock BAE for --bae and the native branch for --enhanced')
            yield client.call
        finally:
            process.stdin.close()
    if process.returncode:
        raise subprocess.CalledProcessError(process.returncode, process.args)


def delta(a, b):
    if a.size != b.size:
        raise AssertionError(f'Size mismatch: {a.size} vs {b.size}')
    return [hi for lo, hi in ImageChops.difference(a, b).getextrema()]


def author(exe, env, path, graph, ports, plugin=None, attrs=None):
    native = plugin is None
    with host(exe, env, path, native) as call:
        comp = call('comp_create', name=path.stem, width=SIZE[0], height=SIZE[1], fps=24,
                    duration=6 * TICKS)['path']
        layer = call('layer_create', comp=comp, name=graph.stem, kind='solid',
                     size=list(SIZE), color=[0, 0, 0, 1])['path']
        if native:
            result = call('node_graph_apply', layer=layer, source=graph.read_text('utf8'))
            params = result['parameters']
            attrs = {p['port']: p['attr'] for p in params if p['node'] == 'pulse'}
            if list(attrs) != list(ports) or len(set(attrs.values())) != len(ports):
                raise AssertionError(f'Missing, duplicate or reordered control: {params}')
            for p in params:
                if p['attr'] != f"param:{p['id']:04d}" or not p['name_zh']:
                    raise AssertionError(f'Incomplete control: {p}')
        else:
            result = call('effect_apply', layers=[layer], match_name=plugin)
        effect = result['effects'][0]

        def probe():
            return call('render_frame', comp=comp, frame=24, scale=.25)

        frames = {'baseline': probe()}
        previous = frames['baseline']
        for key, (ty, value, _) in ports.items():
            call('attr_set', path=effect, attr=attrs[key], value=dict(type=ty, value=value))
            current = probe()
            if max(delta(current, previous)[:3]) < 10:
                raise AssertionError(f'{path.stem}: {key} did not drive the shader')
            frames[key] = previous = current

        for key, (ty, _, values) in ports.items():
            interp = 'hold' if ty in ('int', 'bool') else 'linear'
            for n, value in enumerate(values):
                call('key_set', path=effect, attr=attrs[key], time=n * 2 * TICKS,
                     keyframe=dict(value=dict(type=ty, value=value), interp_out=interp))
        before = probe()
        call('attr_set_expression', path=effect, attr=attrs['rate'],
             source='value + 0.35 * Math.sin(time * Math.PI / 2);')
        frames['expression'] = probe()
        if max(delta(before, frames['expression'])[:3]) < 10:
            raise AssertionError(f'{path.stem}: expression had no effect')
        call('script_run', active_comp=comp,
             source='app.project.save(new File(' + json.dumps(path.as_posix()) + '));')
        if not path.is_file():
            raise AssertionError('Missing saved project')

    with host(exe, env, path, native, reopen=True) as call:
        check = call('render_frame', comp=comp, frame=24, scale=.25)
        if max(delta(check, frames['expression'])):
            raise AssertionError(f'{path.stem}: animation changed on reopening')
        for frame, scale in SAMPLES:
            image = call('render_frame', comp=comp, frame=frame, scale=scale)
            if image.size != tuple(round(n * scale) for n in SIZE):
                raise AssertionError(f'Unexpected resolution {image.size}')
            frames[str(frame)] = image
    return attrs, frames


def check_aep(exe, env, path, match, attrs, expected):
    """Measure BAE's own .aep writer and reader with the plug-in actually loaded."""
    comp = '/comps/' + path.stem
    saved = path.with_suffix('.aep')

    def check(call):
        desc = call('stage_describe', root=comp, detail='full', max_chars=60000)
        if f'match_name: "{match}"' not in desc:
            raise AssertionError(f'{path.stem}: missing effect {match}')
        for port, attr in attrs.items():
            marker = f'{attr}: 4 keys f0..f144'
            if port == 'rate':
                marker += ' expr "value + 0.35'
            if desc.count(marker) != 1:
                raise AssertionError(f'{path.stem}: missing or duplicated animation on {port}')

    with host(exe, env, path, False, reopen=True) as call:
        check(call)
        call('script_run', active_comp=comp,
             source='app.project.save(new File(' + json.dumps(saved.as_posix()) + '));')
    if not saved.is_file():
        raise AssertionError('Missing saved .aep')
    with host(exe, env, saved, False, reopen=True) as call:
        check(call)
        for frame, scale in SAMPLES:
            restored = call('render_frame', comp=comp, frame=frame, scale=scale)
            diff = delta(expected[str(frame)], restored)
            print(path.stem, '.aep', frame, restored.size, diff)
            if max(diff[:3]) > 1 or diff[3] != 0:
                raise AssertionError(f'{path.stem} frame {frame}: .aep RGBA mismatch')
    return saved


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ['compiler', 'bae', 'enhanced']:
        parser.add_argument('--' + name, type=Path, required=True)
    parser.add_argument('--out', type=Path, help='New folder for verified projects, packages and stills')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder).resolve()
        env = dict(os.environ, BAE_HOME=str(root / 'stock'), BAE_AEX_ONLY_PLUGIN_PATH='1')
        native = dict(env, BAE_HOME=str(root / 'native'))
        files, stills = [], {}
        for name, ports in CASES.items():
            graph = ROOT / 'examples' / (name + '.baegraph')
            title = name.title().replace('-', '')
            package = root / (title + '.baeplugin')
            command = [args.compiler, 'export', graph, '-o', package, '--bae', args.bae,
                       '--profile', ROOT / 'examples' / (name + '.export.json')]
            plugin = subprocess.check_output(command, env=env, encoding='utf8', timeout=120).split(' -> ', 1)[0]
            subprocess.run([args.bae, 'plugin', 'install', package, '--json'], env=env,
                           check=True, stdout=subprocess.DEVNULL, timeout=120)
            a, b = root / (title + '.bae'), root / (title + 'Plugin.bae')
            attrs, expected = author(args.enhanced, native, a, graph, ports)
            # Native projects and standalone plugins have distinct persistent IDs.
            with zipfile.ZipFile(package) as archive:
                manifest = tomllib.loads(archive.read('bae-plugin.toml').decode('utf8'))
            params = manifest['effect'][0]['param']
            if len(plugin) > 31 or not all(1 <= p['id'] <= 9_999_999 for p in params):
                raise AssertionError('Effect or parameter ID is unsafe for .aep')
            published = {port: f"param:{p['id']:04d}" for port, p in zip(ports, params, strict=True)}
            if len(set(published.values())) != len(attrs):
                raise AssertionError('Exported an incomplete control map')
            _, actual = author(args.bae, env, b, graph, ports, plugin, published)
            for key, ref in expected.items():
                diff = delta(ref, actual[key])
                print(title, key, ref.size, diff)
                if max(diff[:3]) > 1 or diff[3] != 0:
                    raise AssertionError(f'{title} {key}: RGBA mismatch')
            saved = check_aep(args.bae, env, b, plugin, published, actual)
            files.extend([graph, package, a, b, saved])
            for frame, scale in SAMPLES:
                if scale == 1:
                    stills[f'{title}-{frame:03d}.png'] = expected[str(frame)]
        if args.out:
            args.out.mkdir(parents=True, exist_ok=False)
            for item in files:
                shutil.copy2(item, args.out / item.name)
            for filename, image in stills.items():
                image.save(args.out / filename)


if __name__ == '__main__':
    main()
