// Puts the store's items into Stripe's product catalog, and shares them with AI shopping agents.
// Uses the store's Stripe key (STRIPE_KEY). If STRIPE_CATALOG_KEY is set, that key is used instead.
// The key needs write access to Products, Prices and Product Catalog Imports. Without it Stripe refuses, a note says so, and checkout keeps working the old way.
// It may: create and update products and prices, archive an old price, upload a catalog feed.
// It may never: delete anything in Stripe, touch another store's products, or take payments.
import { Bad, note, now } from './store.js';
import { credit, MAY_SELL } from './selling.js';

const STORE = 'impulsive', FEED_VERSION = '2026-12-16.preview', BRAND = 'Impulsive Tech';
/** Stripe product id for an item. Fixed, so the sync is safe to run again and again. */
export const productId = item => `imp_${item}`;
export const lookupKey = item => `impulsive_${item}`;
const catalogKey = env => env.STRIPE_CATALOG_KEY || env.STRIPE_KEY;
export const catalogReady = env => !!catalogKey(env);
export const keyIsLive = k => /^(rk|sk)_live_/.test(k ?? '');
const mode = env => keyIsLive(catalogKey(env)) ? 'live' : 'test';

/** SQL for the items that sell through this site's checkout. Only these become Stripe products. */
const SOLD_HERE = `SELECT id, name, text, price_cents, stock, status, image, design, designer, license, changes, stripe_product, stripe_price, stripe_price_cents, stripe_live, feed_sent,
  (status = 'live' AND ${MAY_SELL}) AS for_sale FROM items WHERE kind = 'print' AND price_cents IS NOT NULL`;

/** What the buyer reads about the item: its own line, plus the designer credit the license asks for. */
export const describe = it => [it.text, credit(it)].filter(Boolean).join(' ').trim() || it.name;

async function stripe(env, method, path, form) {
  const r = await fetch(`${env.STRIPE_API ?? 'https://api.stripe.com'}/v1/${path}`, { method, body: form, headers: { authorization: `Bearer ${catalogKey(env)}` } });
  const j = await r.json().catch(() => ({}));
  if (r.status === 403 || j.error?.type === 'invalid_request_error' && /permission/i.test(j.error?.message ?? '')) throw new Bad('The Stripe key is not allowed to change products and prices. Give it write access to Products and Prices.', 502);
  if (!r.ok && r.status !== 404) throw new Bad(`Stripe said no (${r.status}${j.error?.code ? ', ' + j.error.code : ''}): ${j.error?.message ?? 'no reason given'}`, 502);
  return r.ok ? j : null;
}

/** The product as it should look in Stripe. */
export function productForm(it, origin) {
  const f = new URLSearchParams({ name: it.name, description: describe(it), active: it.for_sale ? 'true' : 'false', shippable: 'true', 'metadata[store]': STORE, 'metadata[item]': it.id });
  if (it.image && origin.startsWith('https:')) f.set('images[0]', `${origin}/${it.image}`);
  return f;
}
const differs = (p, f) => p.name !== f.get('name') || (p.description ?? '') !== f.get('description') || String(p.active) !== f.get('active')
  || (p.images?.[0] ?? null) !== f.get('images[0]') || p.metadata?.store !== STORE || p.metadata?.item !== f.get('metadata[item]');

/** One item: make sure its product exists and matches, and that it has exactly one active price at today's amount. */
async function syncOne(env, it, origin, dry) {
  const pid = productId(it.id), want = productForm(it, origin), did = { item: it.id, product: 'ok', price: 'ok', archived: 0 };
  const have = await stripe(env, 'GET', `products/${pid}`);
  if (have && have.metadata?.store && have.metadata.store !== STORE) throw new Bad(`${pid} in Stripe belongs to another store. Left alone.`, 409);
  if (!have) { did.product = 'create'; if (!dry) { const f = new URLSearchParams(want); f.set('id', pid); await stripe(env, 'POST', 'products', f) } }
  else if (differs(have, want)) { did.product = 'update'; if (!dry) await stripe(env, 'POST', `products/${pid}`, want) }

  const prices = have ? (await stripe(env, 'GET', `prices?product=${encodeURIComponent(pid)}&active=true&limit=100`))?.data ?? [] : [];
  const fits = p => p.unit_amount === it.price_cents && p.currency === 'usd' && p.type === 'one_time' && p.tax_behavior === 'exclusive';
  let keep = prices.filter(fits).sort((a, b) => b.created - a.created)[0];
  if (!keep) {
    did.price = 'create';
    if (!dry) keep = await stripe(env, 'POST', 'prices', new URLSearchParams({ product: pid, unit_amount: String(it.price_cents), currency: 'usd', tax_behavior: 'exclusive',
      lookup_key: lookupKey(it.id), transfer_lookup_key: 'true', 'metadata[store]': STORE, 'metadata[item]': it.id }));
  }
  // The default price can't be archived, so point the product at the new price first.
  if (keep && !dry && (have?.default_price ?? null) !== keep.id) await stripe(env, 'POST', `products/${pid}`, new URLSearchParams({ default_price: keep.id }));
  for (const old of prices.filter(p => p !== keep && p.id !== keep?.id)) { did.archived++; if (!dry) await stripe(env, 'POST', `prices/${old.id}`, new URLSearchParams({ active: 'false' })) }
  if (keep) Object.assign(did, { stripe_price: keep.id, live: !!keep.livemode });
  return did;
}

/** Brings Stripe's catalog in line with the store. Safe to run again: it only changes what is different. `dry` says what it would do and changes nothing. */
export async function syncCatalog(db, env, origin, { dry = false, item = null } = {}) {
  if (!catalogReady(env)) throw new Bad('Stripe catalog sync is not set up yet. It needs the STRIPE_KEY secret.', 503);
  const { results } = await db.prepare(SOLD_HERE + (item ? ' AND id = ?' : '')).bind(...(item ? [String(item)] : [])).all();
  const out = { mode: mode(env), dry, items: [], skipped: [] }, q = [];
  for (const it of results) {
    try {
      const d = await syncOne(env, it, origin, dry); out.items.push(d);
      if (!dry && d.stripe_price) q.push(db.prepare('UPDATE items SET stripe_product = ?, stripe_price = ?, stripe_price_cents = ?, stripe_live = ?, stripe_synced_at = ? WHERE id = ?')
        .bind(productId(it.id), d.stripe_price, it.price_cents, d.live ? 1 : 0, now(), it.id));
    } catch (e) { if (!(e instanceof Bad)) throw e; out.items.push({ item: it.id, error: e.message }) }
  }
  if (!item) { // Say which items were left out, so nothing is missing without a reason.
    const { results: rest } = await db.prepare(`SELECT id, kind, price_cents FROM items WHERE NOT (kind = 'print' AND price_cents IS NOT NULL)`).all();
    for (const r of rest) out.skipped.push({ item: r.id, why: r.kind !== 'print' ? 'sold or shared somewhere else, not through this checkout' : 'no price yet' });
  }
  const bad = out.items.filter(i => i.error);
  if (!dry) q.push(bad.length ? note(db, 'stripe-sync', 'problem', `${bad.length} item${bad.length > 1 ? 's' : ''} did not reach Stripe: ${bad.map(b => b.item).join(', ')}. Checkout still works with the old way.`)
    : db.prepare(`UPDATE notes SET status = 'done' WHERE key = 'stripe-sync' AND status = 'open'`));
  if (q.length) await db.batch(q);
  return out;
}

// ---- Catalog feed for AI shopping agents ----
// Discovery only (disable_checkout=true): agents show the item and send the buyer to this site's own checkout,
// so every order still comes through our webhook with metadata store=impulsive.
export const FEED_COLUMNS = ['id', 'title', 'description', 'link', 'brand', 'mpn', 'image_link', 'condition', 'product_category', 'availability', 'inventory_not_tracked', 'inventory_quantity', 'price', 'tax_behavior', 'shipping', 'disable_checkout', 'delete'];
const money = c => `${(c / 100).toFixed(2)} USD`;
const cell = v => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s };

/** Rows for the product feed. Items for sale get a full row. Items sent before but no longer for sale get a delete row. */
export function feedRows(items, site, origin) {
  const rows = [], left = [];
  for (const it of items) {
    if (!it.for_sale) { if (it.feed_sent) rows.push({ id: it.id, delete: 'true' }); continue }
    if (!it.image || !origin.startsWith('https:')) { left.push({ item: it.id, why: 'needs a photo on the site first' }); continue }
    rows.push({ id: it.id, title: it.name.slice(0, 150), description: describe(it).slice(0, 5000), link: `${origin}/checkout.html?item=${encodeURIComponent(it.id)}`, brand: BRAND, mpn: it.id,
      image_link: `${origin}/${it.image}`, condition: 'new', product_category: 'Impulsive Tech > 3D Prints', availability: 'in_stock', inventory_not_tracked: 'true', inventory_quantity: '',
      price: money(it.price_cents), tax_behavior: 'exclusive', shipping: `US:ALL:Standard Shipping::${money(site.charge_cents ?? 0)}`, disable_checkout: 'true', delete: 'false' });
  }
  return { rows, left };
}
export const feedCsv = rows => [FEED_COLUMNS.join(','), ...rows.map(r => FEED_COLUMNS.map(c => cell(r[c])).join(','))].join('\n') + '\n';

export async function buildFeed(db, origin) {
  const [{ results }, site] = await Promise.all([db.prepare(SOLD_HERE).all(), db.prepare(`SELECT charge_cents FROM channels WHERE id = 'site'`).first()]);
  return { ...feedRows(results, site ?? {}, origin), items: results };
}

async function v2(env, method, path, body) {
  const r = await fetch(`${env.STRIPE_API ?? 'https://api.stripe.com'}/v2/${path}`, { method, body: body && JSON.stringify(body),
    headers: { authorization: `Bearer ${catalogKey(env)}`, 'stripe-version': FEED_VERSION, ...(body && { 'content-type': 'application/json' }) } });
  const j = await r.json().catch(() => ({}));
  if (r.status === 403) throw new Bad('The Stripe key is not allowed to send the AI agent feed. Give it write access to Product Catalog Imports.', 502);
  if (!r.ok) throw new Bad(`Stripe said no to the feed (${r.status}${j.error?.code ? ', ' + j.error.code : ''}): ${j.error?.message ?? 'no reason given'}`, 502);
  return j;
}
/** The upload link must be Stripe's own file host. In tests it is the pretend Stripe server. */
const stripeUpload = (url, env) => { try { const u = new URL(url); return env.STRIPE_API ? u.origin === new URL(env.STRIPE_API).origin : u.protocol === 'https:' && (u.hostname === 'stripeusercontent.com' || u.hostname.endsWith('.stripeusercontent.com')) } catch { return false } };

/** Sends the product feed to Stripe in upsert mode. Never replace mode, which would delete anything not in the file. */
export async function sendFeed(db, env, origin, { dry = false } = {}) {
  if (!catalogReady(env)) throw new Bad('The AI agent feed is not set up yet. It needs the STRIPE_KEY secret.', 503);
  const { rows, left } = await buildFeed(db, origin), csv = feedCsv(rows);
  const out = { mode: mode(env), dry, rows: rows.length, removing: rows.filter(r => r.delete === 'true').map(r => r.id), left };
  if (dry || !rows.length) return { ...out, sent: false };
  const imp = await v2(env, 'POST', 'commerce/product_catalog/imports', { feed_type: 'product', mode: 'upsert', metadata: { store: STORE, sent_at: now() } });
  const url = imp.status_details?.awaiting_upload?.upload_url?.url;
  if (!stripeUpload(url, env)) throw new Bad('Stripe did not give a usable upload link. Nothing was sent.', 502);
  const up = await fetch(url, { method: 'PUT', body: csv, headers: { 'content-type': 'text/csv' } });
  if (!up.ok) throw new Bad(`The feed upload failed (${up.status}). Try again.`, 502);
  const at = now();
  await db.batch(rows.map(r => db.prepare('UPDATE items SET feed_sent = ?, feed_sent_at = ? WHERE id = ?').bind(r.delete === 'true' ? 0 : 1, at, r.id)));
  return { ...out, sent: true, import: imp.id };
}

/** How Stripe is getting on with an upload: processing, succeeded, succeeded_with_errors or failed. */
export async function feedStatus(env, id) {
  if (!catalogReady(env)) throw new Bad('The AI agent feed is not set up yet.', 503);
  if (!/^pcimprt_(test|live)_[A-Za-z0-9]{1,200}$/.test(id ?? '')) throw new Bad('That is not an import id.');
  const j = await v2(env, 'GET', `commerce/product_catalog/imports/${id}`);
  return { id: j.id, status: j.status, errors_file: !!j.status_details?.succeeded_with_errors };
}
