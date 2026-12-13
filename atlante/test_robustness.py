"""Offline checks for disjoint calendar windows with common inputs and paired fees."""

import json
import unittest
from datetime import date, timedelta

import lab
import robustness


def data(first="2023-08-01", last="2024-12-31"):
    start, end = date.fromisoformat(first), date.fromisoformat(last)
    series = []
    for key, kind, slope in (
        ("VWCE.DE", "etf", 0.04),
        ("A", "stock", -0.02),
        ("B", "stock", -0.03),
        ("AGGH.MI", "bond", 0.01),
        ("XEON.DE", "cash", 0.001),
        ("BTC", "crypto", 0.08),
    ):
        hist = []
        for i in range((end - start).days + 1):
            d = start + timedelta(days=i)
            if kind == "crypto" or d.weekday() < 5:
                price = round(100 + i * slope, 6)
                hist.append([d.isoformat(), price, price, 1000])
        series.append(dict(id=key, kind=kind, history=hist))
    return series


class RobustnessTests(unittest.TestCase):
    def test_calendar_boundaries_and_negative_outcomes(self):
        report = robustness.run({"asOf": "2024-12-31"}, data())
        rows = report["windows"]
        self.assertEqual(
            [(r["start"], r["end"]) for r in rows],
            [
                ("2024-01-01", "2024-03-31"),
                ("2024-04-01", "2024-06-30"),
                ("2024-07-01", "2024-09-30"),
                ("2024-10-01", "2024-12-31"),
            ],
        )
        self.assertTrue(all(w["status"] == "complete" for w in rows))
        for w in rows:
            self.assertLessEqual(w["start"], w["actualStart"])
            self.assertLessEqual(w["actualEnd"], w["end"])
            self.assertEqual([x["scenario"] for x in w["runs"]], ["base", "stress"])
            self.assertTrue(all(x["excess"] < 0 for x in w["runs"]))
        self.assertEqual([s["losses"] for s in report["summary"]], [4, 4])
        self.assertEqual([s["wins"] for s in report["summary"]], [0, 0])
        self.assertEqual(robustness._shift(date(2024, 2, 29), 3), date(2023, 11, 30))

    def test_history_does_not_move_to_fit_short_or_missing_windows(self):
        report = robustness.run(
            {"windows": 6, "months": 3, "asOf": "2024-12-31"}, data("2024-01-15", "2024-10-17")
        )
        self.assertEqual(
            [w["status"] for w in report["windows"]],
            ["missing", "missing", "missing", "short", "complete", "short"],
        )
        self.assertEqual(report["summary"][0]["count"], 1)
        tail = report["windows"][-1]
        self.assertEqual(tail["actualStart"], "2024-10-01")
        self.assertEqual(tail["actualEnd"], "2024-10-17")
        self.assertEqual(len(tail["runs"]), 2)
        self.assertEqual(report["windows"][0]["runs"], [])

    def test_missing_period_inside_window(self):
        assets = data()
        assets[0]["history"] = [v for v in assets[0]["history"] if not "2024-09-01" <= v[0] <= "2024-09-15"]
        report = robustness.run({"windows": 2}, assets)
        self.assertEqual(report["windows"][0]["status"], "short")
        self.assertIn("Pausa", report["windows"][0]["reason"])
        self.assertEqual(report["summary"][0]["count"], 1)

    def test_identical_to_lab_and_reproducible_without_later_quotes(self):
        config = dict(months=3, windows=2, frequency="weekly", kind="crypto", asOf="2024-09-30")
        report = robustness.run(config, data())
        self.assertEqual(report, robustness.run(config, data(last=config["asOf"])))
        self.assertEqual(report, json.loads(lab.dump(report)))
        for row in report["windows"]:
            days = (date.fromisoformat(row["actualEnd"]) - date.fromisoformat(row["start"])).days
            for outcome in row["runs"]:
                params = dict(config, days=days, asOf=row["end"], fixed=outcome["fixed"], bps=outcome["bps"])
                original = lab.backtest(params, data())
                self.assertEqual(outcome["hash"], original["hash"])
                self.assertEqual(outcome["rule"], original["metrics"][1]["ret"])
                self.assertEqual(outcome["passive"], original["metrics"][0]["ret"])
                self.assertEqual(outcome["deferred"], len(original["deferred"]))

    def test_allocation_and_no_eligible_data(self):
        report = robustness.run(dict(strategy="allocation", cryptoCap=0, months=6, windows=2), data())
        self.assertEqual(set(report["benchmark"]), {"VWCE.DE", "AGGH.MI", "XEON.DE"})
        self.assertEqual(report["config"]["frequency"], "monthly")
        self.assertAlmostEqual(sum(report["benchmark"].values()), 1)
        missing = robustness.run({"asOf": "2010-12-31"}, data())
        self.assertEqual(missing["summary"][0]["count"], 0)
        self.assertIsNone(missing["summary"][1]["mean"])
        self.assertTrue(all(w["status"] == "missing" for w in missing["windows"]))

    def test_validation(self):
        for cfg in (
            dict(months=4),
            dict(windows=7),
            dict(windows=True),
            dict(windows=1),
            dict(strategy="quality"),
            dict(strategy="events"),
            dict(cryptoCap=-1, strategy="allocation"),
            dict(stressFixed=1, stressBps=5),
            dict(stressFixed=0),
            dict(stressBps=float("nan")),
            dict(asOf="3000-01-02"),
            dict(asOf="2024-02-31"),
        ):
            with self.subTest(cfg=cfg), self.assertRaises(ValueError):
                robustness.run(cfg, data())


if __name__ == "__main__":
    unittest.main()
