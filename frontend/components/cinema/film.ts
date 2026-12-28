import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import prices from "./prices.json";
import { screens } from "./screens";

/* Every frame is a pure function of progress `p` (0 to 1), so scrolling back plays the film in reverse. */

const { lerp, clamp, degToRad } = THREE.MathUtils;
const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const part = (p: number, from: number, to: number) => ease(clamp((p - from) / (to - from), 0, 1));

const FOV = 30;
const TAN = Math.tan(degToRad(FOV / 2));
const PHONE = { w: 3.72, h: 7.7, d: 0.42, r: 0.62 };
const SCREEN = { w: 3.5, h: 7.48, r: 0.52 };
const GOLD = "#d8b46a";

/** Scroll positions of the scenes. The page's captions use the same numbers. */
export const CUT = { flight: 0.26, reveal: 0.44, turn: 0.56, report: 0.68, filing: 0.8, live: 0.91 };

function rounded(w: number, h: number, r: number) {
  const s = new THREE.Shape();
  const x = w / 2, y = h / 2;
  s.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

/** A flat rounded face whose texture coordinates run 0 to 1. */
function face(w: number, h: number, r: number) {
  const g = new THREE.ShapeGeometry(rounded(w, h, r), 24);
  const at = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / w + 0.5, at.getY(i) / h + 0.5);
  return g;
}

function slab(w: number, h: number, d: number, r: number, bevel: number) {
  const g = new THREE.ExtrudeGeometry(rounded(w - bevel * 2, h - bevel * 2, r - bevel), {
    depth: d - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 6, curveSegments: 24,
  });
  return g.translate(0, 0, -(d - bevel * 2) / 2);
}

/** Streets of towers. Each street is one company and each tower's height is a real closing price. */
function buildCity() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0a0a10");
  scene.fog = new THREE.Fog("#2b1a0e", 10, 100);

  const streets = Object.values(prices.series);
  const days = streets[0].length;
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const material = new THREE.MeshLambertMaterial({ color: "#0d1016" });
  // Lit floors, brighter towards the top, so the towers read as buildings and as a chart at once.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vAt; varying float vTall; varying float vSeed; varying vec3 vFace;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTall = instanceMatrix[1][1]; vAt = position; vFace = normal; vSeed = fract(sin(instanceMatrix[3][0] * 12.9 + instanceMatrix[3][2] * 78.2) * 43758.5);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vAt; varying float vTall; varying float vSeed; varying vec3 vFace;")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        float tall = abs(vTall);
        float up = vAt.y * tall;
        float across = (abs(vFace.x) > .5 ? vAt.z : vAt.x) + .5;
        vec2 grid = vec2(across * 6., up * 5.5);
        vec2 cell = floor(grid), pane = abs(fract(grid) - .5);
        // Past the point where panes are smaller than a pixel they would shimmer, so they blend into a glow.
        float sharp = smoothstep(46., 16., length(vViewPosition));
        float wall = 1. - step(.5, abs(vFace.y));
        float lit = step(.6, fract(sin(dot(cell, vec2(41.3, 17.7)) + vSeed * 91.) * 4375.5));
        float window = wall * mix(.1, lit * step(pane.x, .3) * step(pane.y, .3), sharp);
        vec3 warm = mix(vec3(1., .62, .25), vec3(1., .86, .6), vSeed);
        totalEmissiveRadiance += warm * window * (.18 + .75 * vAt.y * vAt.y);
        // A gold line around each roof draws the price.
        float rim = max(smoothstep(.44, .49, abs(vAt.x)), smoothstep(.42, .48, abs(vAt.z)));
        float crown = mix(rim * .9, smoothstep(tall - .05, tall - .01, up), wall);
        totalEmissiveRadiance += vec3(1., .66, .27) * crown * 1.25;`);
  };

  // The second set hangs below the wet road and stands in for its reflection.
  // Mirroring turns faces inside out, so that set draws its back faces.
  const mirrored = material.clone();
  mirrored.onBeforeCompile = material.onBeforeCompile;
  mirrored.side = THREE.BackSide;
  const sets = [1, -1].map((flip) => ({ flip, towers: new THREE.InstancedMesh(box, flip > 0 ? material : mirrored, streets.length * days) }));
  const m = new THREE.Matrix4();
  streets.forEach((values, s) => {
    const low = Math.min(...values), high = Math.max(...values);
    const side = s % 2 ? 1 : -1, lane = Math.floor(s / 2);
    const x = side * (3.2 + lane * 2.5), scale = 4 + lane * 2.6;
    values.forEach((v, day) => {
      const h = 0.6 + ((v - low) / (high - low)) * scale;
      // Nearest days first across all streets, so towers in front hide those behind before they are shaded.
      for (const { flip, towers } of sets) towers.setMatrixAt(day * streets.length + s, m.makeScale(1.25, h * flip, 0.82).setPosition(x, 0, -day * 1.15));
    });
  });
  for (const { towers } of sets) {
    towers.frustumCulled = false;
    scene.add(towers);
  }

  const road = new THREE.Mesh(new THREE.PlaneGeometry(200, 320), new THREE.MeshBasicMaterial({ color: "#070605", transparent: true, opacity: 0.86 }));
  road.rotation.x = -Math.PI / 2;
  road.position.z = -90;
  scene.add(road);

  // Low sun at the end of the avenue
  const sun = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    vertexShader: "varying vec2 v; void main() { v = uv - .5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: "varying vec2 v; void main() { float d = length(v * vec2(1., 1.7)) * 2.; float glow = pow(max(0., 1. - d), 2.6); gl_FragColor = vec4(mix(vec3(.75, .28, .07), vec3(1.5, 1.05, .6), glow) * glow, 1.); }",
  }));
  sun.scale.set(260, 120, 1);
  sun.position.set(0, 9, -165);
  scene.add(sun);
  scene.add(new THREE.HemisphereLight("#8fa3cf", "#1a1410", 1.1));
  const key = new THREE.DirectionalLight("#ffb765", 3.2);
  key.position.set(0, 5, -20);
  const fill = new THREE.DirectionalLight("#7d93c4", 0.9);
  fill.position.set(6, 9, 12);
  scene.add(key, fill);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 260);
  return { scene, camera };
}

export function createFilm(canvas: HTMLCanvasElement, font: string) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const city = buildCity();
  // The city is filmed into this, and the phone's screen is a window onto it.
  const window3d = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2 });

  const stage = new THREE.Scene();
  stage.background = new THREE.Color("#060607");
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();
  stage.environment = environment.texture;
  stage.environmentIntensity = 0.8;
  const rimGold = new THREE.PointLight(GOLD, 320, 40);
  rimGold.position.set(-7, 4, -4);
  const rimCool = new THREE.PointLight("#9db4e8", 220, 40);
  rimCool.position.set(7, -2, -4);
  const front = new THREE.DirectionalLight("#fff4e2", 1.1);
  front.position.set(3, 5, 9);
  stage.add(rimGold, rimCool, front);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  // A pool of warm light on the studio wall, so the dark phone has an outline
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(44, 30), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: "varying vec2 v; void main() { v = uv - .5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    // The noise hides the colour steps a slow, dark gradient would show.
    fragmentShader: `varying vec2 v; void main() {
      float g = pow(max(0., 1. - length(v) * 2.), 1.7), n = fract(sin(dot(gl_FragCoord.xy, vec2(12.98, 78.23))) * 43758.5) - .5;
      gl_FragColor = vec4(vec3(.34, .245, .13) * g + n / 128., g);
    }`,
  }));
  wall.position.z = -7;
  stage.add(wall);

  /* the phone */
  const art = screens(font);
  const phone = new THREE.Group();
  const metal = new THREE.MeshPhysicalMaterial({ color: "#b89a62", metalness: 1, roughness: 0.28, clearcoat: 0.4 });
  const glass = new THREE.MeshPhysicalMaterial({ color: "#14120f", metalness: 0.2, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.12 });
  const black = new THREE.MeshPhysicalMaterial({ color: "#050506", roughness: 0.12, clearcoat: 1 });
  const add = (g: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, to: THREE.Object3D = phone) => {
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(x, y, z);
    to.add(mesh);
    return mesh;
  };
  add(slab(PHONE.w, PHONE.h, PHONE.d, PHONE.r, 0.08), metal);
  const bezel = face(PHONE.w - 0.12, PHONE.h - 0.12, PHONE.r - 0.06);
  add(bezel, black, 0, 0, PHONE.d / 2 + 0.002);
  add(bezel, glass, 0, 0, -PHONE.d / 2 - 0.002).rotation.y = Math.PI;

  const display = new THREE.ShaderMaterial({
    uniforms: { city: { value: window3d.texture }, ui: { value: art.phone }, size: { value: new THREE.Vector2() }, swap: { value: 0 } },
    vertexShader: "varying vec2 v; void main() { v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `uniform sampler2D city, ui; uniform vec2 size; uniform float swap; varying vec2 v;
      void main() {
        vec3 film = 1. - exp(-texture2D(city, gl_FragCoord.xy / size).rgb * 1.5);
        gl_FragColor = vec4(mix(film, texture2D(ui, v).rgb, swap), 1.);
        #include <colorspace_fragment>
      }`,
    toneMapped: false,
  });
  const body = [...phone.children];
  add(face(SCREEN.w, SCREEN.h, SCREEN.r), display, 0, 0, PHONE.d / 2 + 0.006);
  const island = add(new THREE.CapsuleGeometry(0.13, 0.62, 8, 24), new THREE.MeshBasicMaterial({ color: "#000" }), 0, PHONE.h / 2 - 0.5, PHONE.d / 2);
  island.rotation.z = Math.PI / 2;
  island.scale.z = 0.12;

  // buttons, camera and logo on the back
  for (const [x, y, h] of [[-1, 1.9, 0.34], [-1, 1.2, 0.62], [-1, 0.4, 0.62], [1, 1, 0.95]]) add(slab(0.07, h, 0.13, 0.034, 0.015), metal, x * (PHONE.w / 2 + 0.012), y, 0);
  const lens = new THREE.CylinderGeometry(0.44, 0.47, 0.18, 48).rotateX(Math.PI / 2);
  const ring = new THREE.TorusGeometry(0.43, 0.035, 16, 64);
  const pupil = new THREE.SphereGeometry(0.27, 32, 16);
  const coated = new THREE.MeshPhysicalMaterial({ color: "#0b1026", roughness: 0.04, clearcoat: 1, iridescence: 1, iridescenceIOR: 1.8 });
  const back = -PHONE.d / 2;
  add(slab(1.32, 2.5, 0.16, 0.62, 0.05), glass, 1, PHONE.h / 2 - 1.62, back - 0.05);
  for (const y of [PHONE.h / 2 - 1.05, PHONE.h / 2 - 2.18]) {
    add(lens, black, 1, y, back - 0.17);
    add(ring, metal, 1, y, back - 0.26);
    add(pupil, coated, 1, y, back - 0.2).scale.z = 0.35;
  }
  const mark = [0.42, 0.68, 0.98];
  mark.forEach((h, i) => add(slab(0.17, h, 0.03, 0.05, 0.01), metal, 0.3 - i * 0.3, -0.5 + h / 2, back - 0.015));
  stage.add(phone);

  /* cards that lift off the screen */
  const edge = new THREE.MeshPhysicalMaterial({ color: "#3a3428", metalness: 0.9, roughness: 0.35 });
  const makeCard = (map: THREE.Texture, w: number, h: number) => {
    const group = new THREE.Group();
    add(slab(w, h, 0.09, 0.2, 0.02), edge, 0, 0, 0, group);
    add(face(w - 0.03, h - 0.03, 0.185), new THREE.MeshBasicMaterial({ map, toneMapped: false }), 0, 0, 0.047, group);
    stage.add(group);
    return group;
  };
  const cards = [
    { mesh: makeCard(art.report, 4.7, 3.57), from: CUT.turn, to: CUT.report },
    { mesh: makeCard(art.filing, 4.7, 3.29), from: CUT.report, to: CUT.filing },
    { mesh: makeCard(art.alert, 4.7, 1.97), from: CUT.filing, to: CUT.live },
  ];

  let wide = true;
  let quality = 1;
  let size = [1, 1];
  let near = 3, away = 20;

  const film = {
    /** Draw fewer pixels when the graphics chip cannot keep up, taking most from the city so that text stays sharp. Returns false once it is at the minimum. */
    simplify() {
      if (quality <= 0.5) return false;
      quality -= 0.125;
      film.resize(size[0], size[1]);
      return true;
    },

    resize(width: number, height: number) {
      size = [width, height];
      renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25) * Math.max(quality, 0.75));
      renderer.setSize(width, height, false);
      const pixels = renderer.getDrawingBufferSize(display.uniforms.size.value);
      window3d.setSize(Math.round(pixels.x * 0.8 * quality), Math.round(pixels.y * 0.8 * quality));
      const aspect = width / height;
      wide = aspect > 1;
      camera.aspect = city.camera.aspect = aspect;
      camera.updateProjectionMatrix();
      city.camera.updateProjectionMatrix();
      // Close enough that the screen covers the view, and far enough to show the whole phone.
      near = Math.min(SCREEN.w / aspect, SCREEN.h * 0.7) * 0.9 / (2 * TAN) + PHONE.d / 2;
      away = wide ? (PHONE.h * 1.32) / (2 * TAN) : Math.max((PHONE.h * 1.9) / (2 * TAN), 5.4 / (2 * TAN * aspect));
    },

    render(p: number, seconds: number) {
      const back = part(p, CUT.flight - 0.04, CUT.reveal);
      const turn = part(p, CUT.reveal - 0.01, CUT.turn);
      const leave = part(p, CUT.live, 0.99);
      const swap = p > (CUT.reveal + CUT.turn) / 2 - 0.005 ? 1 : 0; // changes while the screen faces away

      // During the flight the screen fills the view, so nothing behind it needs drawing.
      for (const o of body) o.visible = back > 0;
      wall.visible = back > 0;
      if (!swap) {
        const fly = clamp(p / CUT.reveal, 0, 1);
        city.camera.position.set(Math.sin(fly * 3) * 0.5, lerp(7.5, 2.1, part(fly, 0, 0.75)), lerp(12, -34, fly));
        city.camera.lookAt(0, lerp(3, 3.4, fly), city.camera.position.z - 24);
        city.camera.rotation.z = Math.sin(fly * 5) * 0.025;
        renderer.setRenderTarget(window3d);
        renderer.render(city.scene, city.camera);
        renderer.setRenderTarget(null);
      }

      const sway = 1 - leave * 0.6;
      const tilt = part(p, CUT.turn - 0.04, CUT.turn + 0.05) * (1 - leave);
      // While captions are up the phone stands beside them on a wide screen, or below them on a phone.
      const aside = part(p, CUT.reveal - 0.06, CUT.turn) * (1 - leave);
      phone.position.set(wide ? aside * 3.1 : 0, (wide ? 0 : -2.1 * part(p, CUT.reveal - 0.08, CUT.reveal)) + Math.sin(seconds * 0.8) * 0.05 * back, 0);
      phone.rotation.set(
        tilt * 0.12 + Math.sin(seconds * 0.5) * 0.015 * back * sway,
        turn * Math.PI * 2 - tilt * 0.42 + Math.sin(seconds * 0.6) * 0.03 * back * sway,
        tilt * 0.05,
      );
      display.uniforms.swap.value = swap;
      camera.position.set(0, leave * -0.75, lerp(near, away, back) * (1 + leave * 0.2));
      wall.position.x = phone.position.x * 1.2;

      for (const { mesh, from, to } of cards) {
        const rise = part(p, from - 0.015, from + 0.045);
        const go = part(p, to - 0.035, to + 0.015);
        const out = rise * (1 - go);
        mesh.visible = out > 0.002 && turn > 0.98; // never seen from behind
        // Starts flat on the screen, lifts towards the viewer, then drops back into the phone.
        mesh.position.set(phone.position.x - out * (wide ? 0.55 : 0), phone.position.y + lerp(0.2, 0.55, out), 0.25 + out * 2.6);
        mesh.rotation.set(phone.rotation.x * 0.6, (phone.rotation.y - turn * Math.PI * 2) * 0.55, 0);
        mesh.scale.setScalar(lerp(0.62, wide ? 1 : 0.8, out));
      }
      renderer.render(stage, camera);
    },

    dispose() {
      for (const scene of [stage, city.scene]) scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        for (const mat of [o.material].flat()) mat.dispose();
      });
      Object.values(art).forEach((t) => t.dispose());
      window3d.dispose();
      environment.dispose();
      renderer.dispose();
    },
  };
  return film;
}
