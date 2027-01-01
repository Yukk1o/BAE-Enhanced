"""Replay the same captured frame twice and inspect storage and geometry separately."""
import argparse, json, subprocess
from pathlib import Path
import numpy as np
from curve_replay import replace, variant
from curve_divergence import uniforms


def instrument(src):
    src=replace(src,'return graph_output(v31);','return v31;')
    src=replace(src,'var item = path_item(route,id);','var item = path_item(route,id);\nlet base=item.angle;')
    return replace(src,'let src = path_ink(item,pos);','''
if u32(pos.x)==id && pos.y<6.0 {
    let q=4.0*fract(f32(id)/f32(route.count)+route.phase);
    let quadrant = min(3u,u32(q));
    let odd = (quadrant & 1u) != 0u;
    let f = select(fract(q),1.0-fract(q),odd)*64.0;
    let i = min(u32(f),63u);
    let theta = mix(path_arc[i],path_arc[i+1u],f-f32(i));
    switch u32(pos.y) {
        case 0u: {return vec4f(route.phase,q,f,theta);}
        case 1u: {return vec4f(sin(theta),cos(theta),item.center);}
        case 2u: {return vec4f(item.center*object_size(),item.extent);}
        case 3u: {return vec4f(base,samples.s29,samples.k29,item.angle);}
        case 4u: {return vec4f(cos(item.angle),sin(item.angle),samples.s27,item.ink.a);}
        default: {return item.ink;}
    }
}
let src = path_ink(item,pos);''')


def run(exe,trace,header,out,case,change,mode):
    a=trace/case/'direct42/0000.bin'
    b=trace/case/'0to42/0001.bin'
    assert a.read_bytes()==b.read_bytes()
    assert a.with_suffix('.wgsl').read_bytes()==b.with_suffix('.wgsl').read_bytes()
    src=header.read_text('utf8')+a.with_suffix('.wgsl').read_text('utf8')
    if change=='generated':
        graph={'Opacity-Off':'opacity','rotate_off_zero':'rotate'}.get(case,'main')
        body=(trace.parent/'generated'/(graph+'.wgsl')).read_text('utf8')
        assert body.split('struct ObjectSamples')[1]==src.split('struct ObjectSamples')[1]
        src=header.read_text('utf8')+body
    if change in ('freq','both'):
        src=replace(src,'uv*size/max(1.0,size.y)*scale','(uv*size)*(scale/max(1.0,size.y))')
    if change=='radius':
        src=replace(src,'delta*route.radius_scale/full_size','delta*(route.radius_scale/full_size)')
    if change in ('center','both'):
        src=replace(src,'vec2f(0.5)+delta*route.radius_scale/full_size','(0.5*full_size+delta*route.radius_scale)/full_size')
    if change=='inv':
        src=replace(src,'delta*route.radius_scale/full_size','delta*route.radius_scale*(vec2f(1.0)/full_size)')
    if change=='local':
        src=replace(src,'(pos-item.center*object_size())/u.scale','(pos/object_size()-item.center)*(object_size()/u.scale)')
    src=variant(src,'half' if mode=='half' else 'float')
    if mode=='probe':
        src=instrument(src)
    if mode=='tap':
        src=replace(src,'return graph_output(v31);','return v31;')
        src=replace(src,'let src = path_ink(item,pos);',
                    'let src = select(path_ink(item,pos),vec4f(item.center,samples.s29,1.0),pos.y<1.0 && u32(pos.x)==id);')
    out.mkdir(parents=True,exist_ok=False)
    shader=out/'pass.wgsl'
    shader.write_text(src,'utf8')
    with (out/'device.log').open('wb') as log:
        subprocess.run([exe,shader,out/'raw',a,b,b],stdout=log,stderr=subprocess.STDOUT,check=True,timeout=90)
    images=[np.fromfile(out/'raw'/f'{i}.raw','<f2' if mode=='half' else '<f4').reshape(672,1280,4) for i in range(3)]
    x,y,z=images
    def count(x,y):
        return int(np.any(x!=y,axis=2).sum())
    data=dict(case=case,change=change,mode=mode,input=uniforms(a.read_bytes()),
              changed=count(x,y),repeat=count(y,z),max_abs=float(np.abs(x-y).max()))
    if mode=='tap':
        l,r=x[0,:16],y[0,:16]
        data['uv_noise']=dict(first=l.tolist(),second=r.tolist(),changes=np.argwhere(l!=r).tolist())
        print('uv noise',np.argwhere(l!=r).tolist(),flush=True)
    elif mode=='probe':
        data['slots']={}
        for i,name in enumerate(['phase_q_f_theta','sin_cos_uv','center_extent','base_noise_amount_angle','axis_weight_alpha','ink']):
            l,r=x[i,:16],y[i,:16]
            data['slots'][name]=dict(first=l.tolist(),second=r.tolist(),changes=np.argwhere(l!=r).tolist())
            print(name,np.argwhere(l!=r).tolist(),flush=True)
    else:
        pts=np.argwhere(np.any(np.rint(x[:,:,:3].astype(float)*255)!=np.rint(y[:,:,:3].astype(float)*255),axis=2))
        data['nearest8_xy']=pts[:,::-1].tolist()
        ref=json.loads((trace/'report.json').read_text('utf8'))['cases'][case]['order']['points']
        data['desktop_points']=[[u,v,x[v,u].tolist(),y[v,u].tolist()] for u,v,*_ in ref]
        if mode=='half' and change=='old':
            assert data['nearest8_xy']==[p[:2] for p in ref],data['nearest8_xy']
    print(case,change,mode,data['changed'],data['repeat'],data.get('nearest8_xy'),flush=True)
    (out/'results.json').write_text(json.dumps(data,indent=2),'utf8')
    np.savez_compressed(out/'frames.npz',first=x,second=y,repeat=z)
    if change in ('generated','both'):
        assert data['changed']==data['repeat']==0


if __name__=='__main__':
    p=argparse.ArgumentParser()
    for key in ['exe','trace','header','out']:
        p.add_argument(key,type=Path)
    p.add_argument('case')
    p.add_argument('change',choices=['old','center','freq','both','generated','inv','local','radius'])
    p.add_argument('mode',choices=['float','half','probe','tap'])
    run(**vars(p.parse_args()))
