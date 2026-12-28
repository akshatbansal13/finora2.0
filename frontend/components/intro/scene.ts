import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createMirror } from "./mirror";
import { createAnimal, createSheet } from "./origami";
import { coinBump, glowTexture } from "./textures";
import { createTycoon, SOLE } from "./tycoon";

/* Everything is a pure function of scroll progress `p` (0 → 1), so scrubbing back rewinds it. */
const ARENA = 16; // height the coin reaches; the fight happens up there
const FLOOR = ARENA - 2.6;
const FOV = 35;
const TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2));

export const IMPACT = 0.86;
export const BURST = 0.31;
export const CHARGE = 0.785;
/** The dust has settled into the wordmark. */
export const SETTLED = 0.97;

export const NOTES = [1, 5, 10, 20, 50, 100] as const;
export const loadNotes = () => {
  const loader = new THREE.TextureLoader();
  return Promise.all(
    NOTES.map(async (value) => {
      const texture = await loader.loadAsync(`/notes/${value}.webp`);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      return texture;
    }),
  );
};

const { lerp, clamp, smoothstep: smooth } = THREE.MathUtils;
const linear = (p: number, a: number, b: number) => clamp((p - a) / (b - a), 0, 1);
const bump = (p: number, a: number, b: number) => Math.sin(linear(p, a, b) * Math.PI);

/** Deterministic noise so the layout is identical on every visit. */
const rnd = (i: number, k: number) => {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export function createIntroScene(canvas: HTMLCanvasElement, title: HTMLElement, notes: THREE.Texture[], font: string) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.03);
  room.dispose();
  pmrem.dispose();
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.55;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 80);

  /* lights travel with the camera height */
  const lights = new THREE.Group();
  const key = new THREE.DirectionalLight("#fff1d6", 2.6);
  key.position.set(-4, 7, 8);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -8, right: 8, top: 7, bottom: -7, near: 1, far: 26 });
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.03;
  const leftRim = new THREE.PointLight("#ffffff", 90, 20);
  leftRim.position.set(-6.5, 2, -3);
  const rightRim = new THREE.PointLight("#ffe6bf", 90, 20);
  rightRim.position.set(6.5, 2, -3);
  lights.add(key, key.target, leftRim, rightRim);
  scene.add(lights);

  const glow = glowTexture();

  /* the glass they stand on */
  const GROUND = -1.72;
  const stage = createMirror(2.6);
  stage.mesh.position.y = GROUND;
  const arena = createMirror(9);
  arena.mesh.position.y = FLOOR;
  scene.add(stage.mesh, arena.mesh);

  /* act 1: tycoon and coin */
  const tycoon = createTycoon();
  const FIGURE = 0.64;
  tycoon.root.scale.setScalar(FIGURE);
  tycoon.root.position.y = GROUND - SOLE * FIGURE;
  scene.add(tycoon.root);

  const goldMetal = new THREE.MeshStandardMaterial({ color: "#ffc447", metalness: 1, roughness: 0.22, envMapIntensity: 2.2 });
  const faceMetal = goldMetal.clone();
  faceMetal.bumpMap = coinBump(font);
  faceMetal.bumpScale = 6;
  const coin = new THREE.Group();
  const rim = new THREE.LatheGeometry(
    [[0.36, -0.03], [0.375, -0.05], [0.41, -0.05], [0.42, -0.035], [0.42, 0.035], [0.41, 0.05], [0.375, 0.05], [0.36, 0.03]].map(
      ([x, y]) => new THREE.Vector2(x, y),
    ),
    96,
  ).rotateX(Math.PI / 2);
  const face = new THREE.CircleGeometry(0.365, 64);
  const front = new THREE.Mesh(face, faceMetal);
  front.position.z = 0.035;
  const back = front.clone();
  back.position.z = -0.035;
  back.rotation.x = Math.PI;
  coin.add(new THREE.Mesh(rim, goldMetal), front, back);
  coin.traverse((o) => (o.castShadow = true));
  scene.add(coin);

  /* gold dust gives the climb something to move past */
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      Array.from({ length: 700 }, (_, i) => [(rnd(i, 1) - 0.5) * 18, rnd(i, 2) * (ARENA + 8) - 3, rnd(i, 3) * -9 + 1.5]).flat(),
      3,
    ),
  );
  const dust = new THREE.Points(
    dustGeometry,
    new THREE.PointsMaterial({ color: "#ffd98a", size: 0.07, map: glow, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  scene.add(dust);

  const dummy = new THREE.Object3D();

  /** Instanced debris thrown outward from a point as q goes 0 → 1. */
  const debris = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number, reach: number, gravity: number, salt = 0) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return (origin: THREE.Vector3, q: number, time: number) => {
      mesh.visible = q > 0;
      if (!mesh.visible) return;
      const out = 1 - Math.exp(-4 * q);
      for (let n = 0; n < count; n++) {
        const i = n + salt;
        const a = rnd(i, 4) * Math.PI * 2;
        const up = rnd(i, 5) * 2 - 1;
        const flat = Math.sqrt(1 - up * up);
        const r = reach * (0.25 + rnd(i, 6) * 0.75) * out;
        dummy.position.set(
          origin.x + Math.cos(a) * flat * r * 1.5,
          Math.max(FLOOR + 0.02 + rnd(i, 11) * 0.03, origin.y + up * r + r * 0.25 - gravity * q * q * (0.5 + rnd(i, 7))), // comes to rest on the glass
          origin.z + Math.sin(a) * flat * r * 0.8,
        );
        dummy.rotation.set(rnd(i, 8) * 6 + q * 14 + time * 0.5, rnd(i, 9) * 6 + q * 9, time * 0.3 + i);
        dummy.scale.setScalar((0.5 + rnd(i, 10)) * smooth(1 - q, 0, 0.55));
        dummy.updateMatrix();
        mesh.setMatrixAt(n, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };
  };
  const coinBurst = debris(new THREE.CylinderGeometry(0.075, 0.075, 0.018, 20), goldMetal, 160, 4.5, 6);
  // both fighters shred into strips of the notes they were folded from
  const scraps = [notes[5], notes[2]].flatMap((map, m) => {
    const material = new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.7 });
    return [0, 1, 2, 3].map((patch) => {
      const strip = new THREE.PlaneGeometry(0.3, 0.12, 3, 1);
      const { position, uv } = strip.attributes;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, 0.08 + patch * 0.22 + uv.getX(i) * 0.16, 0.2 + ((patch * 0.27) % 0.6) + uv.getY(i) * 0.15);
        position.setZ(i, Math.sin(position.getX(i) * 9) * 0.03);
      }
      return debris(strip, material, 34, 4.6, 3.4, (m * 4 + patch + 1) * 500);
    });
  });

  /* act 2: money rain */
  const curl = new THREE.PlaneGeometry(1.3, 0.55, 12, 2);
  const cp = curl.attributes.position;
  for (let i = 0; i < cp.count; i++) cp.setZ(i, Math.sin(cp.getX(i) * 3.2) * 0.13 + cp.getX(i) * cp.getY(i) * 0.15);
  curl.computeVertexNormals();
  const RAIN = window.innerWidth < 768 ? 20 : 42; // per denomination
  const rain = notes.map((map) => {
    const mesh = new THREE.InstancedMesh(curl, new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.75 }), RAIN);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  });

  /* act 3: the two notes that become the bull and the bear */
  const fighter = (kind: "bull" | "bear", map: THREE.Texture, tint: string, side: -1 | 1) => {
    const sheet = createSheet();
    const note = new THREE.Mesh(sheet.geometry, new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.75, flatShading: true }));
    note.castShadow = true;
    note.frustumCulled = false;
    const animal = createAnimal(kind, map, tint);
    const facing = new THREE.Group();
    facing.add(animal.root);
    scene.add(note, facing);
    return { sheet, note, animal, facing, side };
  };
  const fighters = [fighter("bull", notes[5], "#c4c0b6", -1), fighter("bear", notes[2], "#8f6d49", 1)];

  /* finale: gold dust leaves the impact and settles into the wordmark, all on the GPU */
  const GRAINS = window.innerWidth < 768 ? 7000 : 16000;
  const wordGeometry = new THREE.BufferGeometry();
  const target = new THREE.BufferAttribute(new Float32Array(GRAINS * 3), 3);
  wordGeometry.setAttribute("position", target);
  wordGeometry.setAttribute(
    "seed",
    new THREE.Float32BufferAttribute(Array.from({ length: GRAINS }, (_, i) => [rnd(i, 21), rnd(i, 22), rnd(i, 23), rnd(i, 24)]).flat(), 4),
  );
  const wordUniforms = { q: { value: 0 }, time: { value: 0 }, size: { value: 1 }, origin: { value: new THREE.Vector3() } };
  const word = new THREE.Points(
    wordGeometry,
    new THREE.ShaderMaterial({
      uniforms: wordUniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        uniform float q, time, size; uniform vec3 origin; attribute vec4 seed; varying float glow; varying float warm;
        void main() {
          float turn = seed.x * 6.2832, up = seed.y * 2. - 1.;
          vec3 dir = vec3(cos(turn) * sqrt(1. - up * up) * 1.7, up, sin(turn) * sqrt(1. - up * up));
          vec3 loose = origin + dir * (.6 + 4.2 * seed.z) * (1. - exp(-7. * q));
          loose += .35 * vec3(sin(time * .5 + seed.w * 40. + loose.y), cos(time * .4 + seed.x * 40. + loose.x), 0.) * min(1., q * 4.);
          float along = clamp((position.x + 5.) / 10., 0., 1.);
          float start = .2 + along * .22 + seed.w * .16;
          float t = clamp((q - start) / .42, 0., 1.);
          t = t * t * t * (t * (t * 6. - 15.) + 10.);
          vec3 p = mix(loose, position, t);
          p.z += sin(t * 3.1416) * (seed.y - .3) * 1.6;
          vec4 view = modelViewMatrix * vec4(p, 1.);
          gl_Position = projectionMatrix * view;
          gl_PointSize = size * mix(1. + seed.w * 2.4, 1.25, t) / -view.z;
          glow = smoothstep(0., .03, q) * (1. - smoothstep(.93, 1., q)) * mix(.35 + .5 * seed.z, .8, t);
          warm = (1. - t) * .8 + .2 * seed.x;
        }`,
      fragmentShader: `
        varying float glow; varying float warm;
        void main() {
          float d = length(gl_PointCoord - .5);
          gl_FragColor = vec4(mix(vec3(.93, .9, .86), vec3(1., .72, .32), warm), glow * smoothstep(.5, .1, d));
        }`,
    }),
  );
  word.frustumCulled = false;
  scene.add(word);

  const coinAt = new THREE.Vector3();
  const DIST = 11.5;
  const OPEN_DIST = 11.5;
  const portrait = () => (aspect < 1 ? 1.35 : 1);
  let aspect = 1;
  /** Tycoon → rides the coin → pulls back for the arena. Returns the height it looks at. */
  const placeCamera = (p: number) => {
    const follow = smooth(p, 0.05, 0.12);
    const close = smooth(p, 0.05, 0.24);
    const wide = smooth(p, BURST, 0.42);
    const track = follow * (1 - wide); // the arena shots must not depend on where the coin is
    // drops low and closes in as they run at each other
    const rush = smooth(p, 0.795, IMPACT - 0.004) * (1 - smooth(p, IMPACT, 0.93)) * (aspect < 1 ? 0.3 : 1);
    const coinDist = lerp(2.6, 1.55, smooth(p, 0.24, BURST)) * (aspect < 1 ? 1.5 : 1);
    const dist = lerp(lerp(OPEN_DIST * portrait(), coinDist, close), DIST, wide) - rush * 3.6;
    const lookY = lerp(lerp(-0.12, coinAt.y, follow), ARENA - 0.75 - rush * 0.8, wide);
    // one soft, damped recoil on impact
    const since = Math.max(0, p - IMPACT);
    const jolt = Math.exp(-since * 60) * Math.sin(since * 260) * 0.16;
    const thud = Math.abs(Math.sin(linear(p, CHARGE, IMPACT) * 15)) ** 6 * rush * 0.035; // hoofbeats
    camera.position.set(
      coinAt.x * track,
      lookY + lerp(0.25, 0, follow) + wide * 0.5 - rush * 0.25 + jolt + thud,
      coinAt.z * track + dist,
    );
    camera.lookAt(coinAt.x * track, lookY, 0);
    return lookY;
  };

  let quality = Math.min(window.devicePixelRatio, 1.5);
  const resize = (w: number, h: number) => {
    if (!w || !h) return; // hidden, as it is for a moment when the intro is replayed
    aspect = w / h;
    renderer.setPixelRatio(quality);
    renderer.setSize(w, h, false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    wordUniforms.size.value = renderer.getPixelRatio() * h * 0.022;
    layWord(w, h);
  };

  /** Finds where the real heading sits on screen so the dust lands exactly on its letters. */
  const layWord = (w: number, h: number) => {
    const page = document.createElement("canvas");
    page.width = w;
    page.height = h;
    const c = page.getContext("2d", { willReadFrequently: true })!;
    const style = getComputedStyle(title);
    const box = title.getBoundingClientRect();
    const view = canvas.getBoundingClientRect();
    c.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    c.letterSpacing = style.letterSpacing;
    const text = title.textContent ?? "";
    const m = c.measureText(text);
    const baseline = box.top - view.top + (box.height - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent;
    c.fillText(text, box.left - view.left + parseFloat(style.paddingLeft), baseline);
    const { data } = c.getImageData(0, 0, w, h);
    const inked: number[] = [];
    for (let i = 3; i < data.length; i += 4) if (data[i] > 110) inked.push((i - 3) / 4);
    if (!inked.length) return;
    placeCamera(1);
    camera.updateMatrixWorld();
    const ray = new THREE.Vector3();
    for (let i = 0; i < GRAINS; i++) {
      const at = inked[Math.floor(rnd(i, 25) * inked.length)];
      ray.set((((at % w) + rnd(i, 26)) / w) * 2 - 1, 1 - ((Math.floor(at / w) + rnd(i, 27)) / h) * 2, 0.5).unproject(camera).sub(camera.position);
      ray.multiplyScalar(-camera.position.z / ray.z).add(camera.position);
      target.setXYZ(i, ray.x, ray.y, ray.z);
    }
    target.needsUpdate = true;
  };

  const clash = new THREE.Vector3(0, FLOOR + 1, 0);
  wordUniforms.origin.value = clash;

  const STRIDE = 2.3;
  const poseFighter = ({ sheet, note, animal, facing, side }: (typeof fighters)[number], p: number, time: number) => {
    const half = TAN * DIST * aspect;
    const size = clamp(half / 6.6, 0.34, 1) * 0.64;
    const home = Math.min(half * 0.62, 4.3);
    const stagger = side > 0 ? 0.012 : 0; // bear folds a beat later
    const q = p - stagger;

    // note: falls out of the rain, faces us, folds up
    const arrive = smooth(q, 0.43, 0.51);
    const folding = linear(q, 0.52, 0.625);
    const swap = 0.63;
    note.visible = q > 0.43 && q < swap;
    const hover = ARENA + 0.35;
    const spin = smooth(q, 0.605, 0.655) * Math.PI * 2;
    if (note.visible) {
      sheet.fold(folding);
      note.position.set(side * home * lerp(0.55, 0.95, arrive), lerp(ARENA + 7, hover, arrive), lerp(-3, 1, arrive));
      note.rotation.set((1 - arrive) * 5 - 0.12, (1 - arrive) * 4 * side + spin - side * 0.15, (1 - arrive) * side * 2 + Math.sin(time * 1.4 + side) * 0.03);
      note.scale.setScalar(size * lerp(0.7, 1.15, arrive));
    }

    // animal: pops open, drops to the floor, squares up, charges
    facing.visible = q >= swap && p < IMPACT + 0.004;
    if (!facing.visible) return;
    const bear = side > 0;
    const contact = (bear ? 1.75 : 2.2) * size;
    const crouch = smooth(p, 0.752, 0.783) - smooth(p, CHARGE, CHARGE + 0.012);
    const start = home + crouch * 0.24 * size + smooth(p, 0.752, 0.783) * 0.3 * size;
    chargeStart = start;
    const t = linear(p, CHARGE, IMPACT);
    const travelled = 0.55 * t ** 2.6 + 0.45 * t ** 1.4; // explodes off the mark, flat out at the end
    const run = smooth(t, 0, 0.12);
    const strike = smooth(t, 0.8, 0.97);
    const x = lerp(start, contact, travelled);
    const open = linear(q, swap, 0.692);
    const drop = linear(q, 0.688, 0.712) ** 2;
    facing.position.set(side * x, lerp(hover - 1.3 * size, FLOOR, drop) + strike * (bear ? 0.42 : 0.1) * size, lerp(1, bear ? -0.1 : 0.1, drop));
    facing.rotation.y = (bear ? Math.PI : 0) + spin + side * 0.3 * (1 - smooth(t, 0, 0.5)) * drop;
    const squash = bump(q, 0.71, 0.73) * 0.1;
    facing.scale.set(size * (1 + squash), size * (1 - squash), size * (1 + squash));

    const breathe = Math.sin(time * 1.9 + side) * 0.03 * drop * (1 - run);
    const rear = bear ? smooth(p, 0.72, 0.738) * (1 - smooth(p, 0.744, 0.762)) * 0.62 : 0;
    const squareUp = smooth(p, 0.72, 0.74) * (1 - run);
    animal.pose({
      open,
      run,
      // distance covered sets the stride, so planted feet do not skate
      cycle: ((start - x) / size) / STRIDE + (bear ? 0.35 : 0),
      // the bear launches itself; the bull drives in low, then hooks upward
      rear: rear + (bear ? 0.5 : 0.16) * strike,
      crouch,
      paw: bear ? 0 : squareUp * (1 - crouch) * Math.max(0, Math.sin(time * 4.2)),
      headTilt: breathe + (bear ? rear * 0.45 + 0.12 * run : -0.16 * squareUp - 0.42 * smooth(t, 0.05, 0.6) + 0.75 * smooth(t, 0.88, 1)),
      strike: strike * (bear ? 1 : 0.35),
      roar: bear ? Math.max(smooth(p, 0.726, 0.738) * (1 - smooth(p, 0.752, 0.764)) * (0.85 + Math.sin(time * 16) * 0.08), smooth(t, 0.05, 0.3) * 0.55 + strike * 0.45) : 0,
    });
  };

  /* dust thrown back by every footfall of the charge */
  const PUFFS = 14;
  const FALLS = 4 * 4; // footfalls per fighter
  const puffPosition = new THREE.BufferAttribute(new Float32Array(2 * FALLS * PUFFS * 3), 3);
  const puffColor = new THREE.BufferAttribute(new Float32Array(2 * FALLS * PUFFS * 4), 4); // alpha carries the fade
  const puffGeometry = new THREE.BufferGeometry();
  puffGeometry.setAttribute("position", puffPosition);
  puffGeometry.setAttribute("color", puffColor);
  const puffs = new THREE.Points(
    puffGeometry,
    new THREE.PointsMaterial({ size: 0.75, map: glow, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  puffs.frustumCulled = false;
  scene.add(puffs);
  const kickUp = (p: number) => {
    puffs.visible = p > CHARGE && p < 0.9;
    if (!puffs.visible) return;
    const settle = 1 - smooth(p, IMPACT, 0.9);
    fighters.forEach(({ facing, side }, f) => {
      const size = facing.scale.y;
      const x = Math.abs(facing.position.x);
      for (let k = 0; k < FALLS; k++) {
        const front = k % 4 > 1;
        const fall = Math.floor(k / 4) * 0.5 + (k % 4) * 0.12 + 0.05; // cycles since the start of the run
        const fallX = chargeStart - fall * STRIDE * size;
        const age = (fallX - x) / (STRIDE * size) + (p > IMPACT ? (p - IMPACT) * 20 : 0);
        const alive = age > 0 && age < 0.9 ? (1 - age / 0.9) ** 1.5 * smooth(age, 0, 0.22) * settle : 0;
        for (let n = 0; n < PUFFS; n++) {
          const i = (f * FALLS + k) * PUFFS + n;
          const fly = 1 - Math.exp(-3.5 * Math.max(0, age));
          puffPosition.setXYZ(
            i,
            side * (fallX + (front ? -0.8 : 1.3) * size + (0.12 + fly) * (0.2 + rnd(i, 31) * 1.1)),
            FLOOR + 0.04 + fly * rnd(i, 32) * 0.55 * (1 - age * 0.6),
            (k % 2 ? -0.25 : 0.25) + (0.25 + fly) * (rnd(i, 33) - 0.5) * 0.8,
          );
          puffColor.setXYZW(i, 1, 0.92, 0.8, alive * 0.1);
        }
      }
    });
    puffPosition.needsUpdate = puffColor.needsUpdate = true;
  };
  let chargeStart = 4.3;

  let slow = 0;
  let rainClock = 0;
  let last = 0;

  /* the tycoon strolls in from the right */
  let strolled = 0; // seconds into the walk
  let atCentre = false;
  let arrivedAt = 0;
  let launchY = 0;
  const arrived = () => atCentre;

  /** `hurry` quickens the entrance for anyone already scrolling. */
  const render = (p: number, time: number, hurry: boolean) => {
    const dt = Math.min(time - last, 0.1);
    last = time;
    // trade sharpness for smoothness when the machine cannot keep up
    slow = dt > 0.022 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 30 && quality > 1) {
      slow = 0;
      wordUniforms.size.value /= quality;
      quality = Math.max(1, quality - 0.25);
      wordUniforms.size.value *= quality;
      renderer.setPixelRatio(quality);
    }

    /* coin */
    const from = TAN * OPEN_DIST * portrait() * aspect + 1.1;
    const PACE = 1.1;
    const SLOWING = 1.7; // seconds to come to a stop
    const cruise = from / PACE - SLOWING / 2;
    const arrival = cruise + SLOWING;
    if (!atCentre) {
      strolled += dt * (hurry ? 1.8 : 1);
      atCentre = strolled >= arrival;
      arrivedAt = time;
    }
    const clock = atCentre ? arrival : strolled;
    const braking = Math.max(0, clock - cruise);
    const x = Math.max(0, from - PACE * (clock - (braking * braking) / (2 * SLOWING)));
    tycoon.root.position.x = x;
    stage.follow(x);

    const settled = clamp((time - arrivedAt - 0.5) / 0.4, 0, 1); // a beat before the first toss
    const idle = (1 - smooth(p, 0, 0.02)) * settled;
    const hopT = (Math.max(0, time - arrivedAt - 0.9) % 1.8) / 1.05;
    const hop = hopT < 1 ? 4 * hopT * (1 - hopT) : 0;
    const flick = Math.max(smooth(p, 0.03, 0.045) - smooth(p, 0.06, 0.09), idle * (hopT < 0.35 ? 1 - hopT / 0.35 : 0));
    const lift = -0.22 * bump(p, 0.005, 0.045) + 0.5 * bump(p, 0.035, 0.1) + idle * hop * 0.05;
    const climb = linear(p, 0.042, 0.27);
    const rise = 1 - (1 - climb) ** 1.7;
    tycoon.root.visible = p < 0.24;
    const hand = tycoon.pose({
      lift,
      flick,
      look: Math.max(smooth(p, 0.045, 0.09), idle * hop * 0.45),
      time,
      walked: (from - x) / FIGURE,
      distance: from / FIGURE,
      turn: -1.45 * (1 - smooth(clock, arrival - 1.1, arrival)),
      gaze: -1.5 * (1 - smooth(clock, arrival - 1.45, arrival - 0.45)), // the head turns first
    });
    if (!climb || !launchY) launchY = hand.y;
    const restY = climb > 0 ? launchY : hand.y;
    const drift = smooth(climb, 0, 0.6);
    coinAt.set(lerp(hand.x, 0, drift), lerp(restY, ARENA, rise) + idle * hop * 0.62, lerp(hand.z, 0, drift));
    coin.position.copy(coinAt);
    coin.scale.setScalar(lerp(0.6, 1, smooth(climb, 0, 0.5)));
    const turns = (1 - (1 - climb) ** 2) * 7;
    // rests flat on the thumb, ends square to the camera
    coin.rotation.x = -Math.PI / 2 + climb * (Math.PI / 2) + (turns + idle * (hopT < 1 ? hopT * 2 : 0)) * Math.PI * 2;
    coin.rotation.y = Math.sin(time * 1.3) * 0.12 * climb + smooth(p, 0.285, BURST) * Math.PI * 2;
    coin.visible = p < BURST;
    stage.mesh.visible = p < 0.24;
    arena.mesh.visible = p > BURST && p < 0.95; // the coin climbs through where it will be
    arena.fade(1 - smooth(p, IMPACT, 0.95)); // pure black behind the title
    coinBurst(coinAt, linear(p, BURST, 0.45), time);

    /* rain */
    const raining = p > BURST && p < 0.95;
    rainClock = raining ? rainClock + dt * 0.55 : 0;
    const fallen = Math.max(0, p - BURST) * 95 + rainClock;
    const thin = 1 - 0.6 * smooth(p, 0.5, 0.6) - 0.5 * smooth(p, 0.72, IMPACT);
    const clearStage = smooth(p, 0.42, 0.52); // keep the fighters unobstructed
    const DROP = ARENA + 7 - FLOOR; // notes vanish as they meet the glass
    const spread = Math.max(TAN * 17 * aspect, 5);
    rain.forEach((mesh, m) => {
      mesh.visible = raining;
      if (!raining) return;
      for (let i = 0; i < RAIN; i++) {
        const s = i + m * 1000;
        const depth = rnd(s, 1);
        const d = fallen * (0.65 + rnd(s, 2) * 0.6) - rnd(s, 3) * DROP;
        const fall = d < 0 ? 0 : d % DROP;
        const kept = 1 - smooth(rnd(s, 4), thin - 0.05, thin + 0.05);
        const z = lerp(lerp(-8, 4, depth), -2.5 - depth * 6, clearStage);
        dummy.position.set(
          (rnd(s, 5) - 0.5) * 2 * spread + Math.sin(d * 0.6 + s) * 0.5,
          ARENA + 7 - fall,
          z,
        );
        dummy.rotation.set(d * (0.5 + rnd(s, 6)) + s, d * 0.4 * (rnd(s, 7) - 0.5) + s * 2, Math.sin(d * 0.7 + s) * 0.8);
        dummy.scale.setScalar(d < 0 ? 0 : kept * smooth(DROP - fall, 0, 0.4));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    });

    /* fight */
    fighters.forEach((f) => poseFighter(f, p, time));
    kickUp(p);
    const after = linear(p, IMPACT, 1);
    scraps.forEach((burst) => burst(clash, p > 0.988 ? 0 : after, time));
    wordUniforms.q.value = linear(p, IMPACT, SETTLED);
    wordUniforms.time.value = time;
    word.visible = p > IMPACT && p < SETTLED;
    dust.material.opacity = 0.75 * (1 - smooth(p, IMPACT, 0.95)); // nothing but black behind the title

    const lookY = placeCamera(p);
    lights.position.y = lookY;
    const duel = smooth(p, 0.6, 0.72);
    leftRim.intensity = lerp(80, 110, duel);
    rightRim.intensity = lerp(60, 110, duel);

    renderer.render(scene, camera);
  };

  const dispose = () => {
    scene.traverse((o) => {
      const { geometry, material } = o as THREE.Mesh;
      geometry?.dispose();
      for (const m of material ? [material].flat() : []) {
        for (const value of Object.values(m)) if (value instanceof THREE.Texture) value.dispose();
        m.dispose();
      }
    });
    stage.dispose();
    arena.dispose();
    environment.dispose();
    renderer.dispose();
  };

  /** Links shaders off the main thread, once for the screen and once for the reflections, which need their own variant. */
  const compile = (...objects: THREE.Object3D[]) => {
    const jobs = [null, stage.target].flatMap((output) => {
      renderer.setRenderTarget(output);
      return objects.map((object) => renderer.compileAsync(object, camera, scene));
    });
    renderer.setRenderTarget(null);
    return Promise.all(jobs);
  };
  /** Resolves once the opening act can be drawn; the later acts keep compiling while it plays. */
  const warm = async () => {
    await compile(tycoon.root, coin, dust, stage.mesh);
    notes.forEach((texture) => renderer.initTexture(texture));
    return () => compile(scene);
  };

  return { render, resize, warm, arrived, dispose };
}
