# The code behind impulsive.tech

A small store and back office on Cloudflare Workers and D1. Checkout uses Stripe's own payment page.

- `public/`: the pages, plus `office.html`, the back office.
- `src/`: the server. `/admin/*` needs the `ADMIN_TOKEN` secret.
- `migrations/`: the database.

## Customer data

One privacy policy and one set of terms cover Impulsive Tech and Sideline Shift: https://sidelineshift.com/privacy and https://sidelineshift.com/terms (every page links them in the footer). Orders and requests are never sold or put in a data product. Anyone changing what the store collects follows the data rules in the Sideline Shift app repo, `docs/_shared/data-rules.md`, and updates the privacy policy first.

## Run and deploy

`npm install`, then `npm test`. To publish: `npx wrangler d1 migrations apply impulsive-store --remote`, then `npx wrangler deploy`.

Secrets are set with `npx wrangler secret put`, never in a file: `ADMIN_TOKEN` (32+ random characters), `STRIPE_KEY` and `STRIPE_HOOK_SECRET`. Checkout stays off until both Stripe values are set.

## Sales tax

Stripe Tax adds sales tax on Stripe's checkout page when `STRIPE_TAX` is `"on"` in `wrangler.jsonc`. Set up Stripe Tax in the Stripe account first (business address, product and shipping tax codes, and each state where the store is registered), or checkout will fail. Prices on the site are before tax. The tax Stripe collects is recorded as sales tax, not income, in the back office.

## Stripe product catalog and AI shopping agents

`src/catalog.js` puts every priced print into Stripe's product list, so sales show under the right product.

- Each item gets one Stripe product with a fixed id, `imp_<item id>`, and one active price with lookup key `impulsive_<item id>`. A new price adds a new Stripe price and archives the old one. Nothing is ever deleted.
- Run it from the back office (**Stripe > Update products in Stripe**) or `POST /admin/stripe-sync` with `{"dry": true}` to see what it would change first. It also runs by itself after a price or designer change.
- Checkout uses the saved price only while it matches today's price and the key's mode. Otherwise it sends the price inline, as before, so a failed sync never stops a sale.
- **Share with AI shopping agents** (`POST /admin/stripe-feed`) sends Stripe's catalog feed in upsert mode, never replace. Items are discovery only (`disable_checkout=true`): agents send buyers to this site's checkout. `GET /admin/stripe-feed.csv` shows the file; `GET /admin/stripe-feed?id=pcimprt_...` shows Stripe's progress.
- It uses `STRIPE_KEY`, or `STRIPE_CATALOG_KEY` if that is set. The key needs write access to Products, Prices and Product Catalog Imports. If it lacks one, the back office says which.
- Before agents can see the feed, the Stripe account owner turns it on in the Dashboard: **Agentic commerce > Feeds > Start setup**.
- Products and the feed always use `SITE_ORIGIN` (in `wrangler.jsonc`) for links and photos, whatever host the back office was opened on.
- A long list stops before Cloudflare's limit on outside calls and says `"more": true`. Press the button again to finish.
- **Go-live order matters:** apply migration 0007 first (`npx wrangler d1 migrations apply impulsive-store --remote`), then `npx wrangler deploy`. Deploying first breaks checkout until the migration runs.
- Tests: `node --test test/catalog.test.js` needs nothing installed. It runs the real migrations in Node's SQLite and a pretend Stripe.
