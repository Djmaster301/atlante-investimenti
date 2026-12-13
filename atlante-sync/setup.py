"""Install a local, user-only sync process. Service credential arrives via hidden stdin."""
import json, os, plistlib, secrets, shutil, sys, tempfile, termios
from pathlib import Path
os.umask(0o077)
HOME=Path.home()
HERE=Path(__file__).resolve().parent
DIR=HOME/'Library'/'Application Support'/'AtlanteSync'
DIR.mkdir(mode=0o700,parents=True,exist_ok=True)
if DIR.is_symlink() or DIR.stat().st_uid!=os.getuid():raise RuntimeError('Cartella non sicura')
DIR.chmod(0o700)
config=DIR/'config.json'
def atom(path,body,mode=0o600):
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as f:
        f.write(body)
        f.flush()
        os.fsync(f.fileno())
        os.fchmod(f.fileno(),mode)
    os.replace(f.name,path)
def setup():
    if not sys.stdin.isatty():raise RuntimeError('Terminale riservato richiesto')
    old=termios.tcgetattr(sys.stdin)
    new=list(old);new[3]&=~termios.ECHO;new[3]&=~termios.ICANON
    termios.tcsetattr(sys.stdin,termios.TCSANOW,new)
    try:
        print('Ready for protected service input',flush=True)
        token=sys.stdin.readline().strip()
    finally:termios.tcsetattr(sys.stdin,termios.TCSANOW,old)
    if not (16<=len(token)<=16384) or not token.isascii() or any(x.isspace() for x in token):raise RuntimeError('Input non valido')
    code=secrets.token_hex(16) if not config.exists() else json.loads(config.read_text())['code']
    data={'url':'https://atlante-investimenti.michele-gallo33.workers.dev','token':token,'code':code}
    atom(config,json.dumps(data).encode())
    for name in ['bridge.mjs','protocol.mjs','storage.mjs','verify.mjs']:
        atom(DIR/name,(HERE/name).read_bytes())
    node=shutil.which('node')
    if not node:raise RuntimeError('Node assente')
    name='it.atlante.iphone-sync'
    plist=dict(Label=name,ProgramArguments=[node,str(DIR/'bridge.mjs'),str(config)],WorkingDirectory=str(DIR),RunAtLoad=True,KeepAlive=True,ThrottleInterval=35,ProcessType='Background',Umask=63)
    atom(DIR/(name+'.plist'),plistlib.dumps(plist))
    print('Configurazione locale pronta')
if __name__=='__main__':setup()
