"""Capture first-frame and history deltas separately from same-run seek checks."""
import os
import argparse
import json
import shutil
from pathlib import Path

import numpy as np
from PIL import Image
from field_school import GRAPH, host, render, state, digest, unplug


def check(previous, out, exe):
    out.mkdir(parents=True, exist_ok=False)
    project = out/'FieldSchool.bae'
    shutil.copyfile(previous/project.name, project)
    comp = '/comps/FieldSchool'
    layer = comp+'/layers/School'
    fx = layer+'/effects/Image_Graph'
    env = dict(os.environ, BAE_HOME=str(out/'home'))
    report = dict(build=digest(exe), project=digest(project), checks={})

    def sample(tag, target, local=None):
        im = render(call, comp, 42)
        im.save(out/f'{tag}.png')
        with Image.open(previous/'验证/实渲'/f'{target}-1.png') as image:
            def compare(ref):
                diff = np.abs(np.asarray(im, dtype=int)-np.asarray(ref, dtype=int))
                return [int(diff.max()), int(np.any(diff, axis=2).sum())]
            rec = dict(archive=compare(image))
            if local is not None:
                rec['session'] = compare(local)
        report['checks'][tag] = rec
        print(tag, rec, flush=True)
        return im

    with host(exe, env, project, True, reopen=True) as call:
        assert state(call, fx) == GRAPH
        baseline = sample('open', 'FieldSchool')
        for node in ('rotate', 'opacity'):
            g = unplug(GRAPH, node)
            for i, (action, graph) in enumerate([('apply',g), ('history_undo',GRAPH),
                    ('history_redo',g), ('apply',GRAPH), ('history_undo',g), ('history_redo',GRAPH)]):
                if action == 'apply':
                    call('node_graph_apply',layer=layer,effect=fx,source=json.dumps(graph,ensure_ascii=False))
                else:
                    call(action)
                assert state(call,fx) == graph
                ref = baseline if graph == GRAPH else (None if not i else off)
                image = sample(f'{node}-{i}', 'FieldSchool' if graph == GRAPH else node.title()+'-Off',ref)
                if i == 0:
                    off = image
        render(call,comp,96)
        sample('rewind', 'FieldSchool', baseline)
    assert digest(project) == report['project']
    (out/'history.json').write_text(json.dumps(report,indent=2),'utf8')
    assert all(row.get('session',[0])[0] == 0 for row in report['checks'].values())
    assert all(row['archive'][0] == 0 for row in report['checks'].values())


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('previous',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('--exe',type=Path)
    arg = parser.parse_args()
    check(arg.previous.resolve(),arg.out.resolve(),arg.exe or arg.previous.resolve()/'bae.exe')
