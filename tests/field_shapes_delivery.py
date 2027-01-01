"""Reopen the shipped project with its sibling executable in an isolated home."""
import json
import os
from pathlib import Path
import sys
from field_shapes import BASE, FRAMES, difference, digest, host, load, render, state

package, out = map(lambda s:Path(s).resolve(), sys.argv[1:])
out.mkdir(parents=True,exist_ok=False)
raw=package/'验证/实渲'
data=json.loads((raw/'capture.json').read_text('utf8'))
exe=package/'bae.exe'
project=package/'FieldShapes.bae'
assert digest(exe)==data['build']
assert digest(project)==data['projects'][project.stem]
checks={}
with host(exe,dict(os.environ,BAE_HOME=str(out/'home')),project,True,reopen=True) as call:
    assert state(call,data['fx'])==BASE
    for i,f in enumerate(FRAMES):
        pic=render(call,'/comps/FieldShapes',f)
        pic.save(out/f'pack-{i}.png')
        checks[str(i)]=difference(pic,load(raw/f'base-{i}.png'))
assert digest(project)==data['projects'][project.stem]
print(checks)
(out/'delivery.json').write_text(json.dumps(checks,indent=2),'utf8')
assert all(row['peak']==0 for row in checks.values())
