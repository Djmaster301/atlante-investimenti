"""Verifiche offline del registro, dei rendimenti e del server locale."""

from __future__ import annotations

import datetime as dt
import http.client
import sqlite3
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

import engine as e
import server as s


def date(ago=0):
    return (dt.date.today() - dt.timedelta(days=ago)).isoformat()


def series(ticker="T", kind="stock", values=None):
    rows = values or [[date(3), 100, 100, 300], [date(2), 110, 110, 300], [date(1), 99, 99, 300]]
    return dict(
        id=ticker,
        name=ticker,
        history=rows,
        price=rows[-1][1],
        kind=kind,
        knownAt=e.utc(),
        url="https://example.org",
    )


def dep(amount=200, days=3):
    return dict(type="deposit", amount=amount, date=date(days))


def trade(key="T", qty=1, price=100, fee=0, days=3, kind="buy"):
    return dict(id=key, date=date(days), qty=qty, type=kind, price=price, fee=fee)


class Returns(unittest.TestCase):
    def val(self, entries):
        return e.portfolio([series()], entries)

    def test_twr(self):
        r = self.val([dep(100), trade(), dep(100, days=1)])
        self.assertEqual(r["value"], 199)
        self.assertAlmostEqual(r["twr"], (1.1 * 199 / 210 - 1) * 100, places=4)
        self.assertAlmostEqual(r["dd"], -11 / 210 * 100, places=4)
        self.assertIsNone(r["irr"])

    def test_fees(self):
        p = self.val(
            [
                dep(301),
                trade(qty=2, fee=1),
                trade(kind="sell", price=110, fee=2, days=2),
                dict(type="fee", amount=0.5, date=date(1)),
            ]
        )
        self.assertEqual(p["fees"], 3.5)
        self.assertEqual(p["pnl"], 5.5)
        self.assertEqual(p["positions"][0]["basis"], 100.5)

    def test_xirr(self):
        self.assertAlmostEqual(
            self.val([dep(100, 365), dict(type="income", amount=10, date=date())])["irr"],
            100 * (1.1 ** (365.25 / 365) - 1),
            places=4,
        )
        self.assertIsNone(self.val([dep(100, 365), dict(type="withdraw", amount=10, date=date())])["irr"])

    def test_missing_prices(self):
        p = self.val([dep(200, 20), trade(days=20)])
        self.assertTrue(p["gap"])
        self.assertIsNone(p["twr"])
        self.assertIsNone(p["dd"])

    def test_weekend(self):
        p = self.val([dep(200, 0), trade(days=0)])
        self.assertFalse(p["gap"])
        self.assertEqual(p["carry"], 1)
        self.assertEqual(p["value"], 199)

    def test_invalid_movements(self):
        for row in [
            trade(qty=3),
            trade(fee=-1),
            trade(qty=float("nan")),
            trade(qty=True),
            trade(days=-1),
            trade(kind="sell"),
            trade(price=0),
            trade(key="X"),
        ]:
            with self.subTest(row=row), self.assertRaises(ValueError):
                self.val([dep(), row])

    def test_empty(self):
        p = self.val([])
        self.assertEqual(p["cash"], 0)
        self.assertIsNone(p["dd"])
        self.assertIsNone(p["twr"])

    def test_overlap(self):
        a, b = series(), series("E", "etf")
        b["holdings"] = dict(items=[dict(id="T", weight=6, name="T")])
        p = e.portfolio([a, b], [dep(), trade(), trade(key="E")])
        self.assertEqual(p["overlaps"][0]["pct"], 6)
        self.assertEqual(p["look"][0]["weight"], 53)

    def test_coverage_and_no_future(self):
        raw = [series(k) for k in ("T", "U", "V", "W")]
        facts = {
            x["id"]: dict(knownAt=e.utc(), roe=12, margin=8, pe=10, growth=5, debtEquity=0.5) for x in raw
        }
        facts["W"]["knownAt"] = date(-2)
        out = e.enrich(raw, {"facts": facts}, {"T": dict(generatedAt=date(8), signal=1)}, {})
        self.assertIsNone(out[3]["score"])
        self.assertIsNone(out[0]["aiSignal"])
        self.assertEqual(out[1]["coverage"], 65)
        self.assertEqual(out[1]["score"], 50)


class LocalApp(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        for key, v in [("DB", Path(self.tmp.name) / "test.sqlite"), ("CACHE", {})]:
            p = patch.object(s, key, v)
            p.start()
            self.addCleanup(p.stop)
        s.init()

    def req(self, endpoint, data=None):
        with s.conn() as db:
            return s.query(db, endpoint, data or {})

    def test_atomic_void(self):
        with self.assertRaises(ValueError):
            self.req("movements", dict(entries=[dep(), trade("BTC", qty=4)]))
        self.assertEqual(self.req("audit")["journal"], [])
        r = self.req("movements", dict(entries=[dep(), trade("BTC")]))
        ref = r["portfolio"]["entries"][0]["ref"]
        self.req("prefs", dict(view="demo"))
        with self.assertRaises(ValueError):
            self.req("void", dict(ref=ref))
        ref2 = r["portfolio"]["entries"][1]["ref"]
        self.req("void", dict(ref=ref2))
        with self.assertRaises(ValueError):
            self.req("void", dict(ref=ref2))
        self.assertEqual(len(self.req("audit")["journal"]), 3)
        self.assertTrue(self.req("verify")["ok"])

    def test_duplicate_valid_entries(self):
        r = self.req("movements", dict(entries=[dep(), dep()]))
        self.assertEqual(r["portfolio"]["cash"], 400)
        self.assertEqual(len(self.req("audit")["journal"]), 2)

    def test_quotes(self):
        self.req("quote", dict(id="BTC", rows=[[date(), 321, 322, 0]]))
        a = self.req("asset/BTC")["asset"]
        self.assertTrue(a["manual"])
        self.assertEqual(a["price"], 321)
        with self.assertRaises(ValueError):
            self.req("quote", dict(id="BTC", rows=[[date(-2), 320, None, 1]]))
        self.assertEqual(self.req("asset/BTC")["asset"]["price"], 321)

    def test_preferences(self):
        for obj in [
            dict(watch={"WHAT": "No"}),
            dict(watch={"BTC": ""}),
            dict(gross=560),
            dict(unknown=True),
            dict(auto="yes"),
        ]:
            with self.assertRaises(ValueError):
                self.req("prefs", obj)

    def test_hash_guards(self):
        with s.conn() as db:
            s.log(db, "test", "x", {"a": 4})
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute("update journal set symbol='y'")
            db.execute("drop trigger journal_no_UPDATE")
            db.execute("update journal set symbol='y'")
            self.assertFalse(s.verify(db)["ok"])

    def test_http(self):
        with s.http.server.ThreadingHTTPServer(("127.0.0.1", 0), s.Handler) as httpd:
            thread = threading.Thread(target=httpd.serve_forever, daemon=True)
            thread.start()
            try:

                def request(path, headers=None):
                    sock = http.client.HTTPConnection(*httpd.server_address, timeout=8)
                    try:
                        sock.request(
                            "GET", path, headers=dict({"Host": "127.0.0.1:" + str(s.PORT)}, **(headers or {}))
                        )
                        r = sock.getresponse()
                        return r.status, r.read()
                    finally:
                        sock.close()

                token = {"X-Atlante": s.TOKEN}
                self.assertEqual(request("/api/home")[0], 403)
                self.assertEqual(request("/api/home", dict(token, Origin="https://example.org"))[0], 403)
                self.assertEqual(request("/api/job", dict(token, Host="example.org"))[0], 403)
                self.assertEqual(request("/api/refresh", token)[0], 405)
                self.assertEqual(request("/../data/atlante.sqlite")[0], 404)
                self.assertEqual(request("/api/job", token)[0], 200)
                code, body = request("/api/backup", token)
                self.assertEqual(code, 200)
                self.assertTrue(body.startswith(b"SQLite format 3"))
            finally:
                httpd.shutdown()
                thread.join()


if __name__ == "__main__":
    unittest.main()
