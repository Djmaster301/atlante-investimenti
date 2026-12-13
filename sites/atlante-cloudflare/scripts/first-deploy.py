"""Publish public assets and two one-way verifiers. No service credentials in the build."""
import hashlib,json,os,re,secrets,subprocess,sys
from pathlib import Path
os.umask(0o077)
os.chdir(Path(__file__).resolve().parents[1])
subprocess.run([sys.executable,'scripts/preflight.py'],check=True)
assert json.loads(Path('wrangler.jsonc').read_text())['name']=='atlante-investimenti'
assert any('Collega il tuo Mac' in f.read_text() and '/sync/' in f.read_text() for f in Path('dist/client/assets').glob('index-*.js'))
base=Path.home()/'Library'/'Application Support'/'AtlanteSync'
stage=base/'cloudflare-stage'
assert base.stat().st_uid==os.getuid() and base.stat().st_mode & 0o077 == 0
stage.mkdir(mode=0o700,exist_ok=True)
assert not stage.is_symlink() and stage.stat().st_mode & 0o077 == 0
config=stage/'config.json'
code=json.loads((base/'config.json').read_text())['code']
assert re.fullmatch('[a-f0-9]{32}',code)
if config.exists():
 cfg=json.loads(config.read_text())
 assert cfg['code']==code and re.fullmatch('[a-f0-9]{64}',cfg['token'])
else:
 cfg={'token':secrets.token_hex(32),'code':code}
 config.write_text(json.dumps(cfg))
def digest(text):
 return hashlib.sha256(text.encode()).hexdigest()
channel=digest('atlante-channel:'+code)
access=hashlib.sha256(bytes.fromhex(digest('atlante-key:'+code))).hexdigest()
bundle={'MAC_VERIFY':digest(channel+':'+cfg['token']),'PHONE_VERIFY':digest(channel+':'+access)}
verifiers=stage/'verifiers.json'
verifiers.write_text(json.dumps(bundle))
try:
 proc=subprocess.run(['node_modules/.bin/wrangler','deploy','--secrets-file',str(verifiers)],env={**os.environ,'WRANGLER_SEND_METRICS':'false','CI':'true'},stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=200)
finally:
 verifiers.unlink(missing_ok=True)
report=proc.stdout
for key in [code,channel,cfg['token'],access,*bundle.values()]:
 report=report.replace(key,'[redacted]')
report=re.sub(r'[0-9a-f]{32,}|[\w.%+-]+@[\w.-]+','[hidden]',report)
print(report[-1650:])
if proc.returncode:raise SystemExit(proc.returncode)
url=re.search(r'https://atlante-investimenti\.[a-z0-9-]+\.workers\.dev\b',report)
if not url or url.group(0)!='https://atlante-investimenti.michele-gallo33.workers.dev':raise SystemExit('Check the new address before switching the Mac')
cfg['url']=url.group(0)
config.write_text(json.dumps(cfg))
print('New address verified in deployment output:',cfg['url'])
