# 3D print price checker

Give it the price, plastic and hours. It works out the real cost and says GO, RAISE THE PRICE, or NO.

It needs Python 3.9 or newer and nothing else. It does not go online.

```
python3 price_check.py --price 24 --grams 28 --hours 2.2 --hands-on 10 --pickup
```

Run `python3 price_check.py --help` to see every setting. Run `python3 test_price_check.py` to test it.

## What it counts

Plastic, spare plastic for failed prints, power, printer wear, your time, packaging, shipping and card fees.

It also says NO if:

- the license name you type bans selling, like `--license "CC BY-NC"`
- the part is bigger than your printer and you have no plan to split it

It warns you if it doesn't know the license, or if standard PLA is going somewhere hot.

It only reads the license name you type. It can't read the real license, so check that yourself. If you type nothing, it assumes the design is yours.

## Check these first

The starting numbers are guesses from one home printer in late 2026. Set your own power price, plastic price, shipping and pay per hour. Fees and postage change.

It doesn't check trademarks, safety or tax. That part is on you.
