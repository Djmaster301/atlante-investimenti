"""Catalogo azionario locale. I prezzi si interrogano solo per il singolo ID scelto."""

from __future__ import annotations

import csv
import hashlib
import html
import io
import json
import re
import unicodedata

if __package__:
    from . import markets
else:
    import markets


CATALOG = markets.MARKETS.with_name("catalog.json")
USA = "https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv"
EUROPE = "https://en.wikipedia.org/wiki/STOXX_Europe_600"

# Paese della quotazione indicato dalla tabella, non domicilio fiscale.
MARKETS = {
    "Austria": ("VI", "EUR"),
    "Belgium": ("BR", "EUR"),
    "Denmark": ("CO", "DKK"),
    "Finland": ("HE", "EUR"),
    "France": ("PA", "EUR"),
    "Germany": ("DE", "EUR"),
    "Greece": ("AT", "EUR"),
    "Ireland": ("IR", "EUR"),
    "Italy": ("MI", "EUR"),
    "Netherlands": ("AS", "EUR"),
    "Norway": ("OL", "NOK"),
    "Poland": ("WA", "PLN"),
    "Portugal": ("LS", "EUR"),
    "Spain": ("MC", "EUR"),
    "Sweden": ("ST", "SEK"),
    "Switzerland": ("SW", "CHF"),
    "United Kingdom": ("L", "GBP"),
}
SECTORS = {
    "Tecnologia": ["Information Technology", "Technology"],
    "Salute": ["Health Care", "Healthcare"],
    "Energia": ["Energy"],
    "Beni discrezionali": [
        "Consumer Discretionary",
        "Consumer Products and Services",
        "Travel and Leisure",
        "Automobiles and Parts",
        "Retail",
    ],
    "Consumi essenziali": [
        "Consumer Staples",
        "Food, Beverage and Tobacco",
        "Personal Care, Drug and Grocery Stores",
    ],
    "Comunicazioni": ["Communication Services", "Media", "Telecommunications"],
    "Finanza": ["Financials", "Financial Services", "Insurance", "Banks"],
    "Industria": ["Industrials", "Industrial Goods and Services", "Construction and Materials"],
    "Materiali": ["Materials", "Chemicals", "Basic Resources"],
    "Immobiliare": ["Real Estate"],
    "Servizi pubblici": ["Utilities"],
}
SECTOR = {source: dest for dest, keys in SECTORS.items() for source in keys}


def _us(raw):
    for row in csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))):
        key = row["Symbol"].replace(".", "-").strip().upper()
        reit = "REIT" in row["GICS Sub-Industry"]
        yield dict(
            id=key,
            name=row["Security"],
            currency="USD",
            region="Stati Uniti",
            kind="realestate" if reit else "stock",
            sector="REIT" if reit else SECTOR[row["GICS Sector"]],
            cik=row["CIK"].zfill(10),
            index="S&P 500",
        )


def _eu(raw):
    table = raw.decode("utf-8").split('id="constituents"', 1)[-1].split("</table>", 1)[0]
    for tr in re.findall(r"<tr\b[^>]*>(.*?)</tr>", table, re.S):
        cells = re.findall(r"<td\b[^>]*>(.*?)</td>", tr, re.S)
        if len(cells) != 6:
            continue
        name, key, isin, _, country, sector = [
            html.unescape(re.sub(r"<[^>]*>", "", cell)).strip() for cell in cells
        ]
        suffix, cur = MARKETS[country]
        symbol = key.rstrip(".").replace(".", "-").replace(" ", "-").upper() + "." + suffix
        yield dict(
            id=symbol,
            name=name,
            currency=cur,
            region="Europa",
            kind="stock",
            sector=SECTOR[sector],
            isin=isin,
            index="STOXX Europe 600",
        )


def _build(us, eu):
    a, b = list(_us(us)), list(_eu(eu))
    rows = a + b
    if not (490 <= len(a) <= 520 and 580 <= len(b) <= 620):
        raise ValueError("Elenco componenti incompleto")
    for item in rows:
        markets._provider(_tuple(item))
    if len({r["id"] for r in rows}) != len(rows):
        raise ValueError("Ticker duplicato")
    result = dict(knownAt=markets._stamp(markets._now()), sources=[USA, EUROPE], entries=rows)
    markets._save(CATALOG, result)
    return rows


def rebuild():
    """Aggiornamento facoltativo del solo elenco di titoli, senza prezzi."""
    remote = markets.Remote()
    return _build(remote.get("GitHub", USA), remote.get("Wikipedia", EUROPE))


def _tuple(item):
    return tuple(item[k] for k in ("id", "name", "kind", "sector", "region"))


def _entries():
    return json.loads(CATALOG.read_text(encoding="utf-8"))["entries"]


def _fold(s):
    return "".join(c for c in unicodedata.normalize("NFKD", s.casefold()) if c.isalnum())


def search(q):
    """Cerca per simbolo, nome o ISIN disponibile. Esclude i titoli già importati."""
    q = _fold(str(q).strip()[:80])
    if not q:
        return []
    active = {row["id"] for row in markets.read()}
    results = []
    for row in _entries():
        if row["id"] in active:
            continue
        sym, name = _fold(row["id"]), _fold(row["name"])
        if q in (sym, name, _fold(row.get("isin", ""))):
            rank = 0
        elif sym.startswith(q) or name.startswith(q):
            rank = 1
        elif q in sym or q in name:
            rank = 2
        else:
            continue
        results.append((rank, name, row))
    results.sort(key=lambda t: (t[0], t[1], t[2]["id"]))
    return [r for _, _, r in results[:40]]


def add(symbol):
    """Importa e verifica il singolo titolo. Non accetta URL o ID arbitrari."""
    key = str(symbol).strip().upper()
    if not markets.LOCK.acquire(blocking=False):
        raise ValueError("Aggiornamento quotazioni in corso")
    try:
        rows = markets.read()
        if existing := next((r for r in rows if r["id"] == key), None):
            return existing
        entry = next((r for r in _entries() if r["id"] == key), None)
        if entry is None:
            raise ValueError("Titolo non presente nel catalogo")
        item = _tuple(entry)
        remote = markets.Remote()
        rates = {}
        fx_digest = None
        if entry["currency"] != "EUR":
            fx = remote.get("BCE", markets.ECB)
            rates = markets._rates(fx, markets._now())
            fx_digest = hashlib.sha256(fx).hexdigest()
        try:
            raw = remote.get(*markets._provider(item))
            row = markets._parse(item, markets._now(), rates, raw, fx_digest)
        except (ValueError, TypeError, KeyError, IndexError, AttributeError, OverflowError) as err:
            raise ValueError(f"{key} non importato · {markets._error(err)}") from err
        if row.get("instrument") != "EQUITY" or row["currency"] != entry["currency"]:
            raise ValueError("Tipo o valuta discordanti rispetto al catalogo")
        markets._guard(row, None)
        row["added"] = True
        markets._save(markets.MARKETS, [*rows, row])
        return row
    finally:
        markets.LOCK.release()


if __name__ == "__main__":
    print(f"{len(rebuild())} voci anagrafiche aggiornate")
