import * as THREE from "three";

type V3 = [number, number, number];
type Tri = [V3, V3, V3];

/* ── Flat folding: a real sheet, creased along lines and rotated about them ── */

/** Crease through `p` along `d`; everything to the left of the line folds over. `t` is its time window. */
type Crease = { p: [number, number]; d: [number, number]; t: [number, number] };

export const NOTE_W = 4;
export const NOTE_H = 1.7;
const X = NOTE_W / 2;
const Y = NOTE_H / 2;

// Later creases assume earlier ones are finished, so only disjoint folds may overlap in time.
export const CREASES: Crease[] = [
  { p: [X - Y, Y], d: [1, -1], t: [0, 0.2] },
  { p: [-X + Y, -Y], d: [-1, 1], t: [0.06, 0.26] },
  { p: [X, 0], d: [-1, -1], t: [0.14, 0.34] },
  { p: [-X, 0], d: [1, 1], t: [0.2, 0.4] },
  { p: [0, 0], d: [-1, 0], t: [0.4, 0.62] },
  { p: [1, 0], d: [-0.3, -0.85], t: [0.62, 0.82] },
  { p: [-1, 0], d: [-0.3, 0.85], t: [0.76, 0.96] },
];

type Pt = { flat: [number, number]; cur: [number, number] };
type Poly = { pts: Pt[]; moves: boolean[] };

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const mixPt = (a: Pt, b: Pt, k: number): Pt => ({
  flat: [mix(a.flat[0], b.flat[0], k), mix(a.flat[1], b.flat[1], k)],
  cur: [mix(a.cur[0], b.cur[0], k), mix(a.cur[1], b.cur[1], k)],
});

function splitByCreases(): Poly[] {
  const corner = (x: number, y: number): Pt => ({ flat: [x, y], cur: [x, y] });
  let polys: Poly[] = [
    { pts: [corner(-X, -Y), corner(X, -Y), corner(X, Y), corner(-X, Y)], moves: [] },
  ];
  for (const { p, d } of CREASES) {
    const len = Math.hypot(d[0], d[1]);
    const n = [-d[1] / len, d[0] / len];
    const side = (q: Pt) => (q.cur[0] - p[0]) * n[0] + (q.cur[1] - p[1]) * n[1];
    const next: Poly[] = [];
    for (const poly of polys) {
      const halves: Pt[][] = [[], []];
      poly.pts.forEach((a, i) => {
        const b = poly.pts[(i + 1) % poly.pts.length];
        const sa = side(a);
        const sb = side(b);
        if (sa >= -1e-9) halves[0].push(a);
        if (sa <= 1e-9) halves[1].push(a);
        if ((sa > 1e-9 && sb < -1e-9) || (sa < -1e-9 && sb > 1e-9)) {
          const cut = mixPt(a, b, sa / (sa - sb));
          halves[0].push(cut);
          halves[1].push(cut);
        }
      });
      halves.forEach((pts, h) => {
        if (pts.length < 3 || pts.every((q) => Math.abs(side(q)) < 1e-6)) return;
        const moved = h === 0;
        next.push({
          moves: [...poly.moves, moved],
          pts: moved
            ? pts.map((q) => {
                const s = side(q);
                return { flat: q.flat, cur: [q.cur[0] - 2 * s * n[0], q.cur[1] - 2 * s * n[1]] };
              })
            : pts,
        });
      });
    }
    polys = next;
  }
  return polys;
}

/** A note that folds flat as `fold(t)` goes 0 → 1. */
export function createSheet() {
  const verts: { flat: [number, number]; moves: boolean[] }[] = [];
  for (const { pts, moves } of splitByCreases())
    for (let i = 1; i < pts.length - 1; i++)
      for (const q of [pts[0], pts[i], pts[i + 1]]) verts.push({ flat: q.flat, moves });

  const geometry = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(verts.length * 3), 3);
  geometry.setAttribute("position", pos);
  geometry.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(
      verts.flatMap(({ flat: [x, y] }) => [x / NOTE_W + 0.5, y / NOTE_H + 0.5]),
      2,
    ),
  );

  const axes = CREASES.map(({ d }) => new THREE.Vector3(d[0], d[1], 0).normalize());
  const v = new THREE.Vector3();
  const fold = (t: number) => {
    const angles = CREASES.map(
      // Stop just short of π so stacked layers do not z-fight.
      ({ t: [a, b] }) => THREE.MathUtils.smoothstep(t, a, b) * Math.PI * 0.985,
    );
    verts.forEach(({ flat, moves }, i) => {
      v.set(flat[0], flat[1], 0);
      CREASES.forEach(({ p }, k) => {
        if (!moves[k] || !angles[k]) return;
        v.x -= p[0];
        v.y -= p[1];
        v.applyAxisAngle(axes[k], angles[k]);
        v.x += p[0];
        v.y += p[1];
      });
      pos.setXYZ(i, v.x, v.y, v.z);
    });
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
  };
  fold(0);
  return { geometry, fold };
}

/* ── Origami animals: densely creased paper shells on hinges ── */

const flip = ([x, y, z]: V3): V3 => [x, y, -z];
const mirror = (tris: Tri[]): Tri[] => [...tris, ...tris.map(([a, b, c]): Tri => [flip(a), flip(c), flip(b)])];

/** Skins neighbouring outlines with triangles whose diagonals alternate, like a diamond crease pattern. */
function skin(outlines: V3[][]): Tri[] {
  const tris: Tri[] = [];
  for (let i = 0; i < outlines.length - 1; i++)
    for (let j = 0; j < outlines[i].length - 1; j++) {
      const [a, b, c, d] = [outlines[i][j], outlines[i][j + 1], outlines[i + 1][j + 1], outlines[i + 1][j]];
      tris.push(...((i + j) % 2 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]) as Tri[]);
    }
  for (const cap of [outlines[0], outlines[outlines.length - 1]])
    for (let j = 1; j < cap.length - 1; j++) tris.push([cap[0], cap[j], cap[j + 1]]);
  return tris;
}

/** Inserts a smooth in-between row between every pair, for a finer crease pattern. */
const refine = (rows: number[][]) =>
  rows.flatMap((row, i) => {
    const next = rows[i + 1];
    if (!next) return [row];
    const [before, after] = [rows[i - 1] ?? row, rows[i + 2] ?? next];
    return [row, row.map((_, k) => (-before[k] + 9 * row[k] + 9 * next[k] - after[k]) / 16)];
  });

/** Body and head cross-sections: x, top, widest height, bottom, half width. */
type Ring = [number, number, number, number, number];
const shell = (rings: Ring[]): V3[][] =>
  refine(rings).map(([x, top, mid, bot, w], i) =>
    Array.from({ length: 9 }, (_, k): V3 => {
      const a = (k * Math.PI) / 8;
      const pleat = (i + k) % 2 ? 0.965 : 1.03; // alternate folds stand proud
      const c = Math.cos(a);
      return [x, mid + c * (c > 0 ? top - mid : mid - bot), k % 8 ? w * Math.sin(a) ** 0.85 * pleat : 0];
    }),
  );

/** Leg cross-sections, going down: y, front x, back x, half width. */
type Slice = [number, number, number, number];
const limb = (slices: Slice[]): V3[][] =>
  refine(slices).map(([y, f, b, w], i) =>
    Array.from({ length: 6 }, (_, k): V3 => {
      const a = (k * Math.PI) / 5;
      return [(f + b) / 2 + ((f - b) / 2) * Math.cos(a), y, k % 5 ? w * Math.sin(a) ** 0.8 * ((i + k) % 2 ? 0.95 : 1.04) : 0];
    }),
  );

const solid = (grid: V3[][]) => mirror(skin(grid));

/** Overlapping folded points lying along a shell like fur or a mane: from row to row, tips `lay` rows on. */
function scales(grid: V3[][], rows: [number, number], cols: [number, number], lay: number, lift: number): Tri[] {
  const tris: Tri[] = [];
  for (let i = rows[0]; i <= rows[1]; i++)
    for (let k = cols[0]; k < cols[1]; k++) {
      const tip = grid[i + lay];
      if (!grid[i] || !tip) continue;
      const line = grid[i];
      const last = line[line.length - 1];
      const mid = [0, 1, 2].map((n) => (line[k][n] + line[k + 1][n]) / 2);
      const out = new THREE.Vector3(mid[0] - (line[0][0] + last[0]) / 2, mid[1] - (line[0][1] + last[1]) / 2, mid[2]).normalize();
      const push = (p: number[], h: number): V3 => [p[0] + out.x * h, p[1] + out.y * h, p[2] + out.z * h];
      const end = [0, 1, 2].map((n) => (tip[k][n] + tip[k + 1][n]) / 2);
      const ridge = [0, 1, 2].map((n) => mid[n] * 0.45 + end[n] * 0.55);
      const [a, b, t, r] = [push(line[k], 0.004), push(line[k + 1], 0.004), push(end, lift), push(ridge, lift * 1.15)];
      tris.push([a, r, t], [r, b, t], [a, b, r]); // a centre fold keeps each one crisp
    }
  return mirror(tris);
}

/** Tapered folded spike through `path`; used for horns, tails. */
function spike(path: V3[], radius: number): Tri[] {
  const pts = path.map((p) => new THREE.Vector3(...p));
  return skin(
    pts.map((p, i) => {
      const dir = (pts[i + 1] ?? p).clone().sub(pts[i - 1] ?? p).normalize();
      const u = new THREE.Vector3(0.3, 1, 0.2).cross(dir).normalize();
      const w = u.clone().cross(dir);
      const r = radius * (1 - i / (pts.length - 1)) ** 0.8 + 0.002;
      return [0, 1, 2, 3, 0].map((k): V3 => {
        const q = p.clone().addScaledVector(u, Math.cos((k * Math.PI) / 2) * r).addScaledVector(w, Math.sin((k * Math.PI) / 2) * r);
        return [q.x, q.y, q.z];
      });
    }),
  );
}

type Leg = { at: V3; slices: [Slice[], Slice[], Slice[]]; joints: [number, number, number]; rest: [number, number, number] };
type Spec = { body: Ring[]; headAt: V3; headDrop: number; tail: Tri[]; front: Leg; hind: Leg };

const BULL: Spec = {
  body: [
    [-2, 0.62, 0.3, 0, 0.2], [-1.85, 0.86, 0.3, -0.32, 0.42], [-1.5, 0.96, 0.25, -0.46, 0.54], [-1.1, 0.82, 0.16, -0.38, 0.46],
    [-0.65, 0.76, 0.12, -0.38, 0.45], [-0.2, 0.92, 0.12, -0.52, 0.56], [0.2, 1.22, 0.18, -0.66, 0.67], [0.55, 1.54, 0.28, -0.78, 0.76],
    [0.85, 1.68, 0.4, -0.78, 0.76], [1.15, 1.52, 0.46, -0.64, 0.64], [1.42, 1.28, 0.5, -0.34, 0.48], [1.62, 1.1, 0.52, -0.04, 0.36],
  ],
  headAt: [1.52, 0.72, 0],
  headDrop: -0.62,
  tail: [
    ...spike([[-1.92, 0.78, 0], [-2.2, 0.92, 0], [-2.42, 0.7, 0], [-2.5, 0.3, 0.02], [-2.54, -0.1, 0.03]], 0.07),
    ...[-0.1, 0, 0.1].flatMap((z) => spike([[-2.52, 0.02, 0.03], [-2.6, -0.2, 0.03 + z], [-2.52 + z * 0.4, -0.55, 0.03 + z]], 0.07)),
  ],
  front: {
    at: [0.85, 0, 0.36],
    slices: [
      [[0.42, 0.28, -0.3, 0.16], [0.05, 0.36, -0.36, 0.28], [-0.3, 0.26, -0.26, 0.22], [-0.58, 0.13, -0.15, 0.12], [-0.78, 0.12, -0.13, 0.11]],
      [[0.04, 0.13, -0.12, 0.12], [-0.12, 0.09, -0.09, 0.08], [-0.34, 0.065, -0.08, 0.062], [-0.52, 0.085, -0.1, 0.08]],
      [[0.02, 0.08, -0.1, 0.075], [-0.12, 0.07, -0.09, 0.07], [-0.18, 0.13, -0.11, 0.1], [-0.32, 0.19, -0.12, 0.125]],
    ],
    joints: [0.74, 0.5, 0.32],
    rest: [0.02, -0.04, 0.02],
  },
  hind: {
    at: [-1.45, 0.12, 0.32],
    slices: [
      [[0.45, 0.3, -0.36, 0.14], [0.05, 0.44, -0.42, 0.29], [-0.3, 0.32, -0.3, 0.22], [-0.6, 0.15, -0.17, 0.12], [-0.8, 0.11, -0.15, 0.1]],
      [[0.04, 0.11, -0.17, 0.105], [-0.14, 0.08, -0.1, 0.075], [-0.4, 0.065, -0.08, 0.06], [-0.6, 0.08, -0.1, 0.075]],
      [[0.02, 0.08, -0.1, 0.075], [-0.12, 0.07, -0.09, 0.065], [-0.18, 0.13, -0.11, 0.095], [-0.32, 0.19, -0.12, 0.12]],
    ],
    joints: [0.76, 0.58, 0.32],
    rest: [0.24, -0.46, 0.22],
  },
};

// Grizzly proportions: clear daylight under the belly, high shoulders, sloping rump, thick straight legs.
const BEAR: Spec = {
  body: [
    [-1.62, 0.58, 0.2, -0.12, 0.26], [-1.45, 0.92, 0.2, -0.42, 0.54], [-1.12, 1.06, 0.18, -0.56, 0.68], [-0.72, 1.06, 0.14, -0.58, 0.7],
    [-0.3, 1.08, 0.14, -0.6, 0.7], [0.1, 1.22, 0.18, -0.62, 0.72], [0.45, 1.5, 0.28, -0.62, 0.74], [0.75, 1.56, 0.38, -0.54, 0.71],
    [1.02, 1.42, 0.46, -0.34, 0.62], [1.25, 1.32, 0.54, -0.1, 0.54], [1.42, 1.24, 0.6, 0.1, 0.46],
  ],
  headAt: [1.32, 0.92, 0],
  headDrop: -0.16,
  tail: spike([[-1.58, 0.52, 0], [-1.74, 0.5, 0], [-1.84, 0.4, 0]], 0.12),
  front: {
    at: [0.72, 0, 0.44],
    slices: [
      [[0.5, 0.32, -0.36, 0.2], [0.05, 0.38, -0.38, 0.31], [-0.35, 0.28, -0.29, 0.255], [-0.62, 0.22, -0.23, 0.21], [-0.86, 0.2, -0.21, 0.19]],
      [[0.05, 0.21, -0.22, 0.2], [-0.16, 0.19, -0.2, 0.18], [-0.4, 0.18, -0.19, 0.17], [-0.58, 0.19, -0.2, 0.18]],
      [[0.03, 0.19, -0.2, 0.18], [-0.08, 0.24, -0.2, 0.2], [-0.16, 0.36, -0.2, 0.22], [-0.24, 0.4, -0.2, 0.21]],
    ],
    joints: [0.8, 0.55, 0.24],
    rest: [0.03, -0.07, 0.04],
  },
  hind: {
    at: [-1.08, 0.04, 0.4],
    slices: [
      [[0.45, 0.34, -0.4, 0.18], [0.05, 0.48, -0.44, 0.33], [-0.32, 0.38, -0.33, 0.28], [-0.62, 0.26, -0.24, 0.21], [-0.86, 0.2, -0.21, 0.18]],
      [[0.05, 0.2, -0.23, 0.19], [-0.16, 0.18, -0.2, 0.17], [-0.4, 0.17, -0.18, 0.16], [-0.58, 0.18, -0.19, 0.17]],
      [[0.03, 0.18, -0.19, 0.17], [-0.08, 0.24, -0.21, 0.195], [-0.16, 0.38, -0.23, 0.215], [-0.24, 0.44, -0.23, 0.205]],
    ],
    joints: [0.82, 0.57, 0.24],
    rest: [0.2, -0.36, 0.16],
  },
};

const BULL_HEAD: Ring[] = [
  [0, 0.36, 0.08, -0.28, 0.26], [0.2, 0.42, 0.13, -0.36, 0.36], [0.42, 0.33, 0.06, -0.37, 0.3], [0.68, 0.2, -0.04, -0.34, 0.2],
  [0.92, 0.12, -0.11, -0.34, 0.17], [1.08, 0.08, -0.14, -0.37, 0.22], [1.2, 0, -0.17, -0.31, 0.14],
];
const BEAR_SKULL: Ring[] = [
  [-0.12, 0.4, 0.06, -0.38, 0.42], [0.1, 0.57, 0.1, -0.44, 0.57], [0.3, 0.61, 0.11, -0.4, 0.58], [0.46, 0.53, 0.08, -0.3, 0.5], [0.58, 0.34, 0.02, -0.24, 0.36],
];
const BEAR_MUZZLE: Ring[] = [
  [0.46, 0.26, 0.02, -0.2, 0.3], [0.62, 0.17, -0.02, -0.2, 0.25], [0.8, 0.14, -0.04, -0.19, 0.22], [0.95, 0.11, -0.05, -0.17, 0.185], [1.02, 0.05, -0.06, -0.13, 0.12],
];
const BEAR_JAW: Ring[] = [
  [0, 0.05, -0.06, -0.2, 0.28], [0.25, 0.02, -0.05, -0.16, 0.21], [0.48, 0.02, -0.04, -0.12, 0.16], [0.6, 0, -0.03, -0.07, 0.09],
];

/** Small round cupped ear: an outer shell and a darker lining. */
const ear = (at: V3, r: number) => {
  const rim = Array.from({ length: 9 }, (_, k): V3 => {
    const a = ((k * 30 - 30) * Math.PI) / 180;
    return [at[0] + 0.05, at[1] + Math.sin(a) * r, at[2] + Math.cos(a) * r];
  });
  const fan = (x: number): Tri[] => rim.slice(1).map((p, k) => [[at[0] + x, at[1] + 0.01, at[2]], rim[k], p]);
  return { outer: mirror(fan(-0.13)), lining: mirror(fan(-0.03)) };
};

export type Pose = {
  /** 0 → 1 pops the folded packet into the animal */ open: number;
  /** gallop strength */ run: number;
  /** gallop cycles completed */ cycle: number;
  /** body pitch; hind feet stay planted */ rear: number;
  /** weight shifted back and down before a charge */ crouch: number;
  /** 0 → 1 lifts and rakes one front foot */ paw: number;
  headTilt: number;
  /** 0 → 1 launches off the hind legs with the forelegs thrown out */ strike: number;
  /** 0 → 1 opens the mouth */ roar: number;
};

/** Faces +x, stands on y = 0. */
export function createAnimal(kind: "bull" | "bear", texture: THREE.Texture, tint: string) {
  const spec = kind === "bull" ? BULL : BEAR;
  const flex = { value: 0 };
  // The spine arches as the animal gathers and stretches; hips and shoulders ride the same curve.
  const arch = (x: number) => flex.value * (1 - (x / 1.6) ** 2);
  const bendable = <M extends THREE.Material>(m: M) => {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.flex = flex;
      shader.vertexShader = `uniform float flex;\n${shader.vertexShader}`.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ntransformed.y += flex * (1. - pow(position.x / 1.6, 2.));",
      );
    };
    return m;
  };
  const sheet = (color = tint, map: THREE.Texture | null = texture) =>
    new THREE.MeshStandardMaterial({ map, color, roughness: 0.68, side: THREE.DoubleSide, flatShading: true });
  const lineMaterial = () => new THREE.LineBasicMaterial({ color: "#151812", transparent: true, opacity: 0.24 });
  const material = sheet();
  const crease = lineMaterial();
  const gloss = (color: string, roughness = 0.12) => new THREE.MeshStandardMaterial({ color, roughness, side: THREE.DoubleSide, flatShading: true });
  const ink = gloss("#070707");
  const ivory = gloss("#f1e8d2", 0.35);

  /** `print` maps the note across the part reading along ±x; 0 uses its plain margin so the folds read. */
  const paper = (tris: Tri[], print: -1 | 0 | 1 = 0, m: THREE.Material = material, line: THREE.Material | null = crease) => {
    const flat = tris.flat();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(flat.flat(), 3));
    g.setAttribute(
      "uv",
      new THREE.Float32BufferAttribute(
        flat.flatMap(([x, y, z]) =>
          print ? [(print * x) / 4.2 + 0.5, (y - Math.abs(z) * 0.25) / 2.5 + 0.36] : [0.86 + x * 0.05, 0.68 + (y + z) * 0.07],
        ),
        2,
      ),
    );
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = mesh.receiveShadow = true;
    if (line) mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 14), line));
    return mesh;
  };
  const bead = (at: V3, r: number, m: THREE.Material, stretch: V3 = [1, 1, 1]) =>
    [1, -1].map((s) => {
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), m);
      mesh.position.set(at[0], at[1], at[2] * s);
      mesh.scale.set(...stretch);
      return mesh;
    });

  const root = new THREE.Group();
  const frame = new THREE.Group();
  root.add(frame);

  /* body, with scales lying back along it: a bull's mane, a bear's whole coat */
  const print = kind === "bull" ? 1 : -1;
  const hide = shell(spec.body);
  const rows = hide.length - 1;
  const coat = kind === "bull" ? [...scales(hide, [13, rows], [0, 7], -2, 0.075), ...scales(hide, [4, 12], [0, 5], -2, 0.03)] : scales(hide, [3, rows], [0, 7], -2, 0.085);
  const bodyPaper = bendable(sheet());
  const body = new THREE.Group();
  body.add(paper(solid(hide), print, bodyPaper, bendable(lineMaterial())), paper(coat, print, bodyPaper, null));
  if (kind === "bull")
    body.add(paper([[[0.95, -0.72, 0], [1.62, 0, 0], [1.42, -0.56, 0]], [[1.62, 0, 0], [1.74, -0.2, 0], [1.42, -0.56, 0]]], print, bodyPaper));
  body.traverse((o) => (o.frustumCulled = false));

  const tail = new THREE.Group();
  const [tx, ty] = [spec.body[0][0] + 0.1, spec.body[1][1] - 0.1];
  const tailMesh = paper(spec.tail);
  tailMesh.position.set(-tx, -ty, 0);
  tail.add(tailMesh);

  /* head */
  const head = new THREE.Group();
  const crest = new THREE.Group(); // horns and ears, last to unfold
  const jaw = new THREE.Group();
  if (kind === "bull") {
    const face = shell(BULL_HEAD);
    const horn = gloss("#d9c9a6", 0.4);
    const hornPath: V3[] = [[0.14, 0.34, 0.18], [0.1, 0.38, 0.32], [0.09, 0.42, 0.48], [0.11, 0.52, 0.66], [0.19, 0.68, 0.79], [0.32, 0.86, 0.83], [0.5, 1.04, 0.79], [0.68, 1.15, 0.7], [0.82, 1.2, 0.6]];
    crest.add(
      paper(mirror(spike(hornPath, 0.14)), 0, horn),
      paper(mirror(spike(hornPath.slice(5), 0.075)), 0, ink, null), // dark tips
      paper(
        mirror([
          [[0.08, 0.2, 0.3], [0.22, 0.08, 0.34], [0, 0.2, 0.56]],
          [[0.22, 0.08, 0.34], [0.02, 0.0, 0.8], [0, 0.2, 0.56]],
          [[0.08, 0.2, 0.3], [0, 0.2, 0.56], [0.02, 0.0, 0.8]],
        ]),
      ),
    );
    head.add(
      paper(solid(face)),
      paper(scales(face, [2, 5], [0, 3], 2, 0.06), 0, material, null), // curls between the horns
      paper(mirror([[[0.3, 0.27, 0.25], [0.6, 0.1, 0.27], [0.4, 0.17, 0.39]]]), 0, material), // scowling brow
      ...bead([0.45, 0.11, 0.285], 0.052, ink),
      ...bead([1.13, -0.08, 0.17], 0.05, ink, [0.9, 0.7, 0.8]),
      paper(mirror([[[0.86, -0.27, 0.155], [1.17, -0.25, 0.17], [1.02, -0.29, 0.2]]]), 0, ink, null),
    );
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.017, 10, 32), new THREE.MeshStandardMaterial({ color: "#ffc447", metalness: 1, roughness: 0.2 }));
    ring.position.set(1.2, -0.27, 0);
    ring.rotation.y = Math.PI / 2;
    head.add(ring);
  } else {
    const skull = shell(BEAR_SKULL);
    const pale = sheet("#cbb48e");
    const ears = ear([0.06, 0.55, 0.42], 0.17);
    crest.add(paper(ears.outer), paper(ears.lining, 0, gloss("#33251a", 0.8), null));
    jaw.position.set(0.4, -0.17, 0);
    const fang = (x: number, y: number, z: number, r: number, h: number) => mirror(spike([[x, y, z], [x + 0.01, y + h / 2, z], [x + 0.02, y + h, z]], r));
    jaw.add(
      paper(solid(shell(BEAR_JAW)), 0, pale),
      paper([...fang(0.52, -0.01, 0.075, 0.03, 0.13), ...[0.2, 0.3, 0.4].flatMap((x) => fang(x, 0, 0.17 - x * 0.12, 0.022, 0.06))], 0, ivory, null),
      paper([[[0.05, 0.06, -0.16], [0.05, 0.06, 0.16], [0.5, 0.035, 0]]], 0, gloss("#7a2a26", 0.5), null), // tongue
    );
    head.add(
      paper(solid(skull)),
      paper(scales(skull, [2, 6], [1, 7], -2, 0.08), 0, material, null), // ruff
      paper(solid(shell(BEAR_MUZZLE)), 0, pale),
      paper([...fang(0.92, -0.14, 0.1, 0.034, -0.16), ...[0.62, 0.72, 0.82].flatMap((x) => fang(x, -0.17, 0.15, 0.022, -0.065))], 0, ivory, null),
      paper(mirror([[[0.4, 0.44, 0.24], [0.66, 0.2, 0.14], [0.52, 0.27, 0.37]]]), 0, material), // scowling brow
      ...bead([0.565, 0.2, 0.255], 0.05, ink),
      bead([1.0, 0.07, 0], 0.095, ink, [0.75, 0.75, 1.15])[0], // big wet nose
      jaw,
    );
  }
  head.add(crest);
  frame.add(body, tail, head);

  /* legs */
  const legs = [spec.hind, spec.front].flatMap((leg, front) =>
    [1, -1].map((side) => {
      const parts = leg.slices.map((slices, n) => {
        const g = new THREE.Group();
        const grid = limb(slices);
        if (kind === "bull" && n === 2) g.add(paper(solid(grid.slice(0, 5))), paper(solid(grid.slice(4)), 0, ink)); // hoof
        else g.add(paper(solid(grid)));
        if (kind === "bull" && n === 0) g.add(paper(scales(grid, [1, grid.length - 3], [0, 5], 2, 0.025), 0, material, null));
        if (kind === "bear" && n < 2) g.add(paper(scales(grid, [1, grid.length - 2], [0, 5], 2, 0.05), 0, material, null));
        return g;
      });
      parts[1].position.y = -leg.joints[0];
      parts[2].position.y = -leg.joints[1];
      parts[0].add(parts[1]);
      parts[1].add(parts[2]);
      if (kind === "bear") {
        const toe = leg.slices[2][3][1];
        const across = [-0.16, -0.08, 0, 0.08, 0.16];
        parts[2].add(
          paper(across.flatMap((z) => spike([[toe - 0.16, -0.08, z], [toe - 0.02, -0.12, z * 1.1], [toe + 0.06, -0.2, z * 1.15]], 0.06)), 0, material, null),
          paper(across.flatMap((z) => spike([[toe + 0.02, -0.15, z * 1.12], [toe + 0.12, -0.16, z * 1.2], [toe + 0.2, -0.235, z * 1.25]], 0.028)), 0, ink, null),
        );
      }
      frame.add(parts[0]);
      // rotary gallop: hind pair lands just before the front pair, each side slightly staggered
      return { ...leg, parts, side, front: !!front, beat: (front ? 0.46 : 0) + (side > 0 ? 0 : 0.13) };
    }),
  );
  const claw = kind === "bear" ? 0.17 : 0; // ground is met by the claw tips first
  const standing = spec.front.joints[0] + spec.front.joints[1] + spec.front.joints[2] - spec.front.at[1];

  const pose = ({ open, run, cycle, rear, crouch, paw, headTilt, strike, roar }: Pose) => {
    const at = (a: number, b: number) => THREE.MathUtils.smoothstep(open, a, b);
    const wave = (offset: number) => Math.sin((cycle + offset) * Math.PI * 2);
    const gait = run * (1 - strike);
    flex.value = gait * wave(0.2) * 0.17 + crouch * 0.05 - strike * 0.08;
    const pitch = rear + gait * wave(0.62) * 0.13 - crouch * 0.07;
    body.scale.z = mix(0.04, 1, at(0, 0.35));

    const out = at(0.2, 0.65);
    let lowest = Infinity;
    for (const { parts, slices, at: hip, rest, joints, side, front, beat } of legs) {
      const swing = wave(beat);
      const lift = Math.max(0, wave(beat + 0.25)); // the foot only leaves the ground while travelling forward
      const scrape = front && side > 0 ? paw : 0;
      const tuck = front ? Math.max(0, rear) * 1.6 * (1 - strike) : 0;
      const reachOut = strike * (front ? 1.05 + side * 0.18 : -0.75);
      const a = rest[0] + gait * (swing * (front ? 0.74 : 0.7) + (front ? 0.12 : -0.08)) - pitch * (1 - run * 0.5) + (front ? -0.32 : 0.36) * crouch + tuck * 0.5 + scrape * 0.4 + reachOut;
      const b = rest[1] + (front ? -1.5 : -1.1) * gait * lift + (front ? 0.12 : -0.74) * crouch - tuck * 1.1 - scrape * 1.05 + strike * (front ? -0.25 : 0.3);
      const c = rest[2] + (front ? -0.7 : 0.8) * gait * lift + (front ? 0.14 : 0.38) * crouch - scrape * 0.35 + strike * (front ? 0.5 : -0.5);
      parts[0].position.set(hip[0], hip[1] + arch(hip[0]), hip[2] * side);
      parts[0].rotation.z = a * out + (1 - out) * (front ? -1.45 : 1.45);
      parts[1].rotation.z = b * out + (1 - out) * (front ? 2.8 : -2.8);
      parts[2].rotation.z = c * out;
      parts[0].scale.z = mix(0.1, 1, out);
      const tread = a + b + c + pitch;
      const [, toe, heel] = slices[2][slices[2].length - 1];
      const sole =
        hip[0] * Math.sin(pitch) + (hip[1] + arch(hip[0])) * Math.cos(pitch) -
        joints[0] * Math.cos(a + pitch) - joints[1] * Math.cos(a + b + pitch) - joints[2] * Math.cos(tread);
      lowest = Math.min(lowest, sole + (toe + claw) * Math.sin(tread), sole + heel * Math.sin(tread));
    }
    // the lowest foot is always the one carrying the body, except for the airborne beat and the final leap
    frame.position.y = mix(standing, -lowest, out) + gait * Math.max(0, wave(0.86)) * 0.16;
    frame.rotation.z = pitch;

    const headOut = at(0.4, 0.8);
    const [hx, hy] = spec.headAt;
    head.position.set(hx, hy + arch(hx), 0);
    head.rotation.z = spec.headDrop + headTilt - pitch * 0.6 + gait * wave(0.75) * 0.1 + (1 - headOut) * 2.8;
    head.scale.z = mix(0.05, 1, headOut);
    jaw.rotation.z = -0.62 * roar;
    crest.scale.setScalar(Math.max(0.001, at(0.68, 1)));
    tail.position.set(tx, ty + arch(tx), 0);
    tail.rotation.z = (1 - at(0.6, 0.95)) * -2.6 - (kind === "bull" ? run * (0.85 + wave(0.1) * 0.25) : 0);
  };

  return { root, pose };
}
