// Pitch constants: every metric constant maps onto the locked pixel table
// (SYNTHESIS §2.3) and the area tests behave at the edges.
import './helpers/legacy-profile.mjs';   // U1: locked legacy scale profile
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/game/pitch.js';

test('projection constants (§2.2)', () => {
  assert.equal(P.SX, 481 / 68); assert.equal(P.SY, 554 / 105); assert.equal(P.SZ, 7.2);
  assert.ok(Math.abs(320 / P.SX - 45.24) < 0.01 && Math.abs(256 / P.SY - 48.52) < 0.01);
  assert.deepEqual(P.worldToPx(68, 105, 0), [481, 554]);
  // D-ORC-4: 110 m pitch, 580 px, halfway 290, SY unchanged
  assert.equal(P.LENGTH, 110); assert.equal(P.PX.length, 580); assert.equal(P.PX.halfway, 290);
  assert.equal(P.worldToPx(0, 0, P.GOAL.crossbarZ)[1], -18);
});

test('metric constants round onto the locked world-px table', () => {
  const { PX, CX, CY, LENGTH, PENALTY_BOX: PB, GOAL_AREA: GA, GOAL } = P;
  assert.equal(P.pxCol(P.WIDTH), PX.width); assert.equal(P.pxRow(LENGTH), PX.length);
  assert.equal(P.pxRow(CY), PX.halfway);
  assert.equal(P.pxCol(CX - PB.width / 2), PX.penaltyBox.x0);
  assert.equal(P.pxCol(CX + PB.width / 2), PX.penaltyBox.x1);
  assert.equal(P.pxRow(LENGTH - PB.depth), PX.penaltyBox.y0);
  assert.equal(P.pxCol(CX - GA.width / 2), PX.goalArea.x0);
  assert.equal(P.pxCol(CX + GA.width / 2), PX.goalArea.x1);
  assert.equal(P.pxRow(LENGTH - GA.depth), PX.goalArea.y0);
  assert.equal(P.pxRow(LENGTH - P.PENALTY_SPOT_DIST), PX.penaltySpot[1]);
  const [l, r] = P.postCentres(1);
  assert.deepEqual([P.pxCol(l[0]), P.pxCol(r[0])], PX.posts);
  assert.equal(PX.posts[1] - PX.posts[0] + 1, 72, 'mouth 72 px incl.');
  assert.equal(Math.round(GOAL.crossbarZ * P.SZ), PX.crossbarHeight);
  assert.equal(PX.dArc.yMax, PX.penaltyBox.y0 - 1);
  assert.equal(P.mirrorPxY(PX.penaltyBox.y0), 87);
});

test('ends and attack direction switch at half-time', () => {
  assert.equal(P.defendedEnd(0, 1), 1); assert.equal(P.defendedEnd(1, 1), 0);
  assert.equal(P.defendedEnd(0, 2), 0); assert.equal(P.attackDirY(0, 1), -1); assert.equal(P.attackDirY(0, 2), 1);
});

test('area tests', () => {
  const r = 0.11;
  assert.ok(P.inPitch(0, 0) && P.inPitch(68, 110) && !P.inPitch(-0.01, 50));
  assert.ok(P.inPenaltyBox(34, 105, 1) && !P.inPenaltyBox(34, 105, 0) && P.inPenaltyBox(34, 5, 0));
  assert.ok(!P.inPenaltyBox(10, 105, 1));
  assert.ok(P.inGoalArea(34, 109, 1) && !P.inGoalArea(34, 103, 1));
  assert.equal(P.ballOut(34, 110 + r * 0.5, r), null, 'ball on the line is in');
  assert.equal(P.ballOut(34, 110 + r * 1.01, r), 'end1');
  assert.equal(P.ballOut(-0.2, 50, r), 'side');
  assert.equal(P.ballOut(34, -0.2, r), 'end0');
  assert.ok(P.isGoal(34, 110.2, 1, r, 1) && P.isGoal(30, -0.2, 0, r, 0));
  assert.ok(!P.isGoal(34, 110.05, 1, r, 1), 'not wholly over');
  assert.ok(!P.isGoal(39.5, 110.2, 1, r, 1), 'outside the posts');
  assert.ok(!P.isGoal(34, 110.2, 2.6, r, 1), 'over the bar');
  assert.ok(P.inGoalVolume(34, 111, 1, 1) && !P.inGoalVolume(34, 111.8, 1, 1) && !P.inGoalVolume(34, 111.6, 2.4, 1));
  assert.equal(P.netRoofZ(0), 2.5); assert.equal(P.netRoofZ(P.GOAL.depth), 1.65);
  assert.deepEqual(P.penaltySpot(0), [34, 11]); assert.deepEqual(P.corner(1, 1), [68, 110]);
});
