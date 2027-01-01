"""Recheck snapshots, raw RGBA and the time inverse without running BAE."""
from copy import deepcopy
import json
from pathlib import Path
import sys

from PIL import Image
from handle_reference import MID, OLD, PROJECT
from influence_reference import FRAMES, verify
from legacy_tracks import ROTATION, RADIUS, sha
from legacy_tracks_audit import read

STAGES = {'undo':'base', 'redo':'edit', 'reopen':'edit', 'restore':'base', 'final':'base'}
NAMES = ['mode','explicit_in','explicit_out','continuous_in','continuous_out']


def rgba(p):
    with Image.open(p) as im:
        assert im.size == (1280,672) and im.mode == 'RGBA'
        return im.tobytes()


def solve(f, incoming, outgoing):
    # Solve in seconds using Newton iterations and evaluate via de Casteljau.
    if f >= 84:
        return 1.,-10.
    if f < 36:
        t,x,y = f/24,[0,.705,1.5-1.5*incoming,1.5],[-25,-25+12*.705,60-7*1.5*incoming,60]
    else:
        t,x,y = (f-36)/24,[0,2*outgoing,.94,2],[60,60-19*2*outgoing,-10+4*1.06,-10]
    u = t/x[3]
    def evaluate(points):
        while len(points)>1:
            points = [a+u*(b-a) for a,b in zip(points,points[1:])]
        return points[0]
    dx = [3*(b-a) for a,b in zip(x,x[1:])]
    for _ in range(12):
        u -= (evaluate(x)-t)/evaluate(dx)
    assert abs(evaluate(x)-t) < 1e-13
    return u,evaluate(y)


def audit(root, evidence):
    if not __debug__:
        raise RuntimeError('Do not disable assertions')
    if (root/'files.json').exists():
        for p,h in read(root/'files.json').items():
            assert sha(root/p) == h,p
    inputs = root/'inputs'
    expected = root/'expected.json'
    verify(inputs,expected)
    plan = read(expected)
    log = read(evidence/'report.json')
    assert log['plan'] == sha(expected) and not log['failures']
    prior = read(inputs/'base.json')
    result = {}
    for name in NAMES:
        folder = evidence/name
        mode = name == 'mode'
        continuous = name.startswith('continuous')
        incoming = name.endswith('_in')
        side = 'ease_in' if incoming else 'ease_out'
        target = 'base' if mode else side
        info = log['cases'][name]
        assert info['complete'] and all(sha(folder/k)==h for k,h in info['projects'].items())
        assert info['source'] == (sha(evidence/'mode/enabled/FieldShapes.bae') if continuous else PROJECT)
        base,edit = (read(folder/(tag+'.json')) for tag in ('base','edit'))
        assert base == (read(evidence/'mode/reopen.json') if continuous else prior)
        expected_attrs = deepcopy(base['attributes'])
        key = expected_attrs[ROTATION]['keyframes'][MID]
        if mode:
            key['flags'] = {'temporal_continuous':True}
        else:
            key[side][0]['influence'] = 49 if incoming else 43
        assert edit['attributes'] == expected_attrs and base['samples'][RADIUS] == edit['samples'][RADIUS]
        assert info['actions'][1]['undo']['ok'] and info['actions'][2]['redo']['ok']
        for idx,state in [(0,edit),(3,base)]:
            command, = info['actions'][idx]['key_edit']
            assert command['key']['attr'] == ROTATION and command['key']['time'] == int(MID)
            assert {k:v for k,v in command.items() if k!='key'} == (
                {'continuous':idx==0} if mode else {side:state['attributes'][ROTATION]['keyframes'][MID][side]})

        for s in (base,edit):
            for k in (ROTATION,RADIUS):
                assert [v['frame'] for v in s['samples'][k]] == list(range(97))
        def values(state,attr):
            return [v['value']['value'] for v in state['samples'][attr]]
        before,after = values(base,ROTATION),values(edit,ROTATION)
        changed = [i for i in range(97) if before[i] != after[i]]
        assert changed == plan['cases'][target]['changed']
        checks = [solve(f,.49 if target=='ease_in' else .23,.43 if target=='ease_out' else .21)
                  for f in range(97)]
        u_error = max(abs(v[0]-plan['cases'][target]['values'][i]['u']) for i,v in enumerate(checks))
        degree_error = max(abs(v[1]-after[i]) for i,v in enumerate(checks))
        radius_error = max(abs(v-plan['radius'][i]) for i,v in enumerate(values(edit,RADIUS)))
        assert u_error < 1e-12 and degree_error < plan['tolerance_degrees'] and radius_error < 1e-12
        record = result[name] = dict(changed_count=len(changed),changed_range=([min(changed),max(changed)]
            if changed else []),max_u_error=u_error,max_deg_error=degree_error,max_radius_error=radius_error,
            history_pairs=0,render={},prior_pairs=0,continuous_pairs=0)
        for tag,ref in STAGES.items():
            assert read(folder/(tag+'.json')) == (base if ref=='base' else edit)
            for f in FRAMES:
                assert rgba(folder/f'{tag}-{f}.png') == rgba(folder/f'{ref}-{f}.png'),(name,tag,f)
                record['history_pairs'] += 1
        if continuous:
            plain = evidence/name.replace('continuous','explicit')
            assert edit['samples'] == read(plain/'edit.json')['samples']
        for f in FRAMES:
            a,b = rgba(folder/f'base-{f}.png'),rgba(folder/f'edit-{f}.png')
            assert a == rgba(evidence/'mode'/f'base-{f}.png')
            if f in OLD:
                assert a == rgba(inputs/f'base-{f}.png')
                record['prior_pairs'] += 1
            if continuous:
                assert b == rgba(plain/f'edit-{f}.png')
                record['continuous_pairs'] += 1
            n = sum(x!=y for x,y in zip(memoryview(a).cast('I'),memoryview(b).cast('I')))
            assert n == info['comparisons'][f'edit@{f}']['pixels']
            assert bool(n) == (f in changed), (name,f,n)
            record['render'][f] = dict(pixels=n,degrees=after[f],u=checks[f][0])
    return result


if __name__ == '__main__':
    print(json.dumps(audit(*map(Path,sys.argv[1:])),indent=2))
