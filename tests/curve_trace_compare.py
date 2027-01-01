"""Compare captured dispatches by byte offset, keeping cache hits separate."""
import argparse
import json
from pathlib import Path


def compare(folder):
    raw=json.loads((folder/'checks.json').read_text('utf8'))
    rows=raw['samples']
    baseline=rows['before']['dispatch'][0]
    reference=(folder/baseline['file']).read_bytes()
    result={}
    for key,row in rows.items():
        diff=[]
        for entry in row['dispatch']:
            data=(folder/entry['file']).read_bytes()
            assert len(data)==len(reference)
            changes=[i for i in range(0,len(data),4) if reference[i:i+4]!=data[i:i+4]]
            diff.append(dict(bytes=len(data),word_offsets=changes,shader_equal=entry['shader']==baseline['shader'],
                             metadata=entry['metadata'],format=entry['uniforms']['store']))
        item=dict(frame=row['frame'],rgba=row['rgba'],dispatch=diff)
        if 'probe' in row:
            item['probe_changes']=[]
            for a,b in zip(rows['before']['probe'],row['probe']):
                item['probe_changes'].append({k:[a[k],b[k]] for k in a if k!='words' and a[k]!=b[k]})
        result[key]=item
        print(key,[v['word_offsets'] for v in diff],row['rgba'],[list(x) for x in item.get('probe_changes',[])])
    (folder/'comparison.json').write_text(json.dumps(result,indent=2),'utf8')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('folder',type=Path)
    compare(parser.parse_args().folder)
