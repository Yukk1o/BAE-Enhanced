"""Fit the measured edge coverage to a rigid rotation and translation differential."""
import json
from pathlib import Path
import sys
import numpy as np


def fit(folder):
    samples=np.load(folder/'float-dynamic/pixels.npz')
    one,two=[samples[k].astype(float) for k in ['dispatch0','dispatch1']]
    probe=json.loads((folder/'stages/analysis.json').read_text())['stages']
    centers=np.array(probe['center_extent']['second'])
    out={}
    y,x=np.nonzero(one[:,:,3]!=two[:,:,3])
    nearest=np.argmin([(x+.5-cx)**2+(y+.5-cy)**2 for cx,cy,_,_ in centers],axis=0)
    for index in np.unique(nearest):
        cx,cy,w,h=centers[index]
        co,si,_,opacity=probe['axis_radial_opacity']['second'][index]
        xx,yy=x[nearest==index],y[nearest==index]
        dx,dy=xx+.5-cx,yy+.5-cy
        u,v=co*dx+si*dy,-si*dx+co*dy
        distances=np.array([w+u,h-abs(v),(w-u-2*abs(v))/np.sqrt(5)])
        face=distances.argmin(axis=0)
        du=np.array([1,0,-1/np.sqrt(5)])[face]
        dv=np.sign(v)*np.array([0,-1,-2/np.sqrt(5)])[face]
        J=np.stack([-du*co+dv*si, -du*si-dv*co, du*v-dv*u],axis=1)
        delta=(one[yy,xx,3]-two[yy,xx,3])/opacity
        model=np.linalg.lstsq(J,delta,rcond=None)[0]
        residual=delta-J@model
        rot=np.linalg.lstsq(J[:,2:3],delta,rcond=None)[0][0]
        rotation_residual=delta-J[:,2]*rot
        out[int(index)]=dict(pixels=len(xx),delta_xy_radians=model.tolist(),
            residual_rms=float(np.sqrt(np.mean(residual**2))),rotation_only_radians=float(rot),
            rotation_explained=float(1-np.sum(rotation_residual**2)/np.sum(delta**2)))
    print(out)
    (folder/'edge-fit.json').write_text(json.dumps(out,indent=2),'utf8')


if __name__=='__main__':
    fit(Path(sys.argv[1]))
