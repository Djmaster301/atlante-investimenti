"""Offline regression tests. An optional integration command is documented in intel.md."""

import copy
import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

import intel

STAMP = "2026-03-15T21:00:00+00:00"
WHEN = datetime.fromisoformat(STAMP)
QUOTE = """<title>AAA - Example Corp Stock Price and Quote</title>
<tr><td>P/E</td><td>12.2</td></tr>
<tr><td>ROE</td><td>-12.5%</td></tr>
<tr><td>EPS Y/Y TTM</td><td>+4.2%</td></tr>
<tr data-news-row><td>Mar-13-26 05:20PM</td>
<td><a class="tab-link-news" href="https://example.org/a">AAA &amp; partners</a></td></tr>
<tr data-news-row><td>04:30PM</td>
<td><a class="tab-link-news" href="https://example.org/b">AAA in Europe</a></td></tr>
<tr class="fv-insider-row"><td>Example Person</td><td>CEO</td><td>Dec 30 '25</td>
<td>Buy</td><td>10</td><td>3,500</td><td>$35,000</td><td>1,001</td>
<td><a href="https://www.sec.gov/Archives/edgar/abc.xml">Jan 03 05:00 PM</a></td></tr>"""
FEED = """<rss><channel><item><title>Bitcoin Cash gains</title>
<link>https://example.org/a</link><pubDate>Sat, 14 Mar 2026 20:30:15 GMT</pubDate></item>
<item><title>Tomorrow</title><link>https://example.org/b</link>
<pubDate>Mon, 16 Mar 2026 20:30:15 GMT</pubDate></item>
<item><title>Unsafe</title><link>javascript:void(0)</link>
<pubDate>Sat, 14 Mar 2026 20:30:15 GMT</pubDate></item></channel></rss>"""


def fixtures():
    facts, news = intel.parse_quote("AAA", QUOTE, STAMP)
    macro = intel.parse_macro(
        "deposit", "KEY,TIME_PERIOD,OBS_VALUE\nFM.D.U2.EUR.4F.KR.DFR.LEV,2026-03-15,2.4", STAMP
    )
    asset = dict(
        id="AAA",
        kind="stock",
        sector="Energia",
        name="Example",
        region="Stati Uniti",
        currency="USD",
        date="2026-03-13",
        knownAt=STAMP,
        url="https://finance.yahoo.com/quote/AAA/history/",
        source="Yahoo Finance + BCE",
        r1=1,
        r5=2,
        r21=3,
        r63=4,
        vol=16,
        dd=-5,
    )
    return asset, dict(facts={"AAA": facts}, macro=[macro], news=news)


def local_answer(path, payload):
    # Produce a legal value for each distinct role-specific vocabulary.
    assert path == "/api/chat"
    keys = payload["format"]["properties"]
    choice = keys["scelta"]["enum"]
    text = dict(scelta="favorevole" if "favorevole" in choice else "incerto", fonte=keys["fonte"]["enum"][0])
    return dict(model=intel.MODEL, done=True, message={"content": json.dumps(text)})


class SourceTests(unittest.TestCase):
    def test_numeric_fields_news_and_form4(self):
        facts, news = intel.parse_quote("AAA", QUOTE, STAMP)
        self.assertEqual(facts["pe"], 12.2)
        self.assertEqual(facts["roe"], -12.5)
        self.assertEqual(facts["epsGrowth"], 4.2)
        self.assertIsNone(facts["growth"])
        self.assertIsNone(facts["revision"])
        self.assertEqual(news[0]["title"], "AAA & partners")
        self.assertEqual(news[0]["date"], news[1]["date"])
        self.assertEqual(news[2]["kind"], "insider")
        self.assertIn("3.500 azioni", news[2]["title"])
        self.assertEqual(news[2]["transactionDate"], "2025-12-30")
        self.assertEqual(news[2]["date"], "2026-01-03")

    def test_other_ticker_rejected(self):
        with self.assertRaises(ValueError):
            intel.parse_quote("BBB", QUOTE, STAMP)
        self.assertIsNone(intel.quote_url("A&next=other"))
        self.assertIsNone(intel.quote_url("ZZZ.XY"))

    def test_european_symbol(self):
        raw = "<title>Example (STO:TEST.B)</title><tr><td>PE Ratio</td><td>21.2</td></tr>"
        facts, news = intel.parse_quote("TEST-B.ST", raw, STAMP)
        self.assertEqual(facts["pe"], 21.2)
        self.assertEqual(news, [])

    def test_rss_skips_invalid_urls_future_and_unrelated_bitcoin(self):
        events = intel.parse_feed("CoinDesk", FEED, STAMP)
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["ids"], ["BCH"])
        self.assertFalse(intel.valid_url("https://another@site.org"))
        self.assertFalse(intel.valid_url("http://example.org"))

    def test_duplicate_articles_keep_first_observation(self):
        first = intel.parse_feed("CoinDesk", FEED, STAMP)[0]
        later = dict(first, knownAt="2026-03-15T23:00:00+00:00", ids=["ETH"])
        items = intel._merge([later, first])
        self.assertEqual(items[0]["ids"], ["BCH", "ETH"])
        self.assertEqual(items[0]["knownAt"], STAMP)
        self.assertEqual(later["ids"], ["ETH"])

    def test_bls_year_on_year(self):
        def row(year, val):
            return dict(year=year, period="M02", value=val)

        series = {"seriesID": "CUUR0000SA0", "data": [row("2026", "206"), row("2025", "200")]}
        raw = json.dumps({"Results": {"series": [series]}})
        self.assertEqual(intel.parse_macro("cpi_us", raw, STAMP)["number"], 3.0)
        with self.assertRaises(ValueError):
            intel.parse_macro("unemployment_us", raw, STAMP)

    def test_eurostat_avoids_future_months_and_marks_estimates(self):
        data = {
            "size": [1, 1, 2],
            "dimension": {"time": {"category": {"index": {"2026-02": 0, "2026-04": 1}}}},
            "value": {"0": 2.4, "1": 8.9},
            "status": {"0": "e"},
        }
        result = intel.parse_macro("hicp", json.dumps(data), STAMP)
        self.assertTrue(result["provisional"])
        self.assertEqual(result["period"], "2026-02")
        self.assertEqual(result["number"], 2.4)

    def test_failed_refresh_preserves_cache_and_lists_errors(self):
        _, context = fixtures()
        with tempfile.TemporaryDirectory() as tmp, patch.object(intel, "CACHE", Path(tmp) / "intel.json"):
            intel.CACHE.write_text(json.dumps(dict(context, status=[])))

            def unavailable(url):
                raise OSError("HTTP 429")

            updated = intel._refresh([], lambda msg: None, unavailable)
            self.assertEqual(updated, intel.load())
            self.assertEqual(updated["facts"], context["facts"])
            self.assertEqual(updated["macro"], context["macro"])
            self.assertIn("HTTP 429", [s["error"] for s in updated["status"]])
            deposit = next(s for s in updated["status"] if s["name"] == intel.SOURCES["deposit"][0])
            self.assertEqual(deposit["knownAt"], STAMP)

    def test_cached_group_does_not_claim_a_new_acquisition(self):
        asset, context = fixtures()
        with tempfile.TemporaryDirectory() as tmp, patch.object(intel, "CACHE", Path(tmp) / "intel.json"):
            intel.CACHE.write_text(json.dumps(dict(context, status=[])))
            later = WHEN.replace(hour=22)
            calls = []

            def unavailable(url):
                calls.append(url)
                raise OSError("HTTP 429")

            with patch.object(intel, "now", return_value=later):
                updated = intel._refresh([asset], lambda msg: None, unavailable)
            row = next(s for s in updated["status"] if s["name"] == "Finviz")
            self.assertEqual(row["knownAt"], STAMP)
            self.assertEqual(row["checkedAt"], later.isoformat())
            self.assertEqual(row["url"], intel.quote_url("AAA"))
            self.assertNotIn(row["url"], calls)

    def test_bad_cache_exposes_error(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(intel, "CACHE", Path(tmp) / "intel.json"):
            intel.CACHE.write_text("{")
            self.assertIn("illeggibile", intel.load()["status"][0]["error"])


class CommitteeTests(unittest.TestCase):
    def setUp(self):
        clock = patch.object(intel, "now", return_value=WHEN)
        self.addCleanup(clock.stop)
        clock.start()
        self.a, self.ctx = fixtures()

    @patch.object(intel, "_connect")
    def test_rules_do_not_use_the_model(self, connect):
        first = intel.report(self.a, self.ctx)
        self.assertEqual(first, intel.report(self.a, self.ctx))
        self.assertEqual(first["mode"], "rules")
        self.assertEqual(len(first["roles"]), 7)
        self.assertIsNone(first["signal"])
        connect.assert_not_called()

    @patch.object(intel, "_connect", return_value="local-digest")
    @patch.object(intel, "_api", side_effect=local_answer)
    def test_real_request_contract_and_minimal_context(self, api, _):
        a = dict(self.a, notes="private note", score=91, holdings=["private holding"])
        out = intel.report(a, self.ctx, True)
        self.assertEqual(api.call_count, 7)
        self.assertEqual(out["mode"], "ollama")
        self.assertGreater(out["signal"], 0)
        self.assertLessEqual(out["signal"], 1)
        self.assertEqual(out["modelDigest"], "local-digest")
        self.assertEqual(len(out["audit"]), 7)
        self.assertNotIn("private", str(api.call_args_list))
        self.assertNotIn("score", str(api.call_args_list))
        self.assertTrue(all(r["refs"] for r in out["roles"]))
        self.assertEqual(len(out["audit"][-1]["input"]["giudizi"]), 6)

    @patch.object(intel, "_connect", return_value="local-digest")
    def test_invented_citation_or_fabricated_number_disables_signal(self, _):
        for invalid in [dict(fonte="F2000"), dict(test="EPS 182%"), dict(scelta="Ottimo")]:

            def bad(path, payload):
                good = local_answer(path, payload)
                if (
                    "Macro" in payload["messages"][1]["content"]
                    and "giudizi" not in payload["messages"][1]["content"]
                ):
                    data = json.loads(good["message"]["content"])
                    good["message"]["content"] = json.dumps({**data, **invalid})
                return good

            with patch.object(intel, "_api", side_effect=bad):
                out = intel.report(self.a, self.ctx, True)
            self.assertEqual(out["mode"], "mixed")
            self.assertIsNone(out["signal"])
            self.assertIn("citazione", out["error"])
            self.assertNotIn("182%", json.dumps(out))

    @patch.object(intel, "_connect", side_effect=OSError("offline"))
    def test_unavailable_model_means_no_signal(self, _):
        result = intel.report(self.a, self.ctx, True)
        self.assertEqual(result["mode"], "rules")
        self.assertIn("offline", result["error"])
        self.assertIsNone(result["signal"])

    @patch.object(intel, "_connect", return_value="local-digest")
    @patch.object(intel, "_api", return_value=[])
    def test_bad_reply_does_not_break_the_report(self, *_):
        result = intel.report(self.a, self.ctx, True)
        self.assertEqual(result["mode"], "rules")
        self.assertIsNone(result["signal"])
        self.assertTrue(result["error"])

    @patch.object(intel, "_connect")
    def test_future_or_invalid_data_stops_before_model(self, connect):
        for field, value in [
            ("date", "2026-03-18"),
            ("knownAt", "2026-03-15T21:00:01Z"),
            ("knownAt", "2026-03-12T21:00:01Z"),
            ("date", "2026-03-05"),
            ("manual", True),
            ("url", "file:///etc/hosts"),
            ("url", "https://finance.yahoo.com/quote/BBB/history/"),
            ("source", "BCE"),
            ("vol", float("nan")),
            ("r63", None),
        ]:
            out = intel.report(dict(self.a, **{field: value}), self.ctx, True)
            self.assertIsNone(out["signal"])
            self.assertTrue(out["error"])
        for field in ("facts", "macro"):
            context = copy.deepcopy(self.ctx)
            context[field].clear()
            self.assertIsNone(intel.report(self.a, context, True)["signal"])
        connect.assert_not_called()

    def test_no_news_predating_publication(self):
        for n in self.ctx["news"]:
            n["knownAt"] = "2026-03-10T12:00:00Z"
        out = intel.report(self.a, self.ctx)
        self.assertIn("Nessun titolo", out["roles"][3]["text"])

    def test_direct_mention_wins_over_more_recent_broad_story(self):
        self.ctx["news"][0]["title"] = "Weekly markets around the world"
        out = intel.report(self.a, self.ctx)
        role = out["roles"][3]
        self.assertIn("AAA in Europe", role["text"])
        self.assertEqual(role["refs"], ["https://example.org/b"])
        self.assertFalse(intel._mentions_issuer(dict(id="AMT", name="American Tower"), "American stocks"))
        self.assertTrue(
            intel._mentions_issuer(dict(id="KO", name="The Coca-Cola Company"), "Coca-Cola in Italy")
        )
        self.assertFalse(intel._mentions_issuer(dict(id="T", name="AT&T"), "The T index"))

    @patch.object(intel, "_connect", return_value="local-digest")
    @patch.object(intel, "_api", side_effect=local_answer)
    def test_no_inflation_claim_or_direction_on_unrelated_information(self, *_):
        self.ctx["news"][0]["title"] = "Weekly markets around the world"
        self.ctx["news"] = self.ctx["news"][:1]
        out = intel.report(self.a, self.ctx, True)
        for i in [0, 3]:
            self.assertEqual(list(out["audit"][i]["input"]["letture"]), ["incerto"])

    @patch.object(intel, "_connect")
    def test_macro_for_another_region_is_not_enough(self, connect):
        self.ctx["macro"] = [
            dict(
                self.ctx["macro"][0],
                id="hicp",
                name=intel.SOURCES["hicp"][0],
                source="Eurostat",
                url=intel.SOURCES["hicp"][2],
            )
        ]
        out = intel.report(self.a, self.ctx, True)
        connect.assert_not_called()
        self.assertIsNone(out["signal"])
        self.assertIn("macro", out["error"])

    def test_all_other_classes_have_structural_role(self):
        for kind in intel.CLASS_CHECKS:
            out = intel.report(dict(self.a, kind=kind, id="TEST"), self.ctx)
            self.assertEqual(out["roles"][1]["role"], "Struttura")
            self.assertEqual(len(out["roles"]), 7)


if __name__ == "__main__":
    unittest.main()
