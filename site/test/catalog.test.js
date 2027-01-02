// Stripe catalog sync and the AI agent feed, against a pretend Stripe that behaves like the real one
// (fixed product ids, prices that can't change amount, the default price can't be archived, lookup keys move).
// Uses Node's own SQLite with the real migrations, so it needs no installs.
import { test, before, after } from 'node:test'; import assert from 'node:assert/strict'; import { createServer } from 'node:http';
import { readdirSync, readFileSync } from 'node:fs'; import { DatabaseSync } from 'node:sqlite';
import { syncCatalog, sendFeed, feedStatus, buildFeed, feedCsv, FEED_COLUMNS } from '../src/catalog.js';
import { sessionForm, savedPrice, checkout } from '../src/stripe.js';

// A small stand-in for Cloudflare D1.
function d1() {
  const s = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) s.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
  const stmt = (sql, args = []) => ({ sql, args, bind: (...a) => stmt(sql, a), first: async () => s.prepare(sql).get(...args) ?? null, all: async () => ({ results: s.prepare(sql).all(...args) }), run: async () => s.prepare(sql).run(...args) });
  return { raw: s, prepare: sql => stmt(sql), batch: async q => { s.exec('BEGIN'); try { const r = q.map(x => { const st = s.prepare(x.sql); return st.columns().length ? { results: st.all(...x.args) } : st.run(...x.args) }); s.exec('COMMIT'); return r } catch (e) { s.exec('ROLLBACK'); throw e } } };
}

// Pretend Stripe. Keeps products and prices in memory and records every call.
const S = { products: {}, prices: {}, imports: {}, uploads: [], calls: [], sessions: [], idem: {}, n: 0, ghost: null, failUpload: false };
const send = (r, code, body) => { r.statusCode = code; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(body)) };
const fake = createServer((q, r) => {
  let b = ''; q.on('data', d => b += d).on('end', () => {
    const u = new URL(q.url, 'http://x'), f = new URLSearchParams(b), path = u.pathname, key = q.headers.authorization;
    S.calls.push({ method: q.method, path, key, f, version: q.headers['stripe-version'] });
    if (key === 'Bearer rk_test_checkout_only') return send(r, 403, { error: { type: 'invalid_request_error', message: 'The provided key does not have the required permissions for this endpoint.' } });
    if (key !== 'Bearer rk_test_store' && !path.startsWith('/upload/')) return send(r, 401, { error: { message: 'bad key' } });
    let m;
    if (q.method === 'GET' && (m = path.match(/^\/v1\/products\/(.+)$/))) { if (S.ghost === m[1]) { S.ghost = null; S.products[m[1]] = { id: m[1], name: 'made by another run', active: true, images: [], metadata: { store: 'impulsive', item: m[1].slice(4) }, default_price: null }; return send(r, 404, { error: { code: 'resource_missing' } }) } } if (q.method === 'GET' && (m = path.match(/^\/v1\/products\/(.+)$/))) return S.products[m[1]] ? send(r, 200, S.products[m[1]]) : send(r, 404, { error: { code: 'resource_missing' } });
    if (q.method === 'POST' && path === '/v1/products') {
      const id = f.get('id'); if (S.products[id]) return send(r, 400, { error: { code: 'resource_already_exists' } });
      return send(r, 200, S.products[id] = { id, name: f.get('name'), description: f.get('description'), active: f.get('active') === 'true', images: f.get('images[0]') ? [f.get('images[0]')] : [], metadata: { store: f.get('metadata[store]'), item: f.get('metadata[item]') }, default_price: null, livemode: false });
    }
    if (q.method === 'POST' && (m = path.match(/^\/v1\/products\/(.+)$/))) {
      const p = S.products[m[1]]; if (!p) return send(r, 404, { error: { code: 'resource_missing' } });
      for (const [k, v] of f) if (k === 'active') p.active = v === 'true'; else if (k === 'images[0]') p.images = [v]; else if (k === 'images') p.images = []; else if (k.startsWith('metadata[')) p.metadata[k.slice(9, -1)] = v; else p[k] = v;
      return send(r, 200, p);
    }
    if (q.method === 'GET' && path === '/v1/prices') return send(r, 200, { data: Object.values(S.prices).filter(p => p.product === u.searchParams.get('product') && p.active) });
    if (q.method === 'POST' && path === '/v1/prices') {
      const ik = q.headers['idempotency-key']; if (ik && S.idem[ik]) return send(r, 200, S.prices[S.idem[ik]]);
      const id = `price_${++S.n}`; if (ik) S.idem[ik] = id;
      const _ = 0, lk = f.get('lookup_key');
      if (lk) { const other = Object.values(S.prices).find(p => p.lookup_key === lk); if (other && f.get('transfer_lookup_key') !== 'true') return send(r, 400, { error: { message: 'lookup key taken' } }); if (other) other.lookup_key = null }
      return send(r, 200, S.prices[id] = { id, product: f.get('product'), unit_amount: Number(f.get('unit_amount')), currency: f.get('currency'), type: 'one_time', tax_behavior: f.get('tax_behavior'), lookup_key: lk, active: true, created: S.n, livemode: false });
    }
    if (q.method === 'POST' && (m = path.match(/^\/v1\/prices\/(.+)$/))) {
      const p = S.prices[m[1]]; if (f.get('active') === 'false' && S.products[p.product]?.default_price === p.id) return send(r, 400, { error: { message: 'This price cannot be archived because it is the default price of its product.' } });
      p.active = f.get('active') !== 'false';
      if (f.get('lookup_key') && f.get('transfer_lookup_key') === 'true') { for (const o of Object.values(S.prices)) if (o.lookup_key === f.get('lookup_key')) o.lookup_key = null; p.lookup_key = f.get('lookup_key') }
      return send(r, 200, p);
    }
    if (q.method === 'DELETE') return send(r, 500, { error: { message: 'the sync must never delete' } });
    if (q.method === 'POST' && path === '/v2/commerce/product_catalog/imports') {
      const j = JSON.parse(b), id = `pcimprt_test_${++S.n}`; S.imports[id] = { id, ...j, status: 'awaiting_upload' };
      return send(r, 200, { ...S.imports[id], status_details: { awaiting_upload: { upload_url: { url: `${U}/upload/${id}` } } } });
    }
    if (q.method === 'GET' && (m = path.match(/^\/v2\/commerce\/product_catalog\/imports\/(.+)$/))) return send(r, 200, S.imports[m[1]]);
    if (q.method === 'POST' && path === '/v1/checkout/sessions') { S.sessions.push(f); return f.get('line_items[0][price]') === 'price_refused' ? send(r, 400, { error: { message: 'No such price' } }) : send(r, 200, { url: 'https://checkout.stripe.com/pretend' }) }
    if (q.method === 'PUT' && S.failUpload) { r.statusCode = 500; return r.end() }
    if (q.method === 'PUT' && (m = path.match(/^\/upload\/(.+)$/))) { S.uploads.push({ id: m[1], type: q.headers['content-type'], csv: b }); S.imports[m[1]].status = 'processing'; r.statusCode = 200; return r.end() }
    send(r, 404, { error: { message: 'unknown route ' + path } });
  });
});
let U, db, env; const ORIGIN = 'https://impulsive.tech';
before(async () => {
  await new Promise(r => fake.listen(0, '127.0.0.1', r)); U = `http://127.0.0.1:${fake.address().port}`;
  env = { STRIPE_KEY: 'rk_test_store', STRIPE_API: U }; db = d1();
  db.raw.exec(`UPDATE items SET price_cents = 4200, status = 'live', image = 'img/cups.jpg' WHERE id = 'cups';
    UPDATE items SET price_cents = 2400, status = 'live', design = 'other', designer = 'Knurbine', design_url = 'https://x.example', license = 'CC BY 4.0', changes = 'Printed in red.', image = 'img/wheel.jpg' WHERE id = 'wheel'`);
});
after(() => fake.close());
const row = id => db.raw.prepare('SELECT * FROM items WHERE id = ?').get(id);
const writes = () => S.calls.filter(c => c.method !== 'GET');

test('without a Stripe key it refuses and changes nothing', async () => {
  await assert.rejects(syncCatalog(db, { ...env, STRIPE_KEY: '' }, ORIGIN), /not set up/); assert.equal(S.calls.length, 0);
});

test('a key that may only make checkouts gets a plain note saying what to add', async () => {
  const r = await syncCatalog(db, { ...env, STRIPE_KEY: 'rk_test_checkout_only' }, ORIGIN);
  assert.ok(r.items.every(i => /write access to Products and Prices/.test(i.error)));
  assert.match(db.raw.prepare(`SELECT text FROM notes WHERE key = 'stripe-sync'`).get().text, /did not reach Stripe/);
  await assert.rejects(sendFeed(db, { ...env, STRIPE_KEY: 'rk_test_checkout_only' }, ORIGIN), /Product Catalog Imports/);
  S.calls.length = 0;
});

test('a dry run says what it would do and writes nothing', async () => {
  const r = await syncCatalog(db, env, ORIGIN, { dry: true });
  assert.equal(r.mode, 'test'); assert.deepEqual(r.items.map(i => [i.item, i.product, i.price]).sort(), [['cups', 'create', 'create'], ['wheel', 'create', 'create']]);
  assert.equal(writes().length, 0); assert.equal(row('cups').stripe_price, null);
  assert.ok(r.skipped.some(s => s.item === 'data-mask' && /somewhere else/.test(s.why))); assert.ok(r.skipped.some(s => s.item === 'risers' && /no price/.test(s.why)));
});

test('the first sync makes one product per item with a fixed id, and one price', async () => {
  const r = await syncCatalog(db, env, ORIGIN);
  assert.ok(r.items.every(i => !i.error), JSON.stringify(r.items));
  const p = S.products.imp_cups; assert.equal(p.name, 'Universal Multi-Size Hydration Sleeve Dispenser'); assert.equal(p.active, true); assert.deepEqual(p.images, ['https://impulsive.tech/img/cups.jpg']); assert.deepEqual(p.metadata, { store: 'impulsive', item: 'cups' });
  assert.match(S.products.imp_wheel.description, /Knurbine.*CC BY 4\.0/);
  const price = S.prices[row('cups').stripe_price]; assert.equal(price.unit_amount, 4200); assert.equal(price.tax_behavior, 'exclusive'); assert.equal(price.lookup_key, 'impulsive_cups'); assert.equal(p.default_price, price.id);
  assert.equal(row('cups').stripe_price_cents, 4200); assert.equal(row('cups').stripe_product, 'imp_cups'); assert.equal(row('cups').stripe_live, 0);
  assert.ok(!S.calls.some(c => c.method === 'DELETE'));
});

test('running it again changes nothing', async () => {
  const before = writes().length, r = await syncCatalog(db, env, ORIGIN);
  assert.equal(writes().length, before); assert.ok(r.items.every(i => i.product === 'ok' && i.price === 'ok' && i.archived === 0));
});

test('a new price adds a Stripe price, moves the lookup key, and archives the old one', async () => {
  const old = row('cups').stripe_price; db.raw.exec(`UPDATE items SET price_cents = 4500 WHERE id = 'cups'`);
  const r = await syncCatalog(db, env, ORIGIN, { item: 'cups' }); assert.equal(r.items[0].price, 'create'); assert.equal(r.items[0].archived, 1);
  const now = row('cups').stripe_price; assert.notEqual(now, old); assert.equal(S.prices[now].unit_amount, 4500); assert.equal(S.prices[now].lookup_key, 'impulsive_cups');
  assert.equal(S.prices[old].active, false); assert.equal(S.prices[old].lookup_key, null); assert.ok(S.prices[old], 'the old price is kept, not deleted');
  assert.equal(S.products.imp_cups.default_price, now);
});

test('an item taken off sale is archived in Stripe, not deleted', async () => {
  db.raw.exec(`UPDATE items SET status = 'draft' WHERE id = 'wheel'`); await syncCatalog(db, env, ORIGIN, { item: 'wheel' });
  assert.equal(S.products.imp_wheel.active, false); assert.ok(S.products.imp_wheel);
  db.raw.exec(`UPDATE items SET status = 'live' WHERE id = 'wheel'`); await syncCatalog(db, env, ORIGIN, { item: 'wheel' }); assert.equal(S.products.imp_wheel.active, true);
});

test('a product id that belongs to another store is left alone and reported', async () => {
  S.products.imp_risers = { id: 'imp_risers', name: 'Not ours', active: true, images: [], metadata: { store: 'someone-else' } };
  db.raw.exec(`UPDATE items SET price_cents = 900 WHERE id = 'risers'`);
  const r = await syncCatalog(db, env, ORIGIN); const bad = r.items.find(i => i.item === 'risers');
  assert.match(bad.error, /another store/); assert.equal(S.products.imp_risers.name, 'Not ours');
  assert.match(db.raw.prepare(`SELECT text FROM notes WHERE key = 'stripe-sync'`).get().text, /risers/);
  delete S.products.imp_risers; db.raw.exec(`UPDATE items SET price_cents = NULL WHERE id = 'risers'`);
  await syncCatalog(db, env, ORIGIN); assert.equal(db.raw.prepare(`SELECT status FROM notes WHERE key = 'stripe-sync'`).get().status, 'done');
});

test('checkout uses the saved price, and only while it still matches', () => {
  const site = { charge_cents: 895 }, it = { ...row('cups'), price_cents: 4500 };
  let f = sessionForm(it, site, ORIGIN, env); assert.equal(f.get('line_items[0][price]'), it.stripe_price); assert.equal(f.get('line_items[0][price_data][unit_amount]'), null); assert.equal(f.get('metadata[item]'), 'cups');
  f = sessionForm(it, site, ORIGIN, { ...env, STRIPE_TAX: 'on' }); assert.equal(f.get('automatic_tax[enabled]'), 'true'); assert.equal(f.get('line_items[0][price_data][tax_behavior]'), null);
  assert.equal(savedPrice({ ...it, price_cents: 4600 }, env), false, 'price changed since the last sync');
  assert.equal(savedPrice(it, { ...env, STRIPE_KEY: 'rk_live_x' }), false, 'a test price is never used with a live key');
  f = sessionForm({ ...it, price_cents: 4600 }, site, ORIGIN, env); assert.equal(f.get('line_items[0][price]'), null); assert.equal(f.get('line_items[0][price_data][unit_amount]'), '4600');
  f = sessionForm(it, site, ORIGIN, env, true); assert.equal(f.get('line_items[0][price]'), null);
});

test('the AI agent feed lists what is for sale, discovery only, and sends it in upsert mode', async () => {
  const csv = feedCsv((await buildFeed(db, ORIGIN)).rows), lines = csv.trim().split('\n');
  assert.equal(lines[0], FEED_COLUMNS.join(',')); assert.equal(lines.length, 3);
  const cups = lines.find(l => l.startsWith('cups,')); assert.match(cups, /,https:\/\/impulsive\.tech\/checkout\.html\?item=cups,Impulsive Tech,cups,https:\/\/impulsive\.tech\/img\/cups\.jpg,new,/);
  assert.match(cups, /,45\.00 USD,exclusive,US:ALL:Standard Shipping::8\.95 USD,true,false$/);
  assert.match(lines.find(l => l.startsWith('wheel,')), /"[^"]*Knurbine[^"]*"/, 'text with commas is quoted');

  const dry = await sendFeed(db, env, ORIGIN, { dry: true }); assert.equal(dry.sent, false); assert.equal(S.uploads.length, 0);
  const r = await sendFeed(db, env, ORIGIN); assert.equal(r.sent, true);
  const imp = S.calls.find(c => c.path === '/v2/commerce/product_catalog/imports'); assert.equal(imp.version, '2026-12-16.preview');
  assert.equal(S.imports[r.import].mode, 'upsert'); assert.equal(S.imports[r.import].feed_type, 'product');
  assert.equal(S.uploads[0].type, 'text/csv'); assert.equal(S.uploads[0].csv, csv); assert.equal(row('cups').feed_sent, 1);
  assert.deepEqual(await feedStatus(db, env, r.import), { id: r.import, status: 'processing', errors_file: false });
  await assert.rejects(feedStatus(db, env, '../etc'), /not an import id/);
});

test('an item taken off sale gets a delete row once, and items without a photo wait', async () => {
  db.raw.exec(`UPDATE items SET status = 'draft' WHERE id = 'wheel'`);
  const { rows } = await buildFeed(db, ORIGIN); assert.deepEqual(rows.find(x => x.id === 'wheel'), { id: 'wheel', delete: 'true' });
  const sent = await sendFeed(db, env, ORIGIN); assert.equal(row('wheel').feed_sent, 2);
  assert.ok((await buildFeed(db, ORIGIN)).rows.some(x => x.id === 'wheel' && x.delete === 'true'), 'sent again until Stripe confirms');
  S.imports[sent.import].status = 'succeeded'; await feedStatus(db, env, sent.import);
  assert.equal(row('wheel').feed_sent, 0); assert.ok(!(await buildFeed(db, ORIGIN)).rows.some(x => x.id === 'wheel'));
  db.raw.exec(`UPDATE items SET image = NULL WHERE id = 'cups'`); const b = await buildFeed(db, ORIGIN);
  assert.ok(!b.rows.some(x => x.id === 'cups')); assert.match(b.left.find(x => x.item === 'cups').why, /photo/);
});

test('a feed upload link that is not Stripe is refused', async () => {
  db.raw.exec(`UPDATE items SET image = 'img/cups.jpg' WHERE id = 'cups'`);
  const real = { ...env, STRIPE_API: undefined }; const orig = globalThis.fetch;
  globalThis.fetch = async (url, o) => url.includes('/v2/') ? new Response(JSON.stringify({ id: 'pcimprt_test_x', status_details: { awaiting_upload: { upload_url: { url: 'https://evil.example/up' } } } })) : orig(url, o);
  try { await assert.rejects(sendFeed(db, real, ORIGIN), /usable upload link/) } finally { globalThis.fetch = orig }
});

test('a failed upload changes nothing on our side', async () => {
  const was = row('cups').feed_sent_at; S.failUpload = true;
  try { await assert.rejects(sendFeed(db, env, ORIGIN), /upload failed/) } finally { S.failUpload = false }
  assert.equal(row('cups').feed_sent_at, was);
});

test('two syncs at once: the second finds the product already made and carries on', async () => {
  db.raw.exec(`UPDATE items SET price_cents = 1500, status = 'live', design = 'mine', image = 'img/r.jpg' WHERE id = 'risers'`);
  S.ghost = 'imp_risers'; const r = await syncCatalog(db, env, ORIGIN, { item: 'risers' });
  assert.ok(!r.items[0].error, r.items[0].error); assert.equal(S.products.imp_risers.name, 'Two-color thumbstick risers'); assert.ok(row('risers').stripe_price);
  const before = Object.keys(S.prices).length; db.raw.exec(`UPDATE items SET stripe_price = NULL WHERE id = 'risers'`);
  await Promise.all([syncCatalog(db, env, ORIGIN, { item: 'risers' }), syncCatalog(db, env, ORIGIN, { item: 'risers' })]);
  assert.equal(Object.values(S.prices).filter(p => p.product === 'imp_risers' && p.active).length, 1); assert.equal(Object.keys(S.prices).length, before);
});

test('a one-item sync never closes a problem another item still has', async () => {
  await db.prepare(`INSERT INTO notes (key, kind, text, at) VALUES ('stripe-sync', 'problem', 'wheel did not reach Stripe', 'x') ON CONFLICT (key) DO UPDATE SET status = 'open'`).run();
  await syncCatalog(db, env, ORIGIN, { item: 'risers' }); assert.equal(db.raw.prepare(`SELECT status FROM notes WHERE key = 'stripe-sync'`).get().status, 'open');
  await syncCatalog(db, env, ORIGIN); assert.equal(db.raw.prepare(`SELECT status FROM notes WHERE key = 'stripe-sync'`).get().status, 'done');
});

test('an item whose price is taken away is archived in Stripe and dropped from checkout', async () => {
  db.raw.exec(`UPDATE items SET price_cents = NULL WHERE id = 'risers'`); const r = await syncCatalog(db, env, ORIGIN);
  assert.equal(r.items.find(i => i.item === 'risers').price, 'none'); assert.equal(S.products.imp_risers.active, false); assert.equal(row('risers').stripe_price, null);
  assert.ok(!r.skipped.some(s => s.item === 'risers'), 'it is handled, not skipped');
});

test('a long list stops before the Workers call limit and says to run again', async () => {
  const before = Object.keys(S.products).length;
  db.raw.exec(Array.from({ length: 15 }, (_, i) => `INSERT INTO items (id, kind, name, price_cents, status, design, created_at) VALUES ('bulk${i}', 'print', 'Bulk ${i}', 1000, 'live', 'mine', 'x');`).join(''));
  const r = await syncCatalog(db, env, ORIGIN); assert.equal(r.more, true); assert.ok(r.items.length < 18);
  const r2 = await syncCatalog(db, env, ORIGIN); assert.ok(Object.keys(S.products).length >= before + 15 || r2.more);
  while ((await syncCatalog(db, env, ORIGIN)).more); assert.ok(Array.from({ length: 15 }, (_, i) => S.products[`imp_bulk${i}`]).every(Boolean));
  db.raw.exec(`DELETE FROM items WHERE id LIKE 'bulk%'`);
});

test('products use the fixed site address, not the host the back office was opened on', async () => {
  db.raw.exec(`UPDATE items SET image = 'img/cups2.jpg' WHERE id = 'cups'`);
  await syncCatalog(db, { ...env, SITE_ORIGIN: ORIGIN }, 'https://impulsive-store.someone.workers.dev', { item: 'cups' });
  assert.deepEqual(S.products.imp_cups.images, ['https://impulsive.tech/img/cups2.jpg']);
  db.raw.exec(`UPDATE items SET image = NULL WHERE id = 'cups'`); await syncCatalog(db, env, ORIGIN, { item: 'cups' }); assert.deepEqual(S.products.imp_cups.images, [], 'a removed photo is cleared');
});

test('checkout falls back to the inline price when Stripe refuses the saved one', async () => {
  db.raw.exec(`UPDATE items SET stripe_price = 'price_refused' WHERE id = 'cups'`); S.sessions.length = 0;
  const it = row('cups'), r = await checkout(db, { ...env, STRIPE_HOOK_SECRET: 'whsec_x' }, ORIGIN, { item: 'cups', price: it.price_cents, shipping: 895 });
  assert.equal(r.url, 'https://checkout.stripe.com/pretend'); assert.equal(S.sessions.length, 2);
  assert.equal(S.sessions[0].get('line_items[0][price]'), 'price_refused'); assert.equal(S.sessions[1].get('line_items[0][price_data][unit_amount]'), String(it.price_cents));
  assert.equal(S.sessions[1].get('metadata[store]'), 'impulsive'); assert.equal(S.sessions[1].get('metadata[item]'), 'cups');
});
