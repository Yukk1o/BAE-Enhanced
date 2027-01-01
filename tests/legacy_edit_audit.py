"""Verify old delivery hashes, raw captures, edit history and exact RGBA round trips."""
import json
from pathlib import Path
import sys

from PIL import Image, ImageDraw, ImageFont
from legacy_edit import BUILD, CASES, FRAMES, SCALE, change, diff, dump, sha


def read(path):
    return json.loads(path.read_text('utf8'))


def rgba(path):
    with Image.open(path) as im:
        return im.convert('RGBA')


def sheet(run, path):
    canvas = Image.new('RGB',(1480,954),'#101821')
    d = ImageDraw.Draw(canvas)
    def label(x,y,text,size=21,color='#d9e4ed',bold=False):
        font = ImageFont.truetype('C:/Windows/Fonts/msyh'+('bd' if bold else '')+'.ttc',size)
        d.text((x,y),text,font=font,fill=color)
    label(40,22,'旧工程编辑与恢复',33,bold=True)
    label(40,78,'第 42 帧实渲缩图     ·     中列保留路径缩放关键帧，第 42 帧为 75%',20,'#93aec3')
    for i,title in enumerate(['原工程副本','编辑后重开','恢复后重开']):
        label(40+475*i,128,title,23,'#82e1c9' if i==2 else '#d9e4ed',True)
    for j,(name,what) in enumerate(zip(CASES,[
            '椭圆    /    −32°，断开噪声场',
            '波形路径    /    波幅与延迟归零，断开噪声场',
            '多原型    /    交换前两项，缩至两项'],strict=True)):
        y=176+254*j
        for i,tag in enumerate(['original','reopened','restored-open']):
            im=rgba(run/name/(tag+'-42.png'))
            canvas.paste(im.resize((446,234),Image.Resampling.LANCZOS).convert('RGB'),(40+i*475,y))
        d.rectangle((515,y,960,y+28),fill='#192939')
        label(525,y+2,what,16)
        d.rectangle((990,y,1435,y+28),fill='#13332e')
        label(1000,y+2,'0 / 42 / 96 帧    ·    RGBA 全部一致',16,'#82e1c9')
    canvas.save(path)


def audit(delivery, run, out):
    report=read(run/'report.json')
    manifest=read(delivery/'验证/files.json')
    assert report['build']==BUILD==sha(delivery/'bae.exe') and not report['failures']
    assert report['before']==report['after']
    assert all(sha(delivery/k)==h for k,h in manifest.items())
    audit=dict(verified_files=len(manifest),build=BUILD,projects={})
    for name,(_,version,edits) in CASES.items():
        p=run/name
        data=report['cases'][name]
        assert data['actions'][-1]==dict(complete=True)
        src=delivery/('验证/regression' if version>9 else '')/(name+'.bae')
        assert sha(src)==data['input']==sha(p/src.name)==report['before'][name]
        for kind in ('edited','restored'):
            assert sha(p/kind/src.name)==data['saved' if kind=='edited' else 'restored']
        captures={}
        for tag,info in data['captures'].items():
            f=p/(tag+'.json')
            assert sha(f)==info['graph']
            captures[tag]=read(f)
        original=captures['original']
        keyed=captures['keyed']
        assert all(not v.get('keyframes') for v in original['attributes'].values())
        assert keyed['attributes'][SCALE]['key_frames']==FRAMES
        assert original['graph']==keyed['graph']
        for k,v in original['attributes'].items():
            if k!=SCALE:
                assert keyed['attributes'][k]==v
        assert captures['keys-preserved']==keyed
        assert captures['reopened']==captures['edit-'+str(len(edits))]
        assert captures['restored-open']==captures['restored']==original
        undo=[a['undo'] for a in data['actions'] if 'undo' in a]
        redo=[a['redo'] for a in data['actions'] if 'redo' in a]
        assert undo==redo and len(undo)=={9:5,10:6,11:3}[version]
        failures=[a for a in data['actions'] if 'rejected' in a]
        assert len(failures)==(4 if version==11 else 0)
        for failure in failures:
            tag=failure['rejected']
            assert 'MissingInput' in failure['message'] and 'list.b' in failure['message']
            assert read(p/(tag+'.baegraph'))==change(captures[tag]['graph'],'no-b')
        for k,v in data['checks'].items():
            if v['expect']=='changed':
                assert v['pixels'] and v['peak']
                continue
            pair,f=k.rsplit('@',1)
            lhs,rhs=pair.split('=')
            assert captures[lhs]==captures[rhs]
            assert diff(rgba(p/f'{lhs}-{f}.png'),rgba(p/f'{rhs}-{f}.png'))==dict(pixels=0,peak=0)
        for i,f in enumerate(FRAMES):
            baseline=(delivery/'验证/fixed/FieldSchool/0to42'/f'{i}-{f}.png' if version==9
                      else delivery/'验证/regression-result'/f'{name}-{i}.png')
            for tag in ('original','restored','restored-open'):
                assert diff(rgba(baseline),rgba(p/f'{tag}-{f}.png'))==dict(pixels=0,peak=0)
        summary=audit['projects'][name]=dict(
            source=sha(src),saved=data['saved'],restored=data['restored'],
            controls=data['captures']['original']['controls'],
            edits={k:v['pixels'] for k,v in data['checks'].items() if v['expect']=='changed'},
            exact=sum(v['expect']=='exact' for v in data['checks'].values()),
            history_pairs=len(undo), rejections=len(failures), archived_comparisons=9,
            raw_images=len(list(p.glob('*.png'))))
        print(name,summary['edits'],summary['exact'],summary['history_pairs'],flush=True)
    out.mkdir(exist_ok=False,parents=True)
    dump(out/'audit.json',audit)
    sheet(run,out/'frames.png')


if __name__=='__main__':
    audit(*(Path(k).resolve() for k in sys.argv[1:]))
