"""Offline check of actual commands, authored handles, curves, history and rendered RGBA."""
from copy import deepcopy
from pathlib import Path
import json
import sys

from PIL import Image
from auto_key import CASES, FRAMES, ALL, KEY, MID, ROTATION, RADIUS, BUILD, verify, sha, read
from legacy_tracks import TICK
from legacy_tracks_audit import bezier


def pixels(path):
    with Image.open(path) as im:
        assert im.size==(1280,672) and im.mode=='RGBA'
        return im.tobytes()


def difference(a,b):
    if a==b:
        return 0
    return sum(x!=y for x,y in zip(memoryview(a).cast('I'),memoryview(b).cast('I')))


def at(keys,f):
    if f in (0,36) or f>=84:
        return keys[str(min(f,84)*TICK)]['value']['value']
    a,b = (0,36) if f<36 else (36,84)
    return bezier(f,a,b,keys[str(a*TICK)],keys[str(b*TICK)])


def audit(root,first,control):
    if not __debug__:
        raise RuntimeError('Do not disable assertions')
    if (root/'files.json').exists():
        for p,h in read(root/'files.json').items():
            assert sha(root/p)==h,p
    inputs = root/'inputs'
    verify(inputs,root/'expected.json')
    original = read(inputs/'base.json')
    assert original==read(inputs/'prior-base.json')
    results = {}
    for directory,names in [(first,CASES),(control,['disable','matched_in','matched_out'])]:
        report = read(directory/'report.json')
        assert report['build']==BUILD and report['reference']==sha(root/'expected.json')
        assert not report['failures'] and set(report['cases'])==set(names)
        for name in names:
            sub = directory/name
            data = report['cases'][name]
            assert data['complete'] and sha(sub/'saved/FieldShapes.bae')==data['saved']
            assert data['actions'][0]['undo']['ok'] and data['actions'][1]['redo']['ok']
            assert read(sub/'reply.json')==data['reply']==dict(keys=[KEY])
            assert read(sub/'request.json')==data['request']
            source = (control/'disable' if name.startswith('matched') else
                      first/'enable' if name.startswith('auto_') or name=='disable' else None)
            src = source/'saved/FieldShapes.bae' if source else inputs/'FieldShapes.bae'
            assert sha(sub/'FieldShapes.bae')==sha(src)==data['project']
            base,edit = (read(sub/f'{tag}.json') for tag in ('base','edit'))
            assert base==(read(source/'reopen.json') if source else original)
            attrs = deepcopy(base['attributes'])
            key = attrs[ROTATION]['keyframes'][MID]
            if name=='enable':
                patch = dict(auto_bezier=True)
                key['flags'] = dict(temporal_auto_bezier=True,temporal_continuous=True)
                for side in ('ease_in','ease_out'):
                    key[side] = [dict(speed=15/3.5,influence=100/6)]
                affected = [*range(1,36),*range(37,84)]
            elif name=='disable':
                patch = dict(auto_bezier=False)
                del key['flags']['temporal_auto_bezier']
                affected = []
            else:
                incoming = name.endswith('_in')
                side = 'ease_in' if incoming else 'ease_out'
                key[side][0]['speed'] = 85 if incoming else -100
                patch = {side:key[side]}
                if name.startswith('auto_'):
                    del key['flags']['temporal_auto_bezier']
                affected = list(range(1,36) if incoming else range(37,84))
            assert data['request']==dict(edits=[dict(key=KEY,**patch)])
            assert edit['attributes']==attrs,name
            assert edit['samples'][RADIUS]==original['samples'][RADIUS]
            for track in (ROTATION,RADIUS):
                assert [v['frame'] for v in edit['samples'][track]]==ALL
            y = edit['samples'][ROTATION]
            assert [f for f in ALL if y[f]!=base['samples'][ROTATION][f]]==affected
            errors = [abs(y[f]['value']['value']-at(attrs[ROTATION]['keyframes'],f)) for f in ALL]
            assert max(errors)<1e-9
            r = results[name] = dict(key=key,affected=len(affected),max_error_deg=max(errors),
                                     history_pairs=0,frames={},vs_explicit={},matched_pairs=0)
            for tag,ref in [('undo','base'),('redo','edit'),('reopen','edit')]:
                assert read(sub/f'{tag}.json')==(base if ref=='base' else edit)
                for f in FRAMES:
                    assert pixels(sub/f'{tag}-{f}.png')==pixels(sub/f'{ref}-{f}.png')
                    r['history_pairs'] += 1
            if name.startswith('matched'):
                paired = first/name.replace('matched','auto')
                assert read(paired/'request.json')==data['request']
                assert read(paired/'edit.json')==edit and read(paired/'reopen.json')==edit
            if name.startswith('explicit'):
                suffix = name.split('_')[1]
                assert read(inputs/f'prior-{suffix}.json')==edit
            for f in FRAMES:
                a,b = pixels(sub/f'base-{f}.png'),pixels(sub/f'edit-{f}.png')
                assert a==pixels(source/f'reopen-{f}.png' if source else inputs/f'prior-base-{f}.png')
                n = difference(a,b)
                assert n==data['comparisons'][f'edit@{f}']['pixels'] and bool(n)==(f in affected)
                r['frames'][f]=dict(degrees=y[f]['value']['value'],pixels=n)
                if name.startswith('matched'):
                    assert b==pixels(paired/f'edit-{f}.png')
                    r['matched_pairs'] += 1
                if name.startswith('explicit'):
                    assert b==pixels(inputs/f'prior-{suffix}-{f}.png')
                if name.startswith('auto_'):
                    r['vs_explicit'][f]=difference(b,pixels(first/name.replace('auto','explicit')/f'edit-{f}.png'))
    return results


if __name__=='__main__':
    print(json.dumps(audit(*map(Path,sys.argv[1:])),indent=2))
