-- Links each item to its product and price in Stripe's catalog (filled by src/catalog.js).
-- Checkout uses the saved price only while its amount still matches price_cents and the key is in the same mode.
ALTER TABLE items ADD COLUMN stripe_product TEXT;
ALTER TABLE items ADD COLUMN stripe_price TEXT;
ALTER TABLE items ADD COLUMN stripe_price_cents INTEGER;
ALTER TABLE items ADD COLUMN stripe_live INTEGER;        -- 1 if the saved price is a live-mode price, 0 if test mode
ALTER TABLE items ADD COLUMN stripe_synced_at TEXT;
-- The AI agent catalog feed. feed_sent is 1 once Stripe has been sent a row for the item, so a later delete row is only sent for items it knows.
ALTER TABLE items ADD COLUMN feed_sent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN feed_sent_at TEXT;
