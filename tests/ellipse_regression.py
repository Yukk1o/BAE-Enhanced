"""Open the unchanged wave and prototype deliveries and check every archived frame."""
import json
import os
from pathlib import Path
import sys
from PIL import Image
from field_curve import FRAMES, digest, host, render, difference


def run(exe, reference, out):
    out.mkdir(parents=True, exist_ok=False)
    data=dict(build=digest(exe),projects={},checks={})
    for project in sorted(reference.glob('*.bae')):
        tag=project.stem
        main='FieldCurve' if tag in ('FieldCurve','Chord') else 'FieldShapes'
        before=digest(project)
        data['projects'][tag]=before
        with host(exe,dict(os.environ,BAE_HOME=str(out/('home-'+tag))),project,True,reopen=True) as call:
            images=[]
            for i,frame in enumerate(FRAMES):
                im=render(call,'/comps/'+main,frame)
                images.append(im)
                name=f'{tag}-{i}.png'
                im.save(out/name)
                with Image.open(reference/name) as old:
                    data['checks'][name]=difference(im,old.convert('RGBA'))
            data['checks'][tag+'-seek']=difference(images[1],images[3])
            data['checks'][tag+'-cycle']=difference(images[0],images[2])
        assert digest(project)==before
        print(tag,flush=True)
        (out/'report.json').write_text(json.dumps(data,indent=2),'utf8')
    assert set(data['projects'])=={'FieldCurve','Chord','FieldShapes','Pair','Swap','Same','Direct','Fixed','Unplug'}
    problems={k:v for k,v in data['checks'].items() if v['pixels']}
    print(len(data['checks']),problems,flush=True)
    assert not problems,problems


if __name__=='__main__':
    run(*(Path(k).resolve() for k in sys.argv[1:]))
