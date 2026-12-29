-- Real numbers from the two finished print jobs (Dec 26, 2026). Both stay 'draft' with no price until the owner sets one.
INSERT INTO items (id, kind, name, text, minutes, created_at) VALUES
 ('wheel','print','Snap-on driving wheel, printed','Black frame, red wheel. Printed in about two hours, put together and working.',128,'2026-12-29T00:00:00Z'),
 ('risers','print','Two-color thumbstick risers','Taller, grippy caps for controller sticks. Two printed, and both passed our check.',31,'2026-12-29T00:00:00Z');
INSERT INTO recipe VALUES ('wheel','black',18.40),('wheel','red',9.53);
-- The black and blue split was not recorded, so all of it counts as black for now.
INSERT INTO recipe VALUES ('risers','black',7.13);
