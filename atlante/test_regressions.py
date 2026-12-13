"""Regressioni sulle verifiche prospettiche, gli aggiornamenti e i dati mancanti."""

import datetime as dt
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import engine as e
import hypotheses as h
import lab
import server as s
from test_atlante import date, dep, series, trade


class FutureReturns(unittest.TestCase):
    def setUp(self):
        self.body = dict(
            id="T",
            bench="U",
            days=7,
            reason="test",
            direction="above",
            invalid="evento",
            confidence=60,
            anchor=date(15),
        )
        self.aa = series(
            "T",
            values=[
                [date(15), 1, 1, 1],
                [date(14), 4, 4, 1],
                [date(10), 8, 8, 1],
                [date(7), 6, 6, 1],
                [date(6), 5, 5, 1],
            ],
        )
        self.bb = series(
            "U", values=[[date(15), 4, 4, 1], [date(14), 4, 4, 1], [date(7), 5, 5, 1], [date(6), 7, 7, 1]]
        )
        self.index = {"T": self.aa, "U": self.bb}

    def test_strictly_future(self):
        self.assertEqual(h.evaluate(self.body, self.index, date(15))["state"], "waiting")
        self.assertEqual(h.evaluate(self.body, self.index, date(8))["state"], "open")
        r = h.evaluate(self.body, self.index)
        self.assertEqual(r["start"], date(14))
        self.assertEqual(r["end"], date(7))
        self.assertEqual(r["diff"], 25)
        self.assertEqual(r["brier"], 0.16)
        self.assertTrue(r["hit"])

    def test_no_synthetic_inputs(self):
        self.bb["manual"] = True
        self.assertEqual(h.evaluate(self.body, self.index)["state"], "blocked")
        del self.bb["manual"]
        self.body["anchor"] = date(35)
        self.assertEqual(h.evaluate(self.body, self.index)["state"], "blocked")

    def test_missing_common_calendar(self):
        self.bb["history"].pop(2)
        r = h.evaluate(self.body, self.index)
        self.assertFalse(r["hit"])
        self.assertEqual(r["end"], date(6))

    def test_prolonged_gap(self):
        a = series(values=[[date(100), 100, 100, 100], [date(1), 200, 200, 100]])
        r = e.portfolio([a], [dep(200, 100), trade(days=100), dep(100, 5)])
        self.assertTrue(r["gap"])
        self.assertIsNone(r["twr"])
        self.assertIsNone(r["dd"])

    def test_same_cent(self):
        a = series(values=[[date(1), 0.005, 0.005, 1]])
        r = e.portfolio([a], [dep(0.01, 1), trade(days=1, price=0.005)])
        self.assertEqual(r["pnl"], 0)
        self.assertEqual(r["twr"], 0)
        self.assertEqual(r["dd"], 0)

    def test_volumes(self):
        a = series(values=[[date(i), 1, 1, 0] for i in range(25, 0, -1)])
        self.assertEqual(e.stats(a)["liquidity"], 0)
        a["history"][-1][-1] = 1000
        self.assertIsNone(e.stats(a)["volRatio"])

    def test_reject_future_timestamp(self):
        hour = dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=1)
        self.assertFalse(e.recent(hour.isoformat(), 7))
        self.assertTrue(e.recent(e.utc(), 7))


class Registration(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        for key, v in [("DB", Path(tmp.name) / "test.sqlite"), ("CACHE", {}), ("JOB", dict(busy=False))]:
            p = patch.object(s, key, v)
            p.start()
            self.addCleanup(p.stop)
        s.init()

    def test_daily_run(self):
        now = dt.datetime(2026, 1, 7, 9)
        with patch.object(s, "enqueue") as enqueue:
            self.assertFalse(s.schedule_once(now.replace(hour=6)))
            s.JOB["busy"] = True
            self.assertFalse(s.schedule_once(now))
            s.JOB["busy"] = False
            self.assertTrue(s.schedule_once(now))
            self.assertFalse(s.schedule_once(now))
            self.assertEqual(enqueue.call_count, 1)

    def test_retry_on_enqueue_error(self):
        now = dt.datetime(2026, 1, 7, 9)
        with patch.object(s, "enqueue", side_effect=ValueError("test")):
            with self.assertRaises(ValueError):
                s.schedule_once(now)
        with s.conn() as db:
            self.assertIsNone(s.get(db, "lastAuto"))

    def test_screens(self):
        f = dict(
            title="prova",
            q="",
            group="crypto",
            region="",
            cap="20",
            sort="r21",
            asc=False,
            filters=dict(score="50", coverage="", trend="", event="", fresh=True),
        )
        with s.conn() as db:
            self.assertEqual(s.query(db, "screen-save", f)["screens"], [f])
            with self.assertRaises(ValueError):
                s.query(db, "screen-save", f)
            self.assertEqual(s.query(db, "screen-drop", f)["screens"], [])

    def test_cycle_order(self):
        calls = []
        with s.conn() as db:
            s.put(db, "prefs", dict(s.PREF, watch={"BTC": "Analyse"}, autoAI=True))
        with (
            patch("markets.refresh", return_value=[]),
            patch.object(s, "run_ai", side_effect=lambda ids, finalize: calls.append(("ai", finalize))),
            patch.object(lab, "advance", side_effect=lambda a, db: calls.append(("lab", True))),
        ):
            s.update("prices")
        self.assertEqual(calls, [("ai", False), ("lab", True)])

    def test_failure_does_not_skip(self):
        with s.conn() as db:
            s.put(db, "prefs", dict(s.PREF, watch={"BTC": "Analyse"}, autoAI=True))
        with (
            patch("markets.refresh", return_value=[]),
            patch.object(s, "run_ai", side_effect=ValueError("prova")),
            patch.object(lab, "advance") as run,
        ):
            with self.assertRaises(ValueError):
                s.update("prices")
            run.assert_called_once()

    def test_cancel_import(self):
        with s.conn() as db:
            ref = s.query(db, "quote", {"id": "MSFT", "rows": [[date(), 25, None, 0]]})["imports"][0]["ref"]
            self.assertTrue(s.query(db, "asset/MSFT", {})["asset"]["manual"])
            r = s.query(db, "undo-quote", dict(ref=ref))
            self.assertEqual(r["imports"], [])
            self.assertFalse(s.query(db, "asset/MSFT", {})["asset"].get("manual"))
            self.assertTrue(s.verify(db)["ok"])

    def test_diary(self):
        with patch.object(e, "age", return_value=0), s.conn() as db:
            r = s.query(
                db,
                "hypothesis",
                dict(
                    id="MSFT",
                    bench="VWCE.DE",
                    days=7,
                    confidence=70,
                    direction="below",
                    reason="test",
                    invalid="evidenza",
                ),
            )
            self.assertEqual(r[0]["result"]["state"], "waiting")
            with self.assertRaises(ValueError):
                s.query(db, "lesson", dict(ref=r[0]["ref"], text="opinione anticipata"))

    def test_duplicate_snapshot(self):
        with s.conn() as db:
            a, c = s.input_data(db)
            s.register(db, a, c)
            s.register(db, a, c)
            self.assertEqual(s.verify(db)["snapshots"], 1)


if __name__ == "__main__":
    unittest.main()
