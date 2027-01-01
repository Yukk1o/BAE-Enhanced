"""Freeze predictions from the archived authored keys before launching the host."""
from copy import deepcopy
import json
from pathlib import Path
import sys

from legacy_tracks import BUILD, ROTATION, RADIUS, TICK, rotation_keys, sha, dump
from legacy_tracks_audit import bezier, read

PROJECT = '622e9f52a31f1b741c9f5b9ca68c0bae635c05c96ee3e53794e61a75fde7da48'
SNAPSHOT = '8c172e5e2af0f88cc1cb674de3291f7c89cb7756113adc607cfc1f2ef87b7f1c'
SPEED = {'ease_in': 85, 'ease_out': -100}
MID = str(36*TICK)
FRAMES = [0, 9, 18, 35, 36, 37, 42, 60, 83, 84, 96]
OLD = [0, 18, 36, 42, 60, 84, 96]


def predict():
    result = dict(build=BUILD, project=PROJECT, frames=FRAMES, reference_degrees=1e-9,
                  cases={}, radius=[1-.25*f/42 if f <= 42 else .75+.125*(f-42)/54
                                    for f in range(97)])
    for name in ['base', *SPEED]:
        keys = deepcopy(rotation_keys())
        if name != 'base':
            keys[MID][name][0]['speed'] = SPEED[name]
        vals = []
        for f in range(97):
            if f in (0, 36) or f >= 84:
                value = keys[str(min(f,84)*TICK)]['value']['value']
            else:
                a,b = (0,36) if f < 36 else (36,84)
                value = bezier(f,a,b,keys[str(a*TICK)],keys[str(b*TICK)])
            vals.append(value)
        changed = {'base':[], 'ease_in':list(range(1,36)), 'ease_out':list(range(37,84))}[name]
        if name != 'base':
            assert [f for f,v in enumerate(vals) if v != result['cases']['base']['degrees'][f]] == changed
        result['cases'][name] = dict(keys=keys, degrees=vals, changed=changed)
    return result


def verify(inputs, expected):
    assert sha(inputs/'FieldShapes.bae') == PROJECT and sha(inputs/'base.json') == SNAPSHOT
    assert read(expected) == predict()
    snap = read(inputs/'base.json')
    assert snap['attributes'][ROTATION]['keyframes'] == rotation_keys()
    assert snap['attributes'][RADIUS]['key_frames'] == [0,42,96]
    return snap


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Assertions are required')
    dest = Path(sys.argv[1])
    with dest.open('x', encoding='utf8') as out:
        json.dump(predict(),out,indent=2)
    print(sha(dest))
    for k,v in read(dest)['cases'].items():
        print(k,len(v['changed']),[v['degrees'][i] for i in (18,35,36,37,60)])
