"""Optional GPU smoke test. Requires Pillow and two BAE builds with stdio MCP."""
import argparse
import base64
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parents[1]
GRAPHS = {p.stem: p for p in sorted((ROOT / 'assets/node-graphs').glob('*.baegraph'))}
GRAPHS['published-gradient'] = ROOT / 'examples/published-gradient.baegraph'
INPUTS = {'image-invert': 'compact-gradient', 'wave': 'ripples', 'uv-mapping': 'ripples'}


def install(args, work, env):
    effects = {}
    for name, path in GRAPHS.items():
        package = work / (name + '.baeplugin')
        cmd = [args.compiler, 'export', path, '-o', package, '--bae', args.bae]
        if name == 'time-mix':
            cmd.extend(['--profile', ROOT / 'examples/time-mix.export.json'])
        result = subprocess.check_output(cmd, env=env, encoding='utf8', timeout=120)
        effects[name] = result.split(' -> ', 1)[0]
        subprocess.run([args.bae, 'plugin', 'install', package, '--json'], env=env,
                       stdout=subprocess.DEVNULL, check=True, timeout=120)
    return effects


class Client:
    def __init__(self, process):
        self.process = process
        self.sequence = 0
        self.send('initialize', dict(protocolVersion='2025-11-25', capabilities={},
                                     clientInfo=dict(name='graph-test', version='1')))
        self.send('notifications/initialized', {}, notify=True)

    def send(self, method, params, notify=False):
        message = dict(jsonrpc='2.0', method=method, params=params)
        if not notify:
            self.sequence += 1
            message['id'] = self.sequence
        self.process.stdin.write(json.dumps(message) + '\n')
        self.process.stdin.flush()
        if not notify:
            response = json.loads(self.process.stdout.readline())
            if 'error' in response:
                raise RuntimeError(response['error'])
            return response['result']

    def call(self, tool, **kwargs):
        result = self.send('tools/call', dict(name=tool, arguments=kwargs))
        if result.get('isError'):
            raise RuntimeError(result['content'][0]['text'])
        if tool == 'stage_describe':
            return result['content'][0]['text']
        if tool == 'render_frame':
            png = next(i for i in result['content'] if i['type'] == 'image')
            return Image.open(io.BytesIO(base64.b64decode(png['data']))).convert('RGBA')
        data = result.get('structuredContent') or json.loads(result['content'][0]['text'])
        return data.get('output', data.get('result', data))


def render(exe, env, effects, linear):
    native = effects is None
    cmd = [exe] + (['--safe-mode'] if native else []) + ['mcp', '--no-autosave', '--name', 'GraphTest']
    images = {}
    with subprocess.Popen(cmd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          encoding='utf8') as process:
        client = Client(process)
        tools = client.send('tools/list', {})['tools']
        if any(t['name'] == 'node_graph_apply' for t in tools) != native:
            raise RuntimeError('Expected one BAE without graph commands and one with them')
        call = client.call
        if linear:
            call('project_set_settings', bit_depth='32', linearize=True, working_space='sRGB IEC61966-2.1')
        for i, name in enumerate(GRAPHS):
            comp = call('comp_create', name=f'Effect{i}', width=960, height=540, fps=30)['path']
            layer = call('layer_create', comp=comp, kind='solid', color=[0, 0, 0, 1], size=[960, 540])['path']
            stack = [INPUTS[name], name] if name in INPUTS else [name]
            for node in stack:
                if native:
                    call('node_graph_apply', layer=layer, source=GRAPHS[node].read_text('utf8'))
                else:
                    call('effect_apply', layers=[layer], match_name=effects[node])
            for frame, scale in [(15, 1), (0, 0.5), (30, 0.25)]:
                images[name, frame] = call('render_frame', comp=comp, frame=frame, scale=scale)
        process.stdin.close()
    if process.returncode:
        raise RuntimeError(f'MCP host exited with {process.returncode}')
    return images


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ['compiler', 'bae', 'enhanced']:
        parser.add_argument('--' + arg, required=True, type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as directory:
        work = Path(directory)
        env = dict(os.environ, BAE_HOME=str(work / 'host'), BAE_AEX_ONLY_PLUGIN_PATH='1')
        native_env = dict(env, BAE_HOME=str(work / 'native'))
        effects = install(args, work, env)
        for linear in (False, True):
            reference = render(args.enhanced, native_env, None, linear)
            actual = render(args.bae, env, effects, linear)
            for key, image in reference.items():
                if image.size != actual[key].size:
                    raise AssertionError(f'{key} size mismatch')
                diff = ImageChops.difference(image, actual[key])
                delta = [hi for lo, hi in diff.getextrema()]
                print('linear' if linear else 'default', *key, delta)
                if max(delta[:3]) > 1 or delta[3] != 0:
                    raise AssertionError(f'{key} exceeded RGBA tolerance')


if __name__ == '__main__':
    main()
