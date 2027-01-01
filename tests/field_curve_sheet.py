"""Contact sheets from unmodified desktop render_frame captures."""
import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


def draw_sheet(source,out):
    def label(x,y,text,size,color='#edf5ff'):
        draw.text((x,y),text,font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',size),fill=color)

    sheet=Image.new('RGB',(1504,1446),'#13191f')
    draw=ImageDraw.Draw(sheet)
    label(38,18,'波形路径与帧延迟',38)
    label(1117,36,'第 42 帧   /   24 fps   /   16 个箭头',21,'#a2bbc9')
    for i,(tag,title,note) in enumerate([
        ('h0-v25-d0-1','无形变 · 无行进延迟','波幅 0，等弧长布点。'),
        ('h25-v25-d0-1','增加路径波幅','波幅 25，保留未变形的弧长位置。'),
        ('h25-v25-d2-1','逐个延迟两帧','每个序号推迟 1/48 圈，末端留出空隙。'),
        ('Chord-1','断开噪声转角','保留行进延迟，箭头沿变形后的前向弦。'),
        ('h25-v0-d0-1','速度为零 · 无行进延迟','路径保持静止，透明度波浪仍在运行。'),
        ('h25-v0-d2-1','速度为零 · 逐个延迟两帧','与左图比较，行进延迟不再改变位置。')]):
        x,y=38+722*(i%2),94+447*(i//2)
        label(x,y,f'{i+1:02}',22,'#81e5c0')
        label(x+46,y-1,title,23)
        with Image.open(source/f'{tag}.png') as im:
            sheet.paste(im.convert('RGB').resize((696,365),Image.Resampling.LANCZOS),(x,y+39))
        label(x,y+408,note,18,'#aec3d0')
    sheet.save(out/'路径对照.png')
    sheet=Image.new('RGB',(1440,465),'#13191f')
    draw=ImageDraw.Draw(sheet)
    label(32,21,'第 0 号箭头经过闭合点',31)
    label(1010,33,'同一区域放大 3 倍    /    桌面实渲',20,'#a2bbc9')
    for i,(frame,key) in enumerate([(95,'seam-95'),(96,'h25-v25-d2-2'),(97,'seam-97')]):
        x=30+i*465
        label(x,82,f'第 {frame} 帧',21,'#81e5c0')
        with Image.open(source/f'{key}.png') as im:
            sheet.paste(im.convert('RGB').crop((566,76,714,178)).resize((444,306),Image.Resampling.NEAREST),(x,123))
    sheet.save(out/'闭合点连续帧.png')


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('source',type=Path)
    p.add_argument('out',type=Path)
    args=p.parse_args()
    draw_sheet(args.source,args.out)
