import unittest

import alert_rules as rules


class Conditions(unittest.TestCase):
    def setUp(self):
        self.assets = {"BTC": dict(id="BTC", price=100, date="2026-01-01", url="https://example.org")}
        self.body = dict(id="BTC", metric="price", level=110, side="above")
        self.rules = [rules.compile_rule(self.body, self.assets, [])]
        self.events = {}

    def read(self, price, stale=False):
        self.assets["BTC"].update(price=price, stale=stale)
        rules.apply(self.rules, self.assets, self.events.__setitem__)

    def test_rearm(self):
        self.read(99)
        self.assertEqual(len(self.events), 0)
        self.read(110)
        self.read(111)
        self.read(112)
        self.assertEqual(len(self.events), 1)
        self.read(80, True)
        self.read(112)
        self.assertEqual(len(self.events), 1)
        self.read(80)
        self.read(111)
        self.assertEqual(len(self.events), 2)

    def test_invalid(self):
        for body in [
            self.body,
            dict(self.body, level=-1),
            dict(self.body, id="NO"),
            dict(self.body, level=float("inf")),
        ]:
            with self.assertRaises(ValueError):
                rules.compile_rule(body, self.assets, self.rules)

    def test_level_zero(self):
        self.rules = [
            rules.compile_rule(dict(self.body, metric="r1", level=0, side="below"), self.assets, [])
        ]
        self.read(100)
        self.assertFalse(self.events)
        self.assets["BTC"]["r1"] = 0
        self.read(100)
        self.assertEqual(len(self.events), 1)
