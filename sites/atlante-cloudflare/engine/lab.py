"""Atlante laboratory. Deterministic daily replay and append-only prospective trials.
No network access or side effects outside the caller's SQLite transaction.
"""

from __future__ import annotations

import hashlib
import json
import math
import random
from bisect import bisect_right
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from statistics import mean, median, stdev

VERSION = "atlante-lab-1.1"
VERSIONS = ("atlante-lab-1.0", VERSION)
COVERAGE_WINDOW = 20
COVERAGE_PCT = 80
REPLICAS = 100
CLASSES = ("stock", "etf", "bond", "cash", "commodity", "realestate", "crypto", "fx")
STRATEGIES = ("momentum", "allocation", "quality", "events")
BENCH = dict(
    stock="VWCE.DE",
    etf="VWCE.DE",
    bond="AGGH.MI",
    cash="XEON.DE",
    crypto="BTC",
    fx="USD",
    commodity="PHAU.MI",
    realestate="IWDP.MI",
)
LABELS = ["Passivo", "Quantitativo", "Ibrido", "Solo AI", "Casuale"]
DKEYS = ["A", "B", "C", "D", "E"]


def dump(x):
    return json.dumps(x, ensure_ascii=False, allow_nan=False, sort_keys=True, separators=(",", ":"))


def sha(x):
    return hashlib.sha256(dump(x).encode()).hexdigest()


def usable(v):
    return isinstance(v, (float, int)) and not isinstance(v, bool) and math.isfinite(v)


def allowed_time(value, now, maxdays=365):
    if not value:
        return False
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        dt = dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        return dt <= now and (maxdays is None or now - dt <= timedelta(days=maxdays))
    except (ValueError, TypeError):
        return False


def config(p):
    def number(key, value, lo, hi, integral=False):
        x = p.get(key, value)
        if not usable(x) or not lo <= x <= hi or (integral and int(x) != x):
            raise ValueError(f"Parametro non valido: {key}")
        return int(x) if integral else float(x)

    s = p.get("strategy", "momentum")
    k = p.get("kind", "stock")
    f = p.get("frequency", "monthly")
    if s not in STRATEGIES or k not in CLASSES or (s == "momentum" and f not in ("weekly", "monthly")):
        raise ValueError("Strategia, frequenza o classe non valida")
    if s == "quality":
        k = "stock"
    if s == "allocation":
        k = "etf"
    return dict(
        strategy=s,
        kind=k,
        frequency={"events": "daily", "quality": "quarterly", "allocation": "monthly"}.get(s, f),
        capital=number("capital", 10000, 100, 100000000),
        bps=number("bps", 5, 0, 500),
        fixed=number("fixed", 1, 0, 100),
        tax=number("tax", 0, 0, 100),
        seed=number("seed", 42, 0, 99999999, True),
        count=5 if s == "allocation" else number("count", 5, 1, 25, True),
        days=number("days", 365, 30, 1825, True),
        cryptoCap=number("cryptoCap", 5, 0, 20) if s == "allocation" else 0,
        aiCost=number("aiCost", 0, 0, 1000),
    )


def prepare(cfg, assets, through=None, universe=None):
    """The asset registry is fixed before replay. No eligibility by end-period availability."""
    pools = set(("etf", "bond", "cash", "crypto") if cfg["strategy"] == "allocation" else [cfg["kind"]])
    selected = {a["id"]: a for a in assets if a["kind"] in pools or a["id"] == BENCH[cfg["kind"]]}
    if universe is not None:
        selected = {k: a for k, a in selected.items() if k in universe}
    bars = {}
    for k, a in selected.items():
        bydate = {
            r[0]: r[2]
            for r in a.get("history", [])
            if len(r) > 2 and usable(r[2]) and r[2] > 0 and (not through or r[0] <= through)
        }
        if bydate:
            ds = sorted(bydate)
            bars[k] = (ds, [bydate[d] for d in ds])
    bench = BENCH[cfg["kind"]]
    missing = sorted(set(passive(cfg)) - bars.keys())
    if missing:
        raise ValueError(
            "Manca lo storico del riferimento " + ", ".join(missing) + ". Aggiorna i dati di mercato."
        )
    return selected, bars, bench


def coverage_peaks(cfg, selected, bars, bench, observed=None):
    """Only the previous benchmark sessions determine the quorum, never later prices."""
    groups = [g for g, w, _ in groups_for(cfg) if w > 0]
    counts = {g: Counter() for g in groups}
    for k, (dates, _) in bars.items():
        if observed and not allowed_time(selected[k].get("knownAt"), observed, None):
            continue
        g = selected[k]["kind"]
        if g in counts:
            counts[g].update(dates)
    calendar = bars[bench][0]
    out = {}
    for i, day in enumerate(calendar):
        prior = calendar[max(0, i - COVERAGE_WINDOW) : i]
        out[day] = {g: max((counts[g][p] for p in prior), default=0) for g in groups}
    return out


def gaps(fr):
    observed = Counter(fr["groups"].values())
    missing = []
    for kind, peak in sorted(fr.get("coveragePeaks", {}).items()):
        required = max(1, math.ceil(peak * COVERAGE_PCT / 100))
        if observed[kind] < required:
            missing.append(dict(kind=kind, quoted=observed[kind], required=required, peak=peak))
    return missing


def frame(cfg, selected, bars, bench, day, observed=None, peaks=None):
    """Prices on benchmark session only. Prospective inputs cannot be backdated."""
    live = observed is not None

    def allowed(t, limit):
        return live and allowed_time(t, observed, limit)

    prices = {}
    scores = {}
    ais = {}
    info = {}
    events = {}
    times = {}
    groups = {}
    for k, (dates, values) in sorted(bars.items()):
        i = bisect_right(dates, day) - 1
        if i < 0 or dates[i] != day:
            continue
        a = selected[k]
        if live and not allowed(a.get("knownAt"), 12):
            continue
        prices[k] = values[i]
        if cfg["strategy"] != "allocation" and a["kind"] != cfg["kind"]:
            continue
        groups[k] = a["kind"]
        if usable(a.get("aiSignal")) and -1 <= a["aiSignal"] <= 1 and allowed(a.get("aiAt"), 7):
            ais[k] = a["aiSignal"]
            times[k] = a["aiAt"]
        if cfg["strategy"] == "quality":
            value = a.get("quality")
            if usable(value) and 0 <= value <= 100 and allowed(a.get("factsAt"), 180):
                scores[k] = value
                info[k] = a["factsAt"]
        elif cfg["strategy"] == "events":
            entries = [
                {j: e.get(j) for j in ("id", "title", "url", "source", "date", "knownAt")}
                for e in (a.get("events") or [])
                if k in (e.get("ids") or [])
                and allowed(e.get("date"), 5)
                and allowed(e.get("knownAt") or a.get("eventsAt"), 5)
            ]
            if entries:
                scores[k] = len(entries)
                events[k] = entries
                info[k] = max(e.get("knownAt") or a.get("eventsAt") for e in entries)
        elif i >= 63:
            scores[k] = round(100 * (values[i - 5] / values[i - 63] - 1), 8)
    if peaks is None:
        peaks = coverage_peaks(cfg, selected, bars, bench, observed)
    return dict(
        day=observed.date().isoformat() if live else day,
        bar=day,
        bench=bench,
        prices=prices,
        coveragePeaks=peaks[day],
        scores=scores,
        ai=ais,
        groups=groups,
        aiAt=times,
        factsAt=info,
        events=events,
        passive=passive(cfg),
        knownAt=observed.isoformat() if live else None,
    )


def period(day, freq):
    d = date.fromisoformat(day)
    return {
        "weekly": d.isocalendar()[:2],
        "monthly": day[:7],
        "daily": day,
        "quarterly": (d.year, (d.month - 1) // 3),
    }[freq]


def groups_for(cfg):
    if cfg["strategy"] == "allocation":
        cap = cfg["cryptoCap"] / 100
        return [("etf", 0.7 - cap, 2), ("bond", 0.2, 1), ("cash", 0.1, 1), ("crypto", cap, 1)]
    return [(cfg["kind"], 1.0, cfg["count"])]


def passive(cfg):
    return {BENCH[g]: w for g, w, _ in groups_for(cfg) if w > 0}


def candidate_sets(cfg, fr):
    return [
        (sorted([k for k in fr["scores"] if fr["groups"][k] == g], key=lambda k: (-fr["scores"][k], k)), w, n)
        for g, w, n in groups_for(cfg)
        if w > 0
    ]


def choose(candidates, fr, role, rng):
    if role == "A":
        return fr.get("passive", {fr["bench"]: 1.0})
    out = {}
    for keys, w, n in candidates:
        if not keys:
            continue
        ranked = keys
        if role == "E":
            ranked = rng.sample(keys, min(n, len(keys)))
        elif role == "D":
            ranked = sorted((k for k in keys if fr["ai"].get(k, 0) > 0), key=lambda k: (-fr["ai"][k], k))
        elif role == "C":
            # A neutral/missing model decision never promotes itself into a predictive signal.
            idx = {k: i for i, k in enumerate(keys)}
            ranked = sorted(keys, key=lambda k: idx[k] - fr["ai"].get(k, 0) * max(1, len(keys) * 0.15))
        share = w / min(n, len(keys))
        out.update((k, share) for k in ranked[:n])
    return out


class Book:
    def __init__(self, cfg, role, record=True):
        self.cfg = cfg
        self.role = role
        self.cash = cfg["capital"]
        self.positions = {}
        self.basis = {}
        self.pending = None
        self.fees = 0.0
        self.tax = 0.0
        self.aiCost = 0.0
        self.volume = 0.0
        self.pnl = []
        self.trades = []
        self.record = record
        self.count = 0
        self.frozen = 0
        self.rejected = 0
        self.nav = [self.cash] if record else []
        self.gross = []
        self.end = self.cash

    def mark(self, prices):
        return self.cash + sum(q * prices[k] for k, q in self.positions.items())

    def execute(self, fr):
        if self.pending is None:
            return
        signal, weights = self.pending
        prices = fr["prices"]
        if fr["bar"] <= signal:
            return
        if not (set(weights) | set(self.positions)) <= prices.keys():
            self.frozen += 1
            return
        self.pending = None
        value = self.mark(prices)
        rate = self.cfg["bps"] / 10000
        fixed = self.cfg["fixed"]
        want = {
            k: weights.get(k, 0) * value - self.positions.get(k, 0) * prices[k]
            for k in sorted(set(weights) | set(self.positions))
        }

        # Net settlement: sells fund buys. Reserve variable and fixed costs before sizing.
        def fill(k, amount):
            if abs(amount) < 0.005:
                return
            p = prices[k]
            units = amount / p
            fee = abs(amount) * rate + fixed
            gain = None
            tax = 0.0
            if amount < 0:
                unit_cost = self.basis[k] / self.positions[k]
                gain = -amount - fee + units * unit_cost
                tax = max(0.0, gain) * self.cfg["tax"] / 100
                if self.cash - amount - fee - tax < -0.00001:
                    self.rejected += 1
                    return
                self.basis[k] += units * unit_cost
                if self.record:
                    self.pnl.append(gain - tax)
            else:
                self.basis[k] = self.basis.get(k, 0.0) + amount + fee
            self.positions[k] = self.positions.get(k, 0.0) + units
            if self.positions[k] < 1e-10:
                self.positions.pop(k, None)
                self.basis.pop(k, None)
            self.fees += fee
            self.tax += tax
            self.volume += abs(amount)
            self.cash -= amount + fee + tax
            if self.cash < -0.00001:
                raise ArithmeticError("Liquidità negativa")
            self.cash = max(0.0, self.cash)
            self.count += 1
            if self.record:
                self.trades.append(
                    dict(
                        symbol=k,
                        signal=signal,
                        execution=fr["bar"],
                        price=p,
                        units=units,
                        value=amount,
                        fees=fee,
                        tax=tax,
                        pnl=None if gain is None else gain - tax,
                    )
                )

        for k, a in want.items():
            if a < -0.005:
                fill(k, a)
        buys = [(k, v) for k, v in want.items() if v > 0.005]
        total = sum(v for _, v in buys)
        if total:
            scale = min(1.0, max(0.0, self.cash - len(buys) * fixed) / (total * (1 + rate)))
            if scale == 0:
                self.rejected += len(buys)
            for k, v in buys:
                fill(k, v * scale)

    def capture(self, marks, elapsed):
        if self.role in ("C", "D"):
            self.aiCost = self.cfg["aiCost"] * 12 * elapsed / 365
        value = self.mark(marks)
        self.end = value - self.aiCost
        if self.record:
            self.gross.append(value)
            self.nav.append(self.end)

    def decide(self, fr, targets):
        if self.role == "A" and (self.positions or self.pending):
            return
        if self.pending and self.pending[0] >= fr["bar"]:
            return
        if (
            self.cfg["strategy"] == "allocation"
            and self.positions
            and self.positions.keys() <= fr["prices"].keys()
        ):
            v = self.mark(fr["prices"])
            current = {k: q * fr["prices"][k] / v for k, q in self.positions.items()}
            if set(current) == set(targets) and all(abs(current[k] - w) <= 0.05 for k, w in targets.items()):
                return
        self.pending = (fr["day"], targets)


def pct(a, b):
    return (a / b - 1) * 100 if b else None


def quantile(values, u):
    s = sorted(values)
    i = u * (len(s) - 1)
    return s[int(i)] * (1 - i % 1) + s[math.ceil(i)] * (i % 1)


def block_interval(values, stat):
    """Matched moving blocks. Exploratory only, no correction for model selection."""
    rng = random.Random(137)
    dist = []
    n = len(values)
    for _ in range(250):
        draws = []
        while len(draws) < n:
            j = rng.randrange(n - 4)
            draws.extend(values[j : j + 5])
        dist.append(stat(draws[:n]))
    return [quantile(dist, 0.025), quantile(dist, 0.975)]


def incremental(quant, hybrid, decisions, days_ai, changes):
    # Comparing C vs B isolates the contribution of the model within the same policy.
    # AI costs are external and do not alter order sizes.
    out = dict(
        net=hybrid.end - quant.end,
        fees=hybrid.aiCost,
        beforeAI=hybrid.gross[-1] - quant.gross[-1],
        decisions=decisions,
        withAI=days_ai,
        changed=changes,
        avg=None,
        median=None,
        interval=None,
    )
    b = quant.nav[1:]
    c = hybrid.nav[1:]
    if len(b) > 1 and min(b) > 0 and min(c) > 0:
        excess = [10000 * (c[i] / c[i - 1] - b[i] / b[i - 1]) for i in range(1, len(c))]
        out.update(avg=mean(excess), median=median(excess))
        if len(excess) >= 60 and changes:
            out["interval"] = block_interval(excess, mean)
    return out


def metrics(book, dates, base, marks, nper):
    values = book.nav[1:]
    positive = min(values) > 0
    rets = [b / a - 1 for a, b in zip(values, values[1:])] if positive else []
    bret = [b / a - 1 for a, b in zip(base, base[1:])]
    active = [a - b for a, b in zip(rets, bret)]
    n = len(rets)
    high = 0
    peak = 0
    trough = 0
    worst = 0.0
    for i, val in enumerate(values):
        if val > values[high]:
            high = i
        d = pct(val, values[high])
        if d < worst:
            worst = d
            peak = high
            trough = i
    sr = vol = sortino = se = te = band = beta = alpha = None
    if n >= 20:
        vol = stdev(rets) * math.sqrt(nper) * 100
        neg = math.sqrt(mean(min(0, r) ** 2 for r in rets))
        if vol > 1e-9:
            sr = mean(rets) * nper * 100 / vol
            se = math.sqrt((nper + sr**2 / 2) / n)
        if neg:
            sortino = mean(rets) * math.sqrt(nper) / neg
        te = stdev(active) * math.sqrt(nper) * 100
        if stdev(bret) > 1e-10:
            bavg = mean(bret)
            beta = sum((b - bavg) * r for b, r in zip(bret, rets)) / sum((r - bavg) ** 2 for r in bret)
            alpha = (mean(rets) - beta * bavg) * nper * 100
        if n >= 60:
            band = block_interval(active, lambda sample: stdev(sample) * math.sqrt(nper) * 100)
    gains = [x for x in book.pnl if x > 0]
    losses = [x for x in book.pnl if x < 0]
    elapsed = (date.fromisoformat(dates[-1]) - date.fromisoformat(dates[0])).days
    cagr = 100 * ((values[-1] / values[0]) ** (365 / elapsed) - 1) if elapsed >= 365 and positive else None
    return dict(
        key=book.role,
        name=LABELS[DKEYS.index(book.role)],
        end=values[-1],
        ret=pct(values[-1], values[0]),
        dd=worst,
        cagr=cagr,
        positive=positive,
        fromPeak=dates[peak],
        toLow=dates[trough],
        n=n,
        vol=vol,
        sharpe=sr,
        se=se,
        sortino=sortino,
        tracking=te,
        trackingCI=band,
        beta=beta,
        alpha=alpha,
        turnover=book.volume / mean(book.gross) * 100,
        fees=book.fees,
        aiCost=book.aiCost,
        tax=book.tax,
        trades=book.count,
        frozen=book.frozen,
        rejected=book.rejected,
        win=len(gains) * 100 / len(book.pnl) if book.pnl else None,
        avgWin=mean(gains) if gains else None,
        medianWin=median(gains) if gains else None,
        medianLoss=median(losses) if losses else None,
        avgLoss=mean(losses) if losses else None,
        cash=book.cash,
        positions={k: q * marks[k] for k, q in book.positions.items()},
        pending=book.pending,
    )


def simulate(cfg, frames, live=False, version=VERSION):
    if not frames:
        raise ValueError("Nessuna osservazione disponibile")
    if version not in VERSIONS:
        raise ValueError("Versione incompatibile")
    start = date.fromisoformat(frames[0]["day"])
    roles = DKEYS if live else ["A", "B", "E"]
    books = [Book(cfg, k) for k in roles] + [Book(cfg, "E", False) for _ in range(REPLICAS - 1)]
    rngs = [random.Random(cfg["seed"] + max(0, i - len(roles) + 1)) for i in range(len(books))]
    prior = None
    marks = {}
    chart = []
    stale = 0
    used = 0
    seen = 0
    usedSignals = 0
    decisions = days_ai = changes = 0
    deferred = []
    for fr in frames:
        day = fr["day"]
        prices = fr["prices"]
        marks.update(prices)
        elapsed = (date.fromisoformat(day) - start).days
        current = period(day, cfg["frequency"])
        trade = current != prior
        if trade and version == VERSION:
            missing = gaps(fr)
            if missing:
                deferred.append(dict(day=day, bar=fr["bar"], gaps=missing))
                trade = False
        if trade:
            candidates = candidate_sets(cfg, fr)
            eligible = (
                {key for keys, _, _ in candidates for key in keys}
                if version == VERSION
                else set(fr["scores"])
            )
            used += len(eligible)
            signals = len(eligible & set(fr["ai"]))
            usedSignals += signals
            decisions += 1
            days_ai += int(signals > 0)
            seen += (
                sum(g in fr.get("coveragePeaks", {}) for g in fr["groups"].values())
                if version == VERSION
                else len(fr["groups"])
            )
            # A failed quorum does not close the period. Retry on the next observation.
            prior = current
        if any(not b.positions.keys() <= prices.keys() for b in books):
            stale += 1
        for book, rng in zip(books, rngs):
            book.execute(fr)
            book.capture(marks, elapsed)
            if trade:
                targets = choose(candidates, fr, book.role, rng)
                if book.role == "B":
                    quant_targets = targets
                if book.role == "C" and targets != quant_targets:
                    changes += 1
                book.decide(fr, targets)
        chart.append(dict(day=day, **{b.role: b.end for b in books if b.record}))
    rand = [b.end for b in books if b.role == "E"]
    dates = [r["day"] for r in chart]
    annual = 365 if cfg["kind"] == "crypto" else 252
    if live and elapsed > 0:
        annual = round(365 * (len(chart) - 1) / elapsed, 1)
    stats = [metrics(b, dates, books[0].nav[1:], marks, annual) for b in books if b.record]
    for m in stats:
        m["percentile"] = (
            100 * sum(1 if v < m["end"] else 0.5 if v == m["end"] else 0 for v in rand) / len(rand)
        )
    return dict(
        config=cfg,
        version=version,
        bench=frames[0]["bench"],
        benchmark=frames[0].get("passive", {frames[0]["bench"]: 1.0}),
        deferred=deferred,
        coverageRule=dict(window=COVERAGE_WINDOW, pct=COVERAGE_PCT) if version == VERSION else None,
        chart=chart,
        metrics=stats,
        randomMean=mean(rand),
        randomUnique=len(set(round(n, 2) for n in rand)),
        incremental=incremental(books[1], books[2], decisions, days_ai, changes) if live else None,
        random=[quantile(rand, q) for q in (0.05, 0.5, 0.95)],
        replicas=REPLICAS,
        stale=stale,
        orders={b.role: b.trades for b in books if b.record},
        used=used,
        seen=seen,
        usedSignals=usedSignals,
        last=frames[-1],
        live=live,
        frequency=annual,
    )


def historical_frames(p, assets):
    cfg = config(p)
    cfg["aiCost"] = 0.0
    if cfg["strategy"] in ("quality", "events"):
        raise ValueError("Questa strategia richiede il registro prospettico")
    cutoff = date.fromisoformat(p["asOf"]) if p.get("asOf") else datetime.now(timezone.utc).date()
    if cutoff > datetime.now(timezone.utc).date():
        raise ValueError("Data futura")
    selected, bars, bench = prepare(cfg, assets, cutoff.isoformat())
    dates = bars[bench][0]
    first = (date.fromisoformat(dates[-1]) - timedelta(days=cfg["days"])).isoformat()
    peaks = coverage_peaks(cfg, selected, bars, bench)
    frames = [frame(cfg, selected, bars, bench, d, peaks=peaks) for d in dates if d >= first]
    # Start all accounts together, once at least one candidate per sleeve has enough history.
    while frames and (
        not passive(cfg).keys() <= frames[0]["prices"].keys()
        or any(not keys for keys, w, n in candidate_sets(cfg, frames[0]))
    ):
        frames.pop(0)
    if len(frames) < 2:
        raise ValueError(
            "Storico insufficiente. Occorrono 64 sedute per almeno un candidato in ogni classe e una data di esecuzione."
        )
    return cfg, frames


def backtest(p, assets):
    cfg, frames = historical_frames(p, assets)
    report = simulate(cfg, frames)
    report["hash"] = sha([VERSION, cfg, frames])
    report["days"] = (date.fromisoformat(frames[-1]["day"]) - date.fromisoformat(frames[0]["day"])).days
    return report


def schema(db):
    ddl = [
        "runs (id INTEGER PRIMARY KEY, created TEXT NOT NULL, protocol TEXT NOT NULL, digest TEXT NOT NULL UNIQUE)",
        "frames (run INTEGER, day TEXT, payload TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(run,day))",
        "stops (run INTEGER PRIMARY KEY, at TEXT NOT NULL)",
        "variants (digest TEXT PRIMARY KEY, created TEXT NOT NULL, parameters TEXT NOT NULL)",
    ]
    for s in ddl:
        db.execute("CREATE TABLE IF NOT EXISTS lab_" + s)
        table = s.split()[0]
        for op in ("UPDATE", "DELETE"):
            db.execute(f"""CREATE TRIGGER IF NOT EXISTS lab_{table}_no_{op}
                         BEFORE {op} ON lab_{table} BEGIN SELECT RAISE(ABORT,'Registro in sola aggiunta'); END""")


def live_frame(cfg, assets, now, universe=None, benchmark=None):
    selected, bars, bench = prepare(cfg, assets, now.date().isoformat(), universe)
    if benchmark:
        if benchmark not in bars:
            raise ValueError("Benchmark non aggiornato")
        bench = benchmark
    day = bars[bench][0][-1]
    if (now.date() - date.fromisoformat(day)).days > (2 if cfg["kind"] == "crypto" else 5):
        raise ValueError(f"Riferimento {bench} fermo al {day}. Aggiorna i prezzi prima di registrare.")
    f = frame(cfg, selected, bars, bench, day, now)
    if bench not in f["prices"]:
        raise ValueError("Osservazione del riferimento scaduta")
    f["acquired"] = {k: selected[k].get("knownAt") for k in f["prices"]}
    return f, selected


def screen(cfg, assets, now):
    """Preview exactly the signal universe of a registration at this instant."""
    f, selected = live_frame(cfg, assets, now)
    sets = candidate_sets(cfg, f)
    keys = [key for k, _, _ in sets for key in k]
    ready = [key for key in keys if key in f["ai"]]
    # Alternate sleeves, prioritising candidates that lack a model response.
    order = [
        k[i] for i in range(max((len(k) for k, _, _ in sets), default=0)) for k, _, _ in sets if i < len(k)
    ]
    ranked = sorted((k for k in order if not selected[k].get("stale")), key=lambda k: k in f["ai"])
    return dict(
        batch=ranked[:8],
        count=len(keys),
        ai=len(ready),
        bar=f["bar"],
        gaps=gaps(f),
        lastAI=max((f["aiAt"][k] for k in ready), default=None),
    )


def add_frame(db, run, f, previous):
    digest = sha([previous, f])
    db.execute("INSERT OR IGNORE INTO lab_frames VALUES (?,?,?,?)", (run, f["day"], dump(f), digest))


def start(cfg, assets, db, now):
    f, selected = live_frame(cfg, assets, now)
    protocol = dict(
        cfg=cfg,
        bench=f["bench"],
        universe=sorted(selected),
        version=VERSION,
        registered=now.isoformat(),
        sources={k: a.get("url") for k, a in selected.items()},
    )
    for run, raw in db.execute(
        "SELECT id,protocol FROM lab_runs WHERE id NOT IN (SELECT run FROM lab_stops)"
    ):
        former = json.loads(raw)
        if former["version"] == VERSION and former["cfg"] == cfg:
            return run
    if (
        db.execute("SELECT COUNT(*) FROM lab_runs WHERE id NOT IN (SELECT run FROM lab_stops)").fetchone()[0]
        >= 20
    ):
        raise ValueError("Massimo 20 protocolli attivi. Archivia una prova prima di avviarne un’altra.")
    digest = sha(protocol)
    run = db.execute(
        "INSERT INTO lab_runs(created,protocol,digest) VALUES(?,?,?)",
        (now.isoformat(), dump(protocol), digest),
    ).lastrowid
    add_frame(db, run, f, digest)
    return run


def advance(assets, db, now=None):
    schema(db)
    now = now or datetime.now(timezone.utc)
    changes = []
    for run, raw in db.execute(
        "SELECT id,protocol FROM lab_runs WHERE id NOT IN (SELECT run FROM lab_stops)"
    ):
        protocol = json.loads(raw)
        if protocol["version"] not in VERSIONS:
            continue
        row = db.execute(
            "SELECT day,payload,digest FROM lab_frames WHERE run=? ORDER BY day DESC LIMIT 1", (run,)
        ).fetchone()
        if not row or row[0] >= now.date().isoformat():
            continue
        prior = json.loads(row[1])
        try:
            obs, _ = live_frame(protocol["cfg"], assets, now, protocol["universe"], protocol["bench"])
        except ValueError:
            continue
        if obs["bar"] <= prior["bar"]:
            continue
        if protocol["version"] != VERSION:
            obs.pop("coveragePeaks", None)
        # Freeze the actually observed ratio. A later split/dividend may rebase older adjusted quotes.
        links = {**prior.get("anchors", {}), **{k: [prior["bar"], v] for k, v in prior["prices"].items()}}
        obs["anchors"] = links
        byid = {a["id"]: a for a in assets}
        for k in list(obs["prices"]):
            if k not in links:
                continue
            base_day, base = links[k]
            past = next((r[2] for r in reversed(byid[k].get("history") or []) if r[0] == base_day), None)
            if usable(past) and past > 0:
                obs["prices"][k] *= base / past
            else:
                for key in ("prices", "scores", "ai", "events", "groups"):
                    obs[key].pop(k, None)
        if obs["bench"] not in obs["prices"]:
            continue
        add_frame(db, run, obs, row[2])
        changes.append(run)
    return changes


def trial(db, run, export=False):
    row = db.execute("SELECT protocol,digest FROM lab_runs WHERE id=?", (run,)).fetchone()
    if not row:
        raise ValueError("Protocollo inesistente")
    protocol = json.loads(row[0])
    prev = row[1]
    frames = []
    hashes = []
    if sha(protocol) != prev:
        raise ValueError("Protocollo alterato")
    for raw, digest in db.execute("SELECT payload,digest FROM lab_frames WHERE run=? ORDER BY day", (run,)):
        framevalue = json.loads(raw)
        if sha([prev, framevalue]) != digest:
            raise ValueError("L’impronta delle osservazioni non coincide")
        frames.append(framevalue)
        hashes.append(digest)
        prev = digest
    if export:
        return dict(protocol=protocol, protocolHash=row[1], frames=frames, hashes=hashes)
    if protocol["version"] not in VERSIONS:
        raise ValueError("Versione incompatibile. Esporta la prova originale.")
    report = simulate(protocol["cfg"], frames, True, protocol["version"])
    report.update(hash=prev, protocolHash=row[1], run=run)
    return report


def handle(action, payload, assets, db):
    schema(db)
    now = datetime.now(timezone.utc)
    if action == "screen":
        return screen(config(payload), assets, now)
    if action == "replay":
        cfg, frames = historical_frames(payload, assets)
        digest = sha([VERSION, cfg, frames])
        if digest != payload.get("hash"):
            raise ValueError("I dati o i parametri sono cambiati. Ripeti il test prima di esportare.")
        return dict(version=VERSION, cfg=cfg, frames=frames, hash=digest)
    if action == "backtest":
        result = backtest(payload, assets)
        db.execute(
            "INSERT OR IGNORE INTO lab_variants VALUES (?,?,?)",
            (
                result["hash"],
                now.isoformat(),
                dump(
                    dict(
                        cfg=result["config"],
                        start=result["chart"][0]["day"],
                        end=result["chart"][-1]["day"],
                        version=VERSION,
                    )
                ),
            ),
        )
        result["trials"] = db.execute("SELECT COUNT(*) FROM lab_variants").fetchone()[0]
        return result
    if action not in ("status", "register", "stop", "export", "variants"):
        raise ValueError("Operazione sconosciuta")
    if action == "variants":
        return [
            dict(hash=r[0], created=r[1], **json.loads(r[2]))
            for r in db.execute("SELECT digest,created,parameters FROM lab_variants ORDER BY created")
        ]
    run = int(payload.get("run") or 0)
    if action == "export":
        return trial(db, run, True)
    if action == "register":
        cfg = config(payload)
        cfg["days"] = 365  # A prospective protocol has no retrospective window.
        run = start(cfg, assets, db, now)
    if action == "stop":
        if not db.execute("SELECT 1 FROM lab_runs WHERE id=?", (run,)).fetchone():
            raise ValueError("Protocollo inesistente")
        db.execute("INSERT OR IGNORE INTO lab_stops VALUES (?,?)", (run, now.isoformat()))
    runs = [
        dict(id=r[0], start=r[1], config=json.loads(r[2])["cfg"], stop=r[3], n=r[4])
        for r in db.execute("""SELECT id,created,protocol,at,(SELECT COUNT(*) FROM lab_frames f WHERE f.run=id)
                FROM lab_runs LEFT JOIN lab_stops ON id=run ORDER BY id DESC""")
    ]
    if not run and runs:
        run = runs[0]["id"]
    return dict(runs=runs, report=trial(db, run) if run else None)
