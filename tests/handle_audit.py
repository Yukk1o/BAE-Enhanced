"""Recompute the two one-sided edits from saved frames and attributes, without BAE."""
from copy import deepcopy
import json
from pathlib import Path
import sys

from PIL import Image
from handle_reference import FRAMES, OLD, MID, verify
from legacy_tracks import ROTATION, RADIUS, sha
from legacy_tracks_audit import read


def rgba(path):
    with Image.open(path) as image:
        assert image.mode == 'RGBA' and image.size == (1280,672)
        return image.tobytes()


def audit(inputs, expected, evidence):
    if not __debug__:
        raise RuntimeError('Do not run with -O')
    base = verify(inputs, expected)
    plan = read(expected)
    report = read(evidence/'report.json')
    assert not report['failures'] and report['plan'] == sha(expected)
    result = {}
    for side, speed in [('ease_in',85),('ease_out',-100)]:
        sub = evidence/side
        log = report['cases'][side]
        assert log['complete'] and all(sha(sub/p) == h for p,h in log['projects'].items())
        assert log['actions'][1]['undo']['ok'] and log['actions'][2]['redo']['ok']
        edit = read(sub/'edit.json')
        intended = deepcopy(base['attributes'])
        intended[ROTATION]['keyframes'][MID][side][0]['speed'] = speed
        assert edit['attributes'] == intended
        for action,state in [(0,edit),(3,base)]:
            request, = log['actions'][action]['key_edit']
            assert set(request) == {side,'key'} and request['key']['time'] == int(MID)
            assert request['key']['attr'] == ROTATION
            assert request[side] == state['attributes'][ROTATION]['keyframes'][MID][side]
        assert edit['samples'][RADIUS] == base['samples'][RADIUS]
        values = lambda state,k: [s['value']['value'] for s in state['samples'][k]]
        before, after = (values(s, ROTATION) for s in [base,edit])
        assert len(before) == len(after) == len(edit['samples'][RADIUS]) == 97
        assert [x['frame'] for x in edit['samples'][ROTATION]] == list(range(97))
        changed = [i for i in range(97) if before[i] != after[i]]
        assert changed == (list(range(1,36)) if side == 'ease_in' else list(range(37,84)))
        # With fixed influence, the same time parameter u is used before and after.
        # One changed ordinate contributes exactly one cubic Bernstein basis term.
        errors = []
        for i in changed:
            incoming = side == 'ease_in'
            x = i/36 if incoming else (i-36)/48
            c1, c2 = (.47,.77) if incoming else (.21,.47)
            u = x
            for _ in range(12):
                v = 1-u
                err = 3*v*v*u*c1+3*v*u*u*c2+u**3-x
                u -= err/(3*v*v*c1+6*v*u*(c2-c1)+3*u*u*(1-c2))
            shift = (-3*(1-u)*u**2*.23*1.5*(85-7) if incoming
                     else 3*(1-u)**2*u*.21*2*(-100+19))
            errors.append(abs(after[i]-before[i]-shift))
        assert max(errors) < plan['reference_degrees']
        radius_error = max(abs(a-b) for a,b in zip(values(edit,RADIUS),plan['radius'],strict=True))
        assert radius_error < 1e-12
        info = result[side] = dict(affected=[changed[0],changed[-1]], count=len(changed),
            max_delta_error_deg=max(errors), linear_radius_error=radius_error, edits={},
            history_exact=0, prior_exact=0, unchanged_edit_frames=0)
        for tag,ref in [('undo','base'),('redo','edit'),('reopen','edit'),
                        ('restore','base'),('final','base')]:
            assert read(sub/(tag+'.json')) == (base if ref == 'base' else edit)
            for f in FRAMES:
                assert rgba(sub/f'{tag}-{f}.png') == rgba(sub/f'{ref}-{f}.png'), (tag,f)
                info['history_exact'] += 1
        assert read(sub/'base.json') == base
        for f in FRAMES:
            a,b = rgba(sub/f'base-{f}.png'),rgba(sub/f'edit-{f}.png')
            assert a == rgba(evidence/'ease_in'/f'base-{f}.png')
            if f in OLD:
                assert a == rgba(inputs/f'base-{f}.png')
                info['prior_exact'] += 1
            pixels = sum(x != y for x,y in zip(memoryview(a).cast('I'),memoryview(b).cast('I')))
            assert pixels == log['comparisons'][f'edit/base@{f}']['pixels']
            if f not in changed:
                assert not pixels
                info['unchanged_edit_frames'] += 1
            if f == (18 if side == 'ease_in' else 60):
                assert pixels
            info['edits'][f] = dict(before=before[f], after=after[f], pixels=pixels)
    return result


if __name__ == '__main__':
    root, evidence = map(Path,sys.argv[1:])
    if (root/'files.json').exists():
        for p,h in read(root/'files.json').items():
            assert sha(root/p) == h, p
    print(json.dumps(audit(root/'inputs',root/'expected.json',evidence),indent=2))
