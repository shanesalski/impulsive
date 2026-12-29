// Suggested prices. Nothing here sets a price: the owner reads the suggestion and types the price in.
export const PRINT = { centsPerKg: 2000, machineHour: 25, laborHour: 2400, handsOnMin: 10, failRate: 0.08, packaging: 75, margin: 0.30, feePercent: 2.9, feeFixed: 30, minimum: 800 };
export const SERVICE = { hour: 6500, contingency: 0.15, rush: 1.25, valueShare: 0.10 };
/** Starting hours for each kind of job. Advice is one fixed session, so it gets no contingency. */
export const JOBS = {
  product: { name: 'Product design, one part', hours: 6 }, prototype: { name: 'Prototype', hours: 4, plus: 'printing' },
  software: { name: 'Small software tool', hours: 12 }, ai: { name: 'AI tool', hours: 16, plus: 'what the AI service charges' },
  advice: { name: 'Design advice, one session', hours: 1, fixed: true },
};
const up = (v, step) => Math.ceil(v / step - 1e-9) * step;
const amount = (v, what) => { const n = Number(v); if (!Number.isFinite(n) || n < 0) throw new RangeError(`${what} must be 0 or more.`); return n };

/** Cost plus margin, with the card fee taken into account. All money is in cents. Shipping is charged on top, but the card fee on it comes out of this price. */
export function printPrice({ grams, minutes, handsOnMin = PRINT.handsOnMin, centsPerKg = PRINT.centsPerKg, shipping = 0 }) {
  const p = PRINT, plastic = amount(grams, 'Grams') * centsPerKg / 1000, machine = amount(minutes, 'Minutes') / 60 * p.machineHour;
  const labor = amount(handsOnMin, 'Hands-on minutes') / 60 * p.laborHour;
  const cost = (plastic + machine) / (1 - p.failRate) + labor + p.packaging;
  const pct = p.feePercent / 100, price = (cost + p.feeFixed + amount(shipping, 'Shipping') * pct) / (1 - pct - p.margin);
  return { cents: Math.max(p.minimum, up(price, 50)), cost: Math.round(cost) };
}

/** Hours times rate, plus room for surprises and a rush charge. If the job's yearly worth to the client is known, a share of that is used when it is higher. */
export function servicePrice({ kind, hours, rush = false, worth = 0 }) {
  if (!Object.hasOwn(JOBS, kind)) throw new RangeError('Pick a kind of job.');
  const j = JOBS[kind], h = hours == null || hours === '' ? j.hours : amount(hours, 'Hours'), s = SERVICE;
  const byTime = h * s.hour * (j.fixed ? 1 : 1 + s.contingency) * (rush ? s.rush : 1);
  return { cents: up(Math.max(byTime, amount(worth, 'Worth') * s.valueShare), 500), hours: h, plus: j.plus ?? null };
}
