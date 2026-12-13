"""Regression cases for EPS estimates, actuals and cache semantics."""

import json
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

import earnings

STAMP = "2026-03-15T21:00:00+00:00"
AT = datetime.fromisoformat(STAMP)
USA = dict(kind="stock", id="AAA", currency="USD")
EU = dict(kind="stock", id="EX.MI", currency="EUR")
STATS = (
    "<title>Example (BIT:EX) Earnings</title>The next estimated earnings date is Thursday, March 19, 2026."
)


def event(day, estimate, actual):
    return dict(
        dateTimestamp=(AT + timedelta(days=day)).timestamp(),
        eventType="chartEvent/earnings",
        fiscalPeriod="2026Q1",
        epsEstimate=estimate,
        epsActual=actual,
        epsReportedEstimate=1.3,
        epsReportedActual=3.0,
    )


def source(*events):
    payload = dict(chartConfig=dict(quoteData=dict(ticker="AAA", chartEvents=list(events))))
    return '<script id="instrument-page-init" type="application/json">' + json.dumps(payload) + "</script>"


class EarningsTests(unittest.TestCase):
    def test_loss_smaller_than_expected(self):
        rows = earnings._parse_us(USA, source(event(-2, -2.0, -1.5)), STAMP)
        self.assertEqual(rows[0]["surprise"], 25.0)
        self.assertEqual(rows[0]["knownAt"], STAMP)
        self.assertEqual(rows[0]["date"], "2026-03-13")
        self.assertEqual(rows[0]["status"], "reported")

    def test_zero_and_missing_estimate(self):
        rows = earnings._parse_us(USA, source(event(-2, 0, 1.0), event(-4, None, 0)), STAMP)
        self.assertEqual(len(rows), 2)
        self.assertTrue(all(i["surprise"] is None for i in rows))

    def test_future_actual_and_past_unreported_are_ignored(self):
        rows = earnings._parse_us(
            USA,
            source(event(1, 2.1, 2.5), event(0.01, 3.0, 3.2), event(-1, 1.5, None), event(2, 2, None)),
            STAMP,
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["date"], "2026-03-17")
        self.assertEqual(rows[0]["status"], "estimated")
        self.assertIsNone(rows[0]["actual"])

    def test_next_daily_job_is_not_skipped_if_it_runs_a_little_earlier(self):
        then = datetime(2026, 3, 10, 8, 15).astimezone()
        entry = dict(checkedAt=then.isoformat(), error=None)
        with patch.object(earnings.intel, "now", return_value=then + timedelta(hours=1)):
            self.assertTrue(earnings._fresh(entry))
        with patch.object(earnings.intel, "now", return_value=then + timedelta(hours=23, minutes=55)):
            self.assertFalse(earnings._fresh(entry))

    def test_bad_cache_exposes_error_without_breaking_market_views(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(earnings, "CACHE", Path(tmp) / "snapshot.json"),
        ):
            earnings.CACHE.write_text("{")
            self.assertEqual(earnings.read(), [])
            self.assertIn("illeggibile", earnings.status()[0]["error"])
            self.assertEqual(earnings.CACHE.read_text(), "{")

    def test_stock_analysis_tentative_or_confirmed(self):
        for status in ("estimated", "confirmed"):
            rows = earnings._parse_europe(EU, STATS.replace("estimated", status), STAMP)
            self.assertEqual(rows[0]["date"], "2026-03-19")
            self.assertEqual(rows[0]["status"], status)
            self.assertIsNone(rows[0]["estimate"])

    def test_ticker_and_date_validation(self):
        with self.assertRaises(ValueError):
            earnings._parse_us(dict(USA, id="ZZZ"), source(event(-2, 2, 2)), STAMP)
        with self.assertRaises(ValueError):
            earnings._parse_europe(EU, STATS.replace("BIT:EX", "ETR:EX"), STAMP)
        with self.assertRaises(ValueError):
            earnings._parse_europe(EU, STATS.replace("Thursday", "Monday"), STAMP)

    def test_cache_reuses_current_rows_and_keeps_good_data_if_offline(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(earnings, "CACHE", Path(tmp) / "snapshot.json"),
        ):
            calls = []

            def get(url):
                calls.append(url)
                if len(calls) > 1:
                    raise OSError("HTTP 429")
                return source(event(-1, 1.1, 1.2))

            with patch.object(earnings.intel, "now", return_value=AT):
                items = earnings._refresh([USA], get, lambda _: None)
                self.assertEqual(items, earnings.read())
                self.assertEqual(items, earnings._refresh([USA], get, lambda _: None))
                self.assertEqual(len(calls), 1)
            with patch.object(earnings.intel, "now", return_value=AT + timedelta(days=2)):
                self.assertEqual(items, earnings._refresh([USA], get, lambda _: None))
                self.assertEqual(len(calls), 2)
                self.assertEqual(earnings._load()["sources"]["AAA"]["error"], "HTTP 429")
                self.assertEqual(earnings.status()[0]["count"], 1)
                self.assertIn("HTTP 429", earnings.status()[0]["error"])
                self.assertEqual(earnings.status()[0]["knownAt"], STAMP)

    def test_status_counts_instruments_not_quarters(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(earnings, "CACHE", Path(tmp) / "snapshot.json"),
        ):
            self.assertEqual(earnings.status(), [])
            with patch.object(earnings.intel, "now", return_value=AT):

                def get(url):
                    return (
                        STATS if "stockanalysis" in url else source(event(-2, 1.1, 1.2), event(-4, 1.2, 1.3))
                    )

                earnings._refresh([USA, EU], get, lambda _: None)
                rows = earnings.status()
                self.assertEqual([r["count"] for r in rows], [1, 1])
                self.assertTrue(all(r["error"] is None for r in rows))
                self.assertEqual(set(rows[0]), {"name", "count", "error", "knownAt", "url"})

    def test_revision_observed_only_after_refresh(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(earnings, "CACHE", Path(tmp) / "snapshot.json"),
        ):
            for delta, estimate in [(0, 1.5), (1, 1.5), (2, 2.1)]:
                with patch.object(earnings.intel, "now", return_value=AT + timedelta(days=delta)):
                    item = earnings._refresh(
                        [USA], lambda url: source(event(-2, estimate, 1.6)), lambda _: None
                    )[0]
                    self.assertEqual(
                        item["knownAt"], STAMP if delta < 2 else (AT + timedelta(days=2)).isoformat()
                    )


if __name__ == "__main__":
    unittest.main()
