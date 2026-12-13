"""Fixed calendar windows and paired transaction cost scenarios for Atlante."""

from __future__ import annotations

import calendar
from datetime import date, datetime, timedelta, timezone
from statistics import mean, median

import lab

VERSION = "atlante-robustness-1.0"
DAY = timedelta(days=1)


def _shift(anchor, months):
    """Shift the original end date, preserving end-of-month across short months."""
    year, m0 = divmod(anchor.year * 12 + anchor.month - 1 - months, 12)
    last = calendar.monthrange(year, m0 + 1)[1]
    month_end = anchor.day == calendar.monthrange(anchor.year, anchor.month)[1]
    return date(year, m0 + 1, last if month_end else min(anchor.day, last))


def _settings(payload):
    months = payload.get("months", 3)
    windows = payload.get("windows", 4)
    if type(months) is not int or months not in (3, 6, 12):
        raise ValueError("Scegli finestre di 3, 6 o 12 mesi")
    if type(windows) is not int or not 2 <= windows <= 6:
        raise ValueError("Scegli da 2 a 6 finestre")
    if payload.get("strategy", "momentum") not in ("momentum", "allocation"):
        raise ValueError("Il confronto storico ammette solo momentum e allocazione")
    base = lab.config(payload)
    higher = lab.config(dict(payload, fixed=payload.get("stressFixed", 2), bps=payload.get("stressBps", 20)))
    if any(higher[k] < base[k] for k in ("fixed", "bps")) or all(
        higher[k] == base[k] for k in ("fixed", "bps")
    ):
        raise ValueError("Aumenta almeno uno dei due costi nello scenario di stress senza ridurre l’altro")
    cfg = {k: v for k, v in base.items() if k not in ("days", "aiCost")}
    return dict(cfg, months=months, windows=windows, stressFixed=higher["fixed"], stressBps=higher["bps"])


def _coverage(frames, start, end, crypto):
    days = [date.fromisoformat(f["day"]) for f in frames]
    # The denominator is a screen for major holes, not an exchange holiday calendar.
    count = (end - start).days + 1
    expected = count if crypto else sum((start + i * DAY).weekday() < 5 for i in range(count))
    actual = sum(crypto or d.weekday() < 5 for d in days)
    reasons = []
    if (days[0] - start).days > 7:
        reasons.append("Inizio ritardato da dati mancanti o dalle 64 sedute iniziali")
    if (end - days[-1]).days > 7:
        reasons.append("Ultima quotazione troppo lontana dalla fine richiesta")
    if any((b - a).days > 7 for a, b in zip(days, days[1:])):
        reasons.append("Pausa superiore a sette giorni nel riferimento")
    if 5 * actual < 4 * expected:
        reasons.append("Copertura del calendario inferiore all’80%")
    if not any(not lab.gaps(f) for f in frames[:-1]):
        reasons.append("Copertura insufficiente per decidere prima dell’ultima chiusura")
    return dict(
        status="short" if reasons else "complete",
        reason=" · ".join(reasons),
        actualStart=frames[0]["day"],
        actualEnd=frames[-1]["day"],
        sessions=len(days),
        coverage=100 * actual / expected,
    )


def _result(scenario, cfg, frames):
    result = lab.simulate(cfg, frames)
    passive, rule = result["metrics"][:2]
    control = lab.pct(result["random"][1], cfg["capital"])
    return dict(
        scenario=scenario,
        fixed=cfg["fixed"],
        bps=cfg["bps"],
        rule=rule["ret"],
        passive=passive["ret"],
        excess=rule["ret"] - passive["ret"],
        medianRandom=control,
        percentile=rule["percentile"],
        dd=rule["dd"],
        passiveDD=passive["dd"],
        costs=rule["fees"],
        passiveCosts=passive["fees"],
        tax=rule["tax"],
        passiveTax=passive["tax"],
        trades=rule["trades"],
        passiveTrades=passive["trades"],
        rejected=rule["rejected"],
        frozen=rule["frozen"],
        deferred=len(result["deferred"]),
        stale=result["stale"],
        used=result["used"],
        seen=result["seen"],
        hash=lab.sha([lab.VERSION, cfg, frames]),
    )


def _window(config, sessions, assets, start, end):
    first, last = start.isoformat(), end.isoformat()
    in_range = [s for s in sessions if first <= s <= last]
    row = dict(
        start=first,
        end=last,
        actualStart=None,
        actualEnd=None,
        status="missing",
        reason="Meno di due chiusure del riferimento nel periodo",
        sessions=0,
        coverage=None,
        runs=[],
    )
    if len(in_range) < 2:
        return row
    # lab.historical_frames anchors to the last available close. Size each request
    # back to the fixed left edge, never replacing missing months with earlier data.
    days = max(30, (date.fromisoformat(in_range[-1]) - start).days)
    try:
        cfg, frames = lab.historical_frames(dict(config, asOf=last, days=days), assets)
    except ValueError as exc:
        row["reason"] = str(exc)
        return row
    # The lab enforces a 30-day minimum. A very short tail must not borrow a previous window.
    frames = [f for f in frames if first <= f["day"] <= last]
    if len(frames) < 2:
        return row
    row.update(_coverage(frames, start, end, cfg["kind"] == "crypto"))
    stress = dict(cfg, fixed=config["stressFixed"], bps=config["stressBps"])
    row["runs"] = [_result("base", cfg, frames), _result("stress", stress, frames)]
    return row


def _summary(windows, index):
    complete = [w["runs"][index] for w in windows if w["status"] == "complete"]
    differences = [r["excess"] for r in complete]
    return dict(
        scenario=("base", "stress")[index],
        count=len(complete),
        wins=sum(d > 0 for d in differences),
        losses=sum(d < 0 for d in differences),
        positive=sum(r["rule"] > 0 for r in complete),
        beatRandom=sum(r["rule"] > r["medianRandom"] for r in complete),
        mean=mean(differences) if differences else None,
        median=median(differences) if differences else None,
        worst=min(differences, default=None),
        best=max(differences, default=None),
    )


def run(payload, assets):
    """No fitting, ranking, overlapping returns, or persistence. All requested windows are retained."""
    cfg = _settings(payload)
    today = datetime.now(timezone.utc).date()
    try:
        end = date.fromisoformat(payload["asOf"]) if payload.get("asOf") else None
    except (ValueError, TypeError):
        raise ValueError("Data finale non valida") from None
    if end is not None and not date(1990, 1, 1) <= end <= today:
        raise ValueError("Data finale fuori intervallo o futura")
    symbol = lab.BENCH[cfg["kind"]]
    bench = next((a for a in assets if a["id"] == symbol), None)
    if bench is None:
        raise ValueError("Manca il riferimento " + symbol)
    through = (end or today).isoformat()
    sessions = sorted(
        {
            r[0]
            for r in bench.get("history", [])
            if len(r) > 2 and r[0] <= through and lab.usable(r[2]) and r[2] > 0
        }
    )
    anchor = end or (date.fromisoformat(sessions[-1]) if sessions else today)
    bounds = [_shift(anchor, i * cfg["months"]) for i in range(cfg["windows"] + 1)]
    windows = [
        _window(cfg, sessions, assets, bounds[i + 1] + DAY, bounds[i])
        for i in reversed(range(cfg["windows"]))
    ]
    report = dict(
        version=VERSION,
        engineVersion=lab.VERSION,
        config=cfg,
        benchmark=lab.passive(cfg),
        calendar=symbol,
        asOf=anchor.isoformat(),
        availableFrom=sessions[0] if sessions else None,
        availableTo=sessions[-1] if sessions else None,
        replicas=lab.REPLICAS,
        windows=windows,
        summary=[_summary(windows, i) for i in (0, 1)],
    )
    report["hash"] = lab.sha(report)
    return report
