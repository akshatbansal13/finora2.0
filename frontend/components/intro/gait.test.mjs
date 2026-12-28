// node --test components/intro/
import test from "node:test";
import assert from "node:assert/strict";
import { ankle, plans, reach, step } from "./gait.ts";

test("walk: feet never slide while planted, move smoothly, and finish side by side", () => {
  const D = 11.8;
  const { lead, trail } = plans(D, 0.26);
  for (const plan of [lead, trail]) {
    let was = step(0, plan);
    for (let d = 0.005; d <= D; d += 0.005) {
      const now = step(d, plan);
      if (!was.up && !now.up) assert.ok(Math.abs(now.at - was.at) < 0.03, `slid at ${d}`);
      assert.ok(Math.abs(now.at - was.at) < 0.06, `foot jumped at ${d}`);
      assert.ok(Math.abs(now.pitch - was.pitch) < 0.08, `foot snapped at ${d}`);
      assert.ok(ankle(now.pitch)[1] + now.up > 0.1, `foot sank at ${d}`);
      was = now;
    }
  }
  assert.ok(Math.abs(step(D, lead).at - step(D, trail).at - 0.52) < 1e-9);
  // one foot is always on the ground
  for (let d = 0; d <= D; d += 0.01) assert.ok(!step(d, lead).up || !step(d, trail).up, `airborne at ${d}`);
});

test("walk: the leg solution really reaches the ankle", () => {
  const { hip, knee } = reach(1.05, 0.4, 0.62, 0.56);
  assert.ok(Math.abs(0.62 * Math.cos(hip) + 0.56 * Math.cos(hip + knee) - 1.05) < 1e-9);
  assert.ok(Math.abs(-0.62 * Math.sin(hip) - 0.56 * Math.sin(hip + knee) - 0.4) < 1e-9);
  assert.ok(knee > 0);
});
