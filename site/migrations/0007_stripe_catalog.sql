-- Links each item to its product and price in Stripe's catalog (filled by src/catalog.js).
-- Checkout uses the saved price only while its amount still matches price_cents and the key is in the same mode.
ALTER TABLE items ADD COLUMN stripe_product TEXT;
ALTER TABLE items ADD COLUMN stripe_price TEXT;
ALTER TABLE items ADD COLUMN stripe_price_cents INTEGER;
ALTER TABLE items ADD COLUMN stripe_live INTEGER;        -- 1 if the saved price is a live-mode price, 0 if test mode
ALTER TABLE items ADD COLUMN stripe_synced_at TEXT;
-- The AI agent catalog feed. feed_sent: 0 never sent (or removal confirmed), 1 listed, 2 removal sent and waiting for Stripe to confirm feed_import.
ALTER TABLE items ADD COLUMN feed_sent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN feed_sent_at TEXT;
ALTER TABLE items ADD COLUMN feed_import TEXT;
