"""Check two real plugin manifests and a stock BAE pair export without loading plugins.

Pass the desktop executable, port_profiles directory, graph_identities directory,
a folder with probe-output.txt and pair.aep from the stock probe, and a new output.
"""
import json
import os
from pathlib import Path
import re
import sys
import tomllib

from compare_controls import host


def verify(exe, profiles, native, fixture, out):
    out.mkdir(parents=True)
    raw = (fixture / 'pair.aep').read_bytes()
    log = (fixture / 'probe-output.txt').read_text('utf-8-sig')
    graph = json.loads((native / 'identifiers.json').read_text('utf8'))
    assert 'PAIR missing both' in log and 'PAIR preflight []' in log
    missing = next(line for line in log.splitlines() if line.startswith('PAIR missing both'))
    assert missing.count('NoPlugIn(') == 2
    expected = {'filter.gain': [1., 4.], 'filter.tint': [[1.]*4, [.25, .5, .75, .5]],
                'glow.gain': [0., 5.]}
    names, records = [], {}
    env = dict(os.environ, BAE_HOME=str(out / 'home'), BAE_AEX_ONLY_PLUGIN_PATH='1')
    with host(exe, env, fixture / 'pair.aep', True, reopen=True) as call:
        for stem in ('effect-tint', 'stardust-glow'):
            manifest = tomllib.loads((profiles / (stem + '.toml')).read_text('utf8'))
            export = json.loads((profiles / (stem + '.export.json')).read_text('utf8'))
            plugin, = manifest['effect']
            assert (export['id'], export['version']) == (manifest['plugin']['id'], manifest['plugin']['version'])
            effect = export['id'] + '/' + plugin['id']
            names.append(effect)
            params = {p['id']: p for p in plugin['param']}
            source = next(line for line in log.splitlines() if line.startswith('pair-source ') and f' {effect} ' in line)
            path = source.split()[1]
            assert f'plugin=Some(String("{export["id"]}"))/Some(String("{export["version"]}"))' in source
            header = f'pair-readback {path} {effect} plugin=None/None\n'
            block = log.split(header, 1)[1].splitlines()[:2*len(params)]
            assert f'pair-no-def {path} {effect} plugin=None/None' in log
            row = call('prim_get', path=path)['attributes']
            assert row['match_name']['value']['value'] == effect
            assert 'plugin:id' not in row and 'plugin:version' not in row
            legacy = log.split(f'{stem}.aep /comps/Vortex/layers/Sparks/effects/Image_Graph BAE Image Graph plugin=None/None\n')[1]
            assert re.findall(r'^  param:(\d+)', '\n'.join(legacy.splitlines()[:6]), re.M) == [f'{n:04}' for n in range(1, 6)]
            for mapping in export['wgsl_ids']:
                node, port, number = (mapping[k] for k in ('node', 'port', 'id'))
                field, = [p for p in graph[stem]['native']['parameters'] if (p['node'], p['port']) == (node, port)]
                attr = f'param:{number:04}'
                match = f'{effect}-{number:04}'
                identity = (path, match, attr)
                assert identity not in records and raw.count(match.encode()) == 2
                assert field['attr'] != attr and field['match_name'].encode() not in raw
                assert params[number]['type'] == field['default']['type']
                assert params[number]['default'] == field['default']['value']
                target = row[attr]
                assert target['key_frames'] == [0, 25]
                keys = [target['keyframes'][str(i)] for i in (0, 705600000)]
                assert all(k['interp_in'] == k['interp_out'] == 'linear' for k in keys)
                values = [k['value']['value'] for k in keys]
                assert values == expected[node + '.' + port]
                line, = [i for i, s in enumerate(block) if s.startswith('  ' + attr + ' ')]
                assert block[line].count('Linear, Linear') == 2
                midpoint = 'Color([0.625, 0.75, 0.875, 0.75])' if port == 'tint' else 'Float(2.5)'
                assert block[line+1].strip() == f'midpoint=Some({midpoint})'
                records[identity] = dict(identity=identity, node=node, port=port, native=field['attr'],
                                         source_plugin=[export['id'], export['version']],
                                         readback_plugin=None, keys=values, stock_midpoint=midpoint)
    assert len(records) == 3 and sum(k[2] == 'param:0101' for k in records) == 2
    assert 'unknown=' + json.dumps(names) in log
    (out / 'exchange.json').write_text(json.dumps(list(records.values()), indent=2), encoding='utf8')
    print('Three parameter identities, six keys, two distinct 0101 controls, stock midpoints and missing plugin checks passed.')


if __name__ == '__main__':
    verify(*(Path(s).resolve() for s in sys.argv[1:]))
