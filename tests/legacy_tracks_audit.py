"""Offline audit from stored PNG channels and MCP snapshots, no GPU required."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import sys

from PIL import Image


def read(p):
    return json.loads(p.read_text('utf8'))


def bezier(frame, start, end, left, right):
    a, b = left['ease_out'][0], right['ease_in'][0]
    x1, dx2 = a['influence']/100, b['influence']/100
    duration = (end-start)/24
    v0, v3 = left['value']['value'], right['value']['value']
    v1, v2 = v0+a['speed']*duration*x1, v3-b['speed']*duration*dx2

    def at(t, p, q, r, s):
        return (1-t)**3*p + 3*(1-t)**2*t*q + 3*(1-t)*t*t*r + t**3*s

    lo, hi = 0., 1.
    for _ in range(60):
        u = (lo+hi)/2
        if at(u, 0, x1, 1-dx2, 1) < (frame-start)/(end-start):
            lo = u
        else:
            hi = u
    return at((lo+hi)/2, v0, v1, v2, v3)


def audit(folder):
    particle = folder.name == 'Direct-Reference'
    target = 'param:0001' if particle else 'param:2094577169'
    guard = 'param:0018' if particle else 'param:1656472081'
    key = '1764000000' if particle else '1234800000'
    frames = [0, 12, 23, 24, 36, 47, 48] if particle else [0, 18, 36, 42, 60, 84, 96]
    base = read(folder/'base.json')
    edit = read(folder/'edit.json')
    expected = deepcopy(base['attributes'])
    assert expected[target]['keyframes'][key]['value']['value'] == (.81 if particle else .75)
    expected[target]['keyframes'][key]['value']['value'] = .13 if particle else 1.125
    assert edit['attributes'] == expected
    assert set(base['samples']) == set(edit['samples'])
    assert {k for k, v in base['samples'].items() if edit['samples'][k] != v} == {target}
    y = [s['value']['value'] for s in base['samples'][guard]]
    result = dict(protected=[k for k in base['samples'] if k != target],
                  samples_per_track=len(y), compared_frames=frames, equality={}, edits={})
    assert len(y) == frames[-1]+1
    if particle:
        assert y == [2]*24+[4]*24+[5]
        result['hold'] = {i:y[i] for i in (0, 12, 23, 24, 25, 36, 47, 48)}
    else:
        track = base['attributes'][guard]
        keys = track['keyframes']
        result['bezier'] = []
        for start,end in [(0,36), (36,84)]:
            left,right = (keys[str(f*29400000)] for f in (start,end))
            errors = [abs(y[f]-bezier(f,start,end,left,right)) for f in range(start+1,end)]
            assert left['interp_out'] == right['interp_in'] == 'bezier'
            assert y[(start+end)//2] != (y[start]+y[end])/2
            result['bezier'].append(dict(segment=[start,end], interior=len(errors),
                max_abs_reference_error_deg=max(errors), midpoint=y[(start+end)//2],
                chord_midpoint=(y[start]+y[end])/2))

    def rgba(tag, frame):
        with Image.open(folder/f'{tag}-{frame}.png') as im:
            assert im.mode == 'RGBA' and im.size == ((960,540) if particle else (1280,672))
            return im.tobytes()

    matches = {'undo':'base', 'redo':'edit', 'reopen':'edit', 'restore':'base', 'final':'base'}
    if not particle:
        matches['prepared'] = 'base'
    for tag, ref in matches.items():
        assert read(folder/(tag+'.json')) == (base if ref == 'base' else edit)
        for f in frames:
            assert rgba(tag, f) == rgba(ref, f), (folder.name, tag, ref, f)
        result['equality'][tag+'='+ref] = len(frames)
    for f in frames:
        a, b = rgba('base', f), rgba('edit', f)
        result['edits'][f] = sum(x != y for x,y in zip(memoryview(a).cast('I'),memoryview(b).cast('I')))
    assert result['edits'][24 if particle else 42] > 0
    assert not result['edits'][0]
    return result


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Do not run with -O')
    root = Path(sys.argv[1])
    if (root.parent/'files.json').exists():
        for name,digest in read(root.parent/'files.json').items():
            assert hashlib.sha256((root.parent/name).read_bytes()).hexdigest() == digest, name
    print(json.dumps({name:audit(root/name) for name in ('Direct-Reference','FieldShapes')}, indent=2))
