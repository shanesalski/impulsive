import { PRINT, printPrice } from './pricing.js';
import { sortRequests } from './requests.js';
import { credit, keep, LICENSES } from './selling.js';
// Orders, print queue, stock and money. Every change that belongs together goes in one DB.batch, which D1 runs as one transaction.
export const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const cents = v => { const n = Math.round(Number(v) * 100); if (!Number.isSafeInteger(n)) throw new Bad('That amount is not a number.'); return n };
export class Bad extends Error { constructor(m, status = 400) { super(m); this.status = status } }

/** SQL: digital, printed, pickup or linkout. */
export const TYPE = `COALESCE(type, CASE kind WHEN 'print' THEN 'printed' WHEN 'local' THEN 'pickup' ELSE 'linkout' END) AS type`;

/** Adds or refreshes a message for the owner. A kind the owner keeps dismissing goes quiet until quiet_until. */
export const note = (db, key, kind, text) => db.prepare(
  `INSERT INTO notes (key, kind, text, at) VALUES (?1, ?2, ?3, ?4)
   ON CONFLICT (key) DO UPDATE SET text = ?3, at = ?4, status = 'open' WHERE notes.quiet_until IS NULL OR notes.quiet_until < ?4`).bind(key, kind, text, now());

/** One paid order from anywhere. Takes finished stock first and queues a print for the rest. Safe to call twice. */
export async function takeOrder(db, o) {
  const at = now(), oid = id(), known = new Map();
  for (const l of o.lines) {
    if (!Number.isSafeInteger(l.qty) || l.qty < 1) throw new Bad('Quantity must be 1 or more.');
    known.set(l.item, await db.prepare('SELECT id, kind, stock, name FROM items WHERE id = ?').bind(l.item).first());
  }
  const q = [];
  if (o.hook) q.push(db.prepare('INSERT INTO hooks VALUES (?, ?, ?)').bind(o.hook, 'orders/paid', at));
  q.push(db.prepare('INSERT INTO orders (id, source, external_id, label, total_cents, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(oid, o.source, o.external, o.label ?? null, o.total, at));
  // These read stock inside the transaction, before the UPDATE lowers it.
  for (const l of o.lines) {
    const it = known.get(l.item);
    q.push(db.prepare('INSERT INTO order_lines SELECT ?1, ?2, ?3, MIN(?3, COALESCE((SELECT stock FROM items WHERE id = ?2), 0))').bind(oid, l.item || 'unknown', l.qty));
    if (!it) { q.push(note(db, `unknown:${oid}:${l.item}`, 'problem', `Order ${o.label ?? o.external} has an item I don't know (“${l.item || 'no SKU'}”). Check it by hand.`)); continue }
    if (it.kind === 'print') q.push(db.prepare(`INSERT INTO print_jobs (id, order_id, item_id, qty, created_at, updated_at) SELECT ?1, ?2, id, ?4 - stock, ?5, ?5 FROM items WHERE id = ?3 AND stock < ?4`).bind(id(), oid, l.item, l.qty, at));
    else if (it.stock < l.qty) q.push(note(db, `oversold:${oid}:${l.item}`, 'problem', `${it.name} sold, but none were left in stock. Contact the buyer.`));
    q.push(db.prepare('INSERT INTO stock_log SELECT ?1, id, -MIN(stock, ?3), ?4, ?5 FROM items WHERE id = ?2 AND stock > 0').bind(at, l.item, l.qty, 'sold', oid));
    q.push(db.prepare(`UPDATE items SET status = CASE WHEN kind = 'local' AND stock <= ?2 THEN 'sold' ELSE status END, stock = MAX(0, stock - ?2) WHERE id = ?1`).bind(l.item, l.qty));
  }
  const money = (kind, c, n) => c && q.push(db.prepare('INSERT INTO ledger (at, kind, cents, order_id, note) VALUES (?, ?, ?, ?, ?)').bind(at, kind, c, oid, n));
  money('sale', o.total - o.tax - o.shipping, o.label ?? o.source);
  money('shipping', o.shipping, 'Shipping paid by the buyer');
  money('sales_tax', o.tax, 'Sales tax collected. Not income.');
  money('fee', -o.fee, 'Selling and card fee, estimated');
  money('postage', -(o.postage ?? 0), 'Shipping label');
  try { await db.batch(q) } catch (e) { if (/UNIQUE/.test(e.message)) return { duplicate: true }; throw e }
  return { order: oid };
}

/** Turns Shopify's order into ours. Name, email and address are dropped here on purpose. */
export function fromShopify(p, hook, env) {
  if (p.currency && p.currency !== 'USD') throw new Bad(`Only US dollars are set up, not ${p.currency}.`, 422);
  const total = cents(p.total_price), tax = cents(p.total_tax ?? 0), shipping = cents(p.total_shipping_price_set?.shop_money?.amount ?? 0);
  const lines = (p.line_items ?? []).map(l => ({ item: String(l.sku ?? ''), qty: l.quantity }));
  return { hook, source: 'shopify', external: String(p.id), label: p.name, total, tax, shipping, fee: total ? Math.round(total * Number(env.FEE_PERCENT) / 100) + Number(env.FEE_FIXED_CENTS) : 0, lines };
}

export async function refund(db, p, hook) {
  const at = now(), o = await db.prepare(`SELECT id, label FROM orders WHERE source = 'shopify' AND external_id = ?`).bind(String(p.order_id)).first();
  const back = (p.transactions ?? []).filter(t => t.kind === 'refund' && t.status === 'success').reduce((s, t) => s + cents(t.amount), 0);
  const q = [db.prepare('INSERT INTO hooks VALUES (?, ?, ?)').bind(hook, 'refunds/create', at)];
  if (back) q.push(db.prepare(`INSERT INTO ledger (at, kind, cents, order_id, note) VALUES (?, 'refund', ?, ?, 'Refund made in Shopify')`).bind(at, -back, o?.id ?? null));
  q.push(note(db, `refund:${hook}`, 'info', `A refund of $${(back / 100).toFixed(2)} was logged for ${o?.label ?? 'an order I do not have'}. If the item came back, add it to stock.`));
  return once(db, q);
}

export async function cancel(db, p, hook) {
  const at = now(), o = await db.prepare(`SELECT id, label FROM orders WHERE source = 'shopify' AND external_id = ?`).bind(String(p.id)).first();
  const q = [db.prepare('INSERT INTO hooks VALUES (?, ?, ?)').bind(hook, 'orders/cancelled', at)];
  if (o) q.push(
    db.prepare(`UPDATE print_jobs SET status = 'cancelled', updated_at = ? WHERE order_id = ? AND status = 'queued'`).bind(at, o.id),
    db.prepare(`UPDATE orders SET status = 'cancelled' WHERE id = ?`).bind(o.id),
    note(db, `cancel:${o.id}`, 'info', `Order ${o.label} was cancelled. Waiting prints were taken off the queue. Put any unsent items back in stock.`));
  return once(db, q);
}
async function once(db, q) { try { await db.batch(q) } catch (e) { if (/UNIQUE/.test(e.message)) return { duplicate: true }; throw e } return { ok: true } }

/** Start, finish or fail a print. The WHERE EXISTS checks stop a double tap from counting twice. */
export async function moveJob(db, jobId, b) {
  const at = now(), j = await db.prepare('SELECT * FROM print_jobs WHERE id = ?').bind(jobId).first();
  if (!j) throw new Bad('No print with that id.', 404);
  if (b.action === 'start') {
    if (b.bed_clear !== true) throw new Bad('Check that the printer bed is clear first.');
    const r = await db.prepare(`UPDATE print_jobs SET status = 'printing', updated_at = ? WHERE id = ? AND status = 'queued' AND NOT EXISTS (SELECT 1 FROM print_jobs WHERE status = 'printing') RETURNING id`).bind(at, jobId).first();
    if (!r) throw new Bad('That print is not waiting, or another one is still running.', 409);
    return { ok: true };
  }
  if (b.action !== 'done' && b.action !== 'failed') throw new Bad('Action must be start, done or failed.');
  if (j.status !== 'printing') throw new Bad('That print is not running.', 409);
  const { results: rec } = await db.prepare('SELECT r.color, r.grams, f.cents_per_kg FROM recipe r LEFT JOIN filament f USING (color) WHERE item_id = ?').bind(j.item_id).all();
  const planned = rec.reduce((s, r) => s + r.grams, 0) * j.qty, grams = b.grams == null ? planned : Number(b.grams), minutes = b.minutes == null ? null : Math.round(Number(b.minutes));
  if (!(grams >= 0) || !(minutes === null || minutes > 0)) throw new Bad('Grams and minutes must be numbers.');
  const scale = planned ? grams / planned : 0, cost = Math.round(rec.reduce((s, r) => s + r.grams * j.qty * scale * (r.cents_per_kg ?? 0) / 1000, 0));
  const live = `EXISTS (SELECT 1 FROM print_jobs WHERE id = '${j.id}' AND status = 'printing')`;
  const q = rec.map(r => db.prepare(`UPDATE filament SET grams_left = MAX(0, grams_left - ?) WHERE color = ? AND ${live}`).bind(r.grams * j.qty * scale, r.color));
  if (b.action === 'failed') q.push(db.prepare(`INSERT INTO print_jobs (id, order_id, item_id, qty, created_at, updated_at) SELECT ?, order_id, item_id, qty, created_at, ? FROM print_jobs WHERE id = ? AND status = 'printing'`).bind(id(), at, j.id));
  else if (!j.order_id) q.push(
    db.prepare(`INSERT INTO stock_log SELECT ?, ?, ?, 'printed', ? WHERE ${live}`).bind(at, j.item_id, j.qty, j.id),
    db.prepare(`UPDATE items SET stock = stock + ? WHERE id = ? AND ${live}`).bind(j.qty, j.item_id));
  // minutes stays empty when not measured, so the manager only learns from real numbers.
  q.push(db.prepare(`UPDATE print_jobs SET status = ?, grams = ?, minutes = ?, cost_cents = ?, updated_at = ? WHERE id = ? AND status = 'printing'`).bind(b.action, b.grams == null ? null : grams, minutes, cost, at, j.id));
  await db.batch(q);
  return { ok: true };
}

export async function overview(db) {
  const month = now().slice(0, 7);
  const [notes, jobs, items, filament, orders, money, lessons, requests, lines, channels, recipe, recipes] = (await db.batch([
    db.prepare(`SELECT key, kind, text, at FROM notes WHERE status = 'open' ORDER BY kind = 'problem' DESC, at DESC LIMIT 50`),
    db.prepare(`SELECT j.id, j.qty, j.status, j.created_at, i.name, i.print_notes, i.designer, o.label FROM print_jobs j JOIN items i ON i.id = j.item_id LEFT JOIN orders o ON o.id = j.order_id WHERE j.status IN ('queued','printing') ORDER BY j.status = 'printing' DESC, j.order_id IS NULL, j.created_at`),
    db.prepare(`SELECT id, kind, ${TYPE}, name, price_cents, minutes, stock, status, url, design, designer, design_url, license, changes FROM items ORDER BY type, name`),
    db.prepare(`SELECT * FROM filament ORDER BY color`),
    db.prepare(`SELECT o.id, o.label, o.source, o.total_cents, o.created_at, (SELECT COUNT(*) FROM print_jobs j WHERE j.order_id = o.id AND j.status IN ('queued','printing')) AS waiting FROM orders o WHERE status = 'open' ORDER BY created_at LIMIT 100`),
    db.prepare(`SELECT kind, SUM(cents) AS cents FROM ledger WHERE at >= ? GROUP BY kind`).bind(month),
    db.prepare(`SELECT at, text FROM lessons ORDER BY at DESC LIMIT 10`),
    db.prepare(`SELECT id, at, kind, due, what, link, name, email FROM requests WHERE status = 'new' ORDER BY at LIMIT 100`),
    db.prepare(`SELECT l.order_id, l.qty, i.name, i.design, i.designer, i.design_url, i.license, i.changes, i.steps FROM order_lines l JOIN orders o ON o.id = l.order_id JOIN items i ON i.id = l.item_id WHERE o.status = 'open'`),
    db.prepare(`SELECT * FROM channels ORDER BY id = 'site' DESC, id`),
    db.prepare(`SELECT r.item_id, SUM(r.grams * COALESCE(f.cents_per_kg, 0) / 1000) AS cents, SUM(f.cents_per_kg IS NULL) AS unknown FROM recipe r LEFT JOIN filament f USING (color) GROUP BY r.item_id`),
    db.prepare(`SELECT item_id, color, grams FROM recipe`)])).map(r => r.results);
  const plastic = new Map(recipe.map(r => [r.item_id, r]));
  for (const i of items) if (i.kind === 'print' && i.price_cents) { const p = plastic.get(i.id); i.keep = channels.map(c => keep(c, i.price_cents, Math.round(p?.cents ?? 0))); i.plastic_known = !!p && !p.unknown }
  const spool = new Map(filament.map(f => [f.color, f.cents_per_kg])), post = channels.find(c => c.id === 'site')?.charge_cents ?? 0;
  for (const i of items) { const need = recipes.filter(r => r.item_id === i.id); if (i.kind !== 'print' || !need.length || !i.minutes) continue;
    const grams = need.reduce((s, r) => s + r.grams, 0), dollars = need.reduce((s, r) => s + r.grams * (spool.get(r.color) ?? PRINT.centsPerKg), 0);
    i.suggest_cents = printPrice({ grams, minutes: i.minutes, centsPerKg: dollars / grams, shipping: post }).cents }
  for (const o of orders) o.lines = lines.filter(l => l.order_id === o.id).map(l => ({ ...l, credit: credit(l), license_url: LICENSES[l.license] ?? null }));
  return { month, notes, jobs, items, filament, orders, money, lessons, requests: sortRequests(requests), channels, licenses: Object.keys(LICENSES) };
}
