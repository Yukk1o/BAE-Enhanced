"""Run a single WGSL pass using captured uniforms. No desktop renderer or time cache."""
import argparse
import json
from pathlib import Path
import subprocess
import numpy as np


def replace(src,old,new):
    assert src.count(old)==1,old
    return src.replace(old,new)


def variant(src, mode):
    if mode=='half':
        return src
    src=replace(src,'texture_storage_2d<rgba16float','texture_storage_2d<rgba32float')
    src=replace(src,'fx_stored(c, max(u.store, 1u))','c')
    if mode=='float':
        return src
    src=replace(src,'return graph_output(v33);','return v33;')
    src=replace(src,'var item = curve_item(route,id);','var item = curve_item(route,id);\nlet base = item.angle;')
    return replace(src, 'let src = path_ink(item,pos);', '''
if u32(pos.x)==id && pos.y<5.0 {
    let t = fract(f32(id)/f32(route.count)+route.offset+route.travel-f32(id)*route.stagger);
    var lo=0u;
    var hi=256u;
    for (var i=0u;i<8u;i++) {
        let mid=(lo+hi)/2u;
        if curve_arc[mid]<=t {lo=mid;} else {hi=mid;}
    }
    switch u32(pos.y) {
        case 0u: {return vec4f(item.center*object_size(),item.extent);}
        case 1u: {return vec4f(base,samples.s31,radians(samples.k31*samples.s31),item.angle);}
        case 2u: {return vec4f(cos(item.angle),sin(item.angle),samples.s29,item.ink.a);}
        case 3u: {return vec4f(curve_vertex(lo,route),curve_vertex(hi,route));}
        default: {return vec4f(route.travel,route.stagger,t,f32(lo));}
    }
}
let src = path_ink(item,pos);''')


def audit(folder,mode):
    images = [np.fromfile(folder/f'{i}.raw',dtype='<f2' if mode=='half' else '<f4').reshape(672,1280,4) for i in range(4)]
    first,second=images[:2]
    result={}
    for i,j in [(0,1),(1,2),(1,3)]:
        a,b=images[i],images[j]
        mask=np.any(a!=b,axis=2)
        result[f'{i}-{j}']=dict(changed=int(mask.sum()),max=float(np.abs(a-b).max()))
    if mode=='stages':
        result['stages']={}
        for y,k in enumerate(['center_extent','chord_noise_turn_angle','axis_radial_opacity','endpoints','phase_stride_t_segment']):
            a,b=first[y,:16],second[y,:16]
            result['stages'][k]=dict(first=a.tolist(),second=b.tolist(),diff=np.argwhere(a!=b).tolist())
            print(k,np.argwhere(a!=b).tolist(),a[5],b[5])
    result['points']=[dict(x=x,y=y,rgba=[im[y,x].tolist() for im in images])
                      for x,y in [(1071,215),(1093,256)]]
    if mode=='half':
        rgb=[np.rint(im[:,:,:3].astype(np.float64)*255) for im in images[:2]]
        result['nearest8_xy']=np.argwhere(np.any(rgb[0]!=rgb[1],axis=2))[:,::-1].tolist()
    print(mode,result['0-1'],result['1-2'],result['1-3'],flush=True)
    (folder/'analysis.json').write_text(json.dumps(result,indent=2),'utf8')
    np.savez_compressed(folder/'pixels.npz',**{f'dispatch{i}':x for i,x in enumerate(images)})
    return result


def run(exe,shader,inputs,folder,mode):
    source=variant(shader.read_text('utf8'),mode)
    path=folder.with_suffix('.wgsl')
    with path.open('x',encoding='utf8',newline='\n') as f:
        f.write(source)
    files=[inputs/f'{i:04}.bin' for i in [0,1,1,2]]
    assert files[0].read_bytes()==files[1].read_bytes()
    with folder.with_suffix('.log').open('xb') as log:
        subprocess.run([exe,path,folder,*files],stdout=log,stderr=subprocess.STDOUT,check=True,timeout=90)
    return audit(folder,mode)


if __name__=='__main__':
    p=argparse.ArgumentParser()
    for k in ['exe','shader','inputs','folder']:
        p.add_argument(k,type=Path)
    p.add_argument('mode',choices=['half','float','stages'])
    p.add_argument('--strict',action='store_true')
    args=p.parse_args()
    results=run(args.exe.resolve(),args.shader.resolve(),args.inputs.resolve(),args.folder.resolve(),args.mode)
    if args.strict:
        assert all(results[k]['changed']==0 for k in ['0-1','1-2','1-3']),results
