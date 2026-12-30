"""Check ordinary AEP headers and reopened project depth using a saved BAE fixture."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

from compare_controls import host
from effect_controls import project_depth
from effect_nodes import save


def headers(file):
    # Only top-level RIFX chunks. Embedded files can contain the same fourcc.
    data = file.read_bytes()
    assert data[:4] == b'RIFX' and data[8:12] == b'Egg!'
    # The host may append XMP after the RIFX container.
    end = 8 + int.from_bytes(data[4:8], 'big')
    assert 12 <= end <= len(data)
    found = {}
    offset = 12
    while offset < end:
        assert offset + 8 <= end
        kind = data[offset:offset + 4]
        size = int.from_bytes(data[offset + 4:offset + 8], 'big')
        offset += 8
        assert offset + size <= end
        if kind in (b'nhed', b'nnhd'):
            index = 15 if kind == b'nhed' else 24
            assert size > index and kind.decode() not in found
            found[kind.decode()] = (8, 16, 32)[data[offset + index]]
        offset += size + (size & 1)
    assert offset == end and set(found) == {'nhed', 'nnhd'}
    return found


def check_export(exe, env, comp, source, destination, expected):
    assert not destination.exists(), destination
    subprocess.run([exe, '--safe-mode', 'export-aep', source, '--out', destination],
                   env=env, check=True, timeout=120)
    result = headers(destination)
    with host(exe, env, destination, True, reopen=True) as call:
        result['reopened'] = project_depth(call, comp)
    assert set(result.values()) == {expected}, (source, expected, result)
    return result


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--enhanced', required=True, type=Path)
    p.add_argument('--project', type=Path, required=True, help='Color-Controls.bae from effect_controls.py')
    p.add_argument('--out', required=True, type=Path, help='New directory for test copies')
    args = p.parse_args()
    exe = args.enhanced.resolve(strict=True)
    source = args.project.resolve(strict=True)
    before = hashlib.sha256(source.read_bytes()).digest()
    folder = args.out.resolve()
    folder.mkdir(parents=True)
    comp = '/comps/Vortex'
    checks = {}
    with tempfile.TemporaryDirectory() as home:
        env = dict(os.environ, BAE_HOME=home, BAE_AEX_ONLY_PLUGIN_PATH='1')
        for name, bits in [('default', None), ('other-setting', None), ('eight', 8),
                           ('sixteen', 16), ('float', 32)]:
            project = source if name == 'default' else folder / f'{name}.bae'
            with host(exe, env, source, True, reopen=True) as call:
                if bits is not None:
                    # Explicitly author 16 even when it equals the current default.
                    call('script_run', active_comp=comp, source=(
                        f'app.project.bitsPerChannel=8; app.project.bitsPerChannel={bits};'))
                elif name == 'other-setting':
                    enabled = call('script_run', active_comp=comp, source=(
                        'app.project.linearBlending=true; app.project.linearBlending;'))['result']
                    assert enabled is True
                expected = project_depth(call, comp)
                assert expected == (bits or 16), (name, expected)
                if project != source:
                    save(call, comp, project)
            file = folder / f'{name}.aep'
            checks[name] = check_export(exe, env, comp, project, file, expected)
            print(name, checks[name], flush=True)
    assert hashlib.sha256(source.read_bytes()).digest() == before
    (folder / 'depths.json').write_text(json.dumps(checks, indent=2) + '\n', encoding='utf8')


if __name__ == '__main__':
    main()
