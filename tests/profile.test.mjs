// profile.test.mjs — U1 scale profiles (D-U1-1): default (worldScale 1.5,
// pitchScale 3/2 since U10, 4/3 before) vs legacy (the locked B1–B3 look), tuning mirrors, live
// bindings, codec range on the bigger pitch, formation scaling.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as P from '../src/game/pitch.js';
import { KEY_MIN, KEY_MAX, depthKey } from '../src/engine/render/projection.js';
import { FLAG } from '../src/engine/render/goal.js';
import { createMatch, quantize } from '../src/game/state.js';
import { qPos, dPos, encodeSnapshot, decodeSnapshot, snapshotQuantize, SNAPSHOT_BYTES } from '../src/net/codec.js';
import { toWorld } from '../src/game/teams.js';

const read = (f) => JSON.parse(fs.readFileSync(new URL(`../data/tuning/${f}.json`, import.meta.url)));

// U10: the default pitch is ×3/2 (owner: "make the pitch bigger"; was ×4/3 = 962 × 1160 px, 90.667 × 146.57 m)
test('default profile: ×1.5 render scale, ×3/2 pitch (U10) → ×2.25 pitch in px; tuning mirrors it', () => {
  P.setProfile('default');
  assert.equal(P.PROFILE.name, 'default');
  assert.ok(Math.abs(P.SX - 1.5 * 481 / 68) < 1e-12 && Math.abs(P.SY - 1.5 * 554 / 105) < 1e-12 && Math.abs(P.SZ - 10.8) < 1e-12);
  assert.equal(P.PX.width, 1082); assert.equal(P.PX.length, 1306); assert.equal(P.PX.halfway, 653);
  assert.ok(Math.abs(P.WIDTH - 101.976) < 0.01 && Math.abs(P.LENGTH - 165.018) < 0.01, `${P.WIDTH} × ${P.LENGTH}`);
  // metric → px convention holds on the snapped pitch: goal line and touchline fall on the table
  assert.equal(P.pxCol(P.WIDTH), P.PX.width); assert.equal(P.pxRow(P.LENGTH), P.PX.length);
  // markings keep their real size (scale with the players, not with the pitch)
  assert.equal(P.PX.penaltyBox.x1 - P.PX.penaltyBox.x0, Math.round(P.SX * (P.CX + 20.15)) - Math.round(P.SX * (P.CX - 20.15)));
  assert.equal(P.PX.length - P.PX.penaltyBox.y0, Math.round(P.SY * 16.5));
  assert.equal(P.PX.crossbarHeight, 36);   // U66: the bar at 3.3 m (was 3.0)
  assert.deepEqual(P.PX.centreSpot, [541, 653]);
  assert.equal((P.PX.length + P.PX.grassTileOffset[1]) & 63, 47, 'mowing phase anchored to the bottom goal line as in the lock');
  // tuning files mirror PROFILES.default
  assert.equal(read('render').worldScale, P.PROFILES.default.worldScale);
  assert.equal(read('gameplay').pitchScale, P.PROFILES.default.pitchScale);
  assert.equal(P.profileFromTuning({ render: read('render'), gameplay: read('gameplay') }), P.PROFILES.default);
  // derived caches follow (live bindings)
  assert.ok(depthKey(-15, -1) >= KEY_MIN - 1e-9 && depthKey(P.LENGTH + 10, 30) <= KEY_MAX + 1e-9);
  assert.equal(FLAG.poleRows, 16); assert.equal(FLAG.pennantW, 6);
});

test('legacy profile restores the locked table exactly; switching back is idempotent', () => {
  P.setProfile('legacy');
  assert.equal(P.SX, 481 / 68); assert.equal(P.SY, 554 / 105); assert.equal(P.SZ, 7.2);
  assert.equal(P.WIDTH, 68); assert.equal(P.LENGTH, 110); assert.equal(P.CX, 34); assert.equal(P.CY, 55);
  assert.equal(P.PX.width, 481); assert.equal(P.PX.length, 580); assert.deepEqual(P.PX.posts, [205, 276]);
  assert.equal(KEY_MAX, 7.2 * 120 + (554 / 105) * 30);
  assert.equal(FLAG.poleRows, 11);
  const a = JSON.stringify(P.setProfile('default') && P.PX);
  P.setProfile('legacy'); P.setProfile('default');
  assert.equal(JSON.stringify(P.PX), a);
  assert.equal(P.profileFromTuning({}, true), P.PROFILES.legacy);
});

test('codec covers the bigger pitch at the same 215 B snapshot (1/128 m grid since U15, exact round trip)', () => {
  P.setProfile('default');
  for (const v of [-5, 0, P.WIDTH, P.WIDTH + 5, P.LENGTH, P.LENGTH + 5, P.LENGTH + 2.3]) {
    const q = dPos(qPos(v));
    assert.ok(Math.abs(q - v) <= 1 / 256 + 1e-12, `${v} → ${q}`);
    assert.equal(dPos(qPos(q)), q);
  }
  const st = createMatch({ seed: 3 });
  st.ball.x = P.WIDTH + 1.5; st.ball.y = P.LENGTH + 1.2;
  st.players[5].x = P.WIDTH - 0.3; st.players[5].y = P.LENGTH - 0.1;
  st.players[17].x = 0.2; st.players[17].y = 0.1;
  snapshotQuantize(st);
  const bytes = encodeSnapshot(st, { ackInput: 0, echoMs: 0, eventSeq: 0 }, 1);
  assert.equal(bytes.length, SNAPSHOT_BYTES); assert.equal(SNAPSHOT_BYTES, 215);
  const dst = createMatch({ seed: 3 });
  decodeSnapshot(bytes, dst, 1);
  for (const k of ['x', 'y']) {
    assert.equal(dst.ball[k], st.ball[k]); assert.equal(dst.players[5][k], st.players[5][k]); assert.equal(dst.players[17][k], st.players[17][k]);
  }
});

test('formation slots (legacy 68 × 110 frame) scale into the pitch; kick-off stays in the own halves', () => {
  P.setProfile('default');
  const o = toWorld(0, 1, 34, 50, [0, 0]);
  // U10: on the 3/2 pitch the px snap (D-U1-1) puts CX 0.012 m off 34 × 3/2 (it was exact at 4/3)
  assert.ok(Math.abs(o[0] - P.CX) < 0.05 && Math.abs(o[1] - (P.LENGTH - 50 * P.PITCH_SCALE)) < 1e-9, `${o} vs CX ${P.CX}`);
  const st = createMatch({ seed: 1, kickoffTeam: 0 });
  for (const p of st.players) {
    assert.ok(p.x >= 0 && p.x <= P.WIDTH, `x ${p.x}`);
    assert.ok(p.team === 0 ? p.y >= P.CY - 1 : p.y <= P.CY + 1, `player ${p.id} y ${p.y}`);
  }
  quantize(st);
});
