"""Capture the actual localized node panel through BAE's headless smoke interface."""
import argparse
import os
import subprocess
from pathlib import Path
from PIL import Image


def click(x,y):
    p=f'{x},{y}'
    return f'{p}|{p},down|{p},up|||||||'


def capture(exe,project,out,position):
    out.mkdir(parents=True,exist_ok=False)
    select='smoke.select{"layers":["/comps/FieldCurve/layers/Arrows"]}|smoke.time{"frame":42}'
    size='1600x1000'
    events=click(1556,983)
    if position:
        events+=click(*position)
    bmp=out/'panel.bmp'
    env=dict(os.environ,BAE_HOME=str(out/'home'),BAE_LANG='zh',
             BAE_SMOKE_SCREENSHOT=str(bmp),BAE_SMOKE_INVOKE=select,
             BAE_SMOKE_PANELS='node_graph@'+size,BAE_SMOKE_SIZE=size,
             BAE_SMOKE_POINTER='|||'+events+'||||||||||')
    with (out/'panel.log').open('wb') as log:
        subprocess.run([exe,'--safe-mode','--headless','--smoke-test','105',project],
                       cwd=exe.parent,env=env,stdout=log,stderr=subprocess.STDOUT,
                       timeout=120,check=True,creationflags=subprocess.CREATE_NO_WINDOW)
    Image.open(bmp).convert('RGB').save(out/'panel.png')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    for key in ['exe','project','out']:
        parser.add_argument(key,type=Path)
    parser.add_argument('--select',type=int,nargs=2)
    args=parser.parse_args()
    capture(args.exe.resolve(),args.project.resolve(),args.out.resolve(),args.select)
