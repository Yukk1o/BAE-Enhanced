"""Join the desktop, shader replay, and per-slot evidence without replacing raw failures."""
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from ellipse_order import EXPECTED, diff
from field_curve import digest


def load(p):
    return json.loads(p.read_text('utf8'))


def image(p):
    with Image.open(p) as im:
        return im.convert('RGBA')


def sheet(t,rows,out):
    canvas=Image.new('RGB',(1380,810),'#101823')
    draw=ImageDraw.Draw(canvas)
    def text(x,y,msg,size=22,color='#edf3fb',bold=False):
        font=ImageFont.truetype('C:/Windows/Fonts/msyh'+('bd' if bold else '')+'.ttc',size)
        draw.text((x,y),msg,font=font,fill=color)
    text(42,30,'椭圆首画顺序对照',36,bold=True)
    text(44,94,'第 42 帧  ·  接线零幅  ·  1280 × 672  ·  DX12',22,'#9ab3ca')
    text(770,98,'旧版差点的实际通道值',22,bold=True)
    preview=image(t/'fixed/item72_zero_0/direct42/0-42.png').convert('RGB')
    canvas.paste(preview.resize((672,353),Image.Resampling.LANCZOS),(42,152))
    for x,y,*_ in rows:
        u,v=42+(x+.5)*.525,152+(y+.5)*.525
        draw.ellipse((u-6,v-6,u+6,v+6),outline='#ffa35f',width=2)
    text(44,527,'橙圈标示旧版的 7 个差点，近邻点可能重叠。',19,'#ffb173')
    text(44,562,'表内顺序均为直接渲染 42 帧 → 先渲染 0 帧再渲染 42 帧。',18,'#9ab3ca')
    for x,label in [(770,'坐标'),(960,'通道'),(1050,'修复前'),(1210,'修复后')]:
        text(x,154,label,19,'#9ab3ca')
    for i,(x,y,a,b,c,d) in enumerate(rows):
        k,=[j for j in range(4) if a[j]!=b[j]]
        v=212+54*i
        draw.line((770,v-13,1330,v-13),fill='#2c3b4e')
        text(770,v,f'{x}, {y}')
        text(960,v,'RGBA'[k])
        text(1050,v,f'{a[k]} → {b[k]}',22,'#ffb173')
        text(1210,v,f'{c[k]} → {d[k]}',22,'#77dfbf')
    draw.line((42,643,1330,643),fill='#354760',width=2)
    for i,((name,count),label) in enumerate(zip(EXPECTED.items(),['零幅接线','零幅断线','主图 +32°','透明度断线','负角 −32°'])):
        x=44+262*i
        text(x,670,label,20,'#9ab3ca')
        text(x,712,f'{count} → 0 像素',28,'#77dfbf',True)
    canvas.save(out/'points.png')


def run(t,out):
    out.mkdir(exist_ok=True,parents=True)
    reports={k:load(t/k/'report.json') for k in ['before','trace','fixed','regression-result']}
    assert all(not r.get('failures') for r in reports.values())
    assert reports['fixed']['build']==reports['regression-result']['build']
    checks=reports['regression-result']['checks']
    assert len(checks)==54 and all(v['pixels']==0 for v in checks.values())
    result=dict(builds={k:r['build'] for k,r in reports.items()},cases={},regression=len(checks),taps={})
    for name,n in EXPECTED.items():
        old,trace,new=[reports[k]['cases'][name] for k in ['before','trace','fixed']]
        assert old['project']==trace['project']==new['project']==digest(t/'inputs'/(name+'.bae'))
        assert old['order']==trace['order'] and old['order']['pixels']==n
        assert new['order']['pixels']==0
        for src in (old,trace):
            for session in src['sessions'].values():
                assert not session[-1]['vs_previous']['pixels']
        for session in new['sessions'].values():
            for entry in session:
                assert not entry['vs_first']['pixels']
                if name=='item72_zero_0':
                    assert not entry['vs_disconnected']['pixels']
        for mode in ('half','float'):
            for change in ('both','generated'):
                p=load(t/'replay'/f'{name}-{change}-{mode}'/'results.json')
                assert p['changed']==p['repeat']==0
            with np.load(t/'replay'/f'{name}-both-{mode}'/'frames.npz') as a, \
                 np.load(t/'replay'/f'{name}-generated-{mode}'/'frames.npz') as b:
                assert np.array_equal(a['first'],b['first'])
        x={}
        for order,session in new['sessions'].items():
            x[order]=next(e['vs_previous'] for e in session if 'vs_previous' in e)
        assert x['direct42']==x['reverse-direct42'] and x['0to42']==x['reverse-0to42']
        r=result['cases'][name]=dict(old=n,new=0,compared=sum(map(len,new['sessions'].values())),
            cycle=new['cycle_0_to_96'],cross_version=x)
        print(name,n,0,r['cycle']['pixels'],[(v['pixels'],v['peak']) for v in list(x.values())[:2]])
    for prefix in ['','FieldSchool-']:
        for change in ['old','center','both']:
            folder=t/'replay'/f'{prefix}{change}-tap'
            tap=load(folder/'results.json')['uv_noise']
            changes=tap['changes']
            uv=sorted({i for i,c in changes if c<2})
            noise=sorted({i for i,c in changes if c==2})
            raw=folder.parent/f'{prefix}{change}-float'
            if not raw.exists():
                raw=folder.parent/f'item72_zero_0-{change}-float'
            with np.load(raw/'frames.npz') as a,np.load(folder/'frames.npz') as b:
                for order in ('first','second'):
                    assert np.array_equal(a[order][1:,:,3],b[order][1:,:,3])
            result['taps'][folder.name]=dict(center_slots=uv,noise_slots=noise,alpha_outside_probe_exact=True)
            if change=='both':
                assert not uv and not noise
    for a,b in [('old-half','freq-half'),('center-half','item72_zero_0-both-half'),
                ('item72_zero_0-both-half','rotate_off_zero-both-half')]:
        with np.load(t/'replay'/a/'frames.npz') as l,np.load(t/'replay'/b/'frames.npz') as r:
            for key in ('first','second'):
                assert np.array_equal(l[key],r[key])
    pts=reports['before']['cases']['item72_zero_0']['order']['points']
    images=[image(t/'fixed/item72_zero_0'/f) for f in ('direct42/0-42.png','0to42/1-42.png')]
    assert not diff(*images)['pixels']
    rows=[[x,y,p,q,*[im.getpixel((x,y)) for im in images]] for x,y,p,q in pts]
    result['zero_points_before_after']=rows
    (out/'summary.json').write_text(json.dumps(result,indent=2),'utf8')
    sheet(t,rows,out)


if __name__=='__main__':
    run(*[Path(p).resolve() for p in sys.argv[1:]])
