"""Contact sheet made only from desktop frame crops, in logical slot order."""
import json
from pathlib import Path
import sys
from PIL import Image, ImageDraw, ImageFont

folder=Path(sys.argv[1])
report=json.loads((folder/'reference/outlines.json').read_text('utf8'))['frames']
page=Image.new('RGB',(1920,1160),'#0d121d')
d=ImageDraw.Draw(page)


def text(x,y,msg,size=24,color='#e3eaf6',bold=False):
    font=ImageFont.truetype('msyhbd.ttc' if bold else 'msyh.ttc',size)
    d.text((x,y),msg,font=font,fill=color)


text(56,34,'波形路径  /  按槽选形',42,bold=True)
text(57,103,'第 42 帧     ·     16 个槽位     ·     种子 5     ·     每列固定同一槽号和取样中心',24,'#95abc1')
for j in range(16):
    text(278+99*j,175,f'{j:02}',21,'#62dfc7' if j in [3,6,12] else '#95abc1',True)
for line,(tag,title) in enumerate([('base','三项列表'),('Swap','交换 A 和 B'),('Pair','缩至两项')]):
    y=217+137*line
    info=report[tag+'-1']
    text(56,y+12,title,25,bold=True)
    text(56,y+55,' / '.join(map(str,info['counts'])),24,'#73e2cc')
    with Image.open(folder/'live'/(tag+'-1.png')) as frame:
        for slot in info['slots']:
            x=248+99*slot['id']
            cx,cy=map(round,slot['center'])
            page.paste(frame.crop((cx-47,cy-47,cx+47,cy+47)),(x,y))
            if slot['id'] in [3,6,12]:
                d.rectangle((x,y,x+93,y+93),outline='#357674',width=2)
text(56,636,'计数顺序为箭头、圆点、菱形。缩容后，第 03 和 12 槽从菱形回绕至箭头，第 06 槽仍为圆点。',22,'#b1c2d5')
d.line((56,709,1860,709),fill='#2d3a4b',width=2)
for k,(j,title) in enumerate([(0,'第 0 帧'),(1,'第 42 帧'),(2,'第 96 帧')]):
    x=56+k*614
    text(x,747,title,23,bold=True)
    with Image.open(folder/'live'/f'base-{j}.png') as frame:
        page.paste(frame.resize((574,301),Image.Resampling.LANCZOS),(x,802))
page.save(folder/'shapes.png')
page.thumbnail((1000,700))
page.save(folder/'sheet-small.png')
