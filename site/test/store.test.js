// Runs the real Worker with a real local D1 database and sends it pretend orders.
import { test, before, after } from 'node:test'; import assert from 'node:assert/strict'; import { spawn, execFileSync } from 'node:child_process'; import { createHmac, randomUUID } from 'node:crypto'; import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { createServer } from 'node:http';
const U = 'http://127.0.0.1:8799', KEY = 'test-key-test-key-test-key-test-key', SECRET = 'test-secret', dir = mkdtempSync(join(tmpdir(), 'store-')), W = 'node_modules/.bin/wrangler', env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
let dev, asked = [];
const fake = createServer((q, r) => { let b = ''; q.on('data', d => b += d).on('end', () => { asked.push({ auth: q.headers.authorization, f: new URLSearchParams(b) }); r.end(JSON.stringify({ url: 'https://checkout.stripe.com/pretend' })) }) });
const stripe = async (type, object, { t = Math.floor(Date.now() / 1000), secret = 'whsec_test', id = 'evt_' + randomUUID(), livemode = true } = {}) => { const raw = JSON.stringify({ id, type, livemode, data: { object } }), r = await fetch(`${U}/hooks/stripe`, { method: 'POST', body: raw, headers: { 'stripe-signature': `t=${t},v0=00,v1=${createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')}` } }); return { s: r.status, ...(r.status === 401 ? {} : await r.json()) } };
const paid = (pi, x = {}) => ({ payment_intent: pi, payment_status: 'paid', currency: 'usd', amount_total: 3100, total_details: { amount_tax: 0, amount_shipping: 700 }, customer_details: { email: 'buyer@example.com' }, metadata: { store: 'impulsive', item: 'wheel' }, ...x });
const buy = (item, origin = U, x = {}) => fetch(`${U}/api/checkout`, { method: 'POST', headers: { origin }, body: JSON.stringify({ item, price: 2400, shipping: 895, ...x }) });
const sql = q => JSON.parse(execFileSync(W, ['d1', 'execute', 'impulsive-store', '--local', '--persist-to', dir, '--json', '--command', q], { env }))[0].results;
const adm = async (p, b, key = KEY) => { const r = await fetch(`${U}/admin/${p}`, { method: b ? 'POST' : 'GET', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: b && JSON.stringify(b) }); return { s: r.status, ...(await r.json()) } };
const hook = async (topic, body, { wid = randomUUID(), secret = SECRET } = {}) => { const raw = JSON.stringify(body), r = await fetch(`${U}/hooks/shopify`, { method: 'POST', body: raw, headers: { 'x-shopify-topic': topic, 'x-shopify-webhook-id': wid, 'x-shopify-hmac-sha256': createHmac('sha256', secret).update(raw).digest('base64') } }); return { s: r.status, ...(r.status === 401 ? {} : await r.json()) } };
const order = (n, qty = 1, sku = 'wheel') => ({ id: n, name: `#${n}`, currency: 'USD', total_price: '32.99', total_tax: '1.99', total_shipping_price_set: { shop_money: { amount: '7.00' } }, email: 'buyer@example.com', shipping_address: { name: 'Pretend Buyer' }, line_items: [{ sku, quantity: qty }] });
const finish = async (id, x = {}) => { assert.equal((await adm('job', { id, action: 'start', bed_clear: true })).s, 200); return adm('job', { id, action: 'done', ...x }) };
before(async () => {
  await new Promise(r => fake.listen(8797, '127.0.0.1', r));
  execFileSync(W, ['d1', 'migrations', 'apply', 'impulsive-store', '--local', '--persist-to', dir], { env });
  dev = spawn(W, ['dev', '--port', '8799', '--ip', '127.0.0.1', '--persist-to', dir, '--test-scheduled', '--var', `ADMIN_TOKEN:${KEY}`, '--var', `SHOPIFY_SECRET:${SECRET}`, '--var', 'STRIPE_KEY:rk_test_pretend', '--var', 'STRIPE_HOOK_SECRET:whsec_test', '--var', 'STRIPE_API:http://127.0.0.1:8797'], { env, detached: true, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${U}/api/items`)).ok) return } catch { } await new Promise(r => setTimeout(r, 500)) } throw Error('dev server did not start');
});
after(() => { fake.close(); try { process.kill(-dev.pid) } catch { } });

test('a wrong key or a forged order is refused', async () => {
  assert.equal((await adm('overview', null, 'nope')).s, 401); assert.equal((await hook('orders/paid', order(1), { secret: 'wrong' })).s, 401);
  assert.equal((await adm('overview')).orders.length, 0);
});
test('a paid order lands in orders, print queue and money, once', async () => {
  const wid = randomUUID(); assert.ok((await hook('orders/paid', order(1001), { wid })).order);
  assert.equal((await hook('orders/paid', order(1001), { wid })).duplicate, true); assert.equal((await hook('orders/paid', order(1001))).duplicate, true);
  const o = await adm('overview'); assert.equal(o.jobs.length, 1); assert.equal(o.jobs[0].status, 'queued');
  assert.deepEqual(Object.fromEntries(o.money.map(m => [m.kind, m.cents])), { sale: 2400, shipping: 700, sales_tax: 199, fee: -126 });
  assert.doesNotMatch(JSON.stringify([sql('SELECT * FROM orders'), sql('SELECT * FROM order_lines'), sql('SELECT * FROM ledger')]), /buyer@example|Pretend/);
});
test('a print needs a clear bed, runs one at a time, and uses up plastic once', async () => {
  await adm('filament', { color: 'Black', grams: 1000, cents: 2000 }); await adm('filament', { color: 'red', grams: 1000, cents: 2000 });
  const a = (await adm('overview')).jobs[0].id, b = (await adm('print-ahead', { item: 'risers', qty: 2 })).id;
  assert.equal((await adm('job', { id: a, action: 'start' })).s, 400); assert.equal((await adm('job', { id: a, action: 'start', bed_clear: true })).s, 200);
  assert.equal((await adm('job', { id: b, action: 'start', bed_clear: true })).s, 409);
  const id = (await adm('overview')).orders[0].id; assert.equal((await adm('shipped', { id, card: true, postage_cents: 750 })).s, 409);
  const two = await Promise.all([1, 2].map(() => adm('job', { id: a, action: 'done', grams: 27.93, minutes: 150 }))); assert.ok(two.some(r => r.s === 200));
  const o = await adm('overview'); assert.equal(o.filament.find(f => f.color === 'black').grams_left.toFixed(2), '981.60'); assert.equal(o.items.find(i => i.id === 'wheel').stock, 0);
  assert.equal((await adm('shipped', { id })).s, 400); assert.equal((await adm('shipped', { id, card: true })).s, 400); assert.equal((await adm('shipped', { id, card: true, postage_cents: 750 })).s, 200);
  assert.equal((await adm('overview')).money.find(m => m.kind === 'postage').cents, -750);
  await finish(b); assert.equal((await adm('overview')).items.find(i => i.id === 'risers').stock, 2);
});
test('stock is used before printing, and only the rest is queued', async () => {
  await hook('orders/paid', order(1002, 3, 'risers')); const o = await adm('overview');
  assert.equal(o.items.find(i => i.id === 'risers').stock, 0); assert.equal(o.jobs.length, 1); assert.equal(o.jobs[0].qty, 1);
});
test('a failed print goes back in the queue', async () => {
  const id = (await adm('overview')).jobs[0].id; await adm('job', { id, action: 'start', bed_clear: true }); await adm('job', { id, action: 'failed', grams: 3 });
  const { jobs } = await adm('overview'); assert.equal(jobs.length, 1); assert.notEqual(jobs[0].id, id);
});
test('cancel clears the queue and a refund lowers the money', async () => {
  await hook('orders/cancelled', { id: 1002 }); await hook('refunds/create', { order_id: 1002, transactions: [{ kind: 'refund', status: 'success', amount: '32.99' }] });
  const o = await adm('overview'); assert.equal(o.jobs.length, 0); assert.equal(o.money.find(m => m.kind === 'refund').cents, -3299);
});
test('an unknown item is flagged, not lost', async () => { await hook('orders/paid', order(1003, 1, 'mystery')); const o = await adm('overview'); assert.ok(o.notes.some(n => n.kind === 'problem' && /mystery/.test(n.text))); assert.ok(o.orders.some(x => x.label === '#1003')) });
test('a Facebook listing shows on the site and flips to sold', async () => {
  assert.equal((await adm('item', { name: 'Bad', cents: 100, url: 'https://evil.example/facebook.com' })).s, 400);
  const { id } = await adm('item', { name: 'Pretend desk', cents: 4000, url: 'https://www.facebook.com/marketplace/item/1' }), site = async () => (await (await fetch(`${U}/api/items`)).json()).find(i => i.id === id);
  assert.equal((await site()).status, 'live'); const ref = randomUUID(), sale = { item: id, cents: 3500, ref, channel: 'facebook_shipped', ship: 'me', ship_cents: 900 };
  assert.equal((await adm('sale', { ...sale, channel: 'site' })).s, 400); assert.equal((await adm('sale', { ...sale, ship_cents: 0 })).s, 400);
  const was = Object.fromEntries((await adm('overview')).money.map(m => [m.kind, m.cents]));
  assert.ok((await adm('sale', sale)).order); assert.equal((await adm('sale', sale)).duplicate, true);
  const now = Object.fromEntries((await adm('overview')).money.map(m => [m.kind, m.cents])); assert.equal(now.fee - was.fee, -350); assert.equal(now.postage - (was.postage ?? 0), -900);
  assert.equal((await site()).status, 'sold');
});
test('a print cannot go live without a price', async () => { assert.equal((await adm('item', { id: 'wheel', status: 'live' })).s, 400); assert.equal((await adm('item', { id: 'wheel', status: 'live', cents: 2400 })).s, 200) });
test('checkout uses our price, not the one the browser sends', async () => {
  assert.equal((await buy('risers')).status, 404); assert.equal((await buy('wheel', 'https://evil.example')).status, 403); assert.equal((await buy('wheel', U, { price: 1 })).status, 409);
  const page = await (await fetch(`${U}/api/buy?item=wheel`)).json(); assert.equal(page.designer, 'Knurbine'); assert.equal(page.shipping, 895);
  assert.equal((await adm('item', { id: 'risers', status: 'live', cents: 900 })).s, 400);
  assert.equal((await adm('design', { id: 'risers', design: 'other', designer: 'A', design_url: 'https://x.example', license: 'CC BY-NC 4.0', changes: 'none' })).s, 400);
  assert.equal((await (await buy('wheel')).json()).url, 'https://checkout.stripe.com/pretend'); assert.equal(asked.length, 1);
  const { f, auth } = asked[0]; assert.equal(auth, 'Bearer rk_test_pretend'); assert.equal(f.get('line_items[0][price_data][unit_amount]'), '2400'); assert.equal(f.get('metadata[store]'), 'impulsive'); assert.match(f.get('line_items[0][price_data][product_data][description]'), /Knurbine.*CC BY 4.0/); assert.equal(f.get('shipping_options[0][shipping_rate_data][fixed_amount][amount]'), '895'); assert.match(f.get('success_url'), /thanks\.html\?session_id=\{CHECKOUT_SESSION_ID\}/);
  assert.equal((await fetch(`${U}/api/paid?session_id=nope`)).status, 404);
});
test('a Stripe payment is queued once, and other sales in the same account are ignored', async () => {
  const before = await adm('overview'), jobs = async () => (await adm('overview')).jobs.length;
  assert.equal((await stripe('checkout.session.completed', paid('pi_a'), { secret: 'wrong' })).s, 401); assert.equal((await stripe('checkout.session.completed', paid('pi_a'), { t: 1 })).s, 401);
  assert.ok((await stripe('checkout.session.completed', paid('pi_x', { metadata: {} }))).ignored); assert.ok((await stripe('checkout.session.completed', paid('pi_a', { payment_status: 'unpaid' }))).ignored); assert.ok((await stripe('checkout.session.completed', paid('pi_a'), { livemode: false })).ignored);
  assert.equal(await jobs(), before.jobs.length);
  assert.ok((await stripe('checkout.session.completed', paid('pi_a'))).order); assert.equal((await stripe('checkout.session.async_payment_succeeded', paid('pi_a'))).duplicate, true);
  assert.equal(await jobs(), before.jobs.length + 1); assert.doesNotMatch(JSON.stringify(sql('SELECT * FROM orders')), /buyer@example/);
});
test('Stripe refunds count once, and a full one stops the print', async () => {
  const back = () => sql(`SELECT SUM(cents) c FROM ledger WHERE note LIKE 'Refund%' AND order_id = (SELECT id FROM orders WHERE external_id = 'pi_a')`)[0].c, n = (await adm('overview')).jobs.length, re = (id, amount, status = 'succeeded', payment_intent = 'pi_a') => ({ id, amount, status, payment_intent });
  assert.ok((await stripe('refund.created', re('re_0', 500, 'succeeded', 'pi_other'))).ignored); assert.ok((await stripe('refund.created', re('re_1', 1000, 'pending'))).ignored);
  assert.ok((await stripe('refund.updated', re('re_1', 1000))).ok); assert.equal((await stripe('refund.updated', re('re_1', 1000))).duplicate, true); assert.equal(back(), -1000); assert.equal((await adm('overview')).jobs.length, n);
  assert.ok((await stripe('refund.created', re('re_2', 2100))).ok); assert.equal(back(), -3100); assert.equal((await adm('overview')).jobs.length, n - 1);
  assert.ok((await stripe('refund.failed', re('re_2', 2100, 'failed'))).ok); assert.equal(back(), -1000);
});
test('a design request is checked, sorted, answered and cleaned up', async () => {
  const send = async (x = {}, origin = U) => { const r = await fetch(`${U}/api/request`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'product', due: 'none', name: 'Pretend Person', email: 'person@example.com', what: 'A hook for my bike helmet by the door', ...x }) }); return r.status };
  for (const bad of [{ what: 'short' }, { email: 'nope' }, { email: 'a@b.co,c@d.co' }, { kind: '__proto__' }, { link: 'javascript:alert(1)' }]) assert.equal(await send(bad), 400);
  assert.equal(await send({}, 'https://evil.example'), 403); assert.equal(await send({ website: 'x' }), 200); assert.equal((await adm('overview')).requests.length, 0);
  assert.equal(await send(), 200); assert.equal(await send({ due: 'soon', what: 'A 40 mm knob for my old radio, please', link: 'https://example.com/a.jpg' }), 200);
  let { requests: q } = await adm('overview'); assert.equal(q.length, 2); assert.match(q[0].next, /Has the basics/); assert.match(q[1].next, /how big/);
  assert.equal((await fetch(`${U}/admin/overview`)).status, 401); assert.doesNotMatch(await (await fetch(`${U}/api/items`)).text(), /person@example/);
  sql(`UPDATE requests SET at = '2026-01-01T00:00:00Z' WHERE due = 'none'`); await adm('check', {}); assert.ok((await adm('overview')).notes.some(n => n.key === 'requests' && !/Pretend/.test(n.text)));
  assert.equal((await adm('request', { id: q[1].id, action: 'answered' })).s, 200); assert.equal((await adm('request', { id: q[0].id, action: 'delete' })).s, 200); assert.equal((await adm('request', { id: q[0].id, action: 'delete' })).s, 404);
  sql(`UPDATE requests SET answered_at = '2026-01-01T00:00:00Z'`); await adm('check', {}); assert.equal(sql('SELECT COUNT(*) n FROM requests')[0].n, 0); assert.ok(!(await adm('overview')).notes.some(n => n.key === 'requests'));
  for (let i = 0; i < 30; i++) await send(); assert.equal(await send(), 429); sql('DELETE FROM requests');
});
test('the manager learns real print times, warns early, and goes quiet when dismissed', async () => {
  const { id } = await adm('print-ahead', { item: 'wheel', qty: 1 }); await finish(id, { grams: 28, minutes: 160 }); await adm('check', {});
  assert.equal(sql(`SELECT minutes FROM items WHERE id = 'wheel'`)[0].minutes, 155); assert.ok((await adm('overview')).lessons.some(l => /155 minutes, not 128/.test(l.text)));
  await adm('print-ahead', { item: 'wheel', qty: 60 }); await adm('check', {}); let { notes } = await adm('overview'); const n = notes.find(n => n.key === 'short:black'); assert.ok(n);
  await adm('dismiss', { key: n.key }); await adm('check', {}); ({ notes } = await adm('overview')); assert.ok(!notes.some(x => x.key === n.key));
});
test('the morning check runs on its schedule', async () => { assert.equal((await fetch(`${U}/__scheduled?cron=0+13+*+*+*`)).status, 200) });
test('the back office suggests prices without saving them', async () => {
  assert.ok((await adm('overview')).items.find(i => i.id === 'wheel').suggest_cents >= 800);
  assert.equal((await adm('price', { type: 'service', kind: 'advice' })).cents, 6500);
  assert.equal((await adm('price', { type: 'print', grams: -1, minutes: 5 })).s, 400);
});

test('every item has a type, for the back office and the site', async () => {
  const types = Object.fromEntries((await adm('overview')).items.map(i => [i.id, i.type]));
  assert.equal(types.wheel, 'printed'); assert.equal(types['data-mask'], 'digital'); assert.ok(Object.values(types).every(t => ['digital', 'printed', 'pickup', 'linkout'].includes(t)));
  assert.equal((await adm('item', { name: 'Pretend chair', url: 'https://www.facebook.com/marketplace/item/1', cents: 1500 })).s, 200);
  const live = await (await fetch(`${U}/api/items`)).json();
  assert.equal(live.find(i => i.name === 'Pretend chair').type, 'pickup'); assert.equal(live.find(i => i.id === 'data-mask').type, 'digital'); assert.ok(!live.some(i => i.id === 'price-check'));
});
