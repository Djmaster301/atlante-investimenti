"""Whitelisted public sample and in-browser code only. Never read a user database."""
from pathlib import Path
import zipfile
base=Path('engine')
with zipfile.ZipFile('public/runtime/engine.zip','w',zipfile.ZIP_DEFLATED) as z:
    for f in [*sorted(base.glob('*.py')),base/'New_York',base/'reports.json']:
        z.write(f,f.name)
    for name in ('markets','intel','holdings','catalog','earnings'):
        f=base/'data'/(name+'.json')
        z.write(f,'data/'+f.name)
