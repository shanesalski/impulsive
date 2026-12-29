// Where things are sold, who pays shipping there, what it costs, and who designed the item.
import { Bad, now } from './store.js';

/** Licenses that allow selling prints. Anything else can't be picked. */
export const LICENSES = {
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/', 'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/', 'Written permission': null,
};
/** SQL: true when we know who designed it and may sell it. Items that are not prints are not checked. */
export const MAY_SELL = `(kind != 'print' OR design = 'mine' OR (design = 'other' AND designer IS NOT NULL AND design_url IS NOT NULL AND license IS NOT NULL AND changes IS NOT NULL))`;

export const credit = i => i.design === 'other' && i.designer ? `Design by ${i.designer}. License: ${i.license}. ${i.changes}` : '';

/** `ship` is who paid for shipping. Fees count shipping when the buyer paid it, which is the safe guess. */
export const fee = (c, item, buyerShipping = 0) => item ? Math.max(c.fee_min_cents, Math.round((item + buyerShipping) * c.fee_percent / 100) + c.fee_fixed_cents) : 0;

export const channel = async (db, id) => await db.prepare('SELECT * FROM channels WHERE id = ?').bind(id).first() ?? (() => { throw new Bad('Pick where it sold.') })();

/** What is left at this price, before your time and printer wear. */
export function keep(c, price, plastic) {
  const own = c.id === 'site', byBuyer = c.ship === 'pickup' ? null : own ? price + c.charge_cents - c.postage_cents - fee(c, price, c.charge_cents) : price - fee(c, price, c.postage_cents);
  return { name: c.name, buyer: (c.ship === 'pickup' ? price - fee(c, price) : byBuyer) - plastic, me: c.ship === 'pickup' ? null : price - fee(c, price) - c.postage_cents - plastic };
}

/** A sale made in another app. Returns what takeOrder needs. */
export function appSale(c, it, b, cents) {
  if (c.id === 'site') throw new Bad('Sales on this site are logged by themselves.');
  const ship = c.ship === 'pickup' ? 'pickup' : b.ship, cost = Number(b.ship_cents ?? 0);
  if (!['pickup', 'buyer', 'me', 'app'].includes(ship) || (ship === 'pickup' && c.ship !== 'pickup')) throw new Bad('Pick who paid for shipping.');
  if (!Number.isSafeInteger(cost) || cost < 0 || (ship === 'me' && !cost)) throw new Bad('Type what the shipping label cost.');
  const app = c.id.split('_')[0];
  return { source: app, label: `${app[0].toUpperCase() + app.slice(1)}: ${it.name}`, total: cents, tax: 0, shipping: 0, fee: fee(c, cents, ship === 'buyer' ? cost : 0), postage: ship === 'me' ? cost : 0 };
}

export async function setDesign(db, b) {
  const text = (v, max) => { const s = String(v ?? '').trim(); if (s.length > max) throw new Bad('That is too long.'); return s || null };
  if (b.design === 'mine') { // Clears old credit so it can't show by mistake.
    const r = await db.prepare(`UPDATE items SET design = 'mine', designer = NULL, design_url = NULL, license = NULL, changes = NULL WHERE id = ? AND kind = 'print' RETURNING id`).bind(String(b.id)).first();
    if (!r) throw new Bad('No printed item with that id.', 404); return r;
  }
  if (b.design !== 'other') throw new Bad('Say if the design is yours or someone else\'s.');
  if (!Object.hasOwn(LICENSES, b.license)) throw new Bad('That license is not on the list of ones that allow selling.');
  const who = text(b.designer, 100), changes = text(b.changes, 300); let url; try { url = new URL(b.design_url) } catch { }
  if (!who || !changes || url?.protocol !== 'https:') throw new Bad('Fill in the designer, an https link to the design, and what you changed.');
  const r = await db.prepare(`UPDATE items SET design = 'other', designer = ?, design_url = ?, license = ?, changes = ? WHERE id = ? AND kind = 'print' RETURNING id`).bind(who, url.href, b.license, changes, String(b.id)).first();
  if (!r) throw new Bad('No printed item with that id.', 404); return r;
}

export async function setChannel(db, b) {
  const n = (v, what) => { if (v == null) return null; if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new Bad(`${what} must be 0 or more.`); return v };
  const charge = n(b.charge_cents, 'Shipping price'), post = n(b.postage_cents, 'Label cost'), pct = n(b.fee_percent, 'Fee');
  if ([charge, post].some(v => v !== null && !Number.isSafeInteger(v)) || pct >= 100) throw new Bad('That number does not look right.');
  const r = await db.prepare('UPDATE channels SET charge_cents = COALESCE(?, charge_cents), postage_cents = COALESCE(?, postage_cents), fee_percent = COALESCE(?, fee_percent), check_by = ? WHERE id = ? RETURNING id')
    .bind(charge, post, pct, new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10), String(b.id)).first();
  if (!r) throw new Bad('No place with that name.', 404); return r;
}

/** Closes an order. Someone else's design has to go out with its credit card, and our own orders need the real label cost. */
export async function ship(db, b) {
  const o = await db.prepare(`SELECT id, source, status FROM orders WHERE id = ?`).bind(String(b.id)).first();
  if (!o) throw new Bad('No order with that id.', 404);
  const theirs = await db.prepare(`SELECT 1 FROM order_lines l JOIN items i ON i.id = l.item_id WHERE l.order_id = ? AND i.design = 'other'`).bind(o.id).first();
  if (theirs && b.card !== true) throw new Bad('Put the designer credit card in the box first.');
  const own = o.source === 'stripe' || o.source === 'shopify', cost = b.postage_cents;
  if (own && !(Number.isSafeInteger(cost) && cost >= 0)) throw new Bad('Type what the shipping label cost.');
  const open = `EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND status = 'open' AND NOT EXISTS (SELECT 1 FROM print_jobs WHERE order_id = ?1 AND status IN ('queued','printing')))`;
  const q = [];
  if (own && cost) q.push(db.prepare(`INSERT INTO ledger (at, kind, cents, order_id, note) SELECT ?2, 'postage', ?3, ?1, 'Shipping label' WHERE ${open}`).bind(o.id, now(), -cost));
  q.push(db.prepare(`UPDATE orders SET status = 'shipped' WHERE id = ?1 AND ${open} RETURNING id`).bind(o.id));
  const done = (await db.batch(q)).at(-1).results.length;
  if (!done) throw new Bad('That order still has a print waiting, or is already closed.', 409);
  return { ok: true };
}
