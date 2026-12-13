"""One-time, reversible transition of the two installed user agents."""
import os,subprocess,sys,shutil,time,tempfile,json
from pathlib import Path
os.umask(0o077)
app=Path(__file__).resolve().parents[1]
src=app.parents[1]/'atlante-sync'
base=Path.home()/'Library'/'Application Support'/'AtlanteSync'
stage=base/'cloudflare-stage'
backup=base/'before-cloudflare'
agents=Path.home()/'Library'/'LaunchAgents'
domain='gui/'+str(os.getuid())
names=['it.atlante.iphone-sync','it.atlante.iphone-notify']
def data(p):return json.loads(p.read_bytes())
def require(ok,reason):
 if not ok: raise RuntimeError(reason)
def run(*args,**kwargs):
 return subprocess.run(args,capture_output=True,text=True,timeout=140,**kwargs)
def atomic(p,buf):
 with tempfile.NamedTemporaryFile(dir=p.parent,delete=False) as f:
  f.write(buf);f.flush();os.fsync(f.fileno())
 os.replace(f.name,p)
def running(name):
 r=run('launchctl','print',domain+'/'+name)
 return r.returncode==0 and 'state = running' in r.stdout
def start():
 for name in names:
  if not running(name):run('launchctl','bootstrap',domain,str(agents/(name+'.plist')),check=True)
def stop():
 for name in names[::-1]:
  if running(name):run('launchctl','bootout',domain+'/'+name,check=True)
 for _ in range(160):
  if not any((base/f).exists() for f in ['bridge.lock','.push-run/bridge.lock']):return
  time.sleep(.25)
 raise RuntimeError('Services busy')
def oldOK():
 r=run('node','verify.mjs',cwd=base)
 require(r.returncode==0 and 'pending false' in r.stdout and 'round trip verified' in r.stdout,'Waiting for the previous service')
 st=data(base/'bridge-state.json')
 require(not st.get('current') and not st.get('uploading'),'Operation pending on Mac')
 return st
def verify(phase):
 r=run('node','scripts/check-migration.mjs',phase,cwd=app)
 print(r.stdout[-430:],flush=True)
 if r.returncode:print(r.stderr[-150:],flush=True)
 require(r.returncode==0 and 'authenticated and validated' in r.stdout,'Verification failed')
if __name__=='__main__':
 require(not backup.exists(),'Already migrated or backup present')
 require(all(running(n) for n in names),'Services not running')
 require(all(p.is_dir() and not p.is_symlink() and p.stat().st_uid==os.getuid() and p.stat().st_mode & 0o077==0 for p in (base,stage,base/'notifications')),'Invalid directory')
 new=data(stage/'config.json')
 require(new['url']=='https://atlante-investimenti.michele-gallo33.workers.dev' and new['code']==data(base/'config.json')['code'] and len(new['token'])==64,'Configuration mismatch')
 oldOK()
 verify('stage')
 files={'bridge.mjs':src/'bridge.mjs','protocol.mjs':src/'protocol.mjs','verify.mjs':src/'verify.mjs','notifications/notify.mjs':src/'notify.mjs','notifications/protocol.mjs':src/'protocol.mjs','config.json':stage/'config.json','bridge-state.json':stage/'bridge-state.json'}
 require(all(f.is_file() and (base/key).is_file() and not (base/key).is_symlink() for key,f in files.items()),'Missing source')
 for name in ['storage.mjs','notifications/storage.mjs']:
  require((base/name).read_bytes()==(src/'storage.mjs').read_bytes(),'Unexpected local storage version')
 changed=False
 try:
  stop()
  old=oldOK()
  st=data(stage/'bridge-state.json')
  require(st['scope']==old['scope'] and st['fingerprint']==old['fingerprint'],'Mac changed, restart after synchronization')
  st['receipts']=old['receipts']
  backup.mkdir(mode=0o700)
  (backup/'notifications').mkdir(mode=0o700)
  for key in files: atomic(backup/key,(base/key).read_bytes())
  changed=True
  for key,f in files.items():
   atomic(base/key,json.dumps(st).encode() if key=='bridge-state.json' else f.read_bytes())
  at=int(time.time()*1000)
  start()
  for _ in range(75):
   if all(running(n) for n in names) and all(data(base/key)['at']>=at for key in ['status.json','push-status.json']):break
   time.sleep(1)
  require(all(running(n) for n in names) and data(base/'status.json')['ok'] and data(base/'status.json')['at']>=at,'Services could not activate')
  verify('active')
  print('Verified both LaunchAgents and new upload')
 except Exception:
  if changed:
   stop()
   for key in files:atomic(base/key,(backup/key).read_bytes())
  start()
  print('Original services restored')
  raise
