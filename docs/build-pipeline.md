# How a new build goes from idea to the site

The same steps every time, so any helper (Claude, Codex, a Slip bot) can add the next build without starting over. Written Dec 29, 2026, from how the driving wheel, the AI helper rules and the website checker were added.

## 1. Make the build folder

1. Copy [`templates/build-README.md`](../templates/build-README.md) to `<build-name>/README.md` at the top of this repo. Use a short folder name with dashes, like `driving-wheel`.
2. Fill in every line. Put the files people need (STL, code, page) in the same folder.
3. If someone else designed it, fill in **Design**, **License** and **Changes** before anything else. A build with an unknown source stays off the shop. CC BY means the credit goes on the site and in the box.
4. Add one row for it to the table in the top [`README.md`](../README.md).

## 2. Put it on the site

All site code is in [`site/`](../site/).

1. Add one block to the `items` list in `site/public/items.js`. Copy the closest block:
   - a print of a free design: copy `wheel` (`free:` points at the build folder).
   - a free download: copy `agent-rules`.
   - a paid tool somewhere else: copy `site-audit` (`url:` is its page there).
   - an idea not made yet: copy `cups`.
2. Use a real photo in `site/public/` (`img:`) when there is one, else a small drawing (`svg:`).
3. If it will be sold from the site, add a migration in `site/migrations/` (next number) with the item, its print minutes and grams per color, copied from the real print. Leave the price empty.
4. Run `npm install` then `npm test` in `site/`. Fix anything red before going on.

## 3. Price it (the owner does this)

The back office (`/office.html`) suggests a price from the print time, plastic and the owner's rates. It never sets one. The owner types the price and taps **Set price**. Rates and notes are kept privately, not in this repo.

When the owner names the price in chat, a helper can set it for him: run the same update the back office's Set price runs (`/admin/item` in `site/src/index.js`) on the `impulsive-store` D1 database through Cloudflare, keeping its designer and license check. Then open the item's page and its checkout page to confirm the price shows.

## 4. Save and publish

1. Commit on a new branch and open a draft pull request. Write what changed in plain words.
2. Checks pass and a review is good: merge.
3. Going live is the owner's step: he approves it (Slip Cockpit), then it's deployed from `site/` with `npx wrangler d1 migrations apply impulsive-store --remote` and `npx wrangler deploy`.
4. A cloud helper without the owner's PC can deploy too: bundle with `npx wrangler deploy --dry-run --outdir dist`, then upload through Cloudflare's API (assets upload session, then the script with `keep_bindings: ["secret_text"]` so the keys stay). Done this way on Dec 29, 2026.
5. Open the page on impulsive.tech and check the new card shows.

## Never in this repo

Keys, passwords, the owner's prices and rates, buyer details, or the paid price checker's code. The repo is public.
