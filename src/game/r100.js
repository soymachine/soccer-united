// r100.js — U65 (owner: "values 1–100 instead of 1–10"): the data and the engine keep 1..10 with ONE decimal
// (tenths), every screen shows tenths: 7.4 → "74". Pure.
/** A rating 1..10 as the 1–100 text the screens show ('-' when unknown). */
export const r100 = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(Math.round(10 * v)) : '-');
/** One decimal, kept in 1..10 (the unit of player attributes). */
export const tenth = (v) => { const x = Math.round(10 * v) / 10; return x < 1 ? 1 : x > 10 ? 10 : x; };
/** A player's potential on the same scale, never below what he is. */
export const potOf = (p) => Math.max(p.potential ?? 0, Math.round(10 * (p.ovr ?? 0)) / 10);
