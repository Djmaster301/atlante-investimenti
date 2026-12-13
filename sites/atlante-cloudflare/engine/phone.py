"""Offline routes executed inside a single dedicated Web Worker."""
from pathlib import Path
import datetime as dt, json, sqlite3, io, zipfile, hashlib, zoneinfo, os
HERE=Path(__file__).resolve().parent
os.makedirs(HERE/'tz'/'America',exist_ok=True)
(HERE/'tz'/'America'/'New_York').write_bytes((HERE/'New_York').read_bytes())
zoneinfo.reset_tzpath([str(HERE/'tz')])
import server as s,archivio,markets
files=archivio.FILES[:-1]
samples={r['id']:r['model'] for r in json.loads((HERE/'reports.json').read_text())}
def init():
    s.CACHE.clear()
    s.init()
    with s.conn() as db:
        prefs=s.get(db,'prefs',s.PREF)
        prefs.update(auto=False,autoAI=False)
        s.put(db,'prefs',prefs)
        a,c=s.input_data(db)
        s.register(db,a,c)
def run(path,payload):
    body=json.loads(payload)
    if path=='inspect' or path=='restore':
        return s.dump(transfer(body,path=='restore'))
    with s.conn() as db:
        if path in ('backup','archive'):
            (HERE/'export.bin').write_bytes(archivio.full(db,s.DATA) if path=='archive' else archivio.sqlite_copy(db))
            return '{}'
        if path=='market-list':
            return s.dump([i[0] for i in markets.universe() if i[2]=='crypto' and i[0]!='BNB'])
        if path=='kraken':
            return s.dump(refresh_kraken(db,body))
        out=s.query(db,path,body)
        if path.startswith('asset/'):
            k=out['asset']['id']
            if k in samples:
                t=samples[k]
                out['past'].append(dict(at=t['generatedAt'],hash='sample-'+k,report=t,sample=True))
        return s.dump(out)
def refresh_kraken(db,b):
    rows=json.loads((s.DATA/'markets.json').read_text())
    lookup={i[0]:i for i in markets.universe()}
    stamp=markets._now()
    changed=0
    for i,x in enumerate(rows):
        if x.get('source')!='Kraken' or x['id'] not in b:continue
        try:
            raw=b[x['id']].encode()
            r=markets._parse(lookup[x['id']],stamp,{},raw)
            rows[i]=markets._guard(r,x)
            changed+=1
        except (ValueError,TypeError,KeyError,IndexError):continue
    if not changed:raise ValueError('Nessuna quotazione verificabile ricevuta. I dati precedenti sono conservati.')
    (s.DATA/'markets.json').write_text(s.dump(rows))
    s.CACHE.clear()
    a,ctx=s.input_data(db)
    s.register(db,a,ctx,advance=True)
    s.put(db,'sync',dict(at=s.e.utc(),kind='Kraken'))
    return dict(count=changed)
def unpack():
    with zipfile.ZipFile(HERE/'transfer.zip') as z:
        if sorted(z.namelist())!=sorted([*archivio.FILES,'manifest.json']):raise ValueError('Serve un backup completo ZIP di Atlante')
        if sum(v.file_size for v in z.infolist())>64000000:raise ValueError('Il backup supera 64 MB estratti')
        m=json.loads(z.read('manifest.json'))
        if m.get('version')!=1:raise ValueError('Versione di backup non supportata')
        parts={}
        for name in archivio.FILES:
            value=z.read(name)
            if hashlib.sha256(value).hexdigest()!=m['files'][name]:raise ValueError('Impronta errata per '+name)
            parts[name]=value
        incoming=json.loads(parts['markets.json'])
        current={r['id']:r for r in json.loads((s.DATA/'markets.json').read_text())}
        tickers=[r['id'] for r in incoming]
        def close_date(r):
            return r['history'][-1][0] if r.get('history') else ''
        m['older']=sum(close_date(r)<close_date(current.get(r['id'],{})) for r in incoming)
        m['lastDay']=max(close_date(r) for r in incoming)
        if not tickers or len(tickers)!=len(set(tickers)):raise ValueError('Archivio prezzi non valido')
        candidate=HERE/'inspect.sqlite'
        candidate.write_bytes(parts['atlante.sqlite'])
        verify=sqlite3.connect(str(candidate))
        try:
            verify.execute('PRAGMA trusted_schema=OFF')
            if verify.execute('pragma quick_check').fetchone()[0]!='ok':raise ValueError('Database danneggiato')
            n=verify.execute("select count(*) from journal where kind='movement'").fetchone()[0]
            m.update(tickers=len(tickers),entries=n,signature=hashlib.sha256((HERE/'transfer.zip').read_bytes()).hexdigest())
        finally:
            verify.close()
            candidate.unlink()
        return parts,m
def transfer(body,save):
    parts,m=unpack()
    if not save:return m
    if body.get('signature')!=m['signature']:raise ValueError('Seleziona nuovamente il file')
    if body.get('mode') not in ('markets','full'):raise ValueError('Seleziona la modalità')
    if body['mode']=='markets':
        imported={r['id'] for r in json.loads(parts['markets.json'])}
        if any(a['id'] not in imported for a in json.loads((s.DATA/'markets.json').read_text())):
            raise ValueError('Nel backup mancano strumenti presenti sul telefono. Aggiorna il catalogo sul Mac.')
    for f in files:(s.DATA/f).write_bytes(parts[f])
    if body['mode']=='full':
        s.DB.write_bytes(parts['atlante.sqlite'])
    s.CACHE.clear()
    init()
    with s.conn() as db:
        v=s.verify(db)
        if not v['ok']:raise ValueError(v['detail'])
        a,ctx=s.input_data(db)
        if body['mode']=='markets':
            s.put(db,'sync',dict(at=m['at'],kind='Backup'))
        s.register(db,a,ctx,advance=body['mode']=='markets')
        s.summary(db,a,ctx)
    return dict(saved=True)
