import { test } from 'node:test'; import assert from 'node:assert/strict';
import { printPrice, servicePrice } from '../src/pricing.js';
test('print prices cover cost, fee and margin, and round up', () => {
  const r = printPrice({ grams: 27.93, minutes: 128, shipping: 895 });
  assert.equal(r.cents, 1000); assert.ok(r.cents - r.cost - r.cents * 0.029 - 30 - 895 * 0.029 >= r.cents * 0.3);
  assert.equal(printPrice({ grams: 1, minutes: 1, handsOnMin: 0 }).cents, 800);
  assert.throws(() => printPrice({ grams: -1, minutes: 5 }), RangeError);
});
test('service prices follow hours, rush and worth', () => {
  assert.equal(servicePrice({ kind: 'advice' }).cents, 6500); assert.equal(servicePrice({ kind: 'product' }).cents, 45000);
  assert.equal(servicePrice({ kind: 'software' }).cents, 90000); assert.equal(servicePrice({ kind: 'software', rush: true }).cents, 112500);
  assert.equal(servicePrice({ kind: 'software', worth: 2000000 }).cents, 200000); assert.throws(() => servicePrice({ kind: 'x' }), RangeError);
});
