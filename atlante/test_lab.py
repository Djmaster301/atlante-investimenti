import sqlite3
import unittest
from datetime import datetime, timedelta, timezone

import lab

T = datetime(2026, 1, 1, tzinfo=timezone.utc)


def fixture(n=160):
    return [
        dict(
            id=k,
            kind=g,
            name=k,
            knownAt=(T + timedelta(days=n - 1)).isoformat(),
            history=[
                [(T + timedelta(days=i)).date().isoformat(), 100, 100 + (j + 1) * i / 10, 400]
                for i in range(n)
            ],
        )
        for j, (k, g) in enumerate(
            [
                ("VWCE.DE", "etf"),
                ("MSFT", "stock"),
                ("AAPL", "stock"),
                ("C", "stock"),
                ("AGGH.MI", "bond"),
                ("BTC", "crypto"),
                ("XEON.DE", "cash"),
            ]
        )
    ]


class LabChecks(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        lab.schema(self.db)

    def tearDown(self):
        self.db.close()

    def test_strict_execution_and_repeatability(self):
        p = {"count": 2, "seed": 54}
        one = lab.backtest(p, fixture())
        self.assertEqual(one, lab.backtest(p, fixture()))
        self.assertEqual(one["replicas"], 100)
        self.assertEqual(set(one["orders"]), {"A", "B", "E"})
        for _, orders in one["orders"].items():
            for trade in orders:
                self.assertLess(trade["signal"], trade["execution"])
        self.assertTrue(len(one["orders"]["B"]) > 0)

    def test_future_proof(self):
        xs = fixture(140)
        original = lab.backtest({}, xs)
        for a in xs:
            a["history"].append(["2026-06-02", 999999, 999999, None])
            a["quality"] = 1
            a["aiSignal"] = 1
        future = lab.backtest({"asOf": original["chart"][-1]["day"]}, xs)
        self.assertEqual(original, future)

    def test_warmup_and_replay(self):
        data = fixture(135)
        with self.assertRaises(ValueError):
            lab.backtest({}, fixture(63))
        report = lab.handle("backtest", {}, data, self.db)
        self.assertEqual(report["chart"][0]["day"], data[0]["history"][63][0])
        self.assertEqual(report["chart"][0]["A"], report["chart"][0]["B"])
        request = dict(**report["config"], hash=report["hash"], asOf=report["chart"][-1]["day"])
        raw = lab.handle("replay", request, data, self.db)
        self.assertEqual(lab.simulate(raw["cfg"], raw["frames"])["chart"], report["chart"])
        self.assertEqual(len(lab.handle("variants", {}, data, self.db)), 1)
        data[0]["history"][-1][2] *= 2
        with self.assertRaises(ValueError):
            lab.handle("replay", request, data, self.db)

    def test_holiday_retries_with_no_future_information(self):
        data = fixture(90)
        monday = data[1]["history"].pop(67)[0]
        self.assertEqual(monday, "2026-03-09")
        cfg, frames = lab.historical_frames({"frequency": "weekly", "fixed": 0}, data)
        report = lab.simulate(cfg, frames)
        self.assertEqual(
            report["deferred"],
            [dict(day=monday, bar=monday, gaps=[dict(kind="stock", quoted=2, required=3, peak=3)])],
        )
        orders = report["orders"]["B"]
        self.assertFalse(any(o["signal"] == monday for o in orders))
        self.assertTrue(any(o["signal"] == "2026-03-10" and o["execution"] == "2026-03-11" for o in orders))
        legacy = lab.simulate(cfg, frames, version="atlante-lab-1.0")
        self.assertEqual(legacy["deferred"], [])
        data.append(dict(id="NEW", kind="stock", history=data[2]["history"][68:]))
        extended = lab.backtest(cfg, data)
        self.assertEqual(report["deferred"], extended["deferred"])
        self.assertEqual(report["chart"][:6], extended["chart"][:6])

    def test_holiday_quorum_is_per_sleeve(self):
        fr = {"groups": {str(i): "stock" for i in range(4)}, "coveragePeaks": {"stock": 5}}
        self.assertEqual(lab.gaps(fr), [])
        fr["groups"].pop("0")
        self.assertEqual(lab.gaps(fr)[0]["required"], 4)
        data = fixture(120)
        data[4]["history"].pop()
        cfg = lab.config({"strategy": "allocation"})
        now = T + timedelta(days=119)
        run = lab.start(cfg, data, self.db, now)
        initial = lab.trial(self.db, run)
        self.assertEqual(initial["deferred"][0]["gaps"][0]["kind"], "bond")
        self.assertIsNone(initial["metrics"][1]["pending"])
        self.assertEqual(initial["incremental"]["decisions"], 0)
        lab.advance(fixture(121), self.db, now + timedelta(days=1))
        later = lab.trial(self.db, run)
        self.assertEqual(later["incremental"]["decisions"], 1)
        self.assertIsNotNone(later["metrics"][1]["pending"])

    def test_existing_trial_keeps_original_schedule(self):
        cfg = lab.config({})
        now = T + timedelta(days=119)
        initial = fixture(120)
        f, universe = lab.live_frame(cfg, initial, now)
        f.pop("coveragePeaks")
        previous = dict(version="atlante-lab-1.0", cfg=cfg, bench=f["bench"], universe=sorted(universe))
        digest = lab.sha(previous)
        old = self.db.execute(
            "INSERT INTO lab_runs(created,protocol,digest) VALUES (?,?,?)",
            (now.isoformat(), lab.dump(previous), digest),
        ).lastrowid
        lab.add_frame(self.db, old, f, digest)
        new = lab.start(cfg, initial, self.db, now)
        self.assertNotEqual(old, new)
        after = fixture(121)
        after[1]["history"].pop()
        lab.advance(after, self.db, now + timedelta(days=1))
        self.assertEqual(lab.trial(self.db, old)["incremental"]["decisions"], 2)
        self.assertEqual(lab.trial(self.db, new)["incremental"]["decisions"], 1)

    def test_repricing_frozen_until_common_quote(self):
        b = lab.Book(lab.config({"fixed": 0, "bps": 0}), "A")
        b.pending = ("01", {"AAA": 0.6, "BBB": 0.4})
        b.execute(dict(bar="02", prices={"AAA": 100.0}))
        self.assertEqual((b.count, b.frozen), (0, 1))
        b.execute(dict(bar="03", prices={"AAA": 100.0, "BBB": 50.0}))
        self.assertEqual(b.positions, {"AAA": 60, "BBB": 80})
        self.assertEqual(b.cash, 0)

    def test_costs_once_and_flat(self):
        cfg = lab.config({"capital": 10000, "bps": 10, "fixed": 2})
        b = lab.Book(cfg, "B")
        b.pending = ("01", {"AAA": 1})
        b.execute(dict(bar="01", prices={"AAA": 100.0}))
        self.assertEqual(b.count, 0)
        b.execute(dict(bar="02", prices={"AAA": 100.0}))
        self.assertAlmostEqual(b.cash, 0)
        b.pending = ("02", {})
        b.execute(dict(bar="03", prices={"AAA": 100.0}))
        size = (10000 - 2) / 1.001
        self.assertAlmostEqual(b.cash, 10000 - 2 * (2 + size * 0.001))
        self.assertAlmostEqual(b.pnl[0], -b.fees)

    def test_registration_is_append_only(self):
        baseline = fixture(140)
        now = T + timedelta(days=139)
        cfg = lab.config({})
        run = lab.start(cfg, baseline, self.db, now)
        self.assertEqual(lab.start(cfg, baseline, self.db, now), run)
        self.assertEqual(lab.advance(baseline, self.db, now), [])
        for a in baseline:
            a.update(aiSignal=1, aiAt=(now + timedelta(days=1)).isoformat())
        frozen = lab.trial(self.db, run)
        self.assertEqual(len(frozen["metrics"]), 5)
        self.assertEqual(len(set(m["end"] for m in frozen["metrics"])), 1)
        self.assertEqual(frozen["usedSignals"], 0)
        self.assertEqual(lab.advance(fixture(141), self.db, now + timedelta(days=1)), [run])
        latest = lab.trial(self.db, run)
        self.assertEqual(latest["chart"][0], frozen["chart"][0])
        self.assertEqual(latest["chart"][-1]["B"], latest["chart"][-1]["C"])
        self.assertEqual(latest["chart"][-1]["D"], 10000)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("DELETE FROM lab_frames")
        self.assertEqual(lab.handle("status", {}, baseline, self.db)["runs"][0]["n"], 2)
        lab.handle("stop", {"run": run}, baseline, self.db)
        self.assertEqual(lab.advance(fixture(142), self.db, now + timedelta(days=2)), [])

    def test_negative_net_keeps_auditable_balances(self):
        start = T + timedelta(days=99)
        cfg = lab.config({"capital": 100, "aiCost": 1000})
        run = lab.start(cfg, fixture(100), self.db, start)
        lab.advance(fixture(105), self.db, start + timedelta(days=5))
        report = lab.trial(self.db, run)
        self.assertEqual(report["frequency"], 73)
        self.assertLess(report["metrics"][3]["end"], 0)
        self.assertFalse(report["metrics"][3]["positive"])
        self.assertIsNone(report["metrics"][3]["sharpe"])
        self.assertEqual(report["metrics"][3]["cash"], 100)

    def test_missing_data_and_missing_AI(self):
        for st in ["events", "quality"]:
            with self.assertRaises(ValueError):
                lab.backtest({"strategy": st}, fixture())
        data = fixture(150)
        now = T + timedelta(days=149)
        a = data[1]
        a.update(quality=87, factsAt=now.isoformat(), aiSignal=0.75, aiAt=now.isoformat())
        data[2].update(quality=99, factsAt=(now + timedelta(days=1)).isoformat())
        f, _ = lab.live_frame(lab.config({"strategy": "quality"}), data, now)
        self.assertEqual(f["scores"], {"MSFT": 87})
        self.assertEqual(f["ai"], {"MSFT": 0.75})
        a.update(
            eventsAt=now.isoformat(),
            events=[
                dict(id="abc", title="test", ids=["MSFT"], date=now.isoformat()),
                dict(
                    id="future",
                    title="later",
                    ids=["MSFT"],
                    date=now.isoformat(),
                    knownAt=(now + timedelta(hours=1)).isoformat(),
                ),
            ],
        )
        f, _ = lab.live_frame(lab.config({"strategy": "events"}), data, now)
        self.assertEqual(f["scores"], {"MSFT": 1})
        preview = lab.screen(lab.config({"strategy": "events"}), data, now)
        self.assertEqual((preview["batch"], preview["ai"]), (["MSFT"], 1))
        a["events"][0]["knownAt"] = now.isoformat()
        a["eventsAt"] = a["events"][1]["knownAt"]
        f, _ = lab.live_frame(lab.config({"strategy": "events"}), data, now)
        self.assertEqual(f["scores"], {"MSFT": 1})
        self.assertEqual(f["factsAt"]["MSFT"], now.isoformat())
        a["knownAt"] = (now + timedelta(hours=1)).isoformat()
        preview = lab.screen(lab.config({"strategy": "events"}), data, now)
        self.assertEqual(preview["batch"], [])
        self.assertEqual(preview["gaps"], [])

    def test_no_drift_and_corporate_action(self):
        start = T + timedelta(days=99)
        a = fixture(100)
        run = lab.start(lab.config({"strategy": "allocation"}), a, self.db, start)
        b = fixture(101)
        for asset in b:
            for row in asset["history"]:
                row[2] *= 0.5
        lab.advance(b, self.db, start + timedelta(days=1))
        s = lab.trial(self.db, run)
        self.assertAlmostEqual(sum(s["benchmark"].values()), 1)
        self.assertEqual(s["benchmark"]["BTC"], 0.05)
        self.assertAlmostEqual(s["last"]["prices"]["VWCE.DE"], 110)
        self.assertLessEqual(s["metrics"][1]["positions"]["BTC"], 500)
        self.assertTrue(s["metrics"][1]["cash"] >= 0)

    def test_positive_ai_only_and_cost_inclusive_tax(self):
        assets = fixture(130)
        now = T + timedelta(days=129)
        for i, k in enumerate([0.6, -0.9, 0]):
            assets[i + 1].update(aiSignal=k, aiAt=now.isoformat())
        cfg = lab.config({"count": 2})
        f, _ = lab.live_frame(cfg, assets, now)
        self.assertEqual(lab.choose(lab.candidate_sets(cfg, f), f, "D", None), {"MSFT": 0.5})
        b = lab.Book(lab.config({"fixed": 1, "bps": 0, "tax": 25}), "A")
        b.pending = ("01", {"AAA": 1})
        b.execute(dict(bar="02", prices={"AAA": 100}))
        b.pending = ("02", {})
        b.execute(dict(bar="03", prices={"AAA": 200}))
        self.assertAlmostEqual(b.tax, (9999 - 2) * 0.25)
        self.assertAlmostEqual(b.cash, 10000 + (9999 - 2) * 0.75)

    def test_paired_incremental_AI(self):
        cfg = lab.config({"count": 1, "aiCost": 5})
        _, frames = lab.historical_frames(cfg, fixture(140))
        for f in frames:
            f["ai"] = {"C": -1, "AAPL": 1}
        r = lab.simulate(cfg, frames, True)
        impact = r["incremental"]
        self.assertAlmostEqual(impact["beforeAI"] - impact["fees"], impact["net"])
        self.assertEqual(impact["changed"], impact["decisions"])
        self.assertEqual(r["orders"]["C"][0]["symbol"], "AAPL")
        self.assertEqual(r["orders"]["B"][0]["symbol"], "C")
        self.assertLessEqual(*impact["interval"])
        self.assertEqual(impact, lab.simulate(cfg, frames, True)["incremental"])

    def test_validation(self):
        for bad in [{"count": 2.5}, {"capital": 0}, {"kind": "all"}, {"fixed": -1}, {"bps": float("nan")}]:
            with self.assertRaises(ValueError):
                lab.config(bad)


if __name__ == "__main__":
    unittest.main()
