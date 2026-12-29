// The store manager. It runs each morning and after a finished print.
// It may: learn from real prints, update its own time and plastic estimates, and leave notes.
// It may never: start the printer, change a price, spend or refund money, or message a buyer.
import { note, now } from './store.js';
const DAY = 864e5, ago = d => new Date(Date.now() - d * DAY).toISOString(), usd = c => `$${(c / 100).toFixed(2)}`;

export async function runManager(db) {
  const all = async (sql, ...a) => (await db.prepare(sql).bind(...a).all()).results, q = [], seen = new Set();
  const say = (key, kind, text) => { seen.add(key); q.push(note(db, key, kind, text)) };

  // 1. Learn. Move the estimate to the average of the last five measured prints.
  for (const it of await all(`SELECT id, name, minutes FROM items WHERE kind = 'print'`)) {
    const runs = await all(`SELECT qty, grams, minutes FROM print_jobs WHERE item_id = ? AND status = 'done' AND (grams IS NOT NULL OR minutes IS NOT NULL) ORDER BY updated_at DESC LIMIT 5`, it.id);
    const avg = k => { const v = runs.filter(r => r[k] != null).map(r => r[k] / r.qty); return v.length >= 2 ? v.reduce((a, b) => a + b) / v.length : null };
    const m = avg('minutes'), g = avg('grams'), rec = await all('SELECT color, grams FROM recipe WHERE item_id = ?', it.id), plan = rec.reduce((s, r) => s + r.grams, 0);
    if (m && Math.abs(m - it.minutes) / (it.minutes || 1) > .05) q.push(
      db.prepare('UPDATE items SET minutes = ? WHERE id = ?').bind(Math.round(m), it.id),
      db.prepare('INSERT INTO lessons VALUES (?, ?, ?)').bind(now(), it.id, `${it.name} really takes about ${Math.round(m)} minutes, not ${it.minutes}.`));
    if (g && plan && Math.abs(g - plan) / plan > .05) q.push(
      db.prepare('UPDATE recipe SET grams = grams * ? WHERE item_id = ?').bind(g / plan, it.id),
      db.prepare('INSERT INTO lessons VALUES (?, ?, ?)').bind(now(), it.id, `${it.name} really uses about ${g.toFixed(1)} g of plastic, not ${plan.toFixed(1)} g.`));
    const [f] = await all(`SELECT SUM(status = 'failed') AS bad, COUNT(*) AS n FROM print_jobs WHERE item_id = ? AND status IN ('done','failed') AND updated_at > ?`, it.id, ago(60));
    if (f.n >= 3 && f.bad / f.n >= .3) say(`fails:${it.id}`, 'fails', `${it.name} failed ${f.bad} of its last ${f.n} prints. Check the bed and settings before the next one.`);
  }

  // 2. Look ahead.
  for (const r of await all(`SELECT r.color, SUM(r.grams * j.qty) AS need, f.grams_left, f.low_at FROM print_jobs j JOIN recipe r ON r.item_id = j.item_id LEFT JOIN filament f ON f.color = r.color WHERE j.status = 'queued' GROUP BY r.color`)) {
    if (r.grams_left == null) say(`spool:${r.color}`, 'filament', `The queue needs ${Math.ceil(r.need)} g of ${r.color}, but no ${r.color} spool is logged.`);
    else if (r.grams_left < r.need) say(`short:${r.color}`, 'filament', `Not enough ${r.color}. The queue needs ${Math.ceil(r.need)} g and ${Math.floor(r.grams_left)} g is left.`);
  }
  for (const f of await all('SELECT color, grams_left FROM filament WHERE grams_left < low_at')) if (!seen.has(`short:${f.color}`)) say(`low:${f.color}`, 'filament', `${f.color[0].toUpperCase() + f.color.slice(1)} plastic is low: ${Math.floor(f.grams_left)} g left.`);
  for (const j of await all(`SELECT j.id, i.name FROM print_jobs j JOIN items i ON i.id = j.item_id WHERE j.status = 'queued' AND j.order_id IS NOT NULL AND j.created_at < ?`, ago(1))) say(`wait:${j.id}`, 'late', `${j.name} has waited more than a day to be printed.`);
  for (const o of await all(`SELECT id, label FROM orders WHERE status = 'open' AND created_at < ?`, ago(4))) say(`ship:${o.id}`, 'late', `Order ${o.label ?? ''} is more than 4 days old and not marked as sent.`);
  for (const i of await all(`SELECT i.id, i.name, SUM(l.qty) AS n FROM order_lines l JOIN orders o ON o.id = l.order_id JOIN items i ON i.id = l.item_id WHERE i.kind = 'print' AND i.stock = 0 AND o.status != 'cancelled' AND o.created_at > ? GROUP BY i.id HAVING n >= 3`, ago(14))) say(`ahead:${i.id}`, 'print-ahead', `${i.name} sold ${i.n} times in two weeks. Print 2 extra so the next one ships right away?`);
  for (const i of await all(`SELECT i.id, i.name, i.price_cents, AVG(1.0 * j.cost_cents / j.qty) AS cost FROM items i JOIN print_jobs j ON j.item_id = i.id AND j.status = 'done' WHERE i.price_cents IS NOT NULL GROUP BY i.id HAVING cost > i.price_cents * .4`)) say(`margin:${i.id}`, 'price', `${i.name} sells for ${usd(i.price_cents)} but its plastic alone costs ${usd(i.cost)}. Consider a higher price.`);
  for (const i of await all(`SELECT id, name FROM items WHERE kind = 'local' AND status = 'live' AND created_at < ?`, ago(14))) say(`stale:${i.id}`, 'stale', `${i.name} has been up for two weeks. Is it sold on Facebook? If not, try a new photo or price.`);

  for (const c of await all('SELECT id, name, note FROM channels WHERE check_by <= ?', now().slice(0, 10))) say(`rates:${c.id}`, 'rates', `Check the shipping and fees for ${c.name}. They may have changed.`);
  for (const i of await all(`SELECT id, name FROM items WHERE kind = 'print' AND design = 'unknown'`)) say(`design:${i.id}`, 'design', `Who designed ${i.name}? It can't be sold until you fill that in.`);

  const [w] = await all(`SELECT COUNT(*) AS n FROM requests WHERE status = 'new' AND at < ?`, ago(2));
  if (w.n) say('requests', 'late', `${w.n === 1 ? 'A design request has' : `${w.n} design requests have`} waited more than two days for an answer.`);
  q.push(db.prepare(`DELETE FROM requests WHERE status = 'answered' AND answered_at < ?`).bind(ago(180)));

  // 3. Clear old warnings that are no longer true.
  const own = ['fails', 'filament', 'late', 'print-ahead', 'price', 'stale', 'rates', 'design'];
  for (const n of await all(`SELECT key, kind FROM notes WHERE status = 'open'`)) if (own.includes(n.kind) && !seen.has(n.key)) q.push(db.prepare(`UPDATE notes SET status = 'done' WHERE key = ?`).bind(n.key));
  if (q.length) await db.batch(q);
  return { checked: true, warnings: seen.size };
}

/** Dismissing teaches it too: first time quiet for 3 days, then 12, then 48, up to 90. */
export const dismiss = (db, key) => db.prepare(`UPDATE notes SET status = 'dismissed', dismissals = dismissals + 1, quiet_until = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '+' || MIN(90, 3 * (1 << (2 * MIN(dismissals, 4)))) || ' days') WHERE key = ? AND status = 'open'`).bind(key).run();
