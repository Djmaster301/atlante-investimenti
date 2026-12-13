"""Cross-check with the actual desktop modules in a clean, temporary installation."""
import os, shutil, tempfile, subprocess, sys
from pathlib import Path
src=Path(__file__).resolve().parents[1]
desktop=Path(os.environ.get('ATLANTE_DESKTOP',src.parents[1]/'atlante'))
def run(where,code):
    subprocess.run([sys.executable,'-c',code],check=True,cwd=where)
with tempfile.TemporaryDirectory() as temp:
    root=Path(temp)
    for name,folder in [('mac',desktop),('mobile',src/'engine')]:
        assert (folder/'server.py').exists()
        target=root/name
        target.mkdir()
        for f in folder.glob('*.py'):shutil.copyfile(f,target/f.name)
        for f in ('New_York','reports.json'):
            shutil.copyfile(src/'engine'/f,target/f)
        shutil.copytree(src/'engine'/'data',target/'data')
    run(root/'mac',"""
import server as s,archivio
s.init()
with s.conn() as db:
    s.query(db,'movements',{'entries':[dict(type='deposit',amount=732,date=s.e.today())]})
    s.query(db,'prefs',{'watch':{'BTC':'Test Mac'}})
with s.conn() as db:
    open('../mobile/transfer.zip','wb').write(archivio.full(db,s.DATA))
""")
    subprocess.run(['node',str(src/'tests/exchange.mjs'),str(root/'mobile')],cwd=src,check=True,timeout=60)
    run(root/'mac',"""
import archivio,sqlite3
from pathlib import Path
archivio.recover('../mobile/export.bin',Path('../restored').resolve())
import server as s
s.DATA=Path('../restored/data').resolve()
s.DB=s.DATA/'atlante.sqlite'
with s.conn() as db:
    assert s.verify(db)['ok']
    assert s.query(db,'home',{})['portfolio']['value']==739
""")
    print('Mac > phone > Mac integrity and balance OK')
