"""Build side-by-side evidence from captured RGBA and the independent reference."""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from instance_sampling_reference import reference


def sheet(before, after, host, out):
    out.mkdir(exist_ok=False, parents=True)
    font = lambda size: ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', size)
    canvas = Image.new('RGB', (1320, 1040), '#101922')
    draw = ImageDraw.Draw(canvas)

    def text(x, y, label, color='#e0e9f1', size=20):
        draw.text((x, y), label, font=font(size), fill=color)

    text(36, 21, '实例采样   /   四分之一预览', size=31)
    text(36, 75, '监视器原始 Alpha 通道，按最近邻放大。亮度越高，覆盖越多。', '#a8c1d4')
    for i, label in enumerate(['修正前', '修正后', '独立几何参考']):
        text(36+420*i, 124, label, '#77e1d4', 23)
    samples = [
        ((965,545), 'half', (170, 98, 242, 137), '奇数画面 965 × 545  ·  右下角  ·  −45°  ·  半透明'),
        ((960,540), 'fit', (0, 0, 72, 39), '整格画面 960 × 540  ·  左上角  ·  +18.435°  ·  缩放 1.75'),
        ((963,543), 'motion', (130, 52, 202, 91), '奇数画面 963 × 543  ·  局部场  ·  第 24 帧'),
    ]
    for row, (size, mode, box, label) in enumerate(samples):
        y = 170 + row*285
        text(36, y, label)
        step = 1 if mode == 'motion' else 0
        key = f'{size[0]}x{size[1]}-d4-{mode}-{step}.rgba'
        ref = np.rint(reference(size, 4, mode, step)[0][:, :, 3]*255).astype('uint8')
        images = [np.fromfile(folder/key, dtype='uint8').reshape(*ref.shape,4)[:, :, 3]
                  for folder in (before, after)]+[ref]
        for i, pixels in enumerate(images):
            tile = Image.fromarray(pixels).crop(box).resize((396, 215), Image.Resampling.NEAREST)
            canvas.paste(tile, (36+420*i, y+40))
    canvas.save(out/'采样对照.png')
    canvas = Image.new('RGB', (1100, 775), '#101922')
    draw = ImageDraw.Draw(canvas)
    text(36, 21, '相同输出尺寸   /   两种不同操作', size=31)
    text(36, 75, '第 24 帧，半径均为 330 个原图像素。左侧减小预览倍率，右侧新建较小合成。', '#a8c1d4')
    diffs = {}
    for row, d in enumerate([2, 4]):
        y = 118 + 322*row
        for col, (name, title) in enumerate([
            (f'960x540-d{d}', f'960 × 540   ·   1/{d} 预览'),
            (f'{960//d}x{540//d}-d1', f'{960//d} × {540//d}   ·   完整分辨率')
        ]):
            text(36+532*col, y, title, '#77e1d4')
            pic = Image.open(host/f'{name}-motion-1.png').convert('RGB')
            if col == 0:
                left = np.asarray(pic, dtype=int)
            else:
                diff = np.abs(left-np.asarray(pic, dtype=int))
                diffs[d] = dict(peak=int(diff.max()), changed=int((diff.max(axis=2)>2).sum()))
            canvas.paste(pic.resize((496,279), Image.Resampling.NEAREST), (36+532*col, y+33))
    canvas.save(out/'改尺寸与降采样.png')
    (out/'dimensions.json').write_text(json.dumps(diffs, indent=2), 'utf8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for flag in ('before', 'after', 'host', 'out'):
        parser.add_argument('--'+flag, type=Path, required=True)
    args = parser.parse_args()
    sheet(args.before, args.after, args.host, args.out)
