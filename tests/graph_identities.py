"""Record graph and parameter identities from desktop MCP and test AEP warnings."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

from compare_controls import ROOT, host
from effect_modules import expect_error
from effect_nodes import particles, save
from node_canvas import PARAMETERS


def identity(result):
    return [(p['node'], p['port'], p['id'], p['attr'], p['match_name'])
            for p in result['parameters']]


def probe(exe, out):
    out.mkdir(parents=True)
    env = dict(os.environ, BAE_HOME=str(out / 'home'), BAE_AEX_ONLY_PLUGIN_PATH='1')
    report = {}
    for stem in ('effect-tint', 'stardust-glow'):
        project = out / (stem + '.bae')
        graph = ROOT / 'examples' / (stem + '.baegraph')
        raw = graph.read_text('utf8')
        doc = json.loads(raw)
        with host(exe, env, project, True) as call:
            comp, layer, fx = particles(call, parameters=PARAMETERS)
            data = call('node_graph_apply', layer=layer, source=raw, remember=True)
            image, = data['effects']
            cc = call('effect_node_describe', effect=fx)
            row = report[stem] = dict(
                graph_id=doc['id'], source=str(graph),
                sha256=hashlib.sha256(graph.read_bytes()).hexdigest(), native=data,
                cc=[p for p in cc['ports'] if p['param']['id'] in (1, 10, 18, 25)])
            row['group_rejection'] = expect_error(call, 'effect_node_describe', effect=image)
            original = call('prim_get', path=image)['attributes']
            row['attributes'] = sorted(original)
            row['match_name'] = original['match_name']
            for p in data['parameters']:
                assert p['attr'] in original and p['match_name'] == f"BAE Image Graph-{p['id']:04}"
            for node in doc['nodes']:
                for port in node['operation'].get('inputs', []):
                    if isinstance(port, dict) and 'default' in port:
                        port.update(name='仅改名', english_name='Rename')
            renamed = call('node_graph_apply', layer=layer, effect=image,
                           source=json.dumps(doc, ensure_ascii=False))
            assert identity(renamed) == identity(data)
            row['rename_preserves_ids'] = True
            call('history_undo')
            save(call, comp, project)
        with host(exe, env, project, True, reopen=True) as call:
            attrs = call('prim_get', path=image)['attributes']
            assert all(attrs[p['attr']] == original[p['attr']] for p in data['parameters'])
            row['reopen'] = True
        for lang in ('en', 'zh'):
            aep = out / f'{stem}-{lang}.aep'
            result = subprocess.run([exe, '--safe-mode', 'export-aep', project, '--out', aep],
                                    env=dict(env, BAE_LANG=lang), capture_output=True, timeout=120)
            message = result.stderr.decode('utf8', 'replace')
            row[lang] = dict(code=result.returncode, file=aep.exists(), stderr=message)
            print(stem, identity(data), row[lang], flush=True)
            (out / 'identifiers.json').write_text(json.dumps(report, ensure_ascii=False, indent=2),
                                                  encoding='utf8')
            assert 'WGSL' in message and '.bae' in message
            assert 'ADBE Tint' in message and 'ADBE Glo2' in message
            assert not result.returncode and aep.exists()


if __name__ == '__main__':
    probe(*[Path(p).resolve() for p in sys.argv[1:]])
