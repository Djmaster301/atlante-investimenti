"""Public EPS observations and scheduled releases, never retroactive trading signals."""

from __future__ import annotations

import hashlib
import json
import math
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path

import intel

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / "data" / "earnings.json"
MARKETS = ROOT / "data" / "markets.json"
LOCK = threading.Lock()
VERSION = "atlante-earnings-1.1"


def _load():
    if not CACHE.exists():
        return dict(rows=[], sources={})
    try:
        data = json.loads(CACHE.read_text())
        if not isinstance(data["rows"], list) or not isinstance(data["sources"], dict):
            raise ValueError()
        return data
    except (ValueError, KeyError, TypeError) as exc:
        raise ValueError("Archivio trimestrali illeggibile") from exc


def read():
    try:
        return _load()["rows"]
    except (ValueError, OSError):
        # A broken calendar must not make unrelated market and portfolio data inaccessible.
        return []


def status():
    """Count instruments with valid snapshots, listing the most recent refresh errors."""
    try:
        data = _load()
    except (ValueError, OSError):
        return [
            dict(
                name="Trimestrali", count=0, knownAt=None, url=None, error="Archivio trimestrali illeggibile"
            )
        ]
    result = []
    for european, provider in ((False, "Finviz"), (True, "Stock Analysis")):
        entries = {s: m for s, m in data["sources"].items() if ("." in s) == european}
        if not entries:
            continue
        covered = {row["id"] for row in data["rows"] if row["id"] in entries}
        errors = [f"{s} · {m['error']}" for s, m in entries.items() if m.get("error")]
        error = " / ".join(errors[:3])
        if len(errors) > 3:
            error += f" e altri {len(errors) - 3}"
        sample = min(covered or entries.keys())
        # Legacy snapshots stored only checkedAt, even after a failed request.
        succeeded = [
            m.get("lastSuccess") or (m.get("checkedAt") if not m.get("error") else None)
            for m in entries.values()
        ]
        observed = [r["knownAt"] for r in data["rows"] if r["id"] in entries]
        result.append(
            dict(
                name="Trimestrali · " + provider,
                count=len(covered),
                error=error or None,
                knownAt=max(filter(None, succeeded + observed), default=None),
                url=intel.quote_url(sample),
            )
        )
    return result


def _number(value):
    if value is None:
        return None
    if type(value) not in (int, float) or not math.isfinite(value):
        raise ValueError("Valore EPS non numerico")
    return value


def _parse_us(asset, raw, stamp):
    script = re.search(r'<script id="instrument-page-init" type="application/json">(.*?)</script>', raw, re.S)
    if not script:
        raise ValueError("Calendario Finviz assente")
    data = json.loads(script[1])["chartConfig"]["quoteData"]
    if data["ticker"] != asset["id"]:
        raise ValueError("Simbolo Finviz diverso da quello richiesto")
    observed = datetime.fromisoformat(stamp).astimezone(intel.NY)
    rows = []
    for event in data["chartEvents"]:
        if event.get("eventType") != "chartEvent/earnings":
            continue
        dt = datetime.fromtimestamp(event["dateTimestamp"], intel.NY)
        estimate, actual = _number(event.get("epsEstimate")), _number(event.get("epsActual"))
        # A future estimate is allowed. A future result is never usable.
        if dt > observed and actual is not None:
            continue
        if actual is None and dt.date() < observed.date():
            continue
        surprise = None
        if actual is not None and estimate not in (None, 0):
            surprise = round(100 * (actual - estimate) / abs(estimate), 4)
        rows.append(
            dict(
                id=asset["id"],
                date=dt.date().isoformat(),
                knownAt=stamp,
                estimate=estimate,
                actual=actual,
                currency=asset["currency"],
                source="Finviz",
                url=intel.quote_url(asset["id"]),
                status="reported" if actual is not None else "estimated",
                period=event.get("fiscalPeriod"),
                surprise=surprise,
            )
        )
    if not rows:
        raise ValueError("Nessuna pubblicazione o stima utilizzabile")
    return rows


def _parse_europe(asset, raw, stamp):
    ticker = asset["id"]
    stem, suffix = ticker.rsplit(".", 1)
    expected = "(" + intel.EXCHANGES[suffix].upper() + ":" + stem.replace("-", ".") + ")"
    title = re.search(r"<title>(.*?)</title>", raw, re.I | re.S)
    if not title or expected not in title[1].upper():
        raise ValueError("Quotazione Stock Analysis diversa da quella richiesta")
    date = re.search(
        r"The next (estimated|confirmed) earnings date is ([A-Za-z]+), ([A-Za-z]+ \d{1,2}, \d{4})\.", raw
    )
    if not date:
        raise ValueError("Prossima trimestrale non disponibile")
    day = datetime.strptime(date[3], "%B %d, %Y")
    if day.strftime("%A") != date[2] or day.date().isoformat() < stamp[:10]:
        raise ValueError("Data di pubblicazione incoerente o trascorsa")
    return [
        dict(
            id=ticker,
            date=day.date().isoformat(),
            knownAt=stamp,
            estimate=None,
            actual=None,
            currency=asset["currency"],
            source="Stock Analysis",
            url=intel.quote_url(ticker),
            status=date[1],
            period=None,
            surprise=None,
        )
    ]


def _fresh(entry):
    try:
        current = intel.now()
        checked = datetime.fromisoformat(entry["checkedAt"])
        if current < checked:
            return False
        if entry.get("error"):
            return current - checked < timedelta(hours=4)
        # The scheduled job follows the host's local calendar, including daylight saving.
        return current.astimezone().date() == checked.astimezone().date()
    except (KeyError, ValueError, TypeError):
        return False


def refresh(progress=None):
    """Recheck on the next local calendar day, preserving the last valid snapshot."""
    with LOCK:
        assets = json.loads(MARKETS.read_text())
        return _refresh(assets, intel.fetch, progress or (lambda _: None))


def _refresh(assets, fetch, progress):
    old = _load()
    index = {a["id"]: a for a in assets if a.get("kind") == "stock" and intel.quote_url(a["id"])}
    previous = {symbol: [] for symbol in index}
    for row in old["rows"]:
        if row.get("id") in index:
            previous[row["id"]].append(row)

    def update_group(europe):
        label = "Stock Analysis" if europe else "Finviz"
        ids = [symbol for symbol in index if ("." in symbol) == europe]
        result = []
        sources = {}
        failures = 0
        interrupted = False
        for position, symbol in enumerate(ids):
            entry = old["sources"].get(symbol, {})
            last_success = entry.get("lastSuccess") or (
                entry.get("checkedAt") if not entry.get("error") else None
            )
            if _fresh(entry):
                result.extend(previous[symbol])
                sources[symbol] = entry
                continue
            if interrupted:
                sources[symbol] = {
                    "error": "Fonte sospesa dopo errori ripetuti",
                    "checkedAt": intel.now().isoformat(),
                    "lastSuccess": last_success,
                }
                result.extend(previous[symbol])
                continue
            if position % 12 == 0:
                progress(f"Trimestrali · {label} {position + 1}/{len(ids)}")
            try:
                raw = fetch(intel.quote_url(symbol))
                stamp = intel.now().isoformat()
                parse = _parse_europe if europe else _parse_us
                records = parse(index[symbol], raw, stamp)
                # Repeated sightings of an unchanged record keep the first observation.
                prior = {r["date"]: r for r in previous[symbol]}
                for row in records:
                    earlier = prior.get(row["date"])
                    if earlier and row == dict(earlier, knownAt=stamp):
                        row["knownAt"] = earlier["knownAt"]
                result.extend(records)
                sources[symbol] = {
                    "error": None,
                    "checkedAt": stamp,
                    "lastSuccess": stamp,
                    "hash": hashlib.sha256(raw.encode()).hexdigest(),
                }
                failures = 0
            except Exception as exc:
                result.extend(previous[symbol])
                sources[symbol] = {
                    "error": str(exc)[:96] or "Dati non disponibili",
                    "checkedAt": intel.now().isoformat(),
                    "lastSuccess": last_success,
                }
                failures += 1
                interrupted = str(exc) in ("HTTP 429", "HTTP 403") or failures >= 4
            if fetch is intel.fetch and not interrupted and position < len(ids) - 1:
                time.sleep(1.7)
        return result, sources

    rows, sources = [], {}
    with ThreadPoolExecutor(max_workers=2) as pool:
        for records, metadata in pool.map(update_group, (False, True)):
            rows.extend(records)
            sources.update(metadata)
    rows.sort(key=lambda r: (r["date"], r["id"]), reverse=True)
    data = dict(version=VERSION, checkedAt=intel.now().isoformat(), rows=rows, sources=sources)
    CACHE.parent.mkdir(exist_ok=True, parents=True)
    pending = CACHE.with_suffix(".tmp")
    pending.write_text(json.dumps(data, ensure_ascii=False, allow_nan=False))
    pending.replace(CACHE)
    errors = [f"{k} · {m['error']}" for k, m in sources.items() if m.get("error")]
    if errors:
        progress(f"Trimestrali · copertura parziale ({len(errors)}) · " + " · ".join(errors[:2]))
    if not rows:
        raise ValueError("Trimestrali indisponibili · " + ", ".join(errors[:2]))
    return rows
