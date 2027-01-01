"""Edit copies of the archived v9/v10/v11 desktop graphs. Never save to an input."""
import argparse
import base64
from copy import deepcopy
import hashlib
import json
import os
from pathlib import Path
import shutil
import traceback

from PIL import Image, ImageChops
from compare_controls import TICKS, host


BUILD = '0551115ea16b403826cf9baecea65e82a2760bb4c482c7e82edea0b7513d6514'
FRAMES = [0, 42, 96]
SCALE = 'param:2094577169'
DEGREES = 'param:1656472081'
HEIGHT = 'param:1822781209'
DELAY = 'param:1188990092'
CASES = {
    'FieldSchool': ('School', 9, [(DEGREES, 0), (DEGREES, -32), 'unplug']),
    'FieldCurve': ('Arrows', 10, [(HEIGHT, 0), (DELAY, 0), 'unplug']),
    'FieldShapes': ('Prototypes', 11, ['swap', 'pair']),
}


def dump(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), 'utf8')


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def change(graph, action):
    g = deepcopy(graph)
    wires = g['connections']
    if action == 'unplug':
        wire, = [e for e in wires if e['to'] == dict(node='rotate', port='field')]
        assert wire['from'] == dict(node='noise', port='field')
        wires.remove(wire)
    else:
        slots = {e['to']['port']: e for e in wires if e['to']['node'] == 'list'}
        if action == 'swap':
            a, b = slots['a'], slots['b']
            a['from'], b['from'] = b['from'], a['from']
        elif action == 'pair':
            node, = [n for n in g['nodes'] if n['id'] == 'list']
            assert node['operation']['count'] == 3
            node['operation']['count'] = 2
            wires.remove(slots['c'])
        else:
            assert action == 'no-b'
            wires.remove(slots['b'])
    return g


def diff(a, b):
    assert a.size == b.size == (1280, 672) and a.mode == b.mode == 'RGBA'
    bands = ImageChops.difference(a, b).split()
    mask = bands[0]
    for band in bands[1:]:
        mask = ImageChops.lighter(mask, band)
    return dict(pixels=1280*672-mask.histogram()[0], peak=mask.getextrema()[1])


def check_case(exe, src, name, out, report):
    layer_name, version, edits = CASES[name]
    comp = '/comps/'+name
    layer = comp+'/layers/'+layer_name
    fx = layer+'/effects/Image_Graph'
    folder = out/name
    folder.mkdir()
    project = folder/(name+'.bae')
    saved = folder/'edited'/project.name
    restored = folder/'restored'/project.name
    shutil.copyfile(src, project)
    data = report['cases'][name] = dict(input=sha(src), fx=fx, actions=[], captures={}, checks={})
    frames = {}
    snapshots = {}

    def record(**entry):
        data['actions'].append(entry)
        dump(out/'report.json', report)

    def open_copy(path, tag):
        return host(exe, dict(os.environ, BAE_HOME=str(folder/('home-'+tag)),
                              BAE_AEX_ONLY_PLUGIN_PATH='1', BAE_AEX_PLUGIN_PATH=str(out/'empty')),
                    path, True, reopen=True)

    def compare(key, current, expected, different=False):
        delta = diff(current, expected)
        data['checks'][key] = dict(**delta, expect='changed' if different else 'exact')
        assert (delta['pixels'] > 0) == different, (key, delta)

    def capture(tag, match=None, keyed=True, all_frames=False):
        record(capture=tag)
        attrs = call('prim_get', path=fx)['attributes']
        graph = json.loads(base64.b64decode(attrs.pop('state')['value']['value']))
        values = {k:v for k,v in attrs.items() if k.startswith('param:')}
        curve = call('attribute_evaluate', prim=fx, attr=SCALE, frames=[0,21,42,69,96])['values']
        snap = snapshots[tag] = dict(graph=graph, attributes=attrs, evaluated=curve)
        dump(folder/(tag+'.json'), snap)
        data['captures'][tag] = dict(graph=sha(folder/(tag+'.json')), controls=len(values),
                                     keyed=[k for k,v in values.items() if v.get('keyframes')])
        assert graph['format_version'] == version
        if keyed:
            assert values[SCALE] == snapshots['keyed']['attributes'][SCALE]
            assert [s['value']['value'] for s in curve] == [1, .875, .75, .8125, .875]
            assert values[SCALE]['key_frames'] == FRAMES
            keys = values[SCALE]['keyframes']
            assert set(keys) == {str(i*TICKS//24) for i in FRAMES}
            for key in keys.values():
                assert key['interp_in'] == key['interp_out'] == 'linear'
        if match:
            expected = snapshots[match]
            mismatches = [k for k in snap if snap[k] != expected[k]]
            if mismatches:
                data['attribute_diff'] = [k for k in attrs.keys() | expected['attributes'].keys()
                    if attrs.get(k) != expected['attributes'].get(k)]
            assert not mismatches, (tag, match, mismatches, data.get('attribute_diff'))
        frames[tag] = {}
        for f in (FRAMES if all_frames else [42]):
            im = call('render_frame', comp=comp, frame=f, scale=1)
            im.save(folder/f'{tag}-{f}.png')
            frames[tag][f] = im
            if match:
                compare(f'{tag}={match}@{f}', im, frames[match][f])
        dump(out/'report.json', report)
        return snap

    def apply_graph(g):
        return call('node_graph_apply', layer=layer, effect=fx, source=json.dumps(g,ensure_ascii=False))

    def reject(tag, current):
        invalid = change(snapshots[current]['graph'], 'no-b')
        dump(folder/(tag+'.baegraph'), invalid)
        try:
            apply_graph(invalid)
        except RuntimeError as error:
            record(rejected=tag, message=str(error))
            assert 'MissingInput' in str(error) and 'list.b' in str(error)
        else:
            raise AssertionError('Missing list.b was accepted')
        capture(tag, current)

    def apply_edit(label, previous, action, restoring=False):
        start = snapshots[previous]
        before = start['graph']
        expected = deepcopy(start['attributes'])
        if isinstance(action, tuple):
            attr, number = action
            value = dict(type='float', value=number)
            expected[attr]['value'] = value
            record(edit=label, attr=attr, value=number)
            call('attr_set', path=fx, attr=attr, value=value)
            intended = before
        else:
            intended = snapshots['original']['graph'] if restoring else change(before, action)
            record(edit=label, graph=action)
            response = apply_graph(intended)
            assert response['effects'] == [fx]
            ids = {p['node']+'.'+p['port']:p['attr'] for p in response['parameters']}
            data.setdefault('controls', {})[label] = ids
            assert ids['route.radius_scale'] == SCALE and ids['settings.degrees'] == DEGREES
        trial = capture(label, all_frames=True)
        assert trial['graph'] == intended
        for k, value in expected.items():
            if k in snapshots['original']['attributes']:
                assert trial['attributes'].get(k) == value, (label,k,trial['attributes'].get(k),value)
        compare(label+'-effective', frames[label][42], frames[previous][42], True)
        if name == 'FieldShapes' and not restoring:
            reject(label+'-reject-undo', label)
        record(undo=label, result=call('history_undo'))
        capture(label+'-undo', previous, all_frames=True)
        if name == 'FieldShapes' and not restoring:
            reject(label+'-reject-redo', previous)
        record(redo=label, result=call('history_redo'))
        capture(label+'-redo', label, all_frames=True)
        print(name, label, data['checks'][label+'-effective']['pixels'], flush=True)
        return label

    def save_as(path):
        path.parent.mkdir()
        record(save=path.relative_to(folder).as_posix())
        call('script_run', active_comp=comp,
             source='app.project.save(new File('+json.dumps(path.as_posix())+'));')
        assert path.is_file() and path.stat().st_size
        return sha(path)

    with open_copy(project,'start') as call:
        orig = capture('original', keyed=False, all_frames=True)
        assert orig['attributes'][SCALE]['value']['value'] == 1
        assert 'keyframes' not in orig['attributes'][SCALE]
        assert orig['attributes'][DEGREES]['value']['value'] == 32
        for f, value in zip(FRAMES,[1,.75,.875],strict=True):
            call('key_set',path=fx,attr=SCALE,time=f*TICKS//24,
                 keyframe=dict(value=dict(type='float',value=value),interp_out='linear'))
        keyed = capture('keyed', all_frames=True)
        assert keyed['graph'] == orig['graph']
        compare('keys-effective',frames['keyed'][42],frames['original'][42],True)
        prev = 'keyed'
        for i, edit in enumerate(edits):
            prev = apply_edit('edit-'+str(i+1),prev,edit)
        data['saved'] = save_as(saved)
    with open_copy(saved,'saved') as call:
        capture('reopened',prev,all_frames=True)
        prev = apply_edit('reconnect','reopened','original-wires',True)
        for edit in reversed(edits):
            if isinstance(edit, tuple):
                attr = edit[0]
                number = orig['attributes'][attr]['value']['value']
                if snapshots[prev]['attributes'][attr]['value']['value'] != number:
                    prev = apply_edit('restore-'+attr.split(':')[1], prev, (attr,number), True)
        capture('keys-preserved','keyed',all_frames=True)
        call('attr_set_animated',path=fx,attr=SCALE,animated=False,time=0)
        capture('restored','original',keyed=False,all_frames=True)
        data['restored'] = save_as(restored)
    with open_copy(restored,'restored') as call:
        capture('restored-open','original',keyed=False,all_frames=True)
    assert sha(project)==sha(src)==data['input'] and sha(saved)==data['saved'] and sha(restored)==data['restored']
    record(complete=True)


def run(exe, inputs, out, cases):
    assert sha(exe) == BUILD
    out.mkdir(parents=True,exist_ok=False)
    def hashes():
        return {k:sha(inputs/(k+'.bae')) for k in cases}
    report=dict(build=BUILD, before=hashes(), cases={}, failures={})
    dump(out/'report.json',report)
    for name in cases:
        try:
            check_case(exe,inputs/(name+'.bae'),name,out,report)
        except Exception:
            failure=traceback.format_exc()
            report['failures'][name]=failure
            (out/(name+'-failure.txt')).write_text(failure,'utf8')
            print(failure,flush=True)
        finally:
            report['after']=hashes()
            dump(out/'report.json',report)
            assert report['before']==report['after'] and sha(exe)==BUILD
    assert not report['failures'],list(report['failures'])


if __name__=='__main__':
    p=argparse.ArgumentParser()
    for k in ['exe','inputs','out']:
        p.add_argument(k,type=Path)
    p.add_argument('--case',choices=CASES,action='append')
    args=p.parse_args()
    run(args.exe.resolve(), args.inputs.resolve(), args.out.resolve(), args.case or list(CASES))
