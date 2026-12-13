"""Verifica prospettica delle ipotesi relative. Non genera ordini."""

import datetime as dt
import json

from engine import p, today, utc, valid_float

HORIZONS = (7, 30, 90, 180, 365)


def record(body, index):
    asset = index[body["id"]]
    bench = index[body["bench"]]
    if asset["id"] == bench["id"]:
        raise ValueError("Scegli un riferimento diverso dallo strumento")
    if any(x["stale"] or x.get("error") or x.get("manual") for x in (asset, bench)):
        raise ValueError("Servono quotazioni recenti da fonti automatiche per entrambi gli strumenti")
    horizon = int(body["days"])
    if horizon not in HORIZONS:
        raise ValueError("Orizzonte non previsto")
    if body["direction"] not in ("above", "below"):
        raise ValueError("Direzione non valida")
    fields = {k: body[k].strip() if isinstance(body[k], str) else "" for k in ("reason", "invalid")}
    if any(not t or len(t) > 800 for t in fields.values()):
        raise ValueError("Specifica sia la tesi sia la condizione che la smentirebbe")
    # Blocca il giorno più avanzato fra fuso locale e UTC.
    date = max(today(), utc()[:10])
    return dict(
        **fields,
        id=asset["id"],
        bench=bench["id"],
        days=horizon,
        anchor=date,
        direction=body["direction"],
        confidence=valid_float(body["confidence"], 50, 100),
        score=asset.get("score"),
        ai=asset.get("aiSignal"),
        aiAt=asset.get("aiAt"),
        date=asset["date"],
        evidence=[
            {k: x.get(k) for k in ("id", "date", "price", "knownAt", "source", "url", "payloadSHA256")}
            for x in (asset, bench)
        ],
    )


def evaluate(item, index, day=None):
    """Usa due chiusure comuni della stessa versione della serie, mai un prezzo antecedente."""
    day = day or today()
    a = index.get(item["id"])
    b = index.get(item["bench"])
    if not a or not b or a.get("manual") or b.get("manual"):
        return dict(state="blocked", error="Serie rimossa o integrata manualmente. Verifica sospesa.")
    aa = {d: v for d, _, v, _ in a["history"] if item["anchor"] < d <= day}
    bb = {d: v for d, _, v, _ in b["history"] if item["anchor"] < d <= day}
    dates = sorted(aa.keys() & bb.keys())
    if not dates:
        if (dt.date.fromisoformat(day) - dt.date.fromisoformat(item["anchor"])).days > 10:
            return dict(state="blocked", error="Prima chiusura comune non disponibile.")
        return dict(state="waiting")
    start = dates[0]
    if (dt.date.fromisoformat(start) - dt.date.fromisoformat(item["anchor"])).days > 10:
        return dict(state="blocked", error="Serie incompleta nei primi dieci giorni.")
    due = (dt.date.fromisoformat(start) + dt.timedelta(days=item["days"])).isoformat()
    end = next((d for d in dates if d >= due), None)
    if not end:
        if (dt.date.fromisoformat(day) - dt.date.fromisoformat(due)).days > 10:
            return dict(state="blocked", start=start, due=due, error="Manca una chiusura comune a scadenza.")
        return dict(state="open", start=start, due=due)
    if (dt.date.fromisoformat(end) - dt.date.fromisoformat(due)).days > 10:
        return dict(
            state="blocked", start=start, due=due, error="Mancano i prezzi nei dieci giorni dopo la scadenza."
        )
    ra, rb = 100 * (aa[end] / aa[start] - 1), 100 * (bb[end] / bb[start] - 1)
    diff = p(ra - rb)
    win = diff > 0 if item["direction"] == "above" else diff < 0
    return dict(
        state="done",
        start=start,
        due=due,
        end=end,
        ret=p(ra),
        benchmark=p(rb),
        diff=diff,
        hit=win,
        brier=round((item["confidence"] / 100 - int(win)) ** 2, 6),
        levels=[[aa[start], aa[end]], [bb[start], bb[end]]],
        known=[a.get("knownAt"), b.get("knownAt")],
    )


def listing(db, index, logger=None):
    resolved = {
        r["symbol"]: json.loads(r["body"])
        for r in db.execute("select * from journal where kind='outcome' order by id")
    }
    notes = {
        r["symbol"]: json.loads(r["body"])
        for r in db.execute("select * from journal where kind='lesson' order by id")
    }
    out = []
    for r in db.execute("select * from journal where kind='hypothesis' order by id desc"):
        key = str(r["id"])
        item = json.loads(r["body"])
        result = resolved.get(key)
        if not result:
            result = evaluate(item, index)
            if result["state"] == "done" and logger:
                logger(db, "outcome", key, result)
        out.append(dict(**item, ref=key, at=r["at"], hash=r["hash"], lesson=notes.get(key), result=result))
    return out
