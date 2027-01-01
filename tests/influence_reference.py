"""Independent time inversion for item 97. Run before starting the desktop process."""
import json
from pathlib import Path
import sys

from legacy_tracks import BUILD, ROTATION, TICK, rotation_keys, sha
from legacy_tracks_audit import read
from handle_reference import MID, PROJECT, SNAPSHOT

SIDES = {'ease_in':49, 'ease_out':43}
FRAMES = [0,18,35,36,37,60,84,96]


def curve(keys, frame):
    if frame >= 84:
        return dict(u=1., degrees=-10.)
    start,end = (0,36) if frame < 36 else (36,84)
    a,b = (keys[str(f*TICK)] for f in (start,end))
    left,right = a['ease_out'][0],b['ease_in'][0]
    x1,x2 = left['influence']/100,1-right['influence']/100
    y0,y3 = a['value']['value'],b['value']['value']
    dt = (end-start)/24
    y1 = y0+dt*x1*left['speed']
    y2 = y3-dt*(1-x2)*right['speed']
    # Solve normalized cubic time by bisection. Both test polygons are monotone.
    assert 0 < x1 < x2 < 1
    if frame == start:
        return dict(u=0., degrees=y0)
    lo,hi = 0.,1.
    for _ in range(64):
        u = (lo+hi)/2
        v = 1-u
        if 3*v*v*u*x1+3*v*u*u*x2+u**3 < (frame-start)/(end-start):
            lo = u
        else:
            hi = u
    return dict(u=u,degrees=v**3*y0+3*v*v*u*y1+3*v*u*u*y2+u**3*y3)


def predict():
    plan = dict(project=PROJECT,build=BUILD,frames=FRAMES,tolerance_degrees=1e-9,
                radius=[1-.25*f/42 if f <= 42 else .75+.125*(f-42)/54 for f in range(97)],
                mode_hypothesis='Only temporal_continuous changes. Recheck before editing.',cases={})
    for name in ['base',*SIDES]:
        keys = rotation_keys()
        if name in SIDES:
            keys[MID][name][0]['influence'] = SIDES[name]
        values = [curve(keys,f) for f in range(97)]
        changed = {'base':[], 'ease_in':list(range(1,36)), 'ease_out':list(range(37,84))}[name]
        if name in SIDES:
            for field in ('u','degrees'):
                assert [i for i,x in enumerate(values)
                        if x[field] != plan['cases']['base']['values'][i][field]] == changed
        plan['cases'][name] = dict(keys=keys,values=values,changed=changed)
    return plan


def verify(inputs, expected):
    assert sha(inputs/'FieldShapes.bae') == PROJECT and sha(inputs/'base.json') == SNAPSHOT
    assert read(expected) == predict()
    assert read(inputs/'base.json')['attributes'][ROTATION]['keyframes'] == rotation_keys()


if __name__ == '__main__':
    path = Path(sys.argv[1])
    with path.open('x',encoding='utf8') as f:
        json.dump(predict(),f,indent=2)
    print(sha(path))
    for k,v in read(path)['cases'].items():
        print(k,[(i,round(v['values'][i]['u'],7),round(v['values'][i]['degrees'],7))
                 for i in FRAMES[1:6]])
