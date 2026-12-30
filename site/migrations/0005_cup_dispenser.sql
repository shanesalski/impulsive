-- The universal cup dispenser. The 12 oz ring is printed. The body and clamp are printed to order.
-- No price yet. The owner sets it in the back office.
INSERT INTO items (id, kind, name, text, minutes, created_at, design)
VALUES ('cups','print','Universal Multi-Size Hydration Sleeve Dispenser','Holds a stack of cups on a water cooler. Twist on the ring that matches the cup: 3 oz, 5-7 oz, or 12 oz.',319,'2026-12-30T00:00:00Z','mine');
-- Verified print data only. The 5-7 oz and 3 oz rings and the clamp are not weighed in the job log.
INSERT INTO recipe VALUES ('cups','black',236.96),('cups','red',15.48);