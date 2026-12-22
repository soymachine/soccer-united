// manager/deals.js — U79: how a transfer is paid. A purchase can be paid in one, two or three summers and carry one
// extra: a share of the next sale, or a bonus once he has played. A sale can bring cash, two payments that add up
// to more, or a little less cash with a share of the next sale. A save without c.deals has none (all cash).
//
//   c.deals = { owe: [{ id, to, amt, y }], due: [{ id, from, amt, y }], bon: { [id]: { to, amt, need, n } },
//               out: { [id]: { to, pct } }   (we owe `pct` % of his next sale to `to`),
//               own: { [id]: pct } }         (we get `pct` % when his new club sells him)
//
//   BUY_PAY / BUY_EXTRA / SELL_HOW         the choices
//   worthOf(fee, how, value)               what an offer is worth to the seller, in cash
//   feeFor(worth, how, value)              the fee that is worth that much
//   nowOf(fee, how) → the first payment    laterOf(fee, how) → [amounts by summer]
//   dealBought / dealSold                  write a finished deal down        cutOf(c, id, fee) the share we owe on a sale
//   dealsAfterMatch(c, ids) → [bonuses]    dealsMoves(c, txs) → [shares]     dealsNewSeason(n, prev) → { pay, get }

import { MKT } from './transfer.js';

export const BUY_PAY = Object.freeze([{ n: 1, name: 'ALL NOW', k: 1 }, { n: 2, name: '2 SUMMERS', k: 0.94 }, { n: 3, name: '3 SUMMERS', k: 0.88 }]);
export const BUY_EXTRA = Object.freeze([
  { name: 'NO EXTRA' }, { name: '10% RESALE', pct: 10 }, { name: '20% RESALE', pct: 20 }, { name: '20 GAMES', bonus: 0.15, need: 20 },
]);
export const SELL_HOW = Object.freeze([
  { name: 'ALL NOW', k: 1, text: 'THE WHOLE FEE TODAY' },
  { name: '2 SUMMERS', k: 1.1, n: 2, text: 'HALF NOW, HALF NEXT SUMMER: 10% MORE' },
  { name: '20% RESALE', k: 0.9, pct: 20, text: '10% LESS NOW, 20% OF HIS NEXT SALE' },
]);
const RESALE_K = 0.35, BONUS_K = 0.6;      // what a promise is worth to a seller today
const round = (x) => Math.round(x / MKT.priceRound) * MKT.priceRound;
const cash = { pay: 0, extra: 0 };
const norm = (h) => ({ pay: Math.max(0, Math.min(2, h?.pay | 0)), extra: Math.max(0, Math.min(3, h?.extra | 0)) });

export const bonusOf = (value, how) => { const E = BUY_EXTRA[norm(how).extra]; return E.bonus ? Math.max(MKT.priceMin, round(E.bonus * value)) : 0; };
const extraWorth = (how, value) => { const E = BUY_EXTRA[how.extra]; return E.pct ? RESALE_K * E.pct / 100 * value : E.bonus ? BONUS_K * bonusOf(value, how) : 0; };
export function worthOf(fee, how = cash, value = 0) { const h = norm(how); return Math.round(fee * BUY_PAY[h.pay].k + extraWorth(h, value)); }
export function feeFor(worth, how = cash, value = 0) {
  const h = norm(how);
  if (!h.pay && !h.extra) return worth;
  return Math.max(MKT.priceMin, Math.ceil((worth - extraWorth(h, value)) / BUY_PAY[h.pay].k / MKT.priceRound) * MKT.priceRound);
}
/** Today's payment and the later ones (whole thousands; they add up to the fee). */
export function nowOf(fee, how) { const n = BUY_PAY[norm(how).pay].n; return n === 1 ? fee : fee - (n - 1) * Math.floor(fee / n); }
export function laterOf(fee, how) { const n = BUY_PAY[norm(how).pay].n; return Array.from({ length: n - 1 }, () => Math.floor(fee / n)); }

export const dealsOf = (c) => c.deals || (c.deals = { owe: [], due: [], bon: {}, out: {}, own: {} });
export function dealBought(c, { id, from, fee, how, value }) {
  const h = norm(how), E = BUY_EXTRA[h.extra];
  if (c.deals) { delete c.deals.own[id]; delete c.deals.out[id]; delete c.deals.bon[id]; }   // a man who comes back starts afresh
  if (!from || (!h.pay && !h.extra)) return;
  const D = dealsOf(c);
  laterOf(fee, h).forEach((amt, i) => D.owe.push({ id, to: from, amt, y: c.year + 1 + i }));
  if (E.pct) D.out[id] = { to: from, pct: E.pct };
  if (E.bonus) D.bon[id] = { to: from, amt: bonusOf(value, h), need: E.need, n: 0 };
}
/** The share of a sale we promised to his old club. */
export function cutOf(c, id, fee) { const o = c.deals?.out[id]; return o ? Math.round(fee * o.pct / 100) : 0; }
/** What a sale brings: { now, later, total, pct }. */
export function saleSplit(fee, i = 0) {
  const S = SELL_HOW[i] || SELL_HOW[0], total = i ? round(fee * S.k) : fee, later = S.n ? Math.floor(total / 2) : 0;
  return { now: total - later, later, total, pct: S.pct || 0 };
}
export function dealSold(c, { id, to, split }) {
  if (c.deals) { delete c.deals.out[id]; delete c.deals.bon[id]; delete c.deals.own[id]; }
  if (split.later) dealsOf(c).due.push({ id, from: to, amt: split.later, y: c.year + 1 });
  if (split.pct) dealsOf(c).own[id] = split.pct;
}
/** After a match with the players `ids`: the bonuses that fall due. → [{ id, to, amt }] */
export function dealsAfterMatch(c, ids) {
  const out = [];
  if (!c.deals) return out;
  for (const id of ids) {
    const b = c.deals.bon[id];
    if (b && ++b.n >= b.need) { delete c.deals.bon[id]; out.push({ id, to: b.to, amt: b.amt }); }
  }
  return out;
}
/** The moves of the other clubs: our share of a resale. A loan does not count. → [{ id, amt, from, to }] */
export function dealsMoves(c, txs) {
  const out = [];
  if (!c.deals) return out;
  for (const t of txs || []) {
    const pct = c.deals.own[t.id];
    if (!pct || t.t === 'loan' || !t.from || t.from === c.user.club) continue;
    delete c.deals.own[t.id];
    if (t.fee > 0) out.push({ id: t.id, amt: Math.round(t.fee * pct / 100), from: t.from, to: t.to });
  }
  return out;
}
/** Into season `n`: what falls due this summer. → { pay, get } (totals) */
export function dealsNewSeason(n, prev) {
  if (!prev) return { pay: 0, get: 0 };
  const D = n.deals = structuredClone(prev), sum = (l) => l.filter((x) => x.y <= n.year).reduce((s, x) => s + x.amt, 0);
  const r = { pay: sum(D.owe), get: sum(D.due) };
  D.owe = D.owe.filter((x) => x.y > n.year); D.due = D.due.filter((x) => x.y > n.year);
  return r;
}
/** What is still to pay and to come: { owe, due, bonus }. */
export function dealsTotal(c) {
  const s = (l) => (l || []).reduce((t, x) => t + x.amt, 0);
  return { owe: s(c.deals?.owe), due: s(c.deals?.due), bonus: s(Object.values(c.deals?.bon || {})) };
}
