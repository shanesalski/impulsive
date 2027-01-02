import { Bad, cancel, fromShopify, moveJob, now, overview, refund, takeOrder, TYPE } from './store.js';
import { checkout, forSale, paidOrder, ready, stripeHook } from './stripe.js';
import { appSale, channel, MAY_SELL, setChannel, setDesign, ship } from './selling.js';
import { addRequest, moveRequest } from './requests.js';
import { dismiss, runManager } from './manager.js';
import { printPrice, servicePrice } from './pricing.js';
import { buildFeed, catalogReady, feedCsv, feedStatus, sendFeed, siteOrigin, syncCatalog } from './catalog.js';
const enc = new TextEncoder();
async function same(a, b) { const [x, y] = await Promise.all([a, b].map(s => crypto.subtle.digest('SHA-256', enc.encode(s)))); return crypto.subtle.timingSafeEqual(x, y) }
const int = (v, what) => { const n = Number(v); if (!Number.isSafeInteger(n) || n < 1) throw new Bad(`${what} must be a whole number above 0.`); return n };
const words = (v, what, max) => { const s = String(v ?? '').trim(); if (!s || s.length > max) throw new Bad(`${what} is missing or too long.`); return s };

export default {
  async fetch(req, env, ctx) {
    try { return await route(req, env, ctx) }
    catch (e) { if (e instanceof Bad) return Response.json({ error: e.message }, { status: e.status }); console.error(e.stack); return Response.json({ error: 'Something broke on our side.' }, { status: 500 }) }
  },
  async scheduled(_e, env) { await runManager(env.DB) },
};

async function route(req, env, ctx) {
  const { pathname: p, origin } = new URL(req.url), m = req.method, db = env.DB;
  // After a price or designer change, bring that item's Stripe product up to date in the background. A failure leaves a note; checkout keeps working.
  const resync = item => { if (catalogReady(env)) ctx.waitUntil(syncCatalog(db, env, origin, { item }).catch(e => console.error('Stripe catalog sync failed', e.message))) };

  if (p === '/api/items' && m === 'GET') {
    const { results } = await db.prepare(`SELECT id, kind, ${TYPE}, name, text, price_cents, stock, status, url, photo IS NOT NULL AS has_photo FROM items WHERE status != 'draft' ORDER BY created_at DESC`).all();
    return Response.json(results.map(r => ({ ...r, buy: r.kind === 'print' && r.status === 'live' && ready(env) })), { headers: { 'cache-control': 'public, max-age=30' } });
  }
  if (p.startsWith('/img/') && m === 'GET') {
    const r = await db.prepare(`SELECT photo FROM items WHERE id = ? AND status != 'draft'`).bind(p.slice(5)).first();
    if (!r?.photo) return new Response('Not found', { status: 404 });
    return new Response(Uint8Array.from(atob(r.photo), c => c.charCodeAt(0)), { headers: { 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=300' } });
  }

  if (p === '/api/buy' && m === 'GET') return Response.json(await forSale(db, env, new URL(req.url).searchParams.get('item')));
  if (p === '/api/paid' && m === 'GET') return Response.json(await paidOrder(db, env, new URL(req.url).searchParams.get('session_id')), { headers: { 'cache-control': 'no-store' } });
  if (p === '/api/checkout' && m === 'POST') {
    if (req.headers.get('origin') !== new URL(req.url).origin) throw new Bad('Buy from the store page.', 403);
    return Response.json(await checkout(db, env, new URL(req.url).origin, await req.json().catch(() => { throw new Bad('That was not readable.') })));
  }
  if (p === '/api/request' && m === 'POST') {
    if (req.headers.get('origin') !== new URL(req.url).origin) throw new Bad('Send this from the request page.', 403);
    if (Number(req.headers.get('content-length') ?? 1e9) > 20000) throw new Bad('That is too long.', 413);
    return Response.json(await addRequest(db, await req.json().catch(() => null) ?? {}));
  }
  if (p === '/hooks/stripe' && m === 'POST') return stripeHook(req, db, env);
  if (p === '/hooks/shopify' && m === 'POST') {
    if (!env.SHOPIFY_SECRET) return new Response('Not set up', { status: 500 });
    const raw = await req.arrayBuffer(), key = await crypto.subtle.importKey('raw', enc.encode(env.SHOPIFY_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    let sig; try { sig = Uint8Array.from(atob(req.headers.get('x-shopify-hmac-sha256') ?? ''), c => c.charCodeAt(0)) } catch { sig = new Uint8Array() }
    if (!await crypto.subtle.verify('HMAC', key, sig, raw)) return new Response('Bad signature', { status: 401 });
    const hook = req.headers.get('x-shopify-webhook-id'), topic = req.headers.get('x-shopify-topic'), body = JSON.parse(new TextDecoder().decode(raw));
    if (!hook) throw new Bad('No webhook id.');
    if (body.test === true && env.COUNT_TEST_ORDERS !== '1') return Response.json({ ignored: 'test order' });
    if (topic === 'orders/paid') return Response.json(await takeOrder(db, fromShopify(body, hook, env)));
    if (topic === 'refunds/create') return Response.json(await refund(db, body, hook));
    if (topic === 'orders/cancelled') return Response.json(await cancel(db, body, hook));
    return Response.json({ ignored: topic });
  }

  if (p.startsWith('/admin/')) {
    if (!env.ADMIN_TOKEN || env.ADMIN_TOKEN.length < 32) return Response.json({ error: 'ADMIN_TOKEN is not set up.' }, { status: 500 });
    if (!await same(req.headers.get('authorization') ?? '', `Bearer ${env.ADMIN_TOKEN}`)) return Response.json({ error: 'Wrong key.' }, { status: 401 });
    if (p === '/admin/overview' && m === 'GET') return Response.json(await overview(db));
    if (p === '/admin/ledger.csv' && m === 'GET') {
      const { results } = await db.prepare('SELECT l.at, l.kind, l.cents, o.source, o.label, l.note FROM ledger l LEFT JOIN orders o ON o.id = l.order_id ORDER BY l.id').all();
      const cell = v => { const s = String(v ?? ''); return `"${(/^[=+\-@\t]/.test(s) && isNaN(s) ? "'" + s : s).replace(/"/g, '""')}"` };
      return new Response(['date,type,dollars,source,order,note', ...results.map(r => [r.at, r.kind, (r.cents / 100).toFixed(2), r.source, r.label, r.note].map(cell).join(','))].join('\n'), { headers: { 'content-type': 'text/csv' } });
    }
    if (p === '/admin/stripe-feed.csv' && m === 'GET') return new Response(feedCsv((await buildFeed(db, siteOrigin(env, origin))).rows), { headers: { 'content-type': 'text/csv' } });
    if (p === '/admin/stripe-feed' && m === 'GET') return Response.json(await feedStatus(db, env, new URL(req.url).searchParams.get('id')));
    if (m !== 'POST') return new Response('Not found', { status: 404 });
    const b = await req.json().catch(() => { throw new Bad('That was not readable.') });
    if (p === '/admin/job') { const r = await moveJob(db, String(b.id), b); if (b.action !== 'start') ctx.waitUntil(runManager(db)); return Response.json(r) }
    if (p === '/admin/print-ahead') {
      const at = now(), r = await db.prepare(`INSERT INTO print_jobs (id, item_id, qty, created_at, updated_at) SELECT ?, id, ?, ?, ? FROM items WHERE id = ? AND kind = 'print' RETURNING id`).bind(crypto.randomUUID(), int(b.qty, 'Quantity'), at, at, String(b.item)).first();
      if (!r) throw new Bad('No printed item with that id.', 404); return Response.json(r);
    }
    if (p === '/admin/sale') { // A sale in another app, like Facebook or Depop. `ref` makes a double tap count once.
      const it = await db.prepare('SELECT id, name, stock FROM items WHERE id = ?').bind(String(b.item)).first(); if (!it) throw new Bad('No item with that id.', 404);
      return Response.json(await takeOrder(db, { ...appSale(await channel(db, String(b.channel)), it, b, int(b.cents, 'Price')), external: words(b.ref, 'Reference', 80), lines: [{ item: it.id, qty: 1 }] }));
    }
    if (p === '/admin/shipped') return Response.json(await ship(db, b));
    if (p === '/admin/item') { // Add or change a Facebook listing, or set a price on a print.
      const url = b.url ? new URL(words(b.url, 'Link', 500)) : null; if (url && (url.protocol !== 'https:' || !/(^|\.)facebook\.com$/.test(url.hostname))) throw new Bad('The link must be an https facebook.com link.');
      if (b.photo && (b.photo.length > 700000 || !b.photo.startsWith('/9j/'))) throw new Bad('The photo must be a JPEG under 500 KB.');
      if (b.status != null && !['draft', 'live', 'sold'].includes(b.status)) throw new Bad('Status must be draft, live or sold.');
      if (b.id) { const r = await db.prepare('UPDATE items SET price_cents = COALESCE(?, price_cents), status = COALESCE(?, status) WHERE id = ? AND (? IS NOT \'live\' OR (COALESCE(?, price_cents) IS NOT NULL AND ' + MAY_SELL + ')) RETURNING id').bind(b.cents ? int(b.cents, 'Price') : null, b.status ?? null, String(b.id), b.status ?? null, b.cents ?? null).first(); if (!r) throw new Bad('Set a price, and say who designed it, before it goes live.'); resync(r.id); return Response.json(r) }
      if (!url) throw new Bad('Add the Facebook link.');
      const nid = 'fb-' + crypto.randomUUID().slice(0, 8);
      await db.prepare(`INSERT INTO items (id, kind, name, text, price_cents, stock, status, url, photo, created_at) VALUES (?, 'local', ?, ?, ?, 1, 'live', ?, ?, ?)`).bind(nid, words(b.name, 'Name', 100), String(b.text ?? '').slice(0, 300), int(b.cents, 'Price'), url.href, b.photo ?? null, now()).run();
      return Response.json({ id: nid });
    }
    if (p === '/admin/filament') { // A new spool: adds the plastic and logs what it cost.
      const color = words(b.color, 'Color', 30).toLowerCase(), g = int(b.grams, 'Grams'), c = int(b.cents, 'Cost');
      await db.batch([db.prepare('INSERT INTO filament (color, grams_left, cents_per_kg) VALUES (?1, ?2, ?3) ON CONFLICT (color) DO UPDATE SET grams_left = grams_left + ?2, cents_per_kg = ?3').bind(color, g, Math.round(c * 1000 / g)),
        db.prepare(`INSERT INTO ledger (at, kind, cents, note) VALUES (?, 'filament', ?, ?)`).bind(now(), -c, `${g} g ${color}`)]);
      return Response.json({ ok: true });
    }
    if (p === '/admin/expense') { await db.prepare(`INSERT INTO ledger (at, kind, cents, note) VALUES (?, 'expense', ?, ?)`).bind(now(), -int(b.cents, 'Cost'), words(b.note, 'What it was for', 200)).run(); return Response.json({ ok: true }) }
    if (p === '/admin/design') { const r = await setDesign(db, b); resync(String(b.id)); return Response.json(r) }
    if (p === '/admin/channel') return Response.json(await setChannel(db, b));
    if (p === '/admin/request') return Response.json(await moveRequest(db, String(b.id), b.action));
    if (p === '/admin/price') { // Works out a suggested price. Saves nothing.
      try { return Response.json(b.type === 'print' ? printPrice({ grams: b.grams, minutes: b.minutes, handsOnMin: b.hands_on || undefined, shipping: (await channel(db, 'site')).charge_cents }) : servicePrice({ kind: b.kind, hours: b.hours, rush: b.rush === 'yes', worth: b.cents ?? 0 })) }
      catch (e) { if (e instanceof RangeError) throw new Bad(e.message); throw e }
    }
    if (p === '/admin/stripe-sync') return Response.json(await syncCatalog(db, env, origin, { dry: b.dry === true, item: b.item ?? null }));
    if (p === '/admin/stripe-feed') return Response.json(await sendFeed(db, env, origin, { dry: b.dry === true }));
    if (p === '/admin/dismiss') { await dismiss(db, String(b.key)); return Response.json({ ok: true }) }
    if (p === '/admin/check') return Response.json(await runManager(db));
  }
  return new Response('Not found', { status: 404 });
}
