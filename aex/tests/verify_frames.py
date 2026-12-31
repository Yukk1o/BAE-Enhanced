"""Verify frames.jsx and the asynchronous frame probe. Pillow is required."""
import argparse
from pathlib import Path

from PIL import Image, ImageChops


SIZE = (640, 360)
CASES = ('fill', 'changed', 'base', 'high', 'restore', 'keyed', 'reopened', 'solo')


def difference(a, b):
    diff = ImageChops.difference(a, b)
    return [high for _, high in diff.getextrema()]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('ae', type=Path)
    parser.add_argument('--bae', type=Path)
    args = parser.parse_args()
    folder = args.ae
    native, jsx = [(folder / name).read_text('utf-8-sig') for name in ('native.txt', 'jsx.txt')]
    assert 'FAIL' not in native + jsx and 'DONE' in jsx
    assert 'StreamSuite7 ' in native
    print(next(line for line in native.splitlines() if line.startswith('StreamSuite7 ')))
    results = {}
    for name in CASES:
        assert 'PASS ' + name in jsx.splitlines()
        if name not in ('fill', 'changed'):
            animated = name in ('keyed', 'reopened', 'solo')
            rate = 600 if name == 'high' or animated else 100
            keys = 3 if animated else 0
            assert f'{name} rate={rate:.6f} keys={keys} ' in native, name
        frames = {}
        solo = name == 'solo'
        stages = ('source', 'after', 'all') if solo else ('source', 'after', 'before', 'last', 'all')
        for stage in stages:
            raw = (folder / f'{name}-{stage}.rgba').read_bytes()
            assert len(raw) == 4 * SIZE[0] * SIZE[1]
            frames[stage] = Image.frombytes('RGBA', SIZE, raw)
        if solo:
            assert not any(difference(frames['after'], frames['all'])), name
            assert not any(difference(frames['after'], results['reopened'])), name
        else:
            assert not any(difference(frames['after'], frames['before'])), name
            assert not any(difference(frames['last'], frames['all'])), name
            assert max(difference(frames['after'], frames['all'])[:3]) > 10, name
        results[name] = frames['after']
        for index, stage in enumerate(('source', 'after') if solo else ('source', 'after', 'all')):
            image = frames[stage]
            image.save(folder / f'{name}-{stage}.png')
            reference = Image.open(folder / f'{name}-ref{index}.png').convert('RGBA')
            assert reference.size == SIZE
            flattened = Image.alpha_composite(Image.new('RGBA', SIZE, 'black'), image)
            d = difference(flattened, reference)
            print(name, stage, 'over black vs reference', d)
            assert not any(d), (name, stage, d)
        if name not in ('fill', 'changed'):
            assert frames['after'].getextrema()[3] == (0, 255), name
            if args.bae:
                case = 'reopened' if solo else name
                reference = Image.open(args.bae / f'{case}.png').convert('RGB')
                assert reference.size == SIZE
                image = Image.alpha_composite(Image.new('RGBA', SIZE, 'black'), frames['after'])
                d = difference(image.convert('RGB'), reference)
                print(name, 'AE vs BAE', d)
                assert max(d) <= 2, (name, d)
    assert max(difference(results['fill'], results['changed'])) > 10
    assert max(difference(results['base'], results['high'])) > 10
    assert not any(difference(results['base'], results['restore']))
    assert max(difference(results['keyed'], results['high'])) > 10
    assert not any(difference(results['keyed'], results['reopened']))
    # Only the effect itself was requested at frame 37. No simultaneous whole-layer request.
    assert 'PASS direct' in jsx.splitlines()
    raw = (folder / 'direct-after.rgba').read_bytes()
    assert len(raw) == 4 * SIZE[0] * SIZE[1]
    direct = Image.frombytes('RGBA', SIZE, raw)
    reference = Image.open(folder / 'direct-ref1.png').convert('RGBA')
    assert reference.size == SIZE
    visible = Image.alpha_composite(Image.new('RGBA', SIZE, 'black'), direct)
    assert not any(difference(visible, reference))
    assert max(difference(direct, results['solo'])) > 10
    assert direct.getextrema()[3] == (0, 255)
    print('PASS isolated frame 37 vs subsequent reference')
    print('PASS same-layer frame boundaries, changes and persistence')


if __name__ == '__main__':
    main()
