import * as THREE from "three";
import { bake } from "./bake";
import { ankle, ease, plans, reach, step, STRIDE } from "./gait";
import { brocadeTexture, pinstripeTexture, weaveTexture } from "./textures";

type V = THREE.Vector3;
type P3 = [number, number, number];
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const vec = (p: P3) => v(...p);
const { lerp, clamp, smoothstep } = THREE.MathUtils;
const bell = (x: number, at: number, width: number) => Math.exp(-(((x - at) / width) ** 2));

/** Smooth interpolation through rows of numbers keyed by their first column (ascending). */
function profile(rows: number[][]) {
  return (key: number) => {
    const i = clamp(rows.findIndex((r) => r[0] >= key), 1, rows.length - 1);
    const [a, b] = [rows[i - 1], rows[i]];
    const [before, after] = [rows[i - 2] ?? a, rows[i + 1] ?? b];
    const t = clamp((key - a[0]) / (b[0] - a[0]), 0, 1);
    return a.slice(1).map((_, k) => {
      const [p0, p1, p2, p3] = [before[k + 1], a[k + 1], b[k + 1], after[k + 1]];
      return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
    });
  };
}

/** Smooth skin over a grid of points; `closed` joins the last column to the first. */
function skin(rows: V[][], closed: boolean, caps = false) {
  const cols = rows[0].length;
  const pts = rows.flat();
  const uv = rows.flatMap((_, i) => rows[0].flatMap((__, j) => [j / (closed ? cols : cols - 1), i / (rows.length - 1)]));
  const index: number[] = [];
  for (let i = 0; i < rows.length - 1; i++)
    for (let j = 0; j < (closed ? cols : cols - 1); j++) {
      const [a, b] = [i * cols + j, i * cols + ((j + 1) % cols)];
      index.push(a, b, a + cols, b, b + cols, a + cols);
    }
  if (caps)
    for (const i of [0, rows.length - 1]) {
      const mid = pts.push(rows[i].reduce((s, p) => s.add(p), v(0, 0, 0)).divideScalar(cols)) - 1;
      uv.push(0.5, i ? 1 : 0);
      for (let j = 0; j < cols; j++) {
        const [a, b] = [i * cols + j, i * cols + ((j + 1) % cols)];
        index.push(...(i ? [a, b, mid] : [b, a, mid]));
      }
    }
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Flesh, cloth or hair swept along a curve. Radii are [across, along `up`]; `fold` adds creases. */
function sweep(path: P3[], radii: [number, number][], up: V = v(0, 0, 1), fold?: (t: number, a: number) => number, along = 26, around = 24) {
  const curve = new THREE.CatmullRomCurve3(path.map(vec));
  const size = profile(radii.map((r, i) => [i / (radii.length - 1), ...r]));
  return skin(
    Array.from({ length: along + 1 }, (_, i) => {
      const t = i / along;
      const at = curve.getPoint(t);
      const dir = curve.getTangent(t);
      const n = up.clone().addScaledVector(dir, -up.dot(dir)).normalize();
      const side = n.clone().cross(dir);
      const [rx, ry] = size(t);
      return Array.from({ length: around }, (__, j) => {
        const a = (j / around) * Math.PI * 2;
        const extra = fold?.(t, a) ?? 0;
        return at.clone().addScaledVector(side, Math.sin(a) * (Math.max(rx, 0.001) + extra)).addScaledVector(n, Math.cos(a) * (Math.max(ry, 0.001) + extra));
      });
    }),
    true,
    true,
  );
}

/* Figure proportions: y up, facing +z, soles at y = -2.3. */
export const SOLE = -2.3;
const HIP = -0.98;
const WAIST = -0.9;
const RIBS = -0.3;
const THIGH = 0.62;
const SHIN = 0.56;
const HALF = 0.26; // hip joint from the midline

// body: height, half width, half depth, how far the mass sits forward
const bodyAt = profile([
  [-1.24, 0.3, 0.26, 0.02], [-1.14, 0.5, 0.44, 0.04], [-0.98, 0.65, 0.58, 0.09], [-0.78, 0.72, 0.68, 0.15], [-0.52, 0.74, 0.71, 0.17],
  [-0.24, 0.71, 0.64, 0.13], [0.04, 0.68, 0.52, 0.06], [0.26, 0.68, 0.43, 0.01], [0.42, 0.6, 0.34, -0.02], [0.54, 0.36, 0.25, -0.02], [0.66, 0.21, 0.2, 0],
]);
// tailcoat: nipped at the waist, flaring into skirts
const coatAt = profile([
  [-1.75, 0.8, 0.66, -0.06], [-1.4, 0.84, 0.72, 0], [-1.05, 0.83, 0.77, 0.09], [-0.78, 0.8, 0.77, 0.14], [-0.52, 0.8, 0.77, 0.16],
  [-0.24, 0.76, 0.69, 0.12], [0.04, 0.75, 0.58, 0.05], [0.26, 0.77, 0.5, 0.01], [0.42, 0.7, 0.41, -0.02], [0.54, 0.44, 0.31, -0.02], [0.63, 0.29, 0.26, -0.01],
]);
/** Angle from straight ahead at which each front edge of the coat lies: buttoned high, then cut away. */
const coatOpening = profile([[-1.75, 1.95], [-1.4, 1.55], [-1.1, 1.08], [-0.8, 0.66], [-0.5, 0.45], [-0.2, 0.38], [0.1, 0.44], [0.35, 0.56], [0.63, 0.75]]);

const onBody = (y: number, a: number, off = 0) => {
  const [rx, rz, cz] = bodyAt(y);
  return v(Math.sin(a) * (rx + off), y, cz + Math.cos(a) * (rz + off));
};
const onCoat = (y: number, a: number, off = 0) => {
  const [rx, rz, cz] = coatAt(y);
  // drape: soft pleats that deepen toward the hem, and strain lines at the waist
  const drape = 0.035 * smoothstep(-y, 0.75, 1.6) * Math.sin(a * 9 + y * 2) + 0.012 * bell(y, -0.35, 0.3) * Math.sin(y * 34 + Math.cos(a) * 5);
  return v(Math.sin(a) * (rx + off + drape), y, cz + Math.cos(a) * (rz + off + drape));
};

/** Sculpted head: a direction from its centre gives a point on the face. */
const face = (x: number, y: number, z: number, off = 0) => {
  const d = v(x, y, z).normalize();
  const lump = (px: number, py: number, pz: number, width: number, height: number) => {
    const q = v(Math.abs(d.x), d.y, d.z).distanceTo(v(px, py, pz).normalize());
    return height * Math.exp(-((q / width) ** 2));
  };
  const r =
    1 +
    lump(0.62, -0.28, 0.72, 0.34, 0.1) + // cheeks
    lump(0, -0.86, 0.56, 0.3, 0.12) + // chin
    lump(0.62, -0.75, 0.25, 0.36, 0.07) + // jowls
    lump(0.32, 0.4, 0.86, 0.2, 0.05) + // brow
    lump(0, 0.12, 1, 0.13, 0.05) - // bridge of the nose
    lump(0.36, 0.13, 0.92, 0.17, 0.085) - // eye sockets
    lump(0.95, 0.25, 0.35, 0.3, 0.04) - // temples
    lump(0.34, -0.3, 0.88, 0.09, 0.035) - // smile lines
    lump(0, -0.62, 0.78, 0.13, 0.05); // below the lip
  return v(d.x * (0.565 * r + off), d.y * (0.64 * r + off), d.z * (0.57 * r + off));
};

export type TycoonPose = {
  /** raises the coin hand */ lift: number;
  /** snaps the thumb */ flick: number;
  /** 0 → 1 tips the head after the coin */ look: number;
  time: number;
  /** ground covered so far, in figure units */ walked: number;
  /** ground to cover in all */ distance: number;
  /** which way the body faces: 0 is the viewer, negative is the way he walks */ turn: number;
  /** which way he looks */ gaze: number;
};

export function createTycoon() {
  const mat = (color: string, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const weave = weaveTexture();
  const cloth = (m: THREE.MeshStandardMaterial) => Object.assign(m, { bumpMap: weave, bumpScale: 0.5, side: THREE.DoubleSide });
  const coat = cloth(mat("#1d2436", 0.62));
  const felt = cloth(mat("#13151d", 0.42));
  const lining = Object.assign(mat("#5b1420", 0.35), { side: THREE.DoubleSide });
  const silk = Object.assign(mat("#08090d", 0.24), { side: THREE.DoubleSide });
  const trousers = new THREE.MeshStandardMaterial({ map: pinstripeTexture(), roughness: 0.78, side: THREE.DoubleSide });
  const waistcoat = new THREE.MeshStandardMaterial({ map: brocadeTexture(), roughness: 0.42, metalness: 0.25, side: THREE.DoubleSide });
  const skinTone = new THREE.MeshPhysicalMaterial({ color: "#eeb08b", roughness: 0.52, sheen: 0.5, sheenColor: new THREE.Color("#ff9a78"), sheenRoughness: 0.5 });
  const blush = mat("#e08e74", 0.6);
  const linen = Object.assign(mat("#f6f2e8", 0.72), { side: THREE.DoubleSide });
  const hair = mat("#f3f0ea", 0.55);
  const satin = Object.assign(mat("#c9a24a", 0.32, 0.55), { side: THREE.DoubleSide });
  const gold = mat("#e8b23f", 0.22, 1);
  const leather = mat("#0a0a0c", 0.14);
  const dark = mat("#050506", 0.1);
  const eyeWhite = mat("#fbfaf6", 0.12);
  const iris = mat("#4a2d18", 0.1);
  const stitch = mat("#cfc8b8", 0.8);

  const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, at: P3 = [0, 0, 0], scale: P3 = [1, 1, 1]) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...at);
    mesh.scale.set(...scale);
    mesh.castShadow = Math.max(...scale) > 0.12; // buttons and studs are too small to matter
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const ball = new THREE.SphereGeometry(1, 28, 20);
  const rod = new THREE.CylinderGeometry(1, 1, 1, 28);
  const cord = (parent: THREE.Object3D, pts: V[], radius: number, material: THREE.Material) =>
    add(parent, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 44, radius, 8), material);

  const root = new THREE.Group();
  const frame = new THREE.Group(); // everything above the ground; rides on the legs
  root.add(frame);
  const torso = new THREE.Group();
  frame.add(torso);
  // a supple spine: the clothes are skinned to these, so the body bends instead of tipping as a block
  const bone = (parent: THREE.Object3D, x: number, y: number) => {
    const b = new THREE.Bone();
    b.position.set(x, y, 0);
    parent.add(b);
    return b;
  };
  const pelvis = bone(torso, 0, WAIST);
  const ribs = bone(pelvis, 0, RIBS - WAIST);
  const tails = [-1, 1].map((s) => bone(pelvis, 0.3 * s, -1.05 - WAIST));
  const chest = new THREE.Group(); // carries head and arms, in the torso's own coordinates
  chest.position.y = -RIBS;
  ribs.add(chest);

  /* ── torso ── */
  const rowsOf = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, i) => lerp(from, to, i / n));
  const surface = (ys: number[], span: (y: number) => [number, number], at: typeof onBody, off: number, cols = 72) =>
    skin(ys.map((y) => Array.from({ length: cols + 1 }, (_, j) => at(y, lerp(...span(y), j / cols), off))), false);
  add(torso, surface(rowsOf(-1.24, 0.6, 46), () => [-Math.PI, Math.PI], onBody, 0), waistcoat);
  const coatSpan = (y: number): [number, number] => [coatOpening(y)[0], Math.PI * 2 - coatOpening(y)[0]];
  add(torso, surface(rowsOf(-1.75, 0.62, 70), coatSpan, onCoat, 0.02, 110), coat);
  add(torso, surface(rowsOf(-1.74, -0.6, 30), coatSpan, onCoat, -0.012, 90), lining);

  add(torso, surface(rowsOf(-0.02, 0.56, 14), (y) => [-0.75 * smoothstep(y, -0.04, 0.5), 0.75 * smoothstep(y, -0.04, 0.5)], onBody, 0.014, 20), linen); // shirt front
  for (const y of [0.12, 0.27]) add(torso, ball, gold, onBody(y, 0, 0.02).toArray(), [0.018, 0.018, 0.012]);
  cord(torso, rowsOf(-1.16, -0.03, 8).map((y) => onBody(y, 0.035, 0.012)), 0.007, silk); // waistcoat closure
  for (const s of [-1, 1]) {
    cord(torso, rowsOf(-0.03, 0.5, 6).map((y) => onBody(y, 0.75 * s * smoothstep(y, -0.04, 0.5), 0.02)), 0.014, satin); // neckline
    cord(torso, rowsOf(-1.74, 0.5, 26).map((y) => onCoat(y, s * coatOpening(y)[0], 0.024)), 0.013, silk); // bound coat edge
    // shawl lapel, rolled and peaked
    const width = profile([[-0.55, 0.02], [-0.3, 0.2], [0, 0.4], [0.16, 0.52], [0.22, 0.4], [0.4, 0.34], [0.58, 0.3]]);
    add(
      torso,
      skin(
        rowsOf(-0.55, 0.58, 30).map((y) =>
          Array.from({ length: 9 }, (_, j) => onCoat(y, s * (coatOpening(y)[0] - 0.02 + (width(y)[0] * j) / 8), 0.035 + 0.03 * Math.sin((j / 8) * Math.PI))),
        ),
        false,
      ),
      silk,
    );
    // hip pocket flap and waistcoat pocket
    add(torso, skin([-0.86, -0.92, -0.98].map((y) => Array.from({ length: 9 }, (_, j) => onCoat(y + j * 0.006, s * (1.32 + j * 0.055), 0.045))), false), silk);
    cord(torso, [0.2, 0.32, 0.44].map((a) => onBody(-0.52 + a * 0.08, a * s, 0.012)), 0.012, silk);
    // winged collar
    add(torso, sweep([[0.03 * s, 0.6, 0.26], [0.12 * s, 0.63, 0.25], [0.2 * s, 0.6, 0.16], [0.23 * s, 0.6, 0]], [[0.01, 0.03], [0.025, 0.08], [0.025, 0.085], [0.02, 0.07]], v(0, 1, 0)), linen);
    // bow tie: gathered at the knot, full at the ends
    add(
      torso,
      sweep([[0.02 * s, 0.53, 0.33], [0.1 * s, 0.54, 0.345], [0.2 * s, 0.55, 0.33], [0.29 * s, 0.55, 0.29]], [[0.035, 0.045], [0.045, 0.075], [0.05, 0.115], [0.02, 0.12]], v(0, 1, 0), (t, a) => 0.008 * Math.sin(a * 5) * (1 - t)),
      satin,
    );
    for (const y of [-0.62, -0.78]) add(torso, ball, gold, onCoat(y, s * (coatOpening(y)[0] + 0.22), 0.03).toArray(), [0.034, 0.034, 0.024]); // coat buttons
  }
  add(torso, ball, satin, [0, 0.535, 0.355], [0.052, 0.062, 0.045]);
  for (const y of [-0.16, -0.38, -0.6, -0.82]) add(torso, ball, gold, onBody(y, 0, 0.014).toArray(), [0.036, 0.036, 0.022]);
  cord(torso, [-0.36, -0.24, -0.1, 0.05, 0.2, 0.36].map((a, i) => onBody(-0.5 - [0, 0.09, 0.14, 0.14, 0.09, 0][i], a, 0.03)), 0.012, gold);
  // pocket square and buttonhole flower
  for (const [a, h] of [[0.98, 0.15], [1.05, 0.19], [1.12, 0.14]]) {
    const p = onCoat(0.1, a, 0.03);
    add(torso, sweep([[p.x, p.y - 0.03, p.z], [p.x, p.y + h * 0.5, p.z + 0.015], [p.x, p.y + h, p.z]], [[0.03, 0.012], [0.035, 0.014], [0.002, 0.002]], v(0.5, 0, 1), undefined, 10, 10), linen);
  }
  const flower = onCoat(0.26, -0.84, 0.075);
  for (let k = 0; k < 9; k++) {
    const a = k * 2.4;
    const r = 0.014 * Math.sqrt(k) * 1.2;
    add(torso, ball, linen, [flower.x + Math.cos(a) * r, flower.y + Math.sin(a) * r, flower.z + 0.02 - k * 0.003], [0.026, 0.026, 0.016]);
  }

  /* ── head ── */
  const head = new THREE.Group();
  head.position.set(0, 1.12, 0.03);
  chest.add(head);
  add(torso, sweep([[0, 0.5, -0.03], [0, 0.72, 0], [0, 0.86, 0.02]], [[0.2, 0.2], [0.21, 0.21], [0.26, 0.26]]), skinTone); // neck
  const skull = new THREE.SphereGeometry(1, 96, 72);
  const sp = skull.attributes.position;
  for (let i = 0; i < sp.count; i++) sp.setXYZ(i, ...face(sp.getX(i), sp.getY(i), sp.getZ(i)).toArray());
  skull.computeVertexNormals();
  add(head, skull, skinTone);

  add(head, ball, skinTone, [0, 0.05, 0.55], [0.066, 0.17, 0.105]); // bridge of the nose
  add(head, ball, skinTone, [0, -0.055, 0.645], [0.115, 0.1, 0.105]); // tip
  const moving: THREE.Object3D[] = [];
  const lids: THREE.Object3D[] = [];
  const eyes: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    add(head, ball, skinTone, [0.095 * s, -0.09, 0.625], [0.06, 0.052, 0.07]); // nostril wing
    add(head, ball, dark, [0.055 * s, -0.135, 0.665], [0.022, 0.014, 0.02]);
    add(head, ball, blush, face(0.6 * s, -0.2, 0.74, -0.045).toArray(), [0.13, 0.1, 0.06]).rotation.y = 0.6 * s;

    const eye = new THREE.Group();
    eye.position.copy(face(0.35 * s, 0.13, 0.92, -0.05));
    head.add(eye);
    add(eye, ball, eyeWhite, [0, 0, 0], [0.098, 0.108, 0.09]);
    const gaze = new THREE.Group();
    add(gaze, ball, iris, [0, 0, 0.066], [0.05, 0.054, 0.03]);
    add(gaze, ball, dark, [0, 0, 0.083], [0.028, 0.031, 0.016]);
    add(gaze, ball, new THREE.MeshBasicMaterial({ color: "#ffffff" }), [0.016, 0.02, 0.097], [0.009, 0.011, 0.004]);
    eye.add(gaze);
    eyes.push(gaze);
    const lid = add(eye, new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), skinTone, [0, 0, 0], [0.112, 0.121, 0.106]);
    lids.push(lid);
    moving.push(lid);
    const under = add(eye, new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), skinTone, [0, -0.004, 0], [0.11, 0.115, 0.102]);
    under.rotation.x = Math.PI + 0.6;
    cord(head, [face(0.2 * s, -0.04, 0.95, 0.004), face(0.35 * s, -0.09, 0.9, 0.006), face(0.5 * s, -0.03, 0.82, 0.002)], 0.007, blush); // under-eye crease

    // eyebrow and moustache are locks of hair, each swept and tapered
    for (const [k, w] of [[0, 1], [1, 0.8], [2, 0.65]])
      add(
        head,
        sweep(
          [face(0.13 * s, 0.4 + k * 0.045, 0.9, 0.025), face(0.32 * s, 0.5 + k * 0.05, 0.84, 0.045), face(0.56 * s, 0.43 + k * 0.03, 0.72, 0.03)].map((p) => p.toArray()),
          [[0.018, 0.026], [0.036 * w, 0.034 * w], [0.004, 0.004]], v(0, 1, 0), (t, a) => 0.004 * Math.sin(a * 6), 18, 16,
        ),
        hair,
      );
    for (let k = 0; k < 6; k++) {
      const drop = k * 0.036;
      add(
        head,
        sweep(
          [[0.015 * s, -0.175 - drop * 0.55, 0.625], [0.14 * s, -0.17 - drop * 1.05, 0.655 - k * 0.006], [0.31 * s, -0.235 - drop * 0.75, 0.575], [0.46 * s, -0.215 - drop * 0.35, 0.46], [0.57 * s, -0.115 - drop * 0.12, 0.4], [0.585 * s, -0.035 - drop * 0.05, 0.42]],
          [[0.028, 0.03], [0.05, 0.046], [0.052, 0.045], [0.036, 0.032], [0.018, 0.016], [0.002, 0.002]], v(0, 1, 0), (t, a) => 0.0035 * Math.sin(a * 7 + t * 5), 30, 18,
        ),
        hair,
      );
    }
    // ear: bowl, rim, lobe
    const ear = new THREE.Group();
    ear.position.set(0.56 * s, 0.02, -0.02);
    ear.rotation.y = 0.45 * s;
    head.add(ear);
    add(ear, ball, skinTone, [0, 0, 0], [0.05, 0.15, 0.1]);
    add(ear, ball, blush, [0.03 * s, 0.01, 0.015], [0.035, 0.09, 0.055]);
    cord(ear, [[0.02, -0.1, 0.05], [0.05, 0.02, 0.1], [0.05, 0.13, 0.05], [0.04, 0.13, -0.05], [0.03, 0, -0.09], [0.02, -0.12, -0.03]].map(([x, y, z]) => v(x * s, y, z)), 0.024, skinTone);
    add(ear, ball, skinTone, [0.02 * s, -0.14, 0.02], [0.034, 0.045, 0.04]);
    // swept-back side hair
    for (let k = 0; k < 7; k++)
      add(
        head,
        sweep(
          [face(0.86 * s, 0.42 - k * 0.1, 0.36, 0.0), face(0.97 * s, 0.3 - k * 0.11, 0, 0.055), face(0.82 * s, 0.16 - k * 0.11, -0.5, 0.06), face(0.62 * s, 0.02 - k * 0.1, -0.8, 0.05)].map((p) => p.toArray()),
          [[0.012, 0.02], [0.05, 0.05], [0.055, 0.05], [0.01, 0.02]], v(0, 1, 0), (t, a) => 0.005 * Math.sin(a * 6), 20, 14,
        ),
        hair,
      );
  }
  for (let k = -3; k <= 3; k++)
    add(head, sweep([face(k * 0.2, 0.35, -0.95, 0.03), face(k * 0.21, -0.05, -1, 0.05), face(k * 0.2, -0.5, -0.9, 0.02)].map((p) => p.toArray()), [[0.05, 0.03], [0.065, 0.04], [0.01, 0.01]], v(0, 0, 1), undefined, 14, 12), hair);
  add(head, sweep([[-0.12, -0.355, 0.565], [0, -0.385, 0.6], [0.12, -0.355, 0.565]], [[0.008, 0.01], [0.04, 0.03], [0.008, 0.01]], v(0, 1, 0)), mat("#c96f5e", 0.4)); // lower lip

  // monocle
  const lens = face(0.35, 0.13, 0.92, 0.075);
  add(head, new THREE.TorusGeometry(0.128, 0.013, 12, 48), gold, lens.toArray()).rotation.set(-0.08, 0.32, 0);
  add(head, new THREE.CircleGeometry(0.125, 32), new THREE.MeshPhysicalMaterial({ color: "#fff", transparent: true, opacity: 0.1, roughness: 0.02, clearcoat: 1 }), lens.toArray()).rotation.set(-0.08, 0.32, 0);
  cord(head, [v(lens.x + 0.12, lens.y - 0.03, lens.z - 0.05), v(0.5, -0.1, 0.42), v(0.56, -0.38, 0.32), v(0.46, -0.62, 0.38)], 0.007, gold);

  // top hat: waisted crown, curled brim
  const hat = new THREE.Group();
  hat.position.set(0, 0.36, -0.03);
  hat.rotation.set(-0.1, 0, -0.09);
  head.add(hat);
  const brim = (a: number) => 0.075 * Math.cos(a * 2); // dips front and back, rolls up at the sides
  const hatRows = [[0, 0.02], [0.52, 0], [0.66, 0.02], [0.79, 0.06], [0.835, 0.115], [0.815, 0.14], [0.775, 0.11], [0.64, 0.055], [0.53, 0.05], [0.505, 0.12], [0.49, 0.35], [0.5, 0.6], [0.545, 0.84], [0.555, 0.875], [0.535, 0.9], [0.3, 0.908], [0, 0.91]];
  add(
    hat,
    skin(hatRows.map(([r, y]) => Array.from({ length: 72 }, (_, j) => {
      const a = (j / 72) * Math.PI * 2;
      return v(Math.sin(a) * r * 0.97, y - brim(a) * smoothstep(r, 0.55, 0.84) * (y < 0.2 ? 1 : 0), Math.cos(a) * r * 1.04);
    })), true),
    felt,
  );
  const band = (y: number, r: number) => Array.from({ length: 65 }, (_, j) => v(Math.sin((j / 64) * Math.PI * 2) * r * 0.97, y, Math.cos((j / 64) * Math.PI * 2) * r * 1.04));
  add(hat, skin([band(0.09, 0.525), band(0.2, 0.513), band(0.29, 0.507)], false), satin);
  for (const [y, r] of [[0.09, 0.526], [0.29, 0.508]]) cord(hat, band(y, r), 0.008, silk);
  add(hat, sweep([[0.51, 0.1, 0.06], [0.55, 0.2, 0.05], [0.53, 0.33, 0.0]], [[0.05, 0.02], [0.02, 0.025], [0.06, 0.015]], v(1, 0, 0)), satin); // ribbon bow

  /* ── legs ── */
  const legs = [-1, 1].map((s) => {
    const hip = new THREE.Group();
    hip.rotation.order = "YZX";
    frame.add(hip);
    const crease = (t: number, a: number) => 0.022 * bell(Math.cos(a), 1, 0.12) + 0.008 * Math.sin(t * 22 + a * 2) * bell(t, 0.95, 0.25);
    add(hip, sweep([[0, 0.16, 0], [0, -0.1, 0.015], [0.01 * s, -0.38, 0.025], [0, -THIGH + 0.02, 0.01], [0, -THIGH - 0.06, 0.005]], [[0.3, 0.32], [0.285, 0.3], [0.225, 0.235], [0.196, 0.206], [0.16, 0.17]], v(0, 0, 1), crease), trousers);
    const knee = new THREE.Group();
    knee.position.y = -THIGH;
    hip.add(knee);
    add(knee, sweep([[0, 0.1, 0.01], [0, 0, 0.005], [0, -0.16, -0.02], [0, -0.36, -0.01], [0, -0.53, 0.02]], [[0.15, 0.16], [0.198, 0.208], [0.19, 0.205], [0.175, 0.19], [0.2, 0.225]], v(0, 0, 1), (t, a) => crease(1 - t * 0.6, a) + 0.012 * bell(t, 0.93, 0.05)), trousers);
    const foot = new THREE.Group();
    foot.position.y = -SHIN;
    knee.add(foot);
    // spat, then a shoe lasted with heel, waist, vamp and toe cap
    add(foot, sweep([[0, 0.1, 0.01], [0, 0, 0.02], [0, -0.07, 0.06]], [[0.125, 0.135], [0.135, 0.15], [0.145, 0.2]], v(0, 0, 1)), linen);
    for (const y of [0.05, 0, -0.045]) add(foot, ball, gold, [0.137 * s, y, 0.03], [0.014, 0.014, 0.014]);
    const last = (grow: number, low: number, high: number) => {
      const g = sweep([[0, -0.07, -0.17], [0, -0.05, -0.08], [0.004 * s, -0.055, 0.1], [0.012 * s, -0.075, 0.27], [0.01 * s, -0.085, 0.4], [0, -0.095, 0.475]], [[0.05, 0.05], [0.125, 0.115], [0.128, 0.115], [0.15, 0.085], [0.12, 0.07], [0.03, 0.03]], v(0, 1, 0), () => grow, 40, 32);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, clamp(p.getY(i), low, high));
      g.computeVertexNormals();
      return g;
    };
    add(foot, last(0, -0.128, 1), leather);
    add(foot, last(0.014, -0.142, -0.118), silk);
    cord(foot, [-1.15, -0.6, 0, 0.6, 1.15].map((a) => v(Math.sin(a) * 0.145, -0.075 + Math.cos(a) * 0.085, 0.3 - Math.abs(a) * 0.02)), 0.006, silk); // toe-cap seam
    return { hip, knee, foot, s };
  });

  /* ── arms ── */
  const UP = v(0, 1, 0);
  const aim = (m: THREE.Object3D, a: V, b: V) => {
    const d = b.clone().sub(a);
    m.position.copy(a);
    m.scale.y = d.length();
    m.quaternion.setFromUnitVectors(UP, d.normalize());
  };
  // sleeves are unit length and stretch to fit; the folds gather at the elbow
  const wrinkle = (at: number, depth: number) => (t: number, a: number) => depth * bell(t, at, 0.22) * Math.sin(t * 46 + Math.cos(a) * 2.6);
  const upperSleeve = sweep([[0, -0.06, 0], [0, 0.18, 0], [0, 0.6, 0], [0, 1.02, 0]], [[0.17, 0.17], [0.235, 0.225], [0.2, 0.195], [0.175, 0.175]], v(0, 0, 1), wrinkle(0.86, 0.013), 44, 28);
  const lowerSleeve = sweep([[0, -0.03, 0], [0, 0.25, 0], [0, 0.7, 0], [0, 1, 0]], [[0.172, 0.172], [0.178, 0.172], [0.145, 0.14], [0.158, 0.152]], v(0, 0, 1), wrinkle(0.12, 0.012), 44, 28);
  const arm = (s: number) => {
    const upper = add(chest, upperSleeve, coat);
    const lower = add(chest, lowerSleeve, coat);
    const elbowPad = add(chest, ball, coat, [0, 0, 0], [0.172, 0.172, 0.172]);
    const cuff = add(chest, sweep([[0, -0.05, 0], [0, 0.02, 0], [0, 0.07, 0]], [[0.12, 0.115], [0.128, 0.122], [0.13, 0.124]]), linen);
    moving.push(upper, lower, elbowPad, cuff);
    const shoulder = v(0.64 * s, 0.27, 0);
    return (wrist: V, elbow: V) => {
      aim(upper, shoulder, elbow);
      aim(lower, elbow, wrist);
      elbowPad.position.copy(elbow);
      cuff.position.copy(wrist);
      cuff.quaternion.copy(lower.quaternion);
    };
  };

  /** Gloved fist, wrist at the origin, knuckles up (+y), fingers curling toward +z. */
  const fist = (s: number) => {
    const g = new THREE.Group();
    add(g, sweep([[0, 0, 0], [0, 0.07, 0], [0, 0.17, 0.005], [0, 0.235, 0.015]], [[0.095, 0.075], [0.125, 0.085], [0.142, 0.085], [0.12, 0.05]]), linen);
    [-0.1, -0.034, 0.034, 0.1].forEach((x, k) => {
      const l = [0.9, 1.04, 1, 0.84][k];
      add(g, sweep([[x, 0.17, 0.01], [x * 1.04, 0.245 * l, 0.055], [x * 1.02, 0.235 * l, 0.15], [x * 0.98, 0.15, 0.185], [x * 0.94, 0.09, 0.14]], [[0.036, 0.036], [0.041, 0.042], [0.037, 0.037], [0.035, 0.035], [0.025, 0.025]], v(1, 0, 0), undefined, 24, 16), linen);
      if (k && k < 3) cord(g, [v(x * 1.6, 0.07, -0.082), v(x * 1.6, 0.2, -0.078)], 0.0055, stitch); // glove stitching
    });
    const thumb = new THREE.Group();
    thumb.position.set(-0.105 * s, 0.09, 0.05);
    add(thumb, sweep([[0, -0.02, 0], [-0.02 * s, 0.07, 0.04], [0.01 * s, 0.15, 0.075], [0.045 * s, 0.2, 0.08]], [[0.045, 0.045], [0.048, 0.046], [0.04, 0.038], [0.026, 0.026]], v(1, 0, 0), undefined, 20, 16), linen);
    g.add(thumb);
    return { group: g, thumb };
  };
  const coinHand = fist(1);
  const caneHand = fist(1);
  chest.add(coinHand.group, caneHand.group);
  add(coinHand.group, ball, gold, [0.03, -0.04, 0.125], [0.024, 0.024, 0.018]); // cufflink
  const placeCoinArm = arm(-1);
  const placeCaneArm = arm(1);

  const cane = new THREE.Group();
  frame.add(cane);
  add(cane, rod, felt, [0, -0.85, 0], [0.034, 1.66, 0.034]);
  add(cane, ball, gold, [0, 0.13, 0], [0.085, 0.085, 0.085]);
  for (const [y, r] of [[0.04, 0.05], [-0.22, 0.044], [-0.255, 0.041], [-1.62, 0.042], [-1.67, 0.04]]) add(cane, rod, gold, [0, y, 0], [r, 0.028, r]);

  // rows along the cane, knuckles forward, palm inward
  const grip = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(v(0, -1, 0), v(0, 0, 1), v(-1, 0, 0)));

  bake(root, moving);

  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([pelvis, ribs, ...tails]);
  for (const mesh of torso.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh)) {
    mesh.updateMatrix();
    const g = mesh.geometry.clone().applyMatrix4(mesh.matrix);
    const p = g.attributes.position;
    const index = new Uint16Array(p.count * 4);
    const weight = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) {
      const [x, y] = [p.getX(i), p.getY(i)];
      const up = smoothstep(y, -0.95, 0.1);
      const tail = smoothstep(-y, 1.08, 1.6);
      const left = smoothstep(x, -0.3, 0.3);
      index.set([0, 1, 2, 3], i * 4);
      weight.set([1 - up - tail, up, tail * (1 - left), tail * left], i * 4);
    }
    g.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
    g.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
    const soft = new THREE.SkinnedMesh(g, mesh.material);
    soft.castShadow = mesh.castShadow;
    soft.receiveShadow = true;
    soft.frustumCulled = false; // its bounds move with the bones
    torso.remove(mesh);
    torso.add(soft);
    soft.updateMatrixWorld(true);
    soft.bind(skeleton);
  }

  const toLocal = (along: number, across: number, turn: number) => {
    // he travels toward -x; undo the body's turn
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    return [-along * c - across * s, -along * s + across * c];
  };

  /** Poses the figure. Returns where the coin rests, in world space (valid after the matrices update). */
  const pose = ({ lift, flick, look, time, walked, distance, turn, gaze }: TycoonPose) => {
    const plan = plans(distance, HALF);
    const amp = ease(distance - walked, 0.05, 1.5); // the walk's sway dies away over the last steps
    const still = 1 - amp;
    // 0 as he passes over the leading foot, π over the other
    const phase = ((walked - distance - HALF) / STRIDE) * Math.PI * 2;
    const [sin, cos] = [Math.sin(phase), Math.cos(phase)];
    const breath = Math.sin(time * 1.7);

    root.rotation.y = turn;
    torso.scale.set(1 + breath * 0.004, 1, 1 + breath * 0.007);

    /* hips swing with the forward leg and dip on the free side; the ribs answer a beat later */
    pelvis.rotation.set(0.03 * amp, -sin * 0.13 * amp, -cos * 0.055 * amp + Math.sin(time * 0.6) * 0.012 * still);
    const late = Math.sin(phase - 0.35);
    ribs.rotation.set(
      (0.035 + 0.03 * Math.cos(phase * 2 - 0.8)) * amp - 0.07 * look + breath * 0.008,
      late * 0.27 * amp,
      Math.cos(phase - 0.35) * 0.085 * amp - Math.sin(time * 0.6 - 0.4) * 0.016 * still,
    );
    // coat tails trail behind, each kicked back by its own leg
    tails.forEach((tail, i) => {
      const s = i ? 1 : -1;
      const kick = Math.sin(phase - 0.7) * -s;
      tail.rotation.set((0.13 + 0.17 * kick + 0.05 * Math.cos(phase * 2 - 1.4)) * amp, 0, Math.cos(phase - 0.9) * 0.07 * amp);
    });

    /* legs: the feet are planned on the ground, the hips ride over them, the knees follow */
    const feet = legs.map((leg) => ({ ...leg, ...step(walked, leg.s < 0 ? plan.lead : plan.trail) }));
    const sway = -cos * 0.05 * amp + Math.sin(time * 0.6) * 0.02 * still;
    frame.position.x = sway;
    const joints = feet.map(({ s, at, up, pitch, settled }) => {
      // toes point along the walk, then open toward the viewer
      const heading = lerp(-1.5, s < 0 ? lerp(-0.6, -0.14, ease(turn, -1, 0)) : 0.14, settled);
      const [ahead, high] = ankle(pitch);
      const along = at - walked - ahead * Math.sin(heading);
      const across = lerp(0.16 * s, 0, settled) + ahead * Math.cos(heading);
      const [x, z] = toLocal(along, across, turn);
      const joint = v(HALF * s, HIP - WAIST, 0.02).applyEuler(pelvis.rotation);
      joint.y += WAIST;
      return { x: x - sway - joint.x, z: z - joint.z, high: high + up, up, joint, yaw: heading - turn, pitch };
    });
    let height = 1.285 + 0.022 * Math.cos(phase * 2) * amp + 0.02 * still - 0.06 * flick * still;
    for (const { x, z, high, up, joint } of joints)
      if (!up) height = Math.min(height, high - (joint.y - HIP) + Math.sqrt(Math.max(0.2, ((THIGH + SHIN) * 0.998) ** 2 - x * x - z * z)));
    frame.position.y = SOLE + height - HIP;
    legs.forEach(({ hip, knee, foot }, i) => {
      const { x, z, high, joint, yaw, pitch } = joints[i];
      const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
      const [side, ahead] = [x * c - z * s, x * s + z * c];
      const drop = height + (joint.y - HIP) - high;
      const tilt = Math.atan2(side, drop);
      const bent = reach(Math.hypot(side, drop), ahead, THIGH, SHIN);
      hip.position.copy(joint);
      hip.rotation.set(bent.hip, yaw, tilt);
      knee.rotation.x = bent.knee;
      foot.rotation.set(pitch - bent.hip - bent.knee, 0, -tilt);
    });

    /* cane: the tip plants like a third foot, beside the opposite leg */
    const tip = step(walked, plan.cane);
    const [tipX, tipZ] = toLocal(tip.at - walked, lerp(0.92, 0.5, tip.settled), turn);
    const hold = v(0.95, 0, 0.45 - sin * 0.25 * amp);
    const ground = SOLE - frame.position.y + tip.up * 1.6;
    hold.y = ground + Math.sqrt(Math.max(1, 1.69 ** 2 - (hold.x - tipX + sway) ** 2 - (hold.z - tipZ) ** 2));
    cane.position.copy(hold);
    cane.quaternion.setFromUnitVectors(UP, hold.clone().sub(v(tipX - sway, ground, tipZ)).normalize());
    root.updateMatrixWorld(true);

    const caneWrist = chest.worldToLocal(cane.localToWorld(v(0.1, -0.06, -0.16)));
    placeCaneArm(caneWrist, v(0.81, -0.08, -0.29).add(caneWrist.clone().add(v(0, 0.27, 0)).multiplyScalar(0.5)).setX(1.03));
    caneHand.group.position.copy(caneWrist);
    caneHand.group.quaternion.copy(chest.getWorldQuaternion(new THREE.Quaternion()).invert()).multiply(cane.getWorldQuaternion(new THREE.Quaternion())).multiply(grip);

    /* the coin hand floats: the arm soaks up the bounce of the walk */
    const wrist = v(-0.98 - late * 0.03 * amp, -0.02 + lift - 0.03 * Math.cos(phase * 2 - 0.5) * amp, 0.6 + late * 0.07 * amp);
    placeCoinArm(wrist, v(-1.0, -0.38 + lift * 0.35, 0.02 + late * 0.05 * amp));
    coinHand.group.position.copy(wrist);
    coinHand.group.rotation.set(0.12 - ribs.rotation.x, 0.35, -0.05 - ribs.rotation.z);
    coinHand.thumb.rotation.set(-0.75 * flick, 0, 0);

    /* the head stays level and looks where he is going, whatever the shoulders do */
    const body = turn + pelvis.rotation.y + ribs.rotation.y;
    head.rotation.set(
      -0.42 * look + 0.02 * Math.sin(time * 1.1) - 0.8 * (pelvis.rotation.x + ribs.rotation.x + 0.07 * look),
      clamp(gaze - body, -0.9, 0.9) - 0.16 * (1 - look) * still * ease(gaze, -0.4, 0) + Math.sin(time * 0.7) * 0.04,
      0.05 * look - 0.75 * (pelvis.rotation.z + ribs.rotation.z),
    );
    const blink = Math.max(0, 1 - Math.abs((time % 3.7) - 0.1) / 0.09);
    lids.forEach((lid) => (lid.rotation.x = lerp(-0.52, 0.95, blink) - 0.25 * look));
    eyes.forEach((eye) => eye.rotation.set(-0.35 * look, -0.28 * (1 - look) * ease(gaze, -0.4, 0), 0));
    root.updateMatrixWorld(true);
    return coinHand.group.localToWorld(v(0.0, 0.29, 0.06));
  };

  return { root, pose };
}
