"""Use a single saved project without editing it. Change only the first frame requested."""
import argparse
import os
import shutil
from pathlib import Path

from PIL import Image
from curve_divergence import COMP, POINTS, dump, uniforms
from field_curve import MAIN, digest, difference, host, render


def run(exe, package, out, strict):
    out.mkdir(parents=True, exist_ok=False)
    project=out/'FieldCurve.bae'
    shutil.copyfile(package/'FieldCurve.bae', project)
    original=digest(project)
    report=dict(build=digest(exe), project=original, sessions={})
    for first in ([0,96,42] if strict else [96,42]):
        folder=out/str(first)
        folder.mkdir()
        env=dict(os.environ, BAE_HOME=str(out/'home'), BAE_CURVE_TRACE=str(folder))
        session=[]
        report['sessions'][first]=session
        with host(exe,env,project,True,reopen=True) as call:
            for i,f in enumerate([first,0,96,42,0]):
                prior=set(folder.glob('*.bin'))
                im=render(call,COMP,f)
                im.save(folder/f'{i}-frame-{f}.png')
                row=dict(frame=f,rgba=[im.getpixel(p) for p in POINTS], dispatch=[])
                for b in sorted(set(folder.glob('*.bin'))-prior):
                    row['dispatch'].append(dict(file=b.name,payload=digest(b), shader=digest(b.with_suffix('.wgsl')),
                                                uniforms=uniforms(b.read_bytes())))
                for name in [MAIN,'FieldCurve']:
                    j={0:0,42:1,96:2}[f]
                    with Image.open(package/'验证/实渲'/f'{name}-{j}.png') as ref:
                        row[name]=difference(im,ref.convert('RGBA'))
                session.append(row)
                dump(out/'order.json',report)
                print(first,i,f,row[MAIN],len(row['dispatch']),flush=True)
        assert digest(project)==original
    if strict:
        # The archived new-project matrix is the reference, never the old failed reopen.
        failures=[(first,index,row[MAIN]) for first,session in report['sessions'].items()
                  for index,row in enumerate(session) if row[MAIN]['pixels']]
        assert not failures,failures


if __name__=='__main__':
    p=argparse.ArgumentParser()
    for k in ['exe','package','out']:
        p.add_argument(k,type=Path)
    p.add_argument('--strict',action='store_true')
    args=p.parse_args()
    run(args.exe.resolve(),args.package.resolve(),args.out.resolve(),args.strict)
