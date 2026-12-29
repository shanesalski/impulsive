import unittest

from price_check import check


class PriceCheck(unittest.TestCase):
    def test_worked_example(self):
        r = check(24, 28, 2, hands_on=10, pickup=True)
        # 0.6048 plastic + 0.0527 power + 0.50 wear + 5 time + 0.75 bag + 0.996 fees
        self.assertAlmostEqual(r["profit"], 16.0965, places=3)
        self.assertEqual(r["answer"], "GO")

    def test_needed_price_is_enough(self):
        low = check(8, 28, 2)
        self.assertEqual(low["answer"], "RAISE THE PRICE")
        self.assertEqual(check(low["needed"], 28, 2)["answer"], "GO")
        self.assertEqual(check(low["needed"] - 0.02, 28, 2)["answer"], "RAISE THE PRICE")

    def test_license_bans_selling(self):
        for name in ("CC BY-NC", "cc-by-nc-nd", "CC BY-NC4.0", "CC BY-NC-SA 4.0", "Non-Commercial",
                     "noncommercial", "Personal use only", "All rights reserved", "Not for resale"):
            self.assertEqual(check(50, 10, 1, license_name=name)["answer"], "NO", name)

    def test_license_allows_selling(self):
        for name in ("mine", "CC0", "CC0 1.0", "CC BY 4.0", "CC-BY-SA-4.0", "MIT", "GPLv3", "Apache 2.0"):
            r = check(50, 10, 1, license_name=name)
            self.assertEqual((r["answer"], r["warnings"]), ("GO", []), name)

    def test_unknown_license_warns(self):
        for name in ("Standard Digital File License", "Encore", "", "mitten"):
            self.assertTrue(check(50, 10, 1, license_name=name)["warnings"], name)

    def test_size(self):
        self.assertEqual(check(50, 10, 1, size=(300, 10, 10))["answer"], "NO")
        self.assertEqual(check(50, 10, 1, size=(300, 10, 10), can_split=True)["answer"], "GO")
        self.assertEqual(check(50, 10, 1, size=(10, 10, 250), bed=(200, 200, 260))["answer"], "GO")

    def test_heat_warning(self):
        self.assertTrue(check(50, 10, 1, hot=True)["warnings"])
        self.assertFalse(check(50, 10, 1, hot=True, plastic="petg")["warnings"])

    def test_bad_input(self):
        for bad in (dict(price=-1), dict(price=float("nan")), dict(fee_percent=100), dict(plastic="wood")):
            with self.assertRaises(ValueError):
                check(**{**dict(price=20, grams=10, hours=1), **bad})


if __name__ == "__main__":
    unittest.main()
