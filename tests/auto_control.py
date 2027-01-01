"""Keep both recalculated handles and the continuous flag while switching off auto."""
from pathlib import Path
import sys
import traceback

from auto_key import exercise, BUILD, sha, dump, read, verify


def run(exe,inputs,expected,first,out):
    if not __debug__:
        raise RuntimeError('Do not disable assertions')
    assert sha(exe) == BUILD
    verify(inputs,expected)
    original = read(first/'report.json')
    assert not original['failures'] and original['cases']['enable']['complete']
    out.mkdir(parents=True,exist_ok=False)
    report = dict(build=BUILD,reference=sha(expected),cases={},failures={})
    for name in ['disable','matched_in','matched_out']:
        log = report['cases'][name] = {}
        baseline = first/'enable' if name=='disable' else out/'disable'
        try:
            exercise(exe,inputs,out,name,log,baseline)
            if name!='disable':
                paired = first/name.replace('matched','auto')
                assert read(paired/'request.json') == log['request']
        except Exception:
            report['failures'][name] = traceback.format_exc()
            raise
        finally:
            dump(out/'report.json',report)
            verify(inputs,expected)
            assert sha(exe) == BUILD


if __name__ == '__main__':
    run(*(Path(p).resolve() for p in sys.argv[1:]))
