"""Recompute both segments, isolate the middle-key effect, and verify raw RGBA."""
from copy import deepcopy
import json
from pathlib import Path
import sys

from PIL import Image
from legacy_tracks_audit import bezier, read
from neighbor_key import (ALL, BUILD, COMP, FRAMES, MID, MODES, OPS, RADIUS, ROTATION,
                          SOURCE, TICK, delta, sha, validate)


def compare(a, b):
    with Image.open(a) as x, Image.open(b) as y:
        assert x.size == (1280, 672)
        return delta(x, y)


def values(state, attr=ROTATION):
    points = state['samples'][attr]
    assert [p['frame'] for p in points] == ALL
    return [p['value']['value'] for p in points]


def curve(attrs):
    track = attrs[ROTATION]
    keys = track['keyframes']
    start, mid, end = track['key_frames']
    assert (start, mid) == (0, 36)
    result = []
    for f in ALL:
        if f in (0, mid) or f >= end:
            result.append(keys[str(min(f, end)*TICK)]['value']['value'])
        else:
            a, b = (0, mid) if f < mid else (mid, end)
            result.append(bezier(f, a, b, keys[str(a*TICK)], keys[str(b*TICK)]))
    return result


def error(a, b):
    assert len(a) == len(b) == len(ALL)
    return max(abs(x-y) for x, y in zip(a, b))


def audit_case(root, out, mode, op, log):
    sub = out/(mode+'_'+op)
    src = root/'inputs'/mode
    assert log['complete'] and sha(sub/'saved/FieldShapes.bae') == log['saved']
    assert sha(sub/'FieldShapes.bae') == log['project'] == sha(src/'FieldShapes.bae')
    commands = read(sub/'commands.json')
    assert commands == log['commands']
    assert [c['name'] for c in commands] == ['key_edit', 'history_undo', 'history_redo', 'script_run']
    end = 72 if op == 'time' else 84
    angle = -10 if op == 'time' else 20
    patch = dict(time=72*TICK) if op == 'time' else dict(value=dict(type='float', value=20))
    assert commands[0]['params'] == dict(edits=[dict(key=SOURCE, **patch)])
    assert commands[0]['reply'] == dict(keys=[dict(SOURCE, time=end*TICK)])
    assert all(c['reply']['ok'] and c['params'] == {} for c in commands[1:3])
    assert commands[3]['params']['active_comp'] == COMP
    assert commands[3]['params']['source'].endswith('/saved/FieldShapes.bae"));')

    base, edit = (read(sub/f'{tag}.json') for tag in ('base', 'edit'))
    assert base == read(src/'reopen.json')
    frozen = deepcopy(base['attributes'])
    track = frozen[ROTATION]
    assert track['key_frames'] == [0, 36, 84]
    keys = track['keyframes']
    assert [keys[str(f*TICK)]['value']['value'] for f in (0, 36, 84)] == [-25, 60, -10]
    initial = keys[MID]
    flags = dict(temporal_continuous=True)
    if mode == 'auto':
        flags['temporal_auto_bezier'] = True
    assert initial['flags'] == flags
    for side in ('ease_in', 'ease_out'):
        speed = 85 if mode == 'manual' and side == 'ease_in' else 15/3.5
        assert initial[side] == [dict(speed=speed, influence=100/6)]
    track['key_frames'][-1] = end
    last = keys.pop(str(84*TICK))
    last['value']['value'] = angle
    keys[str(end*TICK)] = last
    expected = deepcopy(frozen)
    middle = expected[ROTATION]['keyframes'][MID]
    if mode == 'auto':
        for side in ('ease_in', 'ease_out'):
            middle[side][0]['speed'] = (angle+25)/(end/24)
    assert edit['attributes'] == expected, sub
    a, b = values(base), values(edit)
    r = [1-f*.25/42 if f <= 42 else .75+(f-42)*.125/54 for f in ALL]
    assert edit['samples'][RADIUS] == base['samples'][RADIUS]
    err = dict(base=error(a, curve(base['attributes'])), edit=error(b, curve(expected)),
               radius=error(values(edit, RADIUS), r))
    assert max(err.values()) < 1e-9, err
    changes = [f for f in ALL if a[f] != b[f]]
    assert changes == (list(range(1, 36)) if mode == 'auto' else []) + list(
        range(37, 84 if op == 'time' else 97))
    frozen_curve = curve(frozen)
    result = dict(start=initial, middle=middle, model_error=err, history_pairs=0,
                  changed=changes, frames={}, frozen_curve=frozen_curve,
                  frozen_peak=error(b, frozen_curve))
    for tag, ref in [('undo', 'base'), ('redo', 'edit'), ('reopen', 'edit')]:
        assert read(sub/f'{tag}.json') == (base if ref == 'base' else edit)
        for f in FRAMES:
            d = compare(sub/f'{tag}-{f}.png', sub/f'{ref}-{f}.png')
            assert d == log['comparisons'][f'{tag}@{f}'] and not d['pixels']
            result['history_pairs'] += 1
    for f in FRAMES:
        if f not in (72, 84):
            d = compare(sub/f'base-{f}.png', src/f'reopen-{f}.png')
            assert d == log['comparisons'][f'base@{f}'] and not d['pixels']
        d = compare(sub/f'base-{f}.png', sub/f'edit-{f}.png')
        assert d == log['comparisons'][f'edit@{f}']
        assert bool(d['pixels']) == (f in changes), (sub, f, d)
        result['frames'][str(f)] = dict(base=a[f], edit=b[f], frozen=frozen_curve[f], **d)
    return result


def audit(root, out):
    if not __debug__:
        raise RuntimeError('Assertions required')
    if (root/'files.json').exists():
        for file, digest in read(root/'files.json').items():
            assert sha(root/file) == digest, file
    validate(root)
    assert read(root/'before.json') == read(root/'after.json')
    report = read(out/'report.json')
    assert report['build'] == BUILD and not report['failures']
    assert set(report['cases']) == {m+'_'+op for m in MODES for op in OPS}
    cases, pairs = {}, {}
    for op in OPS:
        auto, fixed, manual = [out/(mode+'_'+op) for mode in MODES]
        for mode in MODES:
            name = mode+'_'+op
            cases[name] = audit_case(root, out, mode, op, report['cases'][name])
        baseline = read(auto/'base.json')
        del baseline['attributes'][ROTATION]['keyframes'][MID]['flags']['temporal_auto_bezier']
        assert baseline == read(fixed/'base.json')
        a, b, c = [values(read(p/'edit.json')) for p in (auto, fixed, manual)]
        assert error(cases['auto_'+op]['frozen_curve'], b) < 1e-9
        assert b[36:] == c[36:]
        end = 72 if op == 'time' else 84
        affected = [f for f in ALL if a[f] != b[f]]
        assert affected == [*range(1, 36), *range(37, end)]
        pairs[op] = dict(affected=affected, frames={}, peak_deg=error(a, b))
        for f in FRAMES:
            assert not compare(auto/f'base-{f}.png', fixed/f'base-{f}.png')['pixels']
            d = compare(auto/f'edit-{f}.png', fixed/f'edit-{f}.png')
            assert bool(d['pixels']) == (f in affected), (op, f, d)
            if f >= 36:
                assert not compare(manual/f'edit-{f}.png', fixed/f'edit-{f}.png')['pixels']
            pairs[op]['frames'][str(f)] = dict(extra_deg=a[f]-b[f], **d)
    return dict(cases=cases, pairs=pairs)


if __name__ == '__main__':
    print(json.dumps(audit(*map(Path, sys.argv[1:])), indent=2))
