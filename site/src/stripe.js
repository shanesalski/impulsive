// Stripe checkout. The card page is Stripe's own, so card numbers never touch this site.
// Anything not marked store=impulsive is ignored.
import { Bad, note, now, takeOrder } from './store.js';
import { channel, credit, fee, LICENSES, MAY_SELL } from './selling.js';
import { keyIsLive } from './catalog.js';
const enc = new TextEncoder(), STORE = 'impulsive';

/** Checkout stays off until the key and the webhook secret are set. The shipping price is in the channels table. */
export const ready = env => !!(env.STRIPE_KEY && env.STRIPE_HOOK_SECRET);
/** Sales tax is worked out by Stripe Tax, only once STRIPE_TAX is "on". Turn it on only after Stripe Tax is set up in the Stripe account
 *  (origin address and the states where the store is registered). Stripe charges 0.5% of each order where it adds tax. */
export const taxOn = env => env.STRIPE_TAX === 'on';

async function live(db, item) {
  const [a, b] = await db.batch([
    db.prepare(`SELECT id, name, text, price_cents, stock, image, design, designer, design_url, license, changes, stripe_price, stripe_price_cents, stripe_live FROM items WHERE id = ? AND kind = 'print' AND status = 'live' AND price_cents IS NOT NULL AND ${MAY_SELL}`).bind(String(item)),
    db.prepare(`SELECT * FROM channels WHERE id = 'site'`)]);
  if (!a.results[0]) throw new Bad('That item is not for sale.', 404);
  return { it: a.results[0], site: b.results[0] };
}

/** What the payment page shows before the buyer goes to Stripe. */
export async function forSale(db, env, item) {
  const { it, site } = await live(db, item);
  return { id: it.id, name: it.name, text: it.text, price: it.price_cents, shipping: site.charge_cents, tax: taxOn(env), in_stock: it.stock > 0, image: it.image, designer: it.designer, design_url: it.design_url, license: it.license, license_url: LICENSES[it.license] ?? null, changes: it.changes, open: ready(env) };
}

async function ask(env, path, body) {
  const r = await fetch(`${env.STRIPE_API ?? 'https://api.stripe.com'}/v1/checkout/sessions${path}`, { method: body ? 'POST' : 'GET', body, headers: { authorization: `Bearer ${env.STRIPE_KEY}` } });
  const s = await r.json().catch(() => ({}));
  if (!r.ok) console.error('Stripe said no', r.status, s.error?.code, s.error?.message);
  return r.ok ? s : null;
}

/** True when the item's saved Stripe price can be used: same amount as today's price, and made with a key in the same mode as the checkout key. */
export const savedPrice = (it, env) => !!it.stripe_price && it.stripe_price_cents === it.price_cents && !!it.stripe_live === keyIsLive(env.STRIPE_KEY);

/** The form sent to Stripe for one item. Prices are tax-exclusive: tax, when on, is added on top at Stripe's page.
 *  Uses the item's saved catalog price when it can, so the sale shows under the product in Stripe. Otherwise, or with inline=true, it sends the price itself as before. */
export function sessionForm(it, site, origin, env, inline = false) {
  const f = new URLSearchParams({
    mode: 'payment', success_url: `${origin}/thanks.html?session_id={CHECKOUT_SESSION_ID}`, cancel_url: `${origin}/checkout.html?item=${it.id}`,
    'line_items[0][quantity]': '1',
    'shipping_address_collection[allowed_countries][0]': 'US',
    'shipping_options[0][shipping_rate_data][type]': 'fixed_amount', 'shipping_options[0][shipping_rate_data][display_name]': site.charge_cents ? 'Shipping' : 'Free shipping',
    'shipping_options[0][shipping_rate_data][fixed_amount][amount]': site.charge_cents, 'shipping_options[0][shipping_rate_data][fixed_amount][currency]': 'usd',
    'metadata[store]': STORE, 'metadata[item]': it.id, 'payment_intent_data[metadata][store]': STORE,
  });
  const saved = !inline && savedPrice(it, env);
  if (saved) f.set('line_items[0][price]', it.stripe_price); // The saved price is already tax-exclusive.
  else {
    f.set('line_items[0][price_data][currency]', 'usd'); f.set('line_items[0][price_data][unit_amount]', it.price_cents); f.set('line_items[0][price_data][product_data][name]', it.name);
    if (credit(it)) f.set('line_items[0][price_data][product_data][description]', credit(it));
    if (it.image && origin.startsWith('https:')) f.set('line_items[0][price_data][product_data][images][0]', `${origin}/${it.image}`);
  }
  if (taxOn(env)) {
    f.set('automatic_tax[enabled]', 'true');
    if (!saved) f.set('line_items[0][price_data][tax_behavior]', 'exclusive');
    f.set('shipping_options[0][shipping_rate_data][tax_behavior]', 'exclusive');
  }
  return f;
}

export async function checkout(db, env, origin, b) {
  if (!ready(env)) throw new Bad('Checkout is not open yet.', 503);
  const { it, site } = await live(db, b.item);
  // The buyer sees both prices before paying. If either changed since, show the new ones first.
  if (b.price !== it.price_cents || b.shipping !== site.charge_cents) throw new Bad('The price just changed. Reload the page to see the new one.', 409);
  // If Stripe won't take the saved price (archived, or the key can't read it), sell the same item the old way rather than lose the sale.
  let s = await ask(env, '', sessionForm(it, site, origin, env));
  if (!s?.url && savedPrice(it, env)) s = await ask(env, '', sessionForm(it, site, origin, env, true));
  if (!s?.url) throw new Bad('Checkout is not working right now. Try again soon.', 502);
  return { url: s.url };
}

/** The thank-you page asks Stripe if the payment went through. Orders are made by the webhook, never by this page. */
export async function paidOrder(db, env, id) {
  if (!ready(env) || !/^cs_(test|live)_[A-Za-z0-9]{1,200}$/.test(id ?? '')) throw new Bad('No order found.', 404);
  const s = await ask(env, `/${id}`);
  if (s?.metadata?.store !== STORE) throw new Bad('No order found.', 404);
  const it = await db.prepare('SELECT name FROM items WHERE id = ?').bind(String(s.metadata.item)).first();
  return { paid: s.payment_status === 'paid', name: it?.name ?? 'Your order', total: s.amount_total };
}

async function signed(raw, header, secret) {
  const parts = (header ?? '').split(',').map(x => x.split('=')), t = parts.find(([k]) => k === 't')?.[1];
  if (!t || !(Math.abs(Date.now() / 1000 - Number(t)) <= 300)) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']), body = enc.encode(`${t}.${raw}`);
  for (const [k, v] of parts) if (k === 'v1' && /^[0-9a-f]{64}$/.test(v ?? '') && await crypto.subtle.verify('HMAC', key, Uint8Array.from(v.match(/../g), h => parseInt(h, 16)), body)) return true;
  return false;
}

export async function stripeHook(req, db, env) {
  if (!env.STRIPE_HOOK_SECRET) return new Response('Not set up', { status: 500 });
  const raw = await req.text();
  if (!await signed(raw, req.headers.get('stripe-signature'), env.STRIPE_HOOK_SECRET)) return new Response('Bad signature', { status: 401 });
  const e = JSON.parse(raw), o = e.data.object, skip = why => Response.json({ ignored: why });
  if (!e.livemode && env.COUNT_TEST_ORDERS !== '1') return skip('test mode');

  if (e.type === 'checkout.session.completed' || e.type === 'checkout.session.async_payment_succeeded') {
    if (o.metadata?.store !== STORE) return skip('not from this store');
    if (o.payment_status !== 'paid') return skip('not paid yet');
    if (o.currency !== 'usd') throw new Bad(`Only US dollars are set up, not ${o.currency}.`, 422);
    const total = o.amount_total, pay = typeof o.payment_intent === 'string' ? o.payment_intent : o.payment_intent.id;
    return Response.json(await takeOrder(db, {
      hook: e.id, source: 'stripe', external: pay, label: `Stripe ${pay.slice(-6)}`, total, tax: o.total_details?.amount_tax ?? 0, shipping: o.total_details?.amount_shipping ?? 0,
      fee: fee(await channel(db, 'site'), total), lines: [{ item: o.metadata.item, qty: 1 }],
    }));
  }
  if (e.type.startsWith('refund.')) return Response.json(await stripeRefund(db, o));
  return skip(e.type);
}

/** Counted once per refund, however many events Stripe sends about it. A full refund also takes waiting prints off the queue. */
async function stripeRefund(db, r) {
  const at = now(), ord = await db.prepare(`SELECT id, label, total_cents FROM orders WHERE source = 'stripe' AND external_id = ?`).bind(String(r.payment_intent)).first();
  if (!ord) return { ignored: 'not from this store' };
  const usd = `$${(r.amount / 100).toFixed(2)}`, paid = `refund:${r.id}`, q = [];
  if (r.status === 'succeeded') q.push(
    db.prepare(`INSERT INTO hooks VALUES (?, 'refund', ?)`).bind(paid, at),
    db.prepare(`INSERT INTO ledger (at, kind, cents, order_id, note) VALUES (?, 'refund', ?, ?, 'Refund made in Stripe')`).bind(at, -r.amount, ord.id),
    db.prepare(`UPDATE print_jobs SET status = 'cancelled', updated_at = ?1 WHERE order_id = ?2 AND status = 'queued' AND ?3 <= -(SELECT SUM(cents) FROM ledger WHERE order_id = ?2 AND kind = 'refund')`).bind(at, ord.id, ord.total_cents),
    db.prepare(`UPDATE orders SET status = 'cancelled' WHERE id = ?1 AND status = 'open' AND total_cents <= -(SELECT SUM(cents) FROM ledger WHERE order_id = ?1 AND kind = 'refund')`).bind(ord.id),
    note(db, paid, 'info', `${usd} was refunded for ${ord.label}. If the item came back or was never sent, add it to stock.`));
  else if (r.status === 'failed' && await db.prepare('SELECT 1 FROM hooks WHERE id = ?').bind(paid).first()) q.push(
    db.prepare(`INSERT INTO hooks VALUES (?, 'refund', ?)`).bind(`failed-${paid}`, at),
    db.prepare(`INSERT INTO ledger (at, kind, cents, order_id, note) VALUES (?, 'refund', ?, ?, 'Refund failed, money came back')`).bind(at, r.amount, ord.id),
    note(db, paid, 'problem', `The ${usd} refund for ${ord.label} failed. The buyer has not been paid back.`));
  else return { ignored: r.status };
  try { await db.batch(q) } catch (e) { if (/UNIQUE/.test(e.message)) return { duplicate: true }; throw e }
  return { ok: true };
}
