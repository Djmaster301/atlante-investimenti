"""Install the optional per-user notifier next to an existing Atlante sync."""
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import tempfile

os.umask(0o077)
base = Path.home() / "Library" / "Application Support" / "AtlanteSync"
agents = Path.home() / "Library" / "LaunchAgents"
source = Path(__file__).resolve().parent
config = base / "config.json"
label = "it.atlante.iphone-notify"
saved = base / (label + ".plist")
target = agents / saved.name
directory = base / "notifications"
node = shutil.which("node")
npm = shutil.which("npm")
domain = "gui/" + str(os.getuid())
if not node or not npm:
    raise SystemExit("Installa prima Node.js e npm.")
if not config.is_file() or not (base / "it.atlante.iphone-sync.plist").is_file():
    raise SystemExit("Configura prima la sincronizzazione con il Mac.")
for item in (base, config):
    if item.is_symlink() or item.stat().st_uid != os.getuid() or item.stat().st_mode & 0o077:
        raise SystemExit("Verifica i permessi della sincronizzazione.")
if any(p.is_symlink() or p.exists() for p in (saved, target, directory)):
    raise SystemExit("Servizio notifiche già installato. Usa Gestisci sincronizzazione per riattivarlo.")
if subprocess.run(["launchctl","print",domain+"/it.atlante.iphone-sync"],stdout=subprocess.DEVNULL,
                  stderr=subprocess.DEVNULL).returncode:
    raise SystemExit("Prima riattiva la sincronizzazione.")
agents.mkdir(mode=0o700,parents=True,exist_ok=True)
with tempfile.TemporaryDirectory(dir=base) as tmp:
    app = Path(tmp) / "app"
    app.mkdir(mode=0o700)
    for name in ("notify.mjs","storage.mjs","protocol.mjs","package.json","package-lock.json"):
        shutil.copyfile(source / name,app / name)
    subprocess.run([npm,"ci","--ignore-scripts","--omit=dev","--no-audit","--no-fund"],cwd=app,check=True)
    subprocess.run([node,"--input-type=module","-e","await import('./notify.mjs')"],cwd=app,check=True)
    app.rename(directory)

plist = dict(Label=label, ProgramArguments=[node,str(directory/"notify.mjs"),str(config)],
             WorkingDirectory=str(base), RunAtLoad=True, KeepAlive=True, ProcessType="Background",
             Umask=63, ThrottleInterval=40)
for f in (saved, target):
    with f.open("xb") as out:
        plistlib.dump(plist,out)
subprocess.run(["launchctl","bootstrap",domain,str(target)],check=True)
print("Servizio notifiche installato. Occorre il consenso sul telefono per ricevere avvisi.")
