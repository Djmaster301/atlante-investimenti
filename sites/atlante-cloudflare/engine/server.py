"""Atlante. Analisi e archivio locale per il Web Worker."""
import contextlib
import datetime as dt
import hashlib
import json
import sqlite3
import urllib.parse
import zlib
from pathlib import Path

import alert_rules
import archivio
import earnings
import engine as e
import holdings
import hypotheses

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
DB = DATA / "atlante.sqlite"
JOB = {"busy": False, "label": "", "at": None, "error": None}
CACHE = {}
PREF = dict(
    watch={},
    view="demo",
    threshold=3,
    alerts=True,
    auto=False,
    hour=8,
    autoAI=False,
    pac=250,
    years=10,
    goal=50000,
    gross=4,
    inflation=2,
    annualFee=0.25,
    profile="Bilanciato",
    tax=0,
    baseMinutes=0,
    netMinutes=0,
    budget=10,
    hourly=20,
)


def dump(x):
    return json.dumps(x, ensure_ascii=False, allow_nan=False, separators=(",", ":"), sort_keys=True)


def digest(x):
    return hashlib.sha256(dump(x).encode()).hexdigest()


@contextlib.contextmanager
def conn():
    DATA.mkdir(exist_ok=True)
    db = sqlite3.connect(DB, timeout=30)
    db.execute("PRAGMA trusted_schema = OFF")
    db.row_factory = sqlite3.Row
    try:
        with db:
            yield db
    except Exception:
        CACHE.clear()
        raise
    finally:
        db.close()


def init():
    with conn() as db:
        db.execute("pragma journal_mode=delete")
        db.executescript("""
        CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,body TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS journal(id INTEGER PRIMARY KEY,at TEXT,kind TEXT,symbol TEXT,body TEXT,prev TEXT,hash TEXT UNIQUE);
        CREATE INDEX IF NOT EXISTS ixjournal ON journal(kind,symbol,id);
        CREATE TABLE IF NOT EXISTS snapshots(id INTEGER PRIMARY KEY,at TEXT,ref TEXT UNIQUE,body BLOB);
        CREATE TABLE IF NOT EXISTS alerts(key TEXT PRIMARY KEY,at TEXT,body TEXT);
        CREATE TABLE IF NOT EXISTS verdicts(key TEXT PRIMARY KEY,at TEXT,answer INTEGER);
        PRAGMA user_version=1;
        """)
        for table in ("journal", "snapshots"):
            for op in ("UPDATE", "DELETE"):
                db.execute(f"""CREATE TRIGGER IF NOT EXISTS {table}_no_{op}
                    BEFORE {op} ON {table} BEGIN SELECT RAISE(ABORT,'Registro in sola aggiunta'); END""")
        db.execute("INSERT OR IGNORE INTO settings VALUES('prefs',?)", (dump(PREF),))
    DB.chmod(0o600)


def get(db, k, default=None):
    row = db.execute("SELECT body FROM settings WHERE k=?", (k,)).fetchone()
    return json.loads(row[0]) if row else default


def put(db, k, v):
    db.execute("INSERT OR REPLACE INTO settings VALUES(?,?)", (k, dump(v)))


def log(db, kind, key, item):
    db.execute("UPDATE settings SET body=body WHERE 0")
    h = db.execute("SELECT hash FROM journal ORDER BY id DESC LIMIT 1").fetchone()
    data = [
        dt.datetime.now(dt.timezone.utc).isoformat(timespec="microseconds"),
        kind,
        key,
        dump(item),
        h[0] if h else "",
    ]
    db.execute(
        "INSERT INTO journal(at,kind,symbol,body,prev,hash) VALUES(?,?,?,?,?,?)", (*data, digest(data))
    )


def ctxread():
    try:
        import intel

        info = intel.load()
        return dict(info, earnings=earnings.read(), status=info.get("status", []) + earnings.status())
    except (ImportError, FileNotFoundError):
        return dict(news=[], macro=[], facts={}, status=[])


def input_data(db):
    # La cache delle serie è ricaricata solo se cambia la fotografia o il registro AI.
    files = [DATA / f for f in ["markets.json", "intel.json", "holdings.json", "earnings.json"]]
    key = tuple(f.stat().st_mtime_ns if f.exists() else None for f in files) + (
        db.execute("SELECT max(id) FROM journal WHERE kind IN ('ai','quote','undo_quote')").fetchone()[0],
        e.today(),
    )
    if CACHE.get("key") != key:
        raw = json.loads(files[0].read_text())
        context = ctxread()
        ai = {
            r["symbol"]: json.loads(r["body"])["report"]
            for r in db.execute(
                "select * from journal where id in (select max(id) from journal where kind='ai' group by symbol)"
            )
        }
        byid = {a["id"]: a for a in raw}
        for r in overlays(db):
            a = byid.get(r["symbol"])
            if not a:
                continue
            changes = json.loads(r["body"])
            hist = {v[0]: v for v in a["history"]}
            hist.update({v[0]: v for v in changes["rows"]})
            a["history"] = sorted(hist.values())
            a.setdefault("originalSource", a["source"])
            a.setdefault("feedAt", a["knownAt"])
            a.setdefault("importedAt", {}).update({v[0]: r["at"] for v in changes["rows"]})
            if a["history"][-1][0] in a["importedAt"]:
                a.update(nativePrice=None, fxDate=None)
            observed = max(
                dt.datetime.fromisoformat(t.replace("Z", "+00:00")) for t in (a["knownAt"], r["at"]) if t
            )
            a.update(
                source="Importazione personale + " + a["originalSource"],
                manual=True,
                knownAt=observed.isoformat(),
            )
        a = e.enrich(raw, context, ai, holdings.read())
        CACHE.update(key=key, assets=a, context=context)
    return CACHE["assets"], CACHE["context"]


def overlays(db):
    return db.execute(
        "SELECT id,body,symbol,at FROM journal WHERE kind='quote' AND CAST(id AS TEXT) NOT IN (SELECT symbol FROM journal WHERE kind='undo_quote') ORDER BY id"
    )


def register(db, a, ctx, advance=False):
    prefs = get(db, "prefs", PREF)
    select = [e.compact(x) for x in a]
    stamp = e.utc()
    batch = {
        "assets": select,
        "earnings": ctx.get("earnings", []),
        "news": ctx.get("news", []),
        "macro": ctx.get("macro", []),
    }
    db.execute(
        "INSERT OR IGNORE INTO snapshots(at,ref,body) VALUES(?,?,?)",
        (stamp, digest(batch), zlib.compress(dump(batch).encode())),
    )
    keys = (
        set(prefs["watch"])
        | {r["id"] for r in e.portfolio(a, movements(db, a, prefs["view"]))["positions"]}
        | {"VWCE.DE", "BTC", "ETH", "USD", "AGGH.MI", "PHAU.MI"}
    )

    def insert(k, row):
        db.execute("INSERT OR IGNORE INTO alerts VALUES(?,?,?)", (k, stamp, dump(row)))

    rules = get(db, "rules", [])
    if alert_rules.apply(rules, {x["id"]: x for x in a}, insert):
        put(db, "rules", rules)
    for x in a:
        if x["id"] not in keys or not x["date"]:
            continue
        for tag, test, title in [
            (
                "move",
                abs(x["r1"] or 0) >= prefs["threshold"],
                f"Variazione di seduta ≥ {prefs['threshold']}%",
            ),
            ("volume", (x["volRatio"] or 0) > 2.5, "Controvalore oltre 2,5 volte la mediana"),
            ("stale", x["stale"] or x.get("error"), "Aggiornamento da verificare"),
        ]:
            if test:
                insert(
                    x["id"] + x["date"] + tag,
                    dict(title=title, id=x["id"], date=x["date"], url=x["url"], type=tag, change=x["r1"]),
                )
    for n in ctx.get("news", []):
        ids = [s for s in n.get("ids", []) if s in keys]
        if (ids or n.get("kind") == "macro") and 0 <= e.age(n["date"]) <= 10:
            insert(
                "news" + str(n["id"]),
                dict(
                    title=n["title"],
                    id=ids[0] if ids else None,
                    date=n["date"],
                    url=n["url"],
                    type=n.get("kind", "news"),
                ),
            )
    for row in ctx.get("earnings", []):
        delta = e.age(row["date"])
        if row["id"] not in keys:
            continue
        if row["status"] == "reported":
            if not 0 <= delta <= 7 or row.get("surprise") is None:
                continue
            title = f"Utile per azione rispetto alla stima · {row['surprise']:+.1f}%"
        elif -7 <= delta <= 0:
            title = "Trimestrale · data " + ("confermata" if row["status"] == "confirmed" else "stimata")
        else:
            continue
        insert(
            "eps" + row["id"] + row["date"] + row["status"],
            dict(title=title, id=row["id"], date=row["date"], url=row["url"], type="earnings"),
        )
    for row in hypotheses.listing(db, {x["id"]: x for x in a}, log):
        result = row["result"]
        if result["state"] == "done":
            insert(
                "outcome" + row["ref"],
                dict(
                    title="Tesi verificata · "
                    + ("confermata" if result["hit"] else "smentita")
                    + " rispetto a "
                    + row["bench"],
                    id=row["id"],
                    date=result["end"],
                    url=row["evidence"][0]["url"],
                    type="outcome",
                ),
            )
    # Lo storico e gli hash restano append-only.
    if advance:
        import lab

        lab.advance(a, db)


def movements(db, assets, view):
    if view == "demo":
        return e.demo(assets)
    skip = {r[0] for r in db.execute("select symbol from journal where kind='void'")}
    return [
        dict(json.loads(r["body"]), ref=r["id"])
        for r in db.execute("select * from journal where kind='movement' order by id")
        if str(r["id"]) not in skip
    ]


def summary(db, a, ctx):
    prefs = get(db, "prefs", PREF)
    ledger = movements(db, a, prefs["view"])
    portfolio = e.portfolio(a, ledger)
    alerts = [
        dict(json.loads(r["body"]), key=r["key"], at=r["at"], answer=r["answer"])
        for r in db.execute(
            "SELECT alerts.*,verdicts.answer FROM alerts LEFT JOIN verdicts USING(key) ORDER BY alerts.at DESC,alerts.rowid DESC LIMIT 160"
        )
    ]
    history = db.execute(
        "select at,body from snapshots where at<=? order by id desc limit 1",
        ((dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=7)).isoformat(),),
    ).fetchone()
    last = (
        {x["id"]: x.get("score") for x in json.loads(zlib.decompress(history["body"]))["assets"]}
        if history
        else {}
    )
    return dict(
        assets=[dict(e.compact(x), previous=last.get(x["id"])) for x in a],
        news=ctx.get("news", []),
        macro=ctx.get("macro", []),
        status=ctx.get("status", []),
        earnings=ctx.get("earnings", []),
        prevDate=history["at"] if history else None,
        prefs=prefs,
        alerts=alerts,
        rules=get(db, "rules", []),
        screens=get(db, "screens", []),
        portfolio=portfolio,
        job=JOB.copy(),
        sync=get(db, "sync"),
        snapshots=db.execute("select count(*) from snapshots").fetchone()[0],
        imports=[
            dict(ref=x["id"], id=x["symbol"], at=x["at"], count=len(json.loads(x["body"])["rows"]))
            for x in overlays(db)
        ],
        saved=db.execute("select count(*) from journal where kind='ai'").fetchone()[0],
        serverDate=e.today(),
        audits=get(db, "audits", {}),
    )


def settings(db, b, valid):
    prefs = get(db, "prefs", PREF)
    for k, v in b.items():
        if k not in PREF:
            raise ValueError("Impostazione sconosciuta")
        if type(PREF[k]) == bool:
            if type(v) != bool:
                raise ValueError("Atteso sì/no")
        elif k == "watch":
            if not isinstance(v, dict) or not all(
                i in valid and isinstance(t, str) and 0 < len(t.strip()) <= 500 for i, t in v.items()
            ):
                raise ValueError("Specifica un motivo di osservazione")
        elif k == "view":
            if v not in ("demo", "personal"):
                raise ValueError("Registro errato")
        elif k == "profile":
            if v not in ("Prudente", "Bilanciato", "Dinamico"):
                raise ValueError("Profilo non riconosciuto")
        else:
            lo, hi = {
                "years": (1, 60),
                "hour": (0, 23),
                "threshold": (0.1, 100),
                "gross": (-50, 100),
                "tax": (0, 100),
                "inflation": (-10, 80),
                "annualFee": (0, 30),
            }.get(k, (0, 1e9))
            v = e.valid_float(v, lo, hi)
            if k in ("hour", "years"):
                v = int(v)
        prefs[k] = v
    put(db, "prefs", prefs)


def verify(db):
    n = m = runs = 0
    prev = ""

    def result(ok, detail):
        return dict(ok=ok, detail=detail, journal=n, snapshots=m, runs=runs)

    if db.execute("pragma quick_check").fetchone()[0] != "ok":
        return result(False, "Verifica SQLite fallita")
    for r in db.execute("select * from journal order by id"):
        if prev != r["prev"] or digest([r[k] for k in ("at", "kind", "symbol", "body", "prev")]) != r["hash"]:
            return result(False, "Registro incoerente alla riga " + str(r["id"]))
        n += 1
        prev = r["hash"]
    for r in db.execute("select * from snapshots order by id"):
        try:
            if digest(json.loads(zlib.decompress(r["body"]))) != r["ref"]:
                raise ValueError()
        except (ValueError, zlib.error):
            return result(False, "Istantanea alterata " + str(r["id"]))
        m += 1
    import lab

    lab.schema(db)
    for r in db.execute("select * from lab_runs"):
        prev = r["digest"]
        if lab.sha(json.loads(r["protocol"])) != prev:
            return result(False, "Protocollo alterato")
        for f in db.execute("SELECT * FROM lab_frames WHERE run=? ORDER BY day", (r["id"],)):
            if lab.sha([prev, json.loads(f["payload"])]) != f["digest"]:
                return result(False, "Osservazione alterata")
            prev = f["digest"]
        runs += 1
    return result(True, f"{runs} protocolli controllati. Verifica di coerenza interna senza firma esterna.")


def query(db, path, b):
    if path == "verify":
        return verify(db)
    if path == "job":
        return JOB.copy()
    if path == "audit":
        return dict(
            journal=[dict(r) for r in db.execute("select * from journal order by id")],
            snapshots=[dict(r) for r in db.execute("select id,at,ref from snapshots")],
        )
    a, ctx = input_data(db)
    index = {x["id"]: x for x in a}
    if path == "robustness":
        import robustness

        return robustness.run(b, a)
    if path == "diary":
        return hypotheses.listing(db, index)
    if path == "hypothesis":
        item = hypotheses.record(b, index)
        log(db, "hypothesis", item["id"], item)
        return hypotheses.listing(db, index, log)
    if path == "lesson":
        entry = next((r for r in hypotheses.listing(db, index, log) if r["ref"] == b["ref"]), None)
        if not entry or entry["result"]["state"] != "done":
            raise ValueError("Tesi non ancora verificabile")
        note = b.get("text")
        if not isinstance(note, str) or not 1 <= len(note.strip()) <= 1000:
            raise ValueError("Scrivi la conclusione")
        log(db, "lesson", entry["ref"], note.strip())
        return hypotheses.listing(db, index)
    if path.startswith("asset/"):
        import intel

        x = index[urllib.parse.unquote(path[6:])]
        analysis = intel.report(x, ctx, False)
        past = [
            dict(at=r["at"], hash=r["hash"], report=json.loads(r["body"])["report"])
            for r in db.execute(
                "select * from journal where kind='ai' and symbol=? order by id desc limit 6", (x["id"],)
            )
        ]
        return dict(asset=x, analysis=analysis, past=past)
    if path.startswith("lab/"):
        import lab

        return lab.handle(path[4:], b, a, db)
    if path == "prefs":
        settings(db, b, index)
        if {"view", "watch", "threshold"} & b.keys():
            register(db, a, ctx)
    elif path in ("screen-save", "screen-drop"):
        screens = get(db, "screens", [])
        title = b.get("title", "")
        if type(title) != str or not 1 <= len(title.strip()) <= 70:
            raise ValueError("Nome ricerca non valido")
        clean = [x for x in screens if x["title"] != title]
        if path == "screen-save":
            if len(clean) != len(screens):
                raise ValueError("Nome ricerca già utilizzato")
            if len(screens) >= 40:
                raise ValueError("Sono presenti 40 ricerche. Rimuovine una prima di procedere.")
            fields = ("title", "q", "group", "region", "cap", "sort")
            if not all(type(b.get(k)) == str and len(b[k]) <= 128 for k in fields):
                raise ValueError("Controlla i parametri della ricerca")
            if b["group"] not in ({"all"} | {x["kind"] for x in a}) or b["sort"] not in (
                "id",
                "price",
                "r1",
                "r5",
                "r21",
                "vol",
                "score",
            ):
                raise ValueError("Classe o ordinamento non disponibile")
            options = b.get("filters")
            if not isinstance(options, dict) or not all(
                type(options.get(k)) == str and len(options[k]) <= 24
                for k in ("score", "coverage", "trend", "event")
            ):
                raise ValueError("Filtri non validi")
            options = {k: options[k] for k in ("score", "coverage", "trend", "event", "fresh")}
            if type(options["fresh"]) != bool or type(b["asc"]) != bool:
                raise ValueError("Parametri non validi")
            clean.append(dict(**{k: b[k] for k in fields}, asc=b["asc"], filters=options))
        put(db, "screens", clean)
    elif path == "alert-rule":
        rules = get(db, "rules", [])
        rule = alert_rules.compile_rule(b, index, rules)
        put(db, "rules", rules + [rule])
        log(db, "add-rule", rule["ref"], rule)
        register(db, a, ctx)
    elif path == "drop-rule":
        rules = get(db, "rules", [])
        filtered = [q for q in rules if q["ref"] != b["ref"]]
        if len(filtered) == len(rules):
            raise ValueError("Condizione già rimossa")
        log(db, "drop-rule", b["ref"], {})
        put(db, "rules", filtered)
    elif path == "feedback":
        if not db.execute("SELECT 1 FROM alerts WHERE key=?", (b["key"],)).fetchone():
            raise ValueError("Avviso inesistente")
        if b["answer"] not in [1, 0]:
            raise ValueError("Giudizio non valido")
        db.execute("INSERT OR REPLACE INTO verdicts VALUES(?,?,?)", (b["key"], e.utc(), b["answer"]))
        log(db, "review", b["key"], b)
    elif path == "check":
        audits = get(db, "audits", {})
        audits[b["key"][:300]] = dict(at=e.utc(), valid=bool(b["valid"]))
        put(db, "audits", audits)
        log(db, "citation", b["key"], b)
    elif path == "movements":
        rows = b["entries"]
        if not 1 <= len(rows) <= 2000:
            raise ValueError("Attese da 1 a 2.000 righe")
        for r in rows:
            if not isinstance(r, dict):
                raise ValueError("Riga non valida")
            clean = {
                k: r[k]
                for k in ["date", "type", "qty", "id", "amount", "price", "fee"]
                if k in r and r[k] != ""
            }
            if clean.get("id") and clean["id"] not in index:
                raise ValueError("Simbolo non trovato: " + str(clean["id"])[:30])
            log(db, "movement", clean.get("id", ""), clean)
        settings(db, {"view": "personal"}, index)
        e.portfolio(a, movements(db, a, "personal"))
        register(db, a, ctx)
    elif path == "void":
        ref = int(b["ref"])
        if ref not in {x["ref"] for x in movements(db, a, "personal")}:
            raise ValueError("Movimento non più attivo")
        log(db, "void", str(ref), {})
        e.portfolio(a, movements(db, a, "personal"))
    elif path == "undo-quote":
        ref = int(b["ref"])
        if ref not in {x["id"] for x in overlays(db)}:
            raise ValueError("Importazione non più attiva")
        log(db, "undo_quote", str(ref), {})
        a, ctx = input_data(db)
        register(db, a, ctx)
    elif path == "quote":
        x = index[b["id"]]
        rows = []
        if not 1 <= len(b["rows"]) <= 3000:
            raise ValueError("Attese da 1 a 3.000 righe")
        for day, cl, adj, vol in b["rows"]:
            if dt.date.fromisoformat(day).isoformat() != day or day > e.today():
                raise ValueError("Data non valida")
            rows.append(
                [
                    day,
                    e.valid_float(cl, 1e-10),
                    e.valid_float(adj if adj not in (None, "") else cl, 1e-10),
                    e.valid_float(vol, 0, 1e18) if vol not in (None, "") else None,
                ]
            )
        if len(set(r[0] for r in rows)) != len(rows):
            raise ValueError("Date duplicate")
        log(db, "quote", x["id"], dict(rows=rows, at=e.utc()))
        a, ctx = input_data(db)
        register(db, a, ctx)
    elif path != "home":
        raise KeyError(path)
    return summary(db, a, ctx)


