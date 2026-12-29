# The code behind impulsive.tech

A small store and back office on Cloudflare Workers and D1. Checkout uses Stripe's own payment page.

- `public/`: the pages, plus `office.html`, the back office.
- `src/`: the server. `/admin/*` needs the `ADMIN_TOKEN` secret.
- `migrations/`: the database.

## Run and deploy

`npm install`, then `npm test`. To publish: `npx wrangler d1 migrations apply impulsive-store --remote`, then `npx wrangler deploy`.

Secrets are set with `npx wrangler secret put`, never in a file: `ADMIN_TOKEN` (32+ random characters), `STRIPE_KEY` and `STRIPE_HOOK_SECRET`. Checkout stays off until both Stripe values are set.
