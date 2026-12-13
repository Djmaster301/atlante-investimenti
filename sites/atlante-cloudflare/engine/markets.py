"""Atlante — quotazioni differite locali, in EUR. Solo libreria standard e curl.

refresh() aggiorna la fotografia corrente. Il tempo di acquisizione non coincide
con quello delle quotazioni. Una revisione del fornitore può cambiare il passato:
il chiamante deve congelare l'input quando registra una decisione.
"""

from __future__ import annotations

import bisect
import datetime as dt
import hashlib
import json
import math
import os
import re
import subprocess
import tempfile
import threading
import time
import xml.etree.ElementTree as ET
from pathlib import Path
from zoneinfo import ZoneInfo

UTC = dt.timezone.utc
MARKETS = Path(__file__).resolve().parent / "data" / "markets.json"
ECB = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.xml"
ECB_PAGE = "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html"
YAHOO = "https://query2.finance.yahoo.com/v8/finance/chart/{}?interval=1d&range=2y"
KRAKEN = "https://api.kraken.com/0/public/OHLC?pair={}EUR&interval=1440"
UA = "Atlante/1.0 Personal investment research"
LOCK = threading.Lock()
# Un solo ticker per linea, inclusi gli ETF quotati su più borse.
FUNDS = [
    ("etf", "Globale", "Azioni globali", "VWCE.DE EUNL.DE IUSQ.DE VWRL.AS XDWD.DE IQQW.DE"),
    ("bond", "Globale", "Obbligazioni aggregate", "AGGH.MI VAGF.DE"),
    ("cash", "Europa", "Monetario EUR", "XEON.DE C3M.PA XG01.DE"),
    ("etf", "Stati Uniti", "Azioni USA", "SXR8.DE VUSA.MI VUAA.MI XNAS.DE CSNDX.MI"),
    ("etf", "Europa", "Azioni europee", "EXSA.DE MEUD.PA EXS1.DE EXS2.DE"),
    ("etf", "Emergenti", "Azioni emergenti", "EIMI.MI"),
    ("etf", "Globale", "Piccola capitalizzazione", "IUSN.DE"),
    ("etf", "Globale", "Energia pulita", "IQQH.DE"),
    ("etf", "Globale", "Azioni a fattori", "IQQ0.DE IS3Q.DE IS3R.DE"),
    ("etf", "Europa", "Energia", "EXH1.DE"),
    ("etf", "Europa", "Finanza", "EXH2.DE EXH5.DE EXV1.DE"),
    ("etf", "Europa", "Beni di consumo", "EXH3.DE EXH7.DE EXH8.DE"),
    ("etf", "Europa", "Industria", "EXH4.DE"),
    ("etf", "Europa", "Comunicazioni", "EXH6.DE"),
    ("etf", "Europa", "Servizi pubblici", "EXH9.DE"),
    ("etf", "Europa", "Tecnologia", "EXV3.DE"),
    ("etf", "Europa", "Materiali", "EXV6.DE"),
    ("bond", "Europa", "Titoli di Stato", "IBGL.MI IBGS.MI IBGM.MI XGLE.DE"),
    ("bond", "Europa", "Obbligazioni societarie", "ERNX.DE"),
    ("realestate", "Globale", "Immobiliare quotato", "IWDP.MI"),
    ("realestate", "Europa", "Immobiliare quotato", "IPRP.AS"),
    ("commodity", "Globale", "Metalli preziosi", "PHAU.MI PHAG.MI PPFB.DE WGLD.MI 4GLD.DE"),
    ("commodity", "Globale", "Petrolio", "CRUD.MI"),
    ("commodity", "Globale", "Paniere di materie prime", "AIGC.MI"),
    ("commodity", "Globale", "Metalli industriali", "COPA.MI"),
]
EQUITIES = {
    "Tecnologia": "AAPL MSFT NVDA AMD AVGO ORCL ASML.AS SAP.DE STMMI.MI TSM IBM ADBE CRM QCOM CSCO INTC TXN AMAT MU LRCX PANW NOW INTU PLTR IFX.DE ADYEN.AS NOKIA.HE ERIC-B.ST",
    "Comunicazioni": "META GOOGL NFLX DIS CMCSA TMUS T VZ DTE.DE",
    "Beni discrezionali": "AMZN TSLA RACE.MI MONC.MI BKNG ABNB MCD SBUX NKE HD LOW MC.PA KER.PA RMS.PA BMW.DE MBG.DE VOW3.DE ADS.DE ITX.MC",
    "Consumi essenziali": "WMT COST KO PEP PG MDLZ PM OR.PA AD.AS NESN.SW ULVR.L",
    "Salute": "PFE MRK JNJ LLY ABBV AMGN GILD VRTX UNH TMO DHR ISRG ABT MDT BMY SAN.PA PHIA.AS NOVN.SW ROP.SW NOVO-B.CO AZN.L",
    "Finanza": "V MA JPM BAC C GS MS BLK AXP SCHW BRK-B WFC SPGI ISP.MI UCG.MI G.MI BNP.PA CS.PA ALV.DE MUV2.DE DBK.DE INGA.AS UBSG.SW SAN.MC BBVA.MC HSBA.L",
    "Energia": "XOM CVX COP SLB ENI.MI TTE.PA SHEL.L BP.L",
    "Industria": "CAT DE HON RTX GE BA LMT UNP UPS FDX LDO.MI PRY.MI SU.PA AIR.PA DG.PA SAF.PA SIE.DE DHL.DE FER.MC VOLV-B.ST UBER",
    "Servizi pubblici": "NEE DUK ENEL.MI RWE.DE IBE.MC",
    "Materiali": "LIN FCX NEM AI.PA BAS.DE",
}
COINS = {
    "BTC": "Bitcoin",
    "ETH": "Ethereum",
    "SOL": "Solana",
    "XRP": "XRP",
    "ADA": "Cardano",
    "DOT": "Polkadot",
    "LINK": "Chainlink",
    "LTC": "Litecoin",
    "DOGE": "Dogecoin",
    "AVAX": "Avalanche",
    "BCH": "Bitcoin Cash",
    "XLM": "Stellar",
    "ATOM": "Cosmos",
    "UNI": "Uniswap",
    "AAVE": "Aave",
    "TRX": "TRON",
    "NEAR": "NEAR Protocol",
    "SUI": "Sui",
    "POL": "Polygon",
    "USDC": "USD Coin",
    "USDT": "Tether USD",
    "BNB": "BNB",
}
FIAT = {
    "USD": ("Dollaro statunitense", "Stati Uniti"),
    "EUR": ("Euro", "Europa"),
    "GBP": ("Sterlina britannica", "Europa"),
    "CHF": ("Franco svizzero", "Europa"),
    "JPY": ("Yen giapponese", "Asia"),
    "CNY": ("Yuan cinese", "Asia"),
    "CAD": ("Dollaro canadese", "Nord America"),
    "AUD": ("Dollaro australiano", "Oceania"),
    "NZD": ("Dollaro neozelandese", "Oceania"),
    "NOK": ("Corona norvegese", "Europa"),
    "SEK": ("Corona svedese", "Europa"),
    "DKK": ("Corona danese", "Europa"),
    "PLN": ("Złoty polacco", "Europa"),
    "HKD": ("Dollaro di Hong Kong", "Asia"),
    "SGD": ("Dollaro di Singapore", "Asia"),
    "INR": ("Rupia indiana", "Asia"),
    "BRL": ("Real brasiliano", "Sud America"),
    "MXN": ("Peso messicano", "Nord America"),
    "ZAR": ("Rand sudafricano", "Africa"),
    "KRW": ("Won sudcoreano", "Asia"),
}


def universe():
    for key, name in COINS.items():
        yield key, name, "crypto", "Criptovalute", "Globale"
    for key, (name, region) in FIAT.items():
        yield key, name, "fx", "Valute", region
    for kind, region, sector, basket in FUNDS:
        for key in basket.split():
            yield key, key, kind, sector, region
    for key in "PLD AMT O SPG".split():
        yield key, key, "realestate", "REIT", "Stati Uniti"
    for sector, basket in EQUITIES.items():
        for key in basket.split():
            region = "Europa" if "." in key else "Stati Uniti"
            if key == "TSM":
                region = "Asia"
            yield key, key, "stock", sector, region


def _positive(v):
    return not isinstance(v, bool) and isinstance(v, (float, int)) and math.isfinite(v) and v > 0


def _volume(v):
    return v if (v == 0 or _positive(v)) and not isinstance(v, bool) else None


def _stamp(t):
    return t.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def _rates(raw, now):
    rows = {}
    lower = (now.date() - dt.timedelta(days=790)).isoformat()
    for node in ET.fromstring(raw).iter():
        d = node.get("time")
        if not d or d < lower or dt.date.fromisoformat(d) > now.date():
            continue
        row = {"EUR": 1.0}
        for item in node:
            key = item.get("currency")
            if key and item.get("rate"):
                v = float(item.get("rate"))
                if _positive(v):
                    row[key] = v
        rows[d] = row
    if not rows:
        raise ValueError("Nessun fixing disponibile")
    return dict(sorted(rows.items()))


def _currency(meta):
    cur = meta["currency"]
    return ("GBP", 0.01) if cur == "GBp" or cur == "GBX" else (cur, 1.0)


def _fix(d, cur, rates, days):
    if cur == "EUR":
        return None, 1.0
    idx = bisect.bisect_right(days, d) - 1
    if idx < 0:
        return None, None
    when = days[idx]
    if (dt.date.fromisoformat(d) - dt.date.fromisoformat(when)).days > 5:
        return None, None
    rate = rates[when].get(cur)
    return when, rate


def _yahoo(raw, key, now, rates):
    payload = json.loads(raw)["chart"]["result"][0]
    meta = payload["meta"]
    if meta["symbol"].upper() != key.upper():
        raise ValueError("Ticker discordante")
    cur, scale = _currency(meta)
    loc = ZoneInfo(meta["exchangeTimezoneName"])
    tr = meta.get("currentTradingPeriod", {}).get("regular", {})
    end = tr.get("end")
    today = now.astimezone(loc).date()
    quote = payload["indicators"]["quote"][0]
    adjusted = payload["indicators"].get("adjclose", [{}])[0].get("adjclose") or []
    volume = quote.get("volume") or []
    days = list(rates)
    hist = {}
    skipped = 0
    for i, ts in enumerate(payload["timestamp"]):
        day = dt.datetime.fromtimestamp(ts, loc).date()
        if day > today or (
            day == today
            and (
                key.endswith("-EUR")
                or not end
                or dt.datetime.fromtimestamp(end, loc).date() != day
                or now.timestamp() < end + 1800
            )
        ):
            continue
        d = day.isoformat()
        close = quote["close"][i]
        if not _positive(close):
            skipped += 1
            continue
        native = close * scale
        fx, rate = _fix(d, cur, rates, days)
        if not rate:
            skipped += 1
            continue
        adj = adjusted[i] if i < len(adjusted) else None
        # Yahoo Crypto non garantisce il volume in unità di token.
        vol = None if key.endswith("-EUR") else _volume(volume[i] if i < len(volume) else None)
        hist[d] = (
            native,
            fx,
            round(native / rate, 8),
            round(adj * scale / rate, 8) if _positive(adj) else None,
            vol,
        )
    if not hist:
        raise ValueError("Serie o cambio BCE assente")
    # Mai cucire quotazioni rettificate e non rettificate nella stessa serie.
    full_adj = all(v[3] is not None for v in hist.values())
    result = [[d, v[2], v[3] if full_adj else v[2], v[4]] for d, v in sorted(hist.items())]
    latest = hist[result[-1][0]]
    return dict(
        name=meta.get("longName") or meta.get("shortName") or key,
        currency=cur,
        source="Yahoo Finance" + (" + BCE" if cur != "EUR" else ""),
        url="https://finance.yahoo.com/quote/" + key + "/history/",
        history=result,
        nativePrice=round(latest[0], 8),
        fxDate=latest[1],
        fxCarryDates=[k for k, v in hist.items() if v[1] and v[1] != k],
        timezone=meta["exchangeTimezoneName"],
        skipped=skipped,
        adjusted=full_adj,
        instrument=meta.get("instrumentType"),
    )


def _kraken(raw, key, now):
    body = json.loads(raw)
    if body.get("error"):
        raise ValueError("Kraken non disponibile per la coppia")
    symbol = "XBT" if key == "BTC" else key
    expected = {symbol + "EUR", "X" + symbol + "ZEUR"}
    if key == "DOGE":
        expected.add("XDGEUR")
    pairs = set(body["result"]) - {"last"}
    if len(pairs) != 1 or not pairs.issubset(expected):
        raise ValueError("Coppia Kraken discordante")
    series = body["result"][pairs.pop()]
    hist = {}
    # Kraken restituisce sempre in coda una candela non ancora confermata.
    for bar in series[:-1]:
        day = dt.datetime.fromtimestamp(bar[0], UTC).date()
        if day >= now.date():
            continue
        close = float(bar[4])
        if _positive(close):
            volume = float(bar[6]) if len(bar) > 6 and bar[6] is not None else None
            hist[day.isoformat()] = [close, close, _volume(volume)]
    if not hist:
        raise ValueError("Nessuna candela confermata")
    rows = [[d, *v] for d, v in sorted(hist.items())]
    return dict(
        currency="EUR",
        source="Kraken",
        url=KRAKEN.format(symbol),
        history=rows,
        nativePrice=rows[-1][1],
        fxDate=None,
        timezone="UTC",
        adjusted=False,
    )


def _fiat(key, rates):
    series = []
    for d, qq in rates.items():
        if key in qq:
            price = round(1.0 / qq[key], 10)
            series.append([d, price, price, None])
    if not series:
        raise ValueError("Fixing non disponibile")
    return dict(
        currency=key,
        source="BCE",
        url=ECB_PAGE,
        history=series,
        nativePrice=1.0,
        fxDate=series[-1][0],
        timezone="Europe/Berlin",
        adjusted=False,
    )


def _info(item):
    key, name, kind, sector, region = item
    return dict(id=key, name=name, kind=kind, sector=sector, region=region)


def _gaps(history, kind):
    """Intervalli lunghi in giorni solari, senza dedurre il calendario di Borsa."""
    limit = 1 if kind == "crypto" else 7
    return [
        [a[0], b[0]]
        for a, b in zip(history, history[1:])
        if (dt.date.fromisoformat(b[0]) - dt.date.fromisoformat(a[0])).days > limit
    ]


def _parse(item, now, rates, raw, fx_digest=None):
    key, name, kind, _, _ = item
    if kind == "fx":
        fields = _fiat(key, rates)
    elif kind == "crypto" and key != "BNB":
        fields = _kraken(raw, key, now)
    elif key == "BNB":
        fields = _yahoo(raw, "BNB-EUR", now, rates)
        fields.update(name=name, adjusted=False)
    else:
        fields = _yahoo(raw, key, now, rates)
    if kind == "stock" and fields.get("instrument") not in ("EQUITY", None):
        raise ValueError("Il provider ha restituito un tipo di strumento diverso")
    if not fields["history"]:
        raise ValueError("Serie vuota")
    fields["gaps"] = _gaps(fields["history"], kind)
    if fields["currency"] != "EUR" and kind != "fx" and fx_digest:
        fields["fxPayloadSHA256"] = fx_digest
    return {
        **_info(item),
        **fields,
        "knownAt": _stamp(now),
        "error": None,
        "payloadSHA256": hashlib.sha256(raw).hexdigest(),
    }


def _save(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".markets-", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            file.write(json.dumps(rows, ensure_ascii=False, allow_nan=False, separators=(",", ":")))
            file.flush()
            os.fsync(file.fileno())
        os.replace(tmp, path)
    finally:
        Path(tmp).unlink(missing_ok=True)


def read():
    """Una lettura vede sempre una versione completa della fotografia."""
    if not MARKETS.exists():
        return []
    rows = json.loads(MARKETS.read_text(encoding="utf-8"))
    if not isinstance(rows, list) or len({r["id"] for r in rows}) != len(rows):
        raise ValueError("Archivio quotazioni non valido")
    return rows


def _now():
    return dt.datetime.now(UTC)


def _cached(rec, now):
    if not rec or rec.get("error") or not rec.get("history"):
        return False
    try:
        when = dt.datetime.fromisoformat(rec["knownAt"].replace("Z", "+00:00"))
        elapsed = (now - when).total_seconds()
    except (ValueError, TypeError, KeyError, AttributeError):
        return False
    end = now.date()
    if rec["kind"] == "crypto":
        end -= dt.timedelta(days=1)
    else:
        while end.weekday() >= 5:
            end -= dt.timedelta(days=1)
    return 0 <= elapsed < (21600 if rec["history"][-1][0] == end.isoformat() else 1800)


def _provider(item):
    key, _, kind, *_ = item
    if not re.fullmatch(r"[A-Z0-9][A-Z0-9.-]{0,20}", key):
        raise ValueError("Ticker non valido")
    if kind == "fx":
        return "BCE", ECB
    if kind == "crypto" and key != "BNB":
        return "Kraken", KRAKEN.format("XBT" if key == "BTC" else key)
    return "Yahoo Finance", YAHOO.format("BNB-EUR" if key == "BNB" else key)


class Remote:
    """Limita le richieste per fornitore e sospende un servizio in errore."""

    _next = {}
    _blocked = {}

    def __init__(self):
        self.failures = {}

    def get(self, service, url):
        if self.failures.get(service, 0) >= 3 or self._blocked.get(service, 0) > time.monotonic():
            raise ValueError(f"{service} temporaneamente sospeso")
        delay = self._next.get(service, 0) - time.monotonic()
        if delay > 0:
            time.sleep(delay)
        self._next[service] = time.monotonic() + 1.05
        try:
            proc = subprocess.run(
                [
                    "curl",
                    "-q",
                    "--silent",
                    "--show-error",
                    "--compressed",
                    "--location",
                    "--max-redirs",
                    "3",
                    "--proto",
                    "=https",
                    "--connect-timeout",
                    "5",
                    "--max-time",
                    "16",
                    "--max-filesize",
                    "16000000",
                    "--user-agent",
                    UA,
                    "--write-out",
                    "%{http_code}",
                    url,
                ],
                capture_output=True,
                timeout=22,
            )
        except (OSError, subprocess.TimeoutExpired):
            proc = None
        if proc is None or proc.returncode:
            self.failures[service] = self.failures.get(service, 0) + 1
            raise ValueError(f"{service} irraggiungibile")
        status = proc.stdout[-3:].decode("ascii", errors="replace")
        if status != "200":
            if status in ("401", "403", "429"):
                self._blocked[service] = time.monotonic() + 900
            elif status.startswith("5"):
                self.failures[service] = self.failures.get(service, 0) + 1
            raise ValueError(f"{service} HTTP {status}")
        self.failures[service] = 0
        return proc.stdout[:-3]


def _error(err):
    if type(err) is ValueError:
        return str(err)[:135]
    return "Risposta inattesa del fornitore"


def _missing(item, old, error):
    if old:
        row = old.copy()
    else:
        source, url = _provider(item)
        row = dict(
            **_info(item),
            currency=None,
            source=source,
            url=url,
            knownAt=None,
            history=[],
            nativePrice=None,
            fxDate=None,
            adjusted=False,
        )
    row.update(error=error, lastAttemptedAt=_stamp(_now()))
    return row


def _guard(new, old):
    hist = new["history"]
    if not hist or any(not _positive(c) or not _positive(a) for _, c, a, v in hist):
        raise ValueError("Prezzi mancanti o non validi")
    if old and old["history"]:
        if old.get("currency") and old["currency"] != new["currency"]:
            raise ValueError("Cambio della valuta di quotazione da verificare")
        if hist[-1][0] < old["history"][-1][0] or len(hist) < len(old["history"]) * 0.7:
            raise ValueError("Serie più vecchia o incompleta, conservata l’ultima valida")
        if old.get("adjusted") and not new.get("adjusted"):
            raise ValueError("Rettifiche incomplete, conservata l’ultima serie valida")
        if old.get("added"):
            new["added"] = True
    return new


def refresh(progress=print, force=False):
    """Aggiorna l'universo e i titoli aggiunti a mano. Nessuna interpolazione.

    Su errore mantiene prezzi e knownAt dell’ultima acquisizione riuscita.
    force ignora solo la cache, mai i limiti di richiesta per servizio.
    """
    if not LOCK.acquire(blocking=False):
        raise ValueError("Aggiornamento quotazioni già in corso")
    try:
        rows = {r["id"]: r for r in read()}
        items = {i[0]: i for i in universe()}
        for key, row in rows.items():
            if row.get("added") and key not in items:
                items[key] = (key, row["name"], row["kind"], row["sector"], row["region"])
        now = _now()
        due = [i for i in items.values() if force or not _cached(rows.get(i[0]), now)]
        if not due:
            progress("Quotazioni già acquisite di recente")
            return list(rows.values())
        remote = Remote()
        rates = {}
        rates_error = None
        raw_fx = fx_digest = None
        if any(i[2] != "crypto" for i in due):
            progress("Cambi di riferimento BCE")
            try:
                raw_fx = remote.get("BCE", ECB)
                fixing_time = _now()
                rates = _rates(raw_fx, fixing_time)
                fx_digest = hashlib.sha256(raw_fx).hexdigest()
            except (ValueError, ET.ParseError, TypeError) as err:
                rates_error = _error(err)
        failures = 0
        for n, item in enumerate(due, 1):
            key, _, kind, *_ = item
            old = rows.get(key)
            progress(f"Quotazioni · {n}/{len(due)} · {key}")
            try:
                if kind == "fx":
                    if rates_error:
                        raise ValueError(rates_error)
                    raw, known = raw_fx, fixing_time
                else:
                    raw = remote.get(*_provider(item))
                    known = _now()
                row = _parse(item, known, rates, raw, fx_digest)
                rows[key] = _guard(row, old)
            except (
                ValueError,
                IndexError,
                KeyError,
                AttributeError,
                TypeError,
                OverflowError,
                StopIteration,
                OSError,
            ) as err:
                failures += 1
                rows[key] = _missing(item, old, _error(err))
            if n % 20 == 0 or n == len(due):
                _save(MARKETS, list(rows.values()))
        progress(f"Quotazioni · {len(due) - failures} aggiornate, {failures} con errore")
        return list(rows.values())
    finally:
        LOCK.release()


if __name__ == "__main__":
    refresh()
