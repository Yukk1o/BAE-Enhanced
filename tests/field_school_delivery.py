"""Audit packaged evidence. Same-time seek, cross-run and cycle are separate tests."""
import argparse
import hashlib
import json
from pathlib import Path
import zipfile

import numpy as np
from PIL import Image
from field_school_reference import objects, raster


def digest(path):
    with path.open('rb') as handle:
        return hashlib.file_digest(handle, 'sha256').hexdigest()


def audit(folder):
    proof = folder/'验证'
    def load(name):
        return json.loads((proof/name).read_text('utf8'))

    def pixels(key):
        with Image.open(proof/(key+'.png')) as image:
            return np.asarray(image.convert('RGBA'), dtype=int)

    def difference(left, right):
        d = np.abs(left-right)
        return dict(peak=int(d.max()), pixels=int(np.any(d != 0, axis=2).sum()))

    capture = load('实渲/capture.json')
    ref = load('参考/reference.json')
    packed = load('打包检查.json')
    grid = load('旧网格.json')
    assert digest(folder/'bae.exe') == capture['exe']
    assert len(packed['projects']) == 7 and capture['overlap_reopen']
    for name, sha in packed['projects'].items():
        assert digest(folder/name) == sha
        with zipfile.ZipFile(folder/name) as z:
            assert z.testzip() is None
    assert len(capture['projects']) == 6 and len(capture['controls']) == 16
    assert len(ref['cases']) == 63 and ref['max_error'] <= 2
    assert ref['former_grid']['covered'] > 0 and ref['overlap']['reverse_peak'] > 20
    assert all(not any(map(any,p['reopen'])) for p in capture['projects'].values())
    assert len(grid) == 29 and sum(map(len,grid.values())) == 89
    assert not any(any(map(any, frames)) for frames in grid.values())
    rows = {}
    for tag in list(capture['projects']) + ['odd-1','odd-2','odd-4']:
        a,b,c,d = [pixels(f'实渲/{tag}-{i}') for i in range(4)]
        rewind, cycle = difference(b,d), difference(a,c)
        assert rewind['peak'] == 0
        assert cycle['peak'] <= 1
        rows[tag] = dict(rewind=rewind, cycle=cycle)
    direct = pixels('首次直接42')
    back = pixels('从0到42')
    assert np.array_equal(direct,back)
    assert np.array_equal(pixels('数量16'),back)
    twenty = pixels('数量20')
    assert np.max(np.abs(twenty-back)) > 20
    count20 = difference(twenty[:,:,:3],raster(objects(42,count=20)))
    assert count20['peak'] <= 2
    detached = pixels('透明度历史0')
    assert np.max(np.abs(detached-back)) > 20
    for i in range(6):
        assert np.array_equal(pixels(f'透明度历史{i}'),back if i%2 else detached)
    cross = difference(direct,pixels('实渲/FieldSchool-1'))
    assert cross['peak'] <= 1
    return dict(projects=rows, packaged_rewind=difference(direct,back), cross_run=cross,
                packaged_count20_reference=count20, packaged_count16=difference(back,pixels('数量16')),
                packaged_opacity=packed['opacity_history'], development_history=capture['history'],
                original_slot2_expected=[920.10,164.55,16.71], reference_slot2=objects(0)[2],
                grid_frames=sum(map(len,grid.values())), max_error=ref['max_error'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('folder',type=Path)
    args = parser.parse_args()
    print(json.dumps(audit(args.folder),indent=2))
