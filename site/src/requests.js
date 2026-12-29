// Design requests. Strangers write these, so the text is only ever stored and shown. Nothing here acts on it or replies.
import { Bad, now } from './store.js';
import { servicePrice } from './pricing.js';
const KIND = { product: 'Product or part', prototype: 'Prototype', software: 'Tool or software', advice: 'Advice' };
const DUE = { none: 'No rush', month: 'Wants it in about a month', soon: 'Wants it within two weeks' };
const text = (v, what, min, max) => { const s = String(v ?? '').trim(); if (s.length < min || s.length > max) throw new Bad(`${what} is ${s.length < min ? 'missing or too short' : 'too long'}.`); return s };
const HOURLY = 30;

export async function addRequest(db, b) {
  if (b.website) return { ok: true }; // Only a bot fills in the hidden box.
  if (!Object.hasOwn(KIND, b.kind)) throw new Bad('Pick what kind of help you want.');
  if (!Object.hasOwn(DUE, b.due)) throw new Bad('Pick when you need it.');
  const what = text(b.what, 'The description', 20, 3000), name = text(b.name, 'Your name', 1, 80), email = text(b.email, 'Your email', 5, 200);
  if (/[\r\n]/.test(name) || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) throw new Bad('Check your name and email.');
  let link = null; if (b.link) { try { link = new URL(text(b.link, 'The link', 1, 500)) } catch { } if (!link || !/^https?:$/.test(link.protocol)) throw new Bad('The link must start with https://.') }
  const r = await db.prepare(`INSERT INTO requests (id, at, kind, due, what, link, name, email) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 WHERE (SELECT COUNT(*) FROM requests WHERE at > ?9) < ${HOURLY} RETURNING id`)
    .bind(crypto.randomUUID(), now(), b.kind, b.due, what, link?.href ?? null, name, email, new Date(Date.now() - 36e5).toISOString()).first();
  if (!r) throw new Bad('Too many requests right now. Try again in an hour.', 429);
  return { ok: true };
}

/** Sorts the open requests, soonest first, and drafts a reply for the owner to edit and send. */
export function sortRequests(rows) {
  const rank = { soon: 0, month: 1, none: 2 };
  return rows.sort((a, b) => rank[a.due] - rank[b.due] || a.at.localeCompare(b.at)).map(q => {
    const physical = q.kind === 'product' || q.kind === 'prototype', ask = [];
    if (physical && !/\d\s*(mm|cm|in\b|inch|"|ft|feet|foot)/i.test(q.what)) ask.push('Roughly how big should it be?');
    if (physical && !q.link) ask.push('Do you have a sketch or a photo you can send?');
    if (q.kind === 'software') ask.push('What do you use to do this job today?');
    if (q.kind === 'advice') ask.push('What have you tried so far?');
    const s = servicePrice({ kind: q.kind, rush: q.due === 'soon' });
    return { ...q, suggest_cents: s.cents, suggest_note: `${s.hours} h${q.due === 'soon' ? ', rush' : ''}${s.plus ? `, plus ${s.plus}` : ''}`, label: KIND[q.kind], due: DUE[q.due], next: ask.length ? `Ask: ${ask.join(' ')}` : 'Has the basics. Ready for a plan and a price.',
      draft: `Hi ${q.name},\n\nThanks for sending this over. I read your request.\n\n${ask.length ? `Before I plan it out:\n${ask.map(x => `- ${x}`).join('\n')}\n\n` : ''}` };
  });
}

export async function moveRequest(db, id, action) {
  if (action !== 'answered' && action !== 'delete') throw new Bad('Action must be answered or delete.');
  const r = action === 'delete' ? await db.prepare('DELETE FROM requests WHERE id = ? RETURNING id').bind(id).first()
    : await db.prepare(`UPDATE requests SET status = 'answered', answered_at = ? WHERE id = ? AND status = 'new' RETURNING id`).bind(now(), id).first();
  if (!r) throw new Bad('That request is not there any more.', 404);
  return { ok: true };
}
