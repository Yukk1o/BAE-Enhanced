"""Compare pre-fix, post-fix, and archived reference bytes without resampling."""
import argparse
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from field_curve import MAIN, difference


def compare(old,new):
    def picture(folder, name):
        with Image.open(folder/'验证/实渲'/name) as image:
            return image.convert('RGBA')
    old_images=sorted(p.name for p in (old/'验证/实渲').glob('*.png'))
    assert len(old_images)==57
    delta={name:difference(picture(old,name),picture(new,name)) for name in old_images}
    changes={k:v for k,v in delta.items() if v['pixels']}
    print('changes vs previous captures',changes)
    (new/'验证/前后对照.json').write_text(json.dumps(delta,indent=2),'utf8')
    original=picture(old,MAIN+'-0.png')
    opened=picture(old,'FieldCurve-0.png')
    fixed=picture(new,'FieldCurve-0.png')
    xy=np.argwhere(np.any(np.asarray(original)!=np.asarray(opened),axis=2))[:,::-1].tolist()
    assert xy==[[1071,215],[1093,256]]
    assert not difference(original,fixed)['pixels']
    page=Image.new('RGB',(1184,632),'#101920')
    draw=ImageDraw.Draw(page)
    def text(x,y,s,size,color='#e4edf3'):
        draw.text((x,y),s,font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',size),fill=color)
    text(38,24,'第 0 帧  /  两个边缘像素',32)
    text(800,36,'1280 × 672     ·     零基坐标     ·     24 fps',18,'#a9c2d3')
    text(38,92,'第 5 号箭头',22)
    page.paste(fixed.crop((1040,178,1160,298)).resize((444,444),Image.Resampling.NEAREST),(38,136))
    for (x,y),name in zip(xy,['A','B']):
        u,v=38+(x-1040+.5)*3.7,136+(y-178+.5)*3.7
        draw.ellipse((u-10,v-10,u+10,v+10),outline='#f7dd85',width=2)
        text(u+14,v-16,name,20,'#f7dd85')
    for i,(x,y) in enumerate(xy):
        label,ch=[('A',2),('B',0)][i]
        top=89+i*259
        text(515,top,f'{label}   ({x}, {y})    '+['蓝通道','红通道'][i],22)
        for j,(title,im) in enumerate([('原新建基准',original),('原重开',opened),('修复后重开',fixed)]):
            left=515+j*211
            y0=top+44
            crop=im.crop((x-4,y-4,x+5,y+5)).resize((144,144),Image.Resampling.NEAREST)
            page.paste(crop,(left,y0))
            draw.rectangle((left+64,y0+64,left+79,y0+79),outline='#f7dd85',width=1)
            text(left,y0+153,f'{title}  {im.getpixel((x,y))[ch]}',18,['#add1e2','#f7dd85','#8ae7c8'][j])
    text(38,592,'左图标出位置，右图为 9 × 9 原像素放大。方框内为采样点，未增强色差。',17,'#a9c2d3')
    page.save(new/'边缘像素对照.png')


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('old',type=Path)
    p.add_argument('new',type=Path)
    args=p.parse_args()
    compare(args.old,args.new)
