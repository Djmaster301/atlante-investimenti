"""Motore deterministico di Atlante. Tutti i rapporti di rendimento sono in percentuale."""

import bisect
import collections as c
import datetime as dt
import math
import statistics as st
from decimal import ROUND_HALF_UP
from decimal import Decimal as D


def utc():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def today():
    return dt.date.today().isoformat()


def age(day):
    try:
        return (dt.date.today() - dt.date.fromisoformat(day[:10])).days
    except Exception:
        return 99999


def recent(at, days):
    try:
        when = dt.datetime.fromisoformat(at.replace("Z", "+00:00"))
        if not when.tzinfo:
            when = when.replace(tzinfo=dt.timezone.utc)
        return dt.timedelta(0) <= dt.datetime.now(dt.timezone.utc) - when <= dt.timedelta(days=days)
    except (ValueError, TypeError, AttributeError):
        return False


def p(x):
    return round(x, 4) if x is not None and math.isfinite(x) else None


def sample_ret(series, n, lag=0):
    return p((series[-1 - lag] / series[-1 - lag - n] - 1) * 100) if len(series) > n + lag else None


def stats(a):
    s = [v[2] for v in a["history"]]
    close = [v[1] for v in a["history"]]
    t = 365 if a["kind"] == "crypto" else 252
    r = [100 * (x / y - 1) for x, y in zip(s[1:], s)]
    peak = 0
    dd = 0
    for v in s[-t:]:
        peak = max(peak, v)
        dd = min(dd, v / peak - 1)
    volumes = [v[3] * v[1] for v in a["history"][-21:] if v[3] is not None and v[3] >= 0]
    latest_volume = bool(s and a["history"][-1][3] and a["history"][-1][3] > 0)
    v = p(st.stdev(r[-60:]) * math.sqrt(t)) if len(r) >= 30 else None
    d = a["history"][-1][0] if s else None
    z = {f"r{i}": sample_ret(s, i) for i in [1, 5, 21, 63, 126, 252]}
    return dict(
        **z,
        date=d,
        price=close[-1] if s else None,
        vol=v,
        dd=p(100 * dd) if s else None,
        mom=sample_ret(s, t - t // 12, t // 12),
        short=sample_ret(s, t // 6, t // 12),
        liquidity=p(st.median(volumes)) if volumes else None,
        distance=p((s[-1] / max(s[-t:]) - 1) * 100) if s else None,
        volRatio=p(volumes[-1] / st.median(volumes[:-1]))
        if latest_volume and len(volumes) > 10 and st.median(volumes[:-1]) > 0
        else None,
        spark=s[-55:],
        stale=age(d) > (2 if t == 365 else 5) or age(d) < 0,
    )


WEIGHTS = {
    "stock": dict(quality=20, value=20, growth=15, mom=15, debt=10, revision=10, ai=10),
    "crypto": dict(mom=25, short=20, safe=25, distance=10, liquidity=20),
    "fx": dict(mom=30, short=20, safe=35, distance=15),
    "bond": dict(mom=20, short=10, safe=45, distance=15, liquidity=10),
    "cash": dict(mom=15, short=15, safe=45, distance=15, liquidity=10),
    "default": dict(mom=35, short=15, safe=25, distance=15, liquidity=10),
}


def enrich(raw, ctx, ai, holdings):
    assets = []
    groups = c.defaultdict(list)
    for row in raw:
        a = {**row, **stats(row)}
        key = a["id"]
        f = (ctx.get("facts") or {}).get(key) or {}
        events = [n for n in ctx.get("news", []) if key in n.get("ids", [])][:18]
        known = ai.get(key) or {}
        signal = (
            known.get("signal")
            if not a.get("manual")
            and not a.get("error")
            and not a["stale"]
            and recent(known.get("generatedAt"), 7)
            else None
        )
        a.update(
            facts=f,
            factsAt=f.get("knownAt"),
            quality=None,
            aiSignal=signal,
            aiAt=known.get("generatedAt"),
            events=events,
            eventsAt=max([n.get("knownAt") or "" for n in events], default=None),
            holdings=holdings.get(key),
        )
        a["group"] = a["kind"]
        assets.append(a)
        groups[a["group"]].append(a)
    for kind, group in groups.items():

        def number(x):
            return x if type(x) in (float, int) and math.isfinite(x) else None

        def avg(*vs):
            xs = [n for v in vs if (n := number(v)) is not None]
            return st.mean(xs) if xs else None

        def minus(n):
            return -n if number(n) != None else None

        for a in group:
            f = a["facts"] if recent(a["factsAt"], 120) else {}
            pe = number(f.get("pe"))
            a["_raw"] = {
                "quality": avg(f.get("roe"), f.get("margin")),
                "value": 1 / pe if pe and pe > 0 else None,
                "growth": avg(f.get("growth"), f.get("epsGrowth")),
                "mom": a["mom"],
                "short": a["short"],
                "debt": minus(f.get("debtEquity")),
                "revision": number(f.get("revision")),
                "ai": a["aiSignal"],
                "safe": minus(a["vol"]),
                "distance": a["distance"],
                "liquidity": a["liquidity"],
            }
        weights = WEIGHTS.get(kind, WEIGHTS["default"])
        pool = {
            k: sorted(x["_raw"][k] for x in group if not x["stale"] and x["_raw"][k] is not None)
            for k in weights
        }
        for a in group:
            factors = []
            den = 0
            total = 0
            for k, w in weights.items():
                x = a["_raw"][k]
                xs = pool[k]
                n = len(xs)
                val = None
                if x != None and not a["stale"] and n >= 3:
                    val = round(
                        50 * (bisect.bisect_left(xs, x) + bisect.bisect_right(xs, x) - 1) / (n - 1), 2
                    )
                if k == "ai" and x != None and not a["stale"]:
                    val = round(50 * (1 + x), 2)
                if val != None:
                    total += w * val
                    den += w
                if k == "quality":
                    a["quality"] = val
                factors.append(dict(key=k, weight=w, value=val, count=n, raw=p(x)))
            a["factors"] = factors
            a["coverage"] = den
            a["score"] = (
                round(total / den, 1)
                if den >= (45 if kind == "stock" else 60)
                and (a["liquidity"] is None or a["liquidity"] >= 10000)
                else None
            )
            a.pop("_raw")
    return assets


def compact(a):
    return {k: v for k, v in a.items() if k not in ("history", "events", "holdings", "importedAt")}


def money(x):
    return D(str(x)).quantize(D(".01"), rounding=ROUND_HALF_UP)


def valid_float(v, lo=0, hi=1e10):
    if isinstance(v, bool):
        raise ValueError("Atteso un numero")
    x = float(v)
    if not lo <= x <= hi:
        raise ValueError("Valore fuori intervallo")
    return x


def demo(assets):
    ids = {a["id"]: a for a in assets if len(a["history"]) >= 70}
    start = dt.date.today() - dt.timedelta(days=120)
    out = [dict(date=start.isoformat(), type="deposit", amount=10000)]
    for key, amount in [
        ("VWCE.DE", 3800),
        ("AGGH.MI", 1900),
        ("MSFT", 1000),
        ("BTC", 800),
        ("PHAU.MI", 900),
        ("EUNL.DE", 900),
    ]:
        if key not in ids:
            continue
        row = next((v for v in ids[key]["history"] if v[0] >= start.isoformat()), None)
        if row:
            out.append(
                dict(date=row[0], type="buy", id=key, qty=round(amount / row[1], 7), price=row[1], fee=1)
            )
    return out


def portfolio(assets, entries):
    """EOD close, saldi in centesimi. Flussi esterni contabilizzati a inizio giornata."""
    import itertools

    index = {a["id"]: a for a in assets}
    cash = D("0")
    lots = {}
    totals = []
    book = {}
    flows = c.defaultdict(float)
    log = sorted(entries, key=lambda r: r["date"])
    returns = []
    invested = 0
    fees = 0
    for e in log:
        day = dt.date.fromisoformat(e["date"])
        if e["date"] != day.isoformat() or day > dt.date.today() or day < dt.date(1990, 1, 1):
            raise ValueError("Data non ammessa")
        typ = e["type"]
        fee = money(valid_float(e.get("fee", 0)))
        fees += float(fee)
        if typ in ["deposit", "withdraw", "income", "fee"]:
            val = money(valid_float(e["amount"], 0.01)) * (1 if typ in ["income", "deposit"] else -1)
            if typ in ["deposit", "withdraw"]:
                flows[e["date"]] += float(val)
                invested += float(val)
            if typ == "fee":
                fees -= float(val)
            cash += val
        elif typ in ["buy", "sell"]:
            key = e["id"]
            a = index.get(key)
            if not a or not a["price"]:
                raise ValueError("Strumento senza prezzo disponibile")
            qty = D(str(valid_float(e["qty"], 1e-10)))
            price = D(str(valid_float(e["price"], 1e-10)))
            holding, cost = lots.get(key, (D(0), D(0)))
            value = money(qty * price)
            if not value:
                raise ValueError("Controvalore inferiore a un centesimo")
            if typ == "buy":
                lots[key] = (holding + qty, cost + value + fee)
                cash -= value
            else:
                if qty > holding:
                    raise ValueError("Quantità insufficiente. Non sono ammesse posizioni corte.")
                lots[key] = (holding - qty, cost * (holding - qty) / holding)
                cash += value
        else:
            raise ValueError("Tipo di movimento non valido")
        cash -= fee
        if cash < 0:
            raise ValueError("Saldo insufficiente al " + e["date"] + ". Registra prima il versamento.")
        book[e["date"]] = (float(cash), {k: float(q) for k, (q, b) in lots.items() if q})
    series = {k: {v[0]: v[1] for v in index[k]["history"]} for k in lots}
    dates = (
        sorted(set(book) | {d for ts in series.values() for d in ts if d >= log[0]["date"]}) if log else []
    )
    q = {}
    last = {}
    lastday = {}
    bal = 0
    prev = 0
    chain = 1
    gap = False
    carry = 0
    peak = 1
    dd = 0
    if dates:
        for k, ts in series.items():
            previous = max((day for day in ts if day < dates[0]), default=None)
            if previous:
                last[k] = ts[previous]
                lastday[k] = previous
    for d in dates:
        if d in book:
            bal, q = book[d]
        for k, ts in series.items():
            if d in ts:
                last[k] = ts[d]
                lastday[k] = d
        if any(k not in last for k in q):
            gap = True
            continue
        if any(d not in series[k] for k in q):
            carry += 1
        if any(
            (dt.date.fromisoformat(d) - dt.date.fromisoformat(lastday[k])).days
            > (2 if index[k]["kind"] == "crypto" else 5)
            for k in q
        ):
            gap = True
            continue
        v = round(bal + sum(float(money(D(str(n)) * D(str(last[k])))) for k, n in q.items()), 2)
        # Un prelievo superiore al saldo iniziale può includere utili della giornata.
        # In quel caso non è possibile assegnare un rendimento con flussi a inizio giornata.
        capital = round(prev + flows[d], 8)
        if capital > 0:
            ret = v / capital
            chain *= ret
            returns.append(ret - 1)
            peak = max(peak, chain)
            dd = min(dd, chain / peak - 1)
        elif v > 0 or capital < 0:
            gap = True
        totals.append([d, round(v, 2), p(100 * (chain - 1)) if not gap else None])
        prev = v
    positions = []
    for k, (qty, cost) in lots.items():
        if not qty:
            continue
        a = index[k]
        value = float(money(qty * D(str(a["price"]))))
        positions.append(
            dict(id=k, value=value, qty=float(qty), basis=float(cost), pnl=p(value - float(cost)))
        )
    value = float(cash) + sum(x["value"] for x in positions)
    overlaps = []
    look = c.defaultdict(float)
    looknames = {}
    for x in positions:
        x["weight"] = 100 * x["value"] / value if value else 0
        a = index[x["id"]]
        h = a.get("holdings") or {}
        pieces = h.get("items") or (
            [{"id": a["id"], "weight": 100, "name": a["name"]}] if a["kind"] == "stock" else []
        )
        x["components"] = {i["id"]: i["weight"] for i in pieces}
        x["lookDate"] = h.get("date")
        for i in pieces:
            look[i["id"]] += x["weight"] * i["weight"] / 100
            looknames[i["id"]] = i["name"]
    for x, y in itertools.combinations(positions, 2):
        u, v = x["components"], y["components"]
        if u and v:
            common = sorted(u.keys() & v.keys())
            if common:
                overlaps.append(
                    dict(a=x["id"], b=y["id"], common=common, pct=p(sum(min(u[k], v[k]) for k in common)))
                )
    irr = None
    if log and value > 0 and not any(r["type"] == "withdraw" for r in log):
        t = dt.date.today()
        cf = [((t - dt.date.fromisoformat(d)).days / 365.25, f) for d, f in flows.items() if f]
        if cf and cf[0][0] >= 30 / 365.25 and all(f > 0 for _, f in cf):

            def npv(x):
                return sum(f * (1 + x) ** yrs for yrs, f in cf) - value

            lo, hi = -0.999999, 1000
            if npv(lo) <= 0 <= npv(hi):
                for _ in range(75):
                    mid = (lo + hi) / 2
                    if npv(mid) > 0:
                        hi = mid
                    else:
                        lo = mid
                irr = p(100 * mid)
    return dict(
        positions=sorted(positions, key=lambda x: -x["value"]),
        cash=float(cash),
        invested=p(invested),
        value=round(value, 2),
        pnl=round(value - invested, 2),
        twr=None if gap or not returns else p(100 * (chain - 1)),
        irr=irr,
        fees=round(fees, 2),
        dd=None if gap or not returns else p(dd * 100),
        curve=totals,
        entries=log,
        carry=carry,
        gap=gap,
        overlaps=overlaps,
        look=[
            dict(id=k, name=looknames[k], weight=p(v)) for k, v in sorted(look.items(), key=lambda x: -x[1])
        ],
    )
