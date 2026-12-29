#!/usr/bin/env python3
"""Work out what a 3D print really costs and whether the job is worth it."""
import argparse
import math
import re

PLASTIC_PER_KG = {"PLA": 20.0, "PETG": 24.0, "ABS": 28.0, "TPU": 30.0, "ASA": 32.0}


NO_SELLING = re.compile(r"\bnc(?![a-z])|non ?commercial|not for (sale|resale|commercial)|"
                        r"\bno (selling|sale|resale|commercial)|personal|private use|all rights reserved")
OK_TO_SELL = re.compile(r"(mine|my own|public domain|cc ?0|(cc|creative commons) (by|attribution)( sa| nd)?|"
                        r"mit|apache|bsd|a?gpl|lgpl)( ?v?[\d. ]+)?( license)?")


def read_license(name):
    """Return "no", "ok" or "unknown". It only reads the words, not the real license."""
    text = " ".join(re.sub(r"[-_]", " ", name.lower()).split())
    if NO_SELLING.search(text):
        return "no"
    return "ok" if OK_TO_SELL.fullmatch(text) else "unknown"


def check(price, grams, hours, hands_on=5, plastic="PLA", plastic_per_kg=None, size=None,
          bed=(256, 256, 256), can_split=False, hot=False, license_name="mine", pickup=False,
          shipping=7.5, packaging=0.75, power_price=0.17, watts=155, wear=0.25, pay=30.0,
          fail=8.0, fee_percent=2.9, fee_fixed=0.30, want=5.0):
    plastic = plastic.upper()
    if plastic_per_kg is None:
        if plastic not in PLASTIC_PER_KG:
            raise ValueError(f"I don't know the price of {plastic}. Add --plastic-per-kg.")
        plastic_per_kg = PLASTIC_PER_KG[plastic]
    numbers = [price, grams, hours, hands_on, plastic_per_kg, shipping, packaging, power_price,
               watts, wear, pay, fail, fee_percent, fee_fixed, want]
    if not all(math.isfinite(n) and n >= 0 for n in numbers) or fee_percent >= 100:
        raise ValueError("Numbers can't be negative, and the fee must be under 100 percent.")

    costs = {
        "plastic": grams * (1 + fail / 100) * plastic_per_kg / 1000,
        "power": hours * watts / 1000 * power_price,
        "printer wear": hours * wear,
        "your time": hands_on / 60 * pay,
        "packaging": packaging,
        "shipping": 0.0 if pickup else shipping,
    }
    before_fees = sum(costs.values())
    costs["card fees"] = price * fee_percent / 100 + fee_fixed
    profit = price - sum(costs.values())
    needed = math.ceil((before_fees + fee_fixed + want) / (1 - fee_percent / 100) * 100 - 1e-9) / 100

    stops, warnings = [], []
    selling = read_license(license_name)
    if selling == "no":
        stops.append(f"The license ({license_name}) does not allow selling.")
    if selling == "unknown":
        warnings.append(f"I don't know this license ({license_name}). Make sure it allows selling.")
    if size and not can_split and any(a > b for a, b in zip(sorted(size), sorted(bed))):
        stops.append("It is bigger than the printer. Split it, then add --can-split.")
    if hot and plastic == "PLA":
        warnings.append("PLA goes soft in a hot car or summer sun. Use PETG or ASA.")

    answer = "NO" if stops else "GO" if profit >= want - 1e-9 else "RAISE THE PRICE"
    return {"answer": answer, "costs": costs, "profit": profit, "needed": needed,
            "stops": stops, "warnings": warnings}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--price", type=float, required=True, help="what the buyer pays you in total")
    p.add_argument("--grams", type=float, required=True, help="plastic from your slicer, with waste")
    p.add_argument("--hours", type=float, required=True, help="print time")
    p.add_argument("--hands-on", type=float, default=5, help="minutes of your own work (default 5)")
    p.add_argument("--plastic", default="PLA", help="PLA, PETG, ABS, TPU or ASA (default PLA)")
    p.add_argument("--plastic-per-kg", type=float, help="what you pay for a kilogram")
    p.add_argument("--size", type=float, nargs=3, metavar=("X", "Y", "Z"), help="part size in mm")
    p.add_argument("--bed", type=float, nargs=3, default=(256, 256, 256), metavar=("X", "Y", "Z"),
                   help="printer size in mm (default 256 256 256)")
    p.add_argument("--can-split", action="store_true", help="you can print it in pieces")
    p.add_argument("--hot", action="store_true", help="it will sit in a car or the sun")
    p.add_argument("--license", dest="license_name", default="mine", help='like "CC BY-NC"')
    p.add_argument("--pickup", action="store_true", help="no shipping")
    p.add_argument("--shipping", type=float, default=7.5, help="postage (default 7.50)")
    p.add_argument("--packaging", type=float, default=0.75, help="bag, box, label (default 0.75)")
    p.add_argument("--power-price", type=float, default=0.17, help="per kWh (default 0.17)")
    p.add_argument("--watts", type=float, default=155, help="average while printing (default 155)")
    p.add_argument("--wear", type=float, default=0.25, help="printer wear per hour (default 0.25)")
    p.add_argument("--pay", type=float, default=30, help="your pay per hour (default 30)")
    p.add_argument("--fail", type=float, default=8, help="extra plastic for failures, %% (default 8)")
    p.add_argument("--fee-percent", type=float, default=2.9, help="card or shop fee, %% (default 2.9)")
    p.add_argument("--fee-fixed", type=float, default=0.30, help="card or shop fee, flat (default 0.30)")
    p.add_argument("--want", type=float, default=5, help="least profit you'll accept (default 5)")
    args = p.parse_args()
    try:
        r = check(**vars(args))
    except ValueError as e:
        p.error(str(e))
    print(r["answer"])
    for line in r["stops"] + r["warnings"]:
        print(" ", line)
    print()
    for name, cost in r["costs"].items():
        print(f"  {name:<13}{cost:>8.2f}")
    print(f"  {'profit':<13}{r['profit']:>8.2f}")
    if r["answer"] == "RAISE THE PRICE":
        print(f"\nCharge at least {r['needed']:.2f} to make {args.want:.2f}.")


if __name__ == "__main__":
    main()
