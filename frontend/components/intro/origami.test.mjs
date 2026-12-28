// node --test components/intro/
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createAnimal, createSheet, NOTE_W, NOTE_H } from "./origami.ts";

const edges = (g) => {
  const p = g.attributes.position.array;
  const out = [];
  for (let i = 0; i < p.length; i += 9)
    for (const [a, b] of [[0, 3], [3, 6], [6, 0]])
      out.push(Math.hypot(...[0, 1, 2].map((k) => p[i + a + k] - p[i + b + k])));
  return out;
};

test("the note folds like paper: covers the sheet, never stretches, ends compact", () => {
  const { geometry, fold } = createSheet();
  const p = geometry.attributes.position.array;
  let area = 0;
  for (let i = 0; i < p.length; i += 9)
    area += Math.abs((p[i + 3] - p[i]) * (p[i + 7] - p[i + 1]) - (p[i + 6] - p[i]) * (p[i + 4] - p[i + 1])) / 2;
  assert.ok(Math.abs(area - NOTE_W * NOTE_H) < 1e-4);

  const flat = edges(geometry);
  for (const t of [0.1, 0.3, 0.5, 0.7, 0.9, 1]) {
    fold(t);
    edges(geometry).forEach((e, i) => assert.ok(Math.abs(e - flat[i]) < 1e-4, `stretched at t=${t}`));
  }
  geometry.computeBoundingBox();
  assert.ok(geometry.boundingBox.max.x - geometry.boundingBox.min.x < NOTE_W * 0.65);
});

test("gallop: a foot carries the weight and none sinks through the floor", () => {
  for (const kind of ["bull", "bear"]) {
    const { root, pose } = createAnimal(kind, new THREE.Texture(), "#fff");
    let grounded = 0;
    for (let i = 0; i < 40; i++) {
      pose({ open: 1, run: 1, cycle: i / 40, rear: 0, crouch: 0, paw: 0, headTilt: 0, strike: 0, roar: 0 });
      root.updateMatrixWorld(true);
      const low = new THREE.Box3().setFromObject(root, true).min.y;
      assert.ok(low > -0.08, `${kind} sinks to ${low}`);
      if (low < 0.08) grounded++;
    }
    assert.ok(grounded > 15, `${kind} floats: ${grounded}/40`);
  }
});
