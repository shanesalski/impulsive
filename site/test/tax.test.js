import { test } from 'node:test'; import assert from 'node:assert/strict';
import { sessionForm, taxOn } from '../src/stripe.js';
const it = { id: 'wheel', name: 'Wheel', price_cents: 1000 }, site = { charge_cents: 895 };
test('sales tax stays off until STRIPE_TAX is on', () => {
  assert.equal(taxOn({}), false); assert.equal(taxOn({ STRIPE_TAX: 'off' }), false);
  const f = sessionForm(it, site, 'https://x.example', {});
  assert.equal(f.get('automatic_tax[enabled]'), null); assert.equal(f.get('line_items[0][price_data][tax_behavior]'), null);
});
test('with STRIPE_TAX on, Stripe adds tax on top of the item and shipping', () => {
  const f = sessionForm(it, site, 'https://x.example', { STRIPE_TAX: 'on' });
  assert.equal(f.get('automatic_tax[enabled]'), 'true');
  assert.equal(f.get('line_items[0][price_data][tax_behavior]'), 'exclusive');
  assert.equal(f.get('shipping_options[0][shipping_rate_data][tax_behavior]'), 'exclusive');
  assert.equal(f.get('line_items[0][price_data][unit_amount]'), '1000');
});
