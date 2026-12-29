-- Who designed each print. A print by someone else can't be sold until its designer, link and license are filled in.
ALTER TABLE items ADD COLUMN design TEXT NOT NULL DEFAULT 'unknown' CHECK (design IN ('unknown','mine','other'));
ALTER TABLE items ADD COLUMN designer TEXT;
ALTER TABLE items ADD COLUMN design_url TEXT;
ALTER TABLE items ADD COLUMN license TEXT;
ALTER TABLE items ADD COLUMN changes TEXT;      -- what was changed from the original. The license asks for this.
ALTER TABLE items ADD COLUMN print_notes TEXT;  -- the designer's printing advice, shown in the print queue
ALTER TABLE items ADD COLUMN steps TEXT;        -- how to put it together, one step per line, printed on the card in the box
ALTER TABLE items ADD COLUMN image TEXT;

UPDATE items SET design = 'other', designer = 'Knurbine', design_url = 'https://www.printables.com/model/426901-competizione-ps5-driving-wheel', license = 'CC BY 4.0', image = 'wheel-parts.png',
 changes = 'Shapes not changed. Printed in black and red.',
 print_notes = 'Frame on its flat side, no supports in the mic and USB-C openings.
Wheel face down, gear up, small supports under the gear.
Rack gear down, ring up.
Print 3 or more button pins at once, spaced apart, so they cool.
More than 50% infill.
Trim ridges off the pins, then sand pins and holes until they turn smoothly.',
 steps = 'Slide the rack into the frame from the left.
Hook the bottom of the frame on the controller and tip it forward.
Pull the left stick back and guide it into the ring on the rack.
Keep tipping until the top hooks over the controller. Push down until it clicks.
With the stick centered, slide the wheel into the gear from behind so it sits level.
Push the pin with the hole all the way through the wheel.
Push the small button pin into that hole.'
WHERE id = 'wheel';

-- One row for each way to sell. Money is in cents. postage_cents is a guess until the real label cost is typed in.
CREATE TABLE channels (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, ship TEXT NOT NULL CHECK (ship IN ('buyer','me','app','pickup')),
  charge_cents INTEGER NOT NULL DEFAULT 0 CHECK (charge_cents >= 0), postage_cents INTEGER NOT NULL DEFAULT 0 CHECK (postage_cents >= 0),
  fee_percent REAL NOT NULL CHECK (fee_percent >= 0 AND fee_percent < 100), fee_fixed_cents INTEGER NOT NULL DEFAULT 0 CHECK (fee_fixed_cents >= 0), fee_min_cents INTEGER NOT NULL DEFAULT 0,
  check_by TEXT NOT NULL, note TEXT NOT NULL);
-- Looked up Dec 28, 2026. USPS Ground Advantage, up to 8 oz, online price: $7.33 near to $8.95 far. It goes up about 5.9% on Jan 17, 2027.
INSERT INTO channels VALUES
 ('site','This site','buyer',895,895,2.9,30,0,'2027-01-17','The buyer pays shipping at checkout. You buy the label.'),
 ('facebook_pickup','Facebook, local pickup','pickup',0,0,0,0,0,'2027-03-29','No shipping and no Facebook fee.'),
 ('facebook_shipped','Facebook, shipped','buyer',0,895,10,0,80,'2027-03-29','You pick who pays shipping when you list it. Fee is 10%, at least 80 cents.'),
 ('depop','Depop','buyer',0,895,3.3,45,0,'2027-03-29','The buyer usually pays for the Depop label. No selling fee, only the payment fee. Depop pays shipping on up to 2 listings for new sellers who qualify.');
