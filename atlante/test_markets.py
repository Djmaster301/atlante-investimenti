"""Verifiche locali del flusso prezzi. Nessuna chiamata a servizi esterni."""

import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

if __package__:
    from . import catalog
    from . import markets as m
else:
    import catalog
    import markets as m

NOW = dt.datetime(2025, 2, 4, 14, tzinfo=m.UTC)
FX = b"""<Data><Cube time="2025-02-04"><Cube currency="GBP" rate="0.9"/></Cube>
<Cube time="2025-02-05"><Cube currency="GBP" rate="0.7"/></Cube>
<Cube time="2025-01-31"><Cube currency="GBP" rate="0.8"/></Cube></Data>"""


def chart(symbol="ABC.L", currency="GBp", adjusted=(96, 192, 300)):
    payload = dict(
        meta=dict(
            symbol=symbol,
            currency=currency,
            exchangeTimezoneName="Europe/London",
            instrumentType="EQUITY",
            currentTradingPeriod=dict(regular=dict(end=NOW.timestamp() + 3600)),
        ),
        timestamp=[(NOW - dt.timedelta(days=d)).timestamp() for d in (4, 1, 0)],
        indicators=dict(
            quote=[dict(close=[100, 200, 300], volume=[200, 0, None])], adjclose=[dict(adjclose=adjusted)]
        ),
    )
    return json.dumps(dict(chart=dict(result=[payload]))).encode()


class Prices(unittest.TestCase):
    def setUp(self):
        self.fx = m._rates(FX, NOW)

    def test_fixing_reciprocal_not_future_or_old(self):
        self.assertEqual(list(self.fx), ["2025-01-31", "2025-02-04"])
        self.assertEqual(m._fiat("GBP", self.fx)["history"][0][1], 1.25)
        self.assertEqual(m._fiat("EUR", self.fx)["history"][0][1], 1.0)
        for d in ["2025-01-30", "2025-02-10"]:
            self.assertEqual(m._fix(d, "GBP", self.fx, list(self.fx)), (None, None))
        self.assertEqual(m._fix("2025-02-02", "GBP", self.fx, list(self.fx)), ("2025-01-31", 0.8))

    def test_london_pence_adjustment_and_partial_session(self):
        row = m._yahoo(chart(), "ABC.L", NOW, self.fx)
        self.assertEqual(row["history"], [["2025-01-31", 1.25, 1.2, 200], ["2025-02-03", 2.5, 2.4, 0]])
        self.assertEqual(row["nativePrice"], 2.0)
        self.assertEqual(row["fxCarryDates"], ["2025-02-03"])
        self.assertEqual(row["currency"], "GBP")
        self.assertTrue(row["adjusted"])

    def test_missing_adjustment_and_mismatch(self):
        row = m._yahoo(chart(adjusted=[90, None, 10]), "ABC.L", NOW, self.fx)
        self.assertFalse(row["adjusted"])
        self.assertTrue(all(c == a for d, c, a, v in row["history"]))
        with self.assertRaises(ValueError):
            m._yahoo(chart(), "NOT.THIS", NOW, self.fx)
        with self.assertRaises(ValueError):
            m._yahoo(chart(), "ABC.L", NOW, {})

    def test_kraken_pair_and_uncommitted_candle(self):
        bars = [[(NOW - dt.timedelta(days=d)).timestamp(), 0, 0, 0, "14.500", 0, "1.7"] for d in [3, 2, 1]]
        body = json.dumps(dict(error=[], result=dict(XXBTZEUR=bars, last=0))).encode()
        row = m._kraken(body, "BTC", NOW)
        self.assertEqual(len(row["history"]), 2)
        self.assertEqual(row["history"][-1], ["2025-02-02", 14.5, 14.5, 1.7])
        with self.assertRaises(ValueError):
            m._kraken(body, "ETH", NOW)

    def test_invalid_prices_and_older_data(self):
        self.assertTrue(
            all(not m._positive(x) for x in [False, True, None, -5, float("nan"), float("inf"), 0])
        )
        self.assertEqual(m._volume(0), 0)
        self.assertIsNone(m._volume(-10))
        row = m._yahoo(chart(), "ABC.L", NOW, self.fx)
        with self.assertRaises(ValueError):
            m._guard({**row, "history": row["history"][:1]}, row)
        self.assertEqual(m._gaps([["2025-01-01"], ["2025-01-11"]], "stock"), [["2025-01-01", "2025-01-11"]])

    def test_rate_limit_stops_following_calls(self):
        with (
            patch.object(m.Remote, "_next", {}),
            patch.object(m.Remote, "_blocked", {}),
            patch.object(
                m.subprocess, "run", return_value=SimpleNamespace(returncode=0, stdout=b"429")
            ) as proc,
        ):
            for _ in range(2):
                with self.assertRaises(ValueError):
                    m.Remote().get("BCE", m.ECB)
            self.assertEqual(proc.call_count, 1)


class Persistence(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        for obj, key, value in [
            (m, "MARKETS", Path(folder.name) / "markets.json"),
            (catalog, "CATALOG", Path(folder.name) / "catalog.json"),
        ]:
            p = patch.object(obj, key, value)
            p.start()
            self.addCleanup(p.stop)
        self.entry = dict(
            id="ABC.L",
            name="Fàbbrica",
            currency="GBP",
            region="Europa",
            sector="Industria",
            kind="stock",
            isin="GB0000000000",
        )
        m._save(catalog.CATALOG, dict(entries=[self.entry]))

    def test_write_atomic_and_invalid(self):
        m._save(m.MARKETS, [dict(id="USD")])
        with self.assertRaises(ValueError):
            m._save(m.MARKETS, [float("nan")])
        self.assertEqual(m.read(), [dict(id="USD")])
        self.assertEqual(list(m.MARKETS.parent.glob(".markets-*")), [])

    def test_catalogue_search_allowlist_add_and_refresh(self):
        for term in ("abcl", "ABC.L", "Fabbrica", "GB0000000000"):
            self.assertEqual(catalog.search(term), [self.entry])
        with (
            patch.object(m, "_now", return_value=NOW),
            patch.object(m, "universe", return_value=[]),
            patch.object(m.Remote, "get", side_effect=[FX, chart(), FX, chart()]) as get,
        ):
            with self.assertRaises(ValueError):
                catalog.add("https://example.org")
            self.assertEqual(get.call_count, 0)
            first = catalog.add("abc.l")
            self.assertEqual(catalog.add("ABC.L"), first)
            self.assertEqual(catalog.search("ABC.L"), [])
            self.assertEqual(m.refresh(lambda msg: None), [first])
            self.assertEqual(get.call_count, 2)
            result = m.refresh(lambda msg: None, force=True)
            self.assertEqual(get.call_count, 4)
        self.assertTrue(result[0]["added"])
        self.assertEqual(m.read(), [first])

    def test_disconnected_preserves_known_at_and_first_failure_explicit(self):
        entries = [
            ("GBP", "Sterlina", "fx", "Valute", "Europa"),
            ("ABC.L", "ABC", "stock", "Industria", "Europa"),
        ]
        row = m._parse(entries[0], NOW, m._rates(FX, NOW), FX)
        m._save(m.MARKETS, [row])
        with (
            patch.object(m, "universe", return_value=entries),
            patch.object(m.Remote, "get", side_effect=ValueError("offline")),
        ):
            a, b = m.refresh(lambda msg: None, force=True)
        self.assertEqual(a["history"], row["history"])
        self.assertEqual(a["knownAt"], row["knownAt"])
        self.assertEqual(a["error"], "offline")
        self.assertIsNone(b["nativePrice"])
        self.assertEqual(b["history"], [])
        self.assertIsNone(b["knownAt"])
        self.assertTrue(b["error"])


class Universe(unittest.TestCase):
    def test_included_universe(self):
        keys = [i[0] for i in m.universe()]
        self.assertEqual(len(keys), len(set(keys)))
        self.assertTrue(
            {"VWCE.DE", "AGGH.MI", "BTC", "ETH", "JPY", "USD", "XEON.DE", "IWDP.MI", "PHAU.MI"} <= set(keys)
        )
        self.assertGreaterEqual(sum(i[2] == "stock" for i in m.universe()), 100)
        self.assertGreaterEqual(sum(i[2] == "etf" for i in m.universe()), 20)

    def test_real_snapshot_and_catalog(self):
        rows = m.read()
        if not rows or not catalog.CATALOG.exists():
            self.skipTest("Fotografia locale non disponibile")
        self.assertGreaterEqual(len(catalog._entries()), 1000)
        for r in rows:
            hist = r["history"]
            if not hist:
                self.assertTrue(r["error"])
                continue
            self.assertEqual([x[0] for x in hist], sorted({x[0] for x in hist}))
            self.assertTrue(
                all(m._positive(c) and m._positive(a) and v == m._volume(v) for d, c, a, v in hist), r["id"]
            )
            self.assertLessEqual(hist[-1][0], r["knownAt"][:10])
            if r.get("fxDate"):
                self.assertLessEqual(r["fxDate"], hist[-1][0])
