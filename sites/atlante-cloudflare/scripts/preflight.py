"""Inspect final public files in place. Never print credentials or personal data."""
import json,re,zipfile
from pathlib import Path
dist=Path('dist/client')
base=Path.home()/'Library'/'Application Support'/'AtlanteSync'
avoid=[s.encode() for s in ('chatgpt.site','/Users/','OAI-Sites-Authorization','-----BEGIN PRIVATE KEY-----')]
if len(Path.home().name)>6: avoid.append(Path.home().name.encode())
for fname in ['config.json','push-keys.json','cloudflare-stage/config.json']:
 p=base/fname
 if p.is_file():
  d=json.loads(p.read_bytes())
  avoid.extend(d[k].encode() for k in ('token','code','privateKey') if k in d)
def check(path,data):
 assert not any(key in data for key in avoid),path
 if path.startswith('dist/client/runtime/') and Path(path).name!='engine.zip':
  assert data==(Path('node_modules/pyodide')/Path(path).name).read_bytes(),path
 else:
  assert not re.search(rb'[\w.-]+@(?:gmail|icloud|hotmail|outlook)\.[a-z]+',data,re.I),path
 assert not path.endswith(('.sqlite','.sqlite3','.db','.sql','.pem','.map','.log','.toml','.env','.plist')),path
files=[p for p in dist.rglob('*') if p.is_file()]
expected=set(json.loads(re.search(r'new Set\((\[.*?\])\), version',(dist/'sw.js').read_text()).group(1)))
assert expected|{'/sw.js','/_headers'}=={'/'+str(p.relative_to(dist)) for p in files}
for p in files:
 assert not p.is_symlink() and p.stat().st_size<25*1024**2
 check(str(p),p.read_bytes())
with zipfile.ZipFile(dist/'runtime/engine.zip') as archive:
 for name in archive.namelist():
  assert name.endswith('.py') or name in ['New_York','reports.json','data/holdings.json','data/catalog.json','data/markets.json','data/intel.json','data/earnings.json']
  check(name,archive.read(name))
check('worker',Path('worker/index.js').read_bytes())
print(len(files),'validated distribution files and sample data. No Mac databases, access tokens or account identifiers found.')
