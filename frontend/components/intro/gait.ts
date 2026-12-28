/**
 * The entrance walk, planned as footsteps. Everything depends only on the ground covered, so a planted
 * foot stays exactly where it landed. Units are the figure's own; travel is measured from off-stage.
 */
export const STRIDE = 1.7; // two steps
export const ANKLE = 0.142; // ankle above the sole
const HOLD = 0.3; // half the share of a stride a foot spends planted
const HEEL = 0.15;
const TOE = 0.3;

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const ease = (x: number, a: number, b: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export type Plan = {
  /** last regular footfall */ last: number;
  /** when that foot leaves the ground */ lift: number;
  /** where it finally comes to rest */ rest: number;
  /** when it gets there */ land: number;
};
export type Step = {
  /** where the sole is, along the line of travel */ at: number;
  /** clearance under it */ up: number;
  /** foot pitch: + heel raised, - toes raised */ pitch: number;
  /** 0 on regular steps → 1 standing at rest */ settled: number;
};

/** Footsteps that end with the feet side by side, `half` a hip-width either side of `end`. */
export const plans = (end: number, half: number) => {
  const lead = end + half;
  return {
    lead: { last: lead - STRIDE, lift: lead - STRIDE * (1 - HOLD), rest: lead, land: lead - STRIDE * HOLD } as Plan,
    trail: { last: lead - STRIDE / 2, lift: end - 0.2, rest: end - half, land: end - 0.02 } as Plan,
    cane: { last: lead + 0.25 - STRIDE, lift: end - 0.7, rest: end - 0.98, land: end - 0.1 } as Plan,
  };
};

export function step(d: number, { last, lift, rest, land }: Plan): Step {
  if (d >= land) return { at: rest, up: 0, pitch: -0.12 * (1 - ease(d, land, land + 0.18)), settled: 1 };
  const n = Math.min(0, Math.floor((d - last) / STRIDE + HOLD));
  const from = last + n * STRIDE;
  const final = n === 0;
  const off = final ? lift : from + HOLD * STRIDE;
  const down = final ? land : from + (1 - HOLD) * STRIDE;
  if (d <= off) {
    const landed = from - HOLD * STRIDE;
    // heel strikes, the sole rolls flat, then the heel peels away until the toes push off
    return { at: from, up: 0, pitch: -0.36 * (1 - ease(d, landed, landed + 0.2)) + 0.68 * ease(d, from + 0.04, off + 0.12) / ease(off, from + 0.04, off + 0.12), settled: 0 };
  }
  const u = (d - off) / (down - off);
  const next = final ? rest : from + STRIDE;
  return {
    at: mix(from, next, mix(u, ease(u, 0, 1), 0.75)),
    up: 0.075 * Math.sin(Math.PI * u) ** 1.5,
    pitch: mix(0.68 * (1 - ease(u, 0.05, 0.6)), final ? -0.12 : -0.36, ease(u, 0.45, 1)),
    settled: final ? ease(u, 0, 1) : 0,
  };
}

/** Where the ankle sits when the foot rocks on its heel or toes: [ahead of the sole's mark, above the ground]. */
export function ankle(pitch: number): [number, number] {
  const pivot = pitch > 0 ? TOE : -HEEL;
  return [pivot * (1 - Math.cos(pitch)) + ANKLE * Math.sin(pitch), ANKLE * Math.cos(pitch) + pivot * Math.sin(pitch)];
}

/** Hip, knee and foot angles that put the ankle `down` below and `ahead` of the hip. */
export function reach(down: number, ahead: number, thigh: number, shin: number) {
  const d = clamp(Math.hypot(down, ahead), 0.3, (thigh + shin) * 0.9995);
  const open = Math.acos(clamp((thigh * thigh + d * d - shin * shin) / (2 * thigh * d), -1, 1));
  const knee = Math.PI - Math.acos(clamp((thigh * thigh + shin * shin - d * d) / (2 * thigh * shin), -1, 1));
  return { hip: -(Math.atan2(ahead, down) + open), knee };
}
