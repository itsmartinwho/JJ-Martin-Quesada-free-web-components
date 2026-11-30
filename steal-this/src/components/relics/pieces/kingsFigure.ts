import * as THREE from "three";
import { band, clamp, curve, ellipsoid, gauss, roundCone, smax, smin, sstep, type Box, type Sdf } from "../solid";

/*
 * The kings' stone, as one solid each (see `solid.ts`): the column of the
 * body, the legs under the robe, the arms and their sleeves, the mantle and,
 * on the left king, the hood — every part running into the next as carved
 * stone does, cloth with a thickness and a hem, the hood hollow round the
 * face. Drapery after Juan de Ávalos's guardians at the Valle de los Caídos:
 * few folds, each of its own width, depth and length — broad planes where
 * cloth is pulled taut (over the forward thigh, the chest, the skull), a deep
 * chasm between the legs, pleats with a cut edge where the mantle hangs free.
 *
 * +x is the side nearer the screen's middle (the raised arm's), +z the front,
 * the feet at BASE. The head, the open hand and the sword are parts of their
 * own (kings.ts), set on this.
 */

export const BASE = -1.78;

/* The head: the kit's (chin about -0.36, brow 0.13), this much smaller, here. */
export const HS = 0.42;
export const HY = 1.5;
export const HZ = 0.035;

/** How thick the blade is at its middle, `down` from the grip (it thins toward the point). */
export const bladeThick = (down: number, length: number) => 0.019 - 0.007 * clamp((down - 0.176) / (length - 0.42), 0, 1);

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** How wide a cut edge is: a grid and a half of the solid's, since an edge finer than the grid comes out ragged. */
let EDGE = 0.0135;

/**
 * A fold where one lie of cloth laps over the next: a cliff at 0 (as wide as
 * `e`), high on the side of +u, then falling away over `w`. The arris is
 * sharp and the plane behind it calm; the shadow is under the cliff.
 */
const lap = (u: number, w: number, e = EDGE) => (u < -e ? 0 : sstep(u, -e, e) * Math.exp(-(u > 0 ? u : 0) / w));

/* ── Where the limbs are ───────────────────────────────────────────────── */

export type { V3 };
export const SHOULDER_IN: V3 = [0.32, 1.105, 0.0];
export const ELBOW_IN: V3 = [0.4, 0.895, 0.35];
export const WRIST_IN: V3 = [0.35, 1.36, 0.37];
const SHOULDER_OUT: V3 = [-0.32, 1.105, 0.0];

/** The head of the hooded king is bowed about this point, by this much (kings.ts bows the head itself). */
export const BOW = (24 * Math.PI) / 180;
export const BOW_AT: V3 = [0, 1.37, 0];

export interface Pose {
  /** Where the hand closes on the grip, and the blade's point. */
  grip: V3;
  tip: V3;
  elbow: V3;
}

/** The left king plants his sword upright before him; the right holds his off the body, slanting in to his forward foot. */
export const POSES: [Pose, Pose] = [
  { grip: [0.0, 0.44, 0.39], tip: [0.0, -1.5, 0.385], elbow: [-0.4, 0.65, 0.1] },
  { grip: [-0.125, 0.5, 0.52], tip: [0.27, -1.5, 0.41], elbow: [-0.43, 0.68, 0.13] },
];

/** The sword's own frame: the middle of the grip, y up it to the pommel, z out of the blade's flat toward the front. */
export function swordFrame(pose: Pose) {
  const y = unit(sub(pose.grip, pose.tip));
  const z = unit(add([0, 0, 1], y, -y[2]));
  const x = cross(y, z);
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...x), new THREE.Vector3(...y), new THREE.Vector3(...z));
  m.setPosition(...pose.grip);
  return { m, x, y, z, length: len(sub(pose.grip, pose.tip)) };
}

/* ── The column ────────────────────────────────────────────────────────── */

const WIDTH = curve([
  [BASE - 0.1, 0.392],
  [-1.2, 0.362],
  [-0.5, 0.33],
  [0.1, 0.315],
  [0.45, 0.302],
  [0.64, 0.286],
  [0.85, 0.305],
  [1.02, 0.322],
  [1.12, 0.308],
  [1.185, 0.262],
  [1.235, 0.196],
  [1.275, 0.136],
  [1.315, 0.098],
  [1.37, 0.084],
  [1.56, 0.08],
]);
const DEPTH = curve([
  [BASE - 0.1, 0.266],
  [-1.2, 0.252],
  [-0.5, 0.238],
  [0.1, 0.225],
  [0.45, 0.216],
  [0.64, 0.208],
  [0.85, 0.224],
  [1.02, 0.24],
  [1.12, 0.224],
  [1.185, 0.19],
  [1.235, 0.152],
  [1.275, 0.118],
  [1.315, 0.098],
  [1.37, 0.09],
  [1.56, 0.088],
]);
const SQUARE = curve([
  [BASE - 0.1, 2.3],
  [0.5, 2.3],
  [0.95, 2.45],
  [1.15, 2.15],
  [1.3, 2.0],
  [1.56, 2.0],
]);

/** The mantle's front edge: this far from the middle, on the sword arm's side and on the raised arm's. */
const EDGE_OUT = (y: number) => 0.205 + 0.055 * sstep(0.66 - y, 0, 1.85);
const HEM = 0.6;
const BELT_TOP = 0.678;

/**
 * The pleats of the mantle where it hangs free down the flank under the
 * raised arm: from the bearing `at` (radians from the front) each one stands
 * `out` at its arris and falls back, a flat face, to the next one's foot. Its
 * cut edge is at `hem`, level (a slanting edge finer than the solid's grid
 * comes out ragged): the hem steps down from the front edge to the back.
 */
const PLEAT_EDGE = 0.034;
const PLEATS = [
  { at: 0.36, out: 0.058, hem: -0.3 },
  { at: 0.82, out: 0.094, hem: -0.62 },
  { at: 1.32, out: 0.06, hem: -0.88 },
  { at: 1.92, out: 0, hem: -1.04 },
];

/* ── The fist on the grip ──────────────────────────────────────────────── */

const FIST_WRIST: V3 = [-0.136, 0.0, -0.064];

/**
 * A right hand closed on a grip that runs up y through the origin: knuckles
 * to -x and the front, the fingers across the front of the grip and round it,
 * the thumb over the forefinger; its wrist is a ball, in the band on the arm.
 */
function fistSdf(): { sdf: Sdf; box: Box } {
  const parts: Sdf[] = [];
  const fingers: Sdf[] = [];
  for (let f = 0; f < 4; f++) {
    const y = 0.054 - f * 0.0355;
    const r = [0.0195, 0.0202, 0.0192, 0.0172][f];
    const tuck = f === 3 ? 0.006 : 0;
    const knuckle: V3 = [-0.042 + tuck, y, 0.03];
    const p1: V3 = [0.022, y - 0.002, 0.046 - tuck];
    const p2: V3 = [0.051 - tuck, y - 0.004, 0.012];
    const p3: V3 = [0.034 - tuck, y - 0.005, -0.03];
    const a = roundCone(knuckle, p1, r * 1.08, r);
    const b = roundCone(p1, p2, r, r * 0.94);
    const c = roundCone(p2, p3, r * 0.94, r * 0.86);
    fingers.push((x, yy, z) => smin(smin(a(x, yy, z), b(x, yy, z), 0.005), c(x, yy, z), 0.005));
    // The bone behind each knuckle, back to the wrist.
    parts.push(roundCone([FIST_WRIST[0] + 0.012, y * 0.5, FIST_WRIST[2] + 0.006], knuckle, 0.027, r * 1.02));
  }
  const heel = ellipsoid([-0.078, 0.022, -0.036], [0.05, 0.062, 0.036]);
  const thumbA = roundCone([-0.09, 0.05, -0.034], [-0.034, 0.089, 0.02], 0.026, 0.022);
  const thumbB = roundCone([-0.034, 0.089, 0.02], [0.018, 0.086, 0.04], 0.0215, 0.0185);
  // The wrist: a ball, so the hand can turn in the arm's band whichever way the sword goes.
  const ball = ellipsoid(FIST_WRIST, [0.045, 0.045, 0.045]);
  const sdf: Sdf = (x, y, z) => {
    let hand = parts[0](x, y, z);
    for (let i = 1; i < 4; i++) hand = smin(hand, parts[i](x, y, z), 0.016);
    hand = smin(hand, heel(x, y, z), 0.02);
    let d = fingers[0](x, y, z);
    for (let i = 1; i < 4; i++) d = smin(d, fingers[i](x, y, z), 0.0035);
    d = smin(d, hand, 0.012);
    d = smin(d, smin(thumbA(x, y, z), thumbB(x, y, z), 0.008), 0.01);
    return smin(d, ball(x, y, z), 0.02);
  };
  return { sdf, box: [-0.2, -0.11, -0.13, 0.09, 0.13, 0.09] };
}

/**
 * A bare arm from shoulder to wrist, bent at the elbow: the upper arm with
 * the biceps on the side the forearm is and the triceps behind, the point of
 * the elbow, the forearm thick below the elbow and drawn in to the wrist —
 * and a band round the wrist, which the hand comes out of. Flesh: its forms
 * run into each other without a crease.
 */
function bareArm(shoulder: V3, elbow: V3, wrist: V3, flex: number): Sdf {
  const ua = unit(sub(elbow, shoulder));
  const fa = unit(sub(wrist, elbow));
  const ul = len(sub(elbow, shoulder));
  const fl = len(sub(wrist, elbow));
  const inner = unit(add(fa, ua, -dot(fa, ua)));
  const wide = unit(cross(ua, fa));
  const at = (t: number, off: number, w = 0): V3 => add(add(add(shoulder, ua, ul * t), inner, off), wide, w);
  const fat = (t: number, off: number, w = 0): V3 => add(add(add(elbow, fa, fl * t), inner, off), wide, w);
  const upper = roundCone(shoulder, elbow, 0.08, 0.058);
  const biceps = roundCone(at(0.3, 0.018), at(0.76, 0.024 + 0.012 * flex), 0.058, 0.056 + 0.01 * flex);
  const triceps = roundCone(at(0.22, -0.02), at(0.72, -0.022), 0.06, 0.046);
  const point = ellipsoid(add(elbow, ua, 0.012), [0.052, 0.052, 0.052]);
  const fore = roundCone(elbow, add(wrist, fa, -0.02), 0.057, 0.045);
  const flexor = roundCone(fat(0.1, 0.004, 0.02), fat(0.62, 0.002, 0.01), 0.052, 0.043);
  const extensor = roundCone(fat(0.06, 0.004, -0.022), fat(0.56, 0.0, -0.01), 0.054, 0.043);
  const bandAt = add(wrist, fa, -0.04);
  const lo = [
    Math.min(shoulder[0], elbow[0], wrist[0]) - 0.16,
    Math.min(shoulder[1], elbow[1], wrist[1]) - 0.16,
    Math.min(shoulder[2], elbow[2], wrist[2]) - 0.16,
  ];
  const hi = [
    Math.max(shoulder[0], elbow[0], wrist[0]) + 0.16,
    Math.max(shoulder[1], elbow[1], wrist[1]) + 0.16,
    Math.max(shoulder[2], elbow[2], wrist[2]) + 0.16,
  ];
  return (x, y, z) => {
    if (x < lo[0] || x > hi[0] || y < lo[1] || y > hi[1] || z < lo[2] || z > hi[2]) return 0.1;
    let d = smin(upper(x, y, z), smin(biceps(x, y, z), triceps(x, y, z), 0.03), 0.03);
    d = smin(d, point(x, y, z), 0.03);
    let f = smin(fore(x, y, z), smin(flexor(x, y, z), extensor(x, y, z), 0.03), 0.028);
    const px = x - bandAt[0];
    const py = y - bandAt[1];
    const pz = z - bandAt[2];
    const along = px * fa[0] + py * fa[1] + pz * fa[2];
    const qx = px - along * fa[0];
    const qy = py - along * fa[1];
    const qz = pz - along * fa[2];
    const band = Math.max(Math.hypot(qx, qy, qz) - 0.056, Math.abs(along) - 0.03);
    f = Math.min(f, band);
    return smin(d, f, 0.026);
  };
}

/* ── A king ────────────────────────────────────────────────────────────── */

/** The sword arm at rest: what the scroll then moves (kings.ts). */
export interface Rig {
  shoulder: V3;
  elbow: V3;
  wrist: V3;
  /** The fist's frame: the middle of the grip, y up it to the pommel; the sword is rigid in it. */
  hand: THREE.Matrix4;
  /** The fist's frame is the sword's turned this much about the grip. */
  turn: number;
  sword: THREE.Matrix4;
  swordLength: number;
}

export interface Figure {
  /** Body, raised arm and cloth: one stone. */
  body: Sdf;
  box: Box;
  /** The sword arm, a solid of its own (it moves): shoulder to the band at the wrist. */
  arm: Sdf;
  armBox: Box;
  /** The fist, in its own frame (`rig.hand` puts it in the king's). */
  fist: Sdf;
  fistBox: Box;
  rig: Rig;
  /** Everything still that throws a shadow or closes off the sky: the stone, and plain stand-ins for the head and the open hand. */
  scene: Sdf;
}

/** Where the wrist is in the fist's frame. */
export const WRIST_IN_FIST = FIST_WRIST;

/** A king, to be meshed on a grid `grid` apart. */
export function figure(variant: 0 | 1, grid: number): Figure {
  EDGE = Math.max(0.011, grid * 1.5);
  const hemE = EDGE * 0.8;
  const hooded = variant === 0;
  const pose = POSES[variant];
  const sword = swordFrame(pose);

  /* The fist's frame is the sword's, turned about the grip until the forearm leaves toward the elbow. */
  const rel = sub(pose.elbow, pose.grip);
  const bearing = Math.atan2(dot(rel, sword.z), dot(rel, sword.x));
  const turn = bearing - Math.atan2(-0.6, -0.8);
  const fistPlace = sword.m.clone().multiply(new THREE.Matrix4().makeRotationY(-turn));
  const fist = fistSdf();
  const wristOut = new THREE.Vector3(...FIST_WRIST).applyMatrix4(fistPlace).toArray() as V3;

  /* The legs under the robe: the one nearer the middle a little forward, its knee through the cloth. */
  const thigh = roundCone([0.12, 0.3, 0.03], [0.14, -0.84, 0.2], 0.14, 0.1);
  const shin = roundCone([0.14, -0.84, 0.2], [0.15, -1.85, 0.15], 0.098, 0.088);

  /* The shoulders. */
  const capIn = ellipsoid([SHOULDER_IN[0] - 0.025, SHOULDER_IN[1] - 0.012, 0], [0.11, 0.088, 0.1]);
  const capOut = ellipsoid([SHOULDER_OUT[0] + 0.025, SHOULDER_OUT[1] - 0.012, 0], [0.11, 0.088, 0.1]);

  /* The arms, bare: the raised one bent hard, the sword's a little. */
  const armIn = bareArm(SHOULDER_IN, ELBOW_IN, WRIST_IN, 1);
  const armOut = bareArm(SHOULDER_OUT, pose.elbow, wristOut, 0.3);
  const reach = (i: number) => [SHOULDER_OUT[i], pose.elbow[i], wristOut[i]];
  const armBox = [0, 1, 2].map((i) => Math.min(...reach(i)) - 0.13).concat([0, 1, 2].map((i) => Math.max(...reach(i)) + 0.13)) as Box;

  /* The hood: over the bowed skull and well forward of the brow, falling to the shoulders; hollow round the face. */
  const up: V3 = [0, Math.cos(BOW), Math.sin(BOW)];
  const fwd: V3 = [0, -Math.sin(BOW), Math.cos(BOW)];
  const skull = add(add(BOW_AT, up, 0.2), fwd, 0.018);
  const hoodAt = add(add(skull, up, 0.012), fwd, 0.012);
  const HOOD = { u: 0.172, v: 0.228, w: 0.25 };
  const fall = roundCone([0, 1.5, 0.0], [0, 1.22, -0.01], 0.15, 0.19);
  const throat = roundCone([0, 1.34, 0.1], [0, 1.16, 0.14], 0.11, 0.1);
  /** The hood's outside at a point, which leaves that point in the hood's own frame (hu across, hv up the head, hw the way it faces). */
  let hu = 0;
  let hv = 0;
  let hw = 0;
  const hoodShell = (x: number, y: number, z: number) => {
    const py = y - hoodAt[1];
    const pz = z - hoodAt[2];
    hu = x - hoodAt[0];
    hv = py * up[1] + pz * up[2];
    hw = py * fwd[1] + pz * fwd[2];
    // Over the brow the cloth is drawn a little forward and up.
    const peak = 0.016 * gauss(hu, 0.14) * sstep(hw, 0.05, 0.22) * sstep(hv, -0.12, 0.06);
    const eu = hu / HOOD.u;
    const ev = hv / (HOOD.v + peak);
    const ew = hw / (HOOD.w + peak);
    const k0 = Math.sqrt(eu * eu + ev * ev + ew * ew);
    const k1 = Math.sqrt((eu * eu) / (HOOD.u * HOOD.u) + (ev * ev) / (HOOD.v * HOOD.v) + (ew * ew) / (HOOD.w * HOOD.w)) || 1;
    return k0 < 1e-5 ? -HOOD.u : (k0 * (k0 - 1)) / k1;
  };

  const top = hooded ? 1.27 : 1.5;

  const body: Sdf = (x, y, z) => {
    const r = Math.hypot(x, z);
    if (r > 1.1) return r - 0.7;
    const theta = Math.atan2(x, z);

    /* The column, the legs, the shoulders. */
    let d: number;
    if (r < 1e-4) d = -0.08;
    else {
      const s = Math.abs(x) / r;
      const c = Math.abs(z) / r;
      const n = SQUARE(y);
      const a = WIDTH(y);
      const b = z >= 0 ? DEPTH(y) : DEPTH(y) * 0.86;
      d = (r - Math.pow(Math.pow(s / a, n) + Math.pow(c / b, n), -1 / n)) * 0.86;
    }
    if (y < 0.45 && x > -0.1 && z > -0.1) d = smin(d, smin(thigh(x, y, z), shin(x, y, z), 0.05), 0.1);
    if (y > 0.9 && y < 1.32) {
      if (x > 0.12) d = smin(d, capIn(x, y, z), 0.08);
      else if (x < -0.12) d = smin(d, capOut(x, y, z), 0.08);
    }

    /* What is carved on it. */
    const front = sstep(z, -0.1, 0.02);
    let rise = 0;

    // The mantle: over the back and both flanks, its front edges down either side of the robe.
    const hemBack = -1.04;
    let mantle = 0;
    let cloak = 0;
    if (y < 1.26) {
      if (theta < 0) {
        // The sword arm's side: a border standing proud, one long fold behind it.
        const edge = EDGE_OUT(y);
        const m = front > 0 ? sstep(-x - edge, -EDGE, EDGE) * front + (1 - front) : 1;
        mantle = m * sstep(y, hemBack - hemE, hemBack + hemE);
        cloak = 0.03 + 0.012 * gauss(-x - edge - 0.022, 0.02) * front + 0.02 * lap(-(theta + 1.25) * 0.3, 0.08) * sstep(0.9 - y, 0, 0.5);
      } else if (theta > PLEATS[0].at - PLEAT_EDGE) {
        // The raised arm's side: the mantle hangs free of the body in pleats.
        const grow = sstep(1.04 - y, 0, 0.75);
        const last = PLEATS.length - 1;
        for (let i = 0; i < last; i++) {
          const p = PLEATS[i];
          const q = PLEATS[i + 1];
          if (theta < p.at - PLEAT_EDGE || theta > q.at + PLEAT_EDGE) continue;
          const t = clamp((theta - p.at) / (q.at - p.at), 0, 1);
          const share = sstep(theta, p.at - PLEAT_EDGE, p.at + PLEAT_EDGE) * (1 - sstep(theta, q.at - PLEAT_EDGE, q.at + PLEAT_EDGE));
          cloak += share * sstep(y, p.hem - hemE, p.hem + hemE) * (0.026 + p.out * grow * Math.pow(1 - t, 0.85));
        }
        cloak += sstep(theta, PLEATS[last].at - PLEAT_EDGE, PLEATS[last].at + PLEAT_EDGE) * sstep(y, hemBack - hemE, hemBack + hemE) * 0.03;
        mantle = Math.min(1, cloak / 0.02);
      }
      mantle *= 1 - sstep(y, 1.2, 1.26);
    }
    rise += cloak * mantle;

    if (mantle < 1) {
      let g = 0;
      if (y >= HEM - 0.02) {
        // The tunic: a broad calm chest, bloused over the belt.
        const tunic = sstep(y, HEM - 0.008, HEM + 0.008);
        g += (0.012 + 0.014 * gauss(x, 0.21) * gauss(y - 1.04, 0.17)) * tunic;
        g += 0.008 * gauss(y - BELT_TOP - 0.035, 0.035) * sstep(y, BELT_TOP, BELT_TOP + 0.012);
        // Gathers into the belt: three, none like another.
        const up0 = y - BELT_TOP;
        g += 0.014 * lap(x + 0.105 - 0.2 * up0, 0.05) * band(y, BELT_TOP, BELT_TOP + 0.2, 0.05);
        g += 0.008 * lap(-(x - 0.075 - 0.1 * up0), 0.03) * band(y, BELT_TOP, BELT_TOP + 0.12, 0.04);
        g += 0.006 * gauss(x + 0.015, 0.018) * band(y, BELT_TOP, BELT_TOP + 0.08, 0.03);
        if (hooded) {
          // Under the cowl the robe is wrapped across the chest: its lies run down from either shoulder to
          // meet in a V over the belt, one long and deep, a shorter one above it on the raised arm's side.
          // (Straight and steep: laid level across the chest, folds read as a ribcage.)
          const v1 = 0.75 + 1.45 * Math.abs(x + 0.03) + 0.12 * x;
          g += 0.024 * lap(y - v1, 0.14) * band(y, BELT_TOP + 0.04, 1.1, 0.05) * band(x, -0.21, 0.2, 0.03);
          const v2 = 0.9 + 1.25 * (x + 0.03);
          g += 0.013 * lap(y - v2, 0.08) * band(y, 0.9, 1.14, 0.04) * band(x, 0.0, 0.19, 0.03);
        } else {
          // From the brooch nearer the middle, one long fold across the chest and a short one over it.
          g += 0.021 * lap(y - (0.84 + 0.6 * x + 1.05 * (x + 0.065) * (x + 0.065)), 0.11) * band(x, -0.21, 0.21, 0.05) * band(y, BELT_TOP + 0.03, 1.18, 0.04);
          g += 0.01 * lap(y - (1.06 - 0.34 * x + 0.72 * (x - 0.02) * (x - 0.02)), 0.06) * band(x, -0.2, 0.05, 0.06) * band(y, 0.94, 1.2, 0.04);
          // The collar.
          g += 0.011 * band(y, 1.262, 1.302, 0.005);
        }
        // The belt, square-edged, and its clasp.
        const belt = band(y, HEM + 0.008, BELT_TOP - 0.006, 0.007);
        g += 0.02 * belt;
        const clasp = Math.hypot(x * 0.9, y - (HEM + BELT_TOP) * 0.5);
        g += 0.022 * (1 - sstep(clasp, 0.042, 0.062)) + 0.01 * gauss(clasp, 0.024);
      } else {
        // The robe. Its folds deepen as they fall.
        const fallen = sstep(HEM - y, 0, 0.14);
        const deep = sstep(0.45 - y, 0, 1.5);
        let robe = 0;
        // The chasm between the legs: a sharp wall where the cloth leaves the forward thigh, a slow slope back out.
        const xc = 0.012 - 0.04 * deep;
        robe -= (0.02 + 0.04 * deep) * lap(xc - x, 0.07 + 0.05 * deep) * sstep(0.5 - y, 0, 0.2);
        // On the standing leg, a narrow pipe from the belt and, starting lower, a broad lap toward the flank.
        const xp = -0.085 - 0.03 * deep;
        robe += (0.016 + 0.016 * deep) * gauss(x - xp, 0.028 + 0.02 * deep);
        const xl = -0.165 - 0.045 * deep;
        robe += (0.012 + 0.03 * deep) * lap(x - xl, 0.05 + 0.03 * deep) * sstep(0.34 - y, 0, 0.25);
        // Below the forward knee the cloth drops straight: one arris down the shin.
        robe += 0.016 * lap(0.165 - x, 0.09) * sstep(-0.72 - y, 0, 0.25);
        // One short pull across the top of the thigh.
        robe += 0.008 * lap(y - (0.2 + 1.3 * (x - 0.02)), 0.07) * band(x, 0.02, 0.17, 0.03) * band(y, 0.16, 0.5, 0.05);
        g += robe * fallen - 0.004;
      }
      rise += g * (1 - mantle) * (theta < 0 ? front : 1);
    }

    if (!hooded && y > 1.1 && y < 1.3 && z > 0) {
      // Two brooches and the chain between them.
      const ax = Math.abs(x);
      const b = Math.hypot(ax - 0.214, y - 1.2);
      rise += 0.026 * (1 - sstep(b, 0.034, 0.054)) + 0.012 * gauss(b, 0.02);
      if (ax < 0.2) rise += 0.012 * gauss(y - (1.2 - 0.052 * (1 - (x / 0.214) * (x / 0.214))), 0.011);
    }

    let cape = 0;
    if (hooded && y > 0.85) {
      // The hood's cowl on the shoulders: thick at the neck, thinning to nothing on the chest and the arms,
      // so no edge crosses them.
      cape = 0.026 * sstep(y, 0.98, 1.2);
    }
    d -= Math.max(rise, cape);
    d = Math.max(d, y - top);

    /* The raised arm (the sword's is a solid of its own). */
    if (x > 0.1 && y > 0.7 && z > -0.2) d = smin(d, armIn(x, y, z), 0.035);

    /* The hood. */
    if (hooded && y > 1.05) {
      let shell = hoodShell(x, y, z);
      // The opening: a pointed arch over the brow, widest at the cheeks, closing to a V on the chest.
      const vTop = 0.035;
      const vWide = -0.1;
      const vFoot = -0.34;
      const half =
        hv > vWide
          ? 0.112 * Math.pow(Math.max(0, 1 - ((hv - vWide) / (vTop - vWide)) ** 2), 0.62)
          : 0.112 * Math.pow(Math.max(0, 1 - ((vWide - hv) / (vWide - vFoot)) ** 1.6), 0.9);
      const tunnel = Math.max(Math.abs(hu) - half, -hw - 0.02, vFoot - hv, hv - vTop) * 0.8;
      // Its edge is turned: a roll of cloth round the face.
      shell -= 0.009 * gauss(tunnel - 0.012, 0.022) * sstep(hw, 0.0, 0.08);
      // From either temple a fold falls back to the shoulder, where the cloth leaves the skull: a long one
      // on the raised arm's side, and on the other a shorter one behind a second, shallower.
      const round = Math.atan2(Math.abs(hu), hw);
      const down = clamp((0.14 - hv) / 0.4, 0, 1);
      if (hu > 0) {
        shell -= 0.026 * lap((round - 0.7 - 0.85 * down) * 0.17, 0.08) * band(hv, -0.34, 0.1, 0.07);
      } else {
        shell -= 0.02 * lap((round - 0.85 - 0.6 * down) * 0.17, 0.06) * band(hv, -0.34, 0.04, 0.07);
        shell -= 0.014 * lap(-(round - 1.75 + 0.3 * down) * 0.17, 0.05) * band(hv, -0.3, -0.02, 0.06);
      }
      let outer = smin(shell, fall(x, y, z), 0.05);
      outer = smin(outer, throat(x, y, z), 0.05);
      d = smin(d, outer, 0.05);
      // Behind the rim the hood is hollow: the cloth has a thickness, and the face is in the dark.
      const hollow = Math.max(shell + 0.03, -hw + 0.01, -hv - 0.21);
      d = smax(d, -Math.min(tunnel, hollow), 0.014);
    }
    return d;
  };

  /* Stand-ins for what is carved apart and holds still, so that it shades the stone and the stone shades it:
     each a little inside the real thing, so none shades itself. (What moves — the sword and its arm — throws
     no shadow that would then stay behind.) */
  const headAt: V3 = hooded ? skull : [0, 1.56, 0.04];
  const head = ellipsoid(headAt, hooded ? [0.125, 0.17, 0.16] : [0.132, 0.2, 0.16]);
  const beard = roundCone([0, 1.36, 0.14], [0, 1.14, 0.2], 0.075, 0.025);
  const palm = ellipsoid([WRIST_IN[0], WRIST_IN[1] + 0.09, WRIST_IN[2] + 0.005], [0.06, 0.085, 0.018]);
  const fingersUp = ellipsoid([WRIST_IN[0] + 0.004, WRIST_IN[1] + 0.25, WRIST_IN[2] + 0.02], [0.058, 0.08, 0.012]);
  const scene: Sdf = (x, y, z) => {
    let d = body(x, y, z);
    if (y > 1.0) {
      d = Math.min(d, head(x, y, z));
      if (!hooded) d = Math.min(d, beard(x, y, z));
      if (x > 0.2) d = Math.min(d, palm(x, y, z), fingersUp(x, y, z));
    }
    return d;
  };

  return {
    body,
    box: [-0.6, BASE - 0.06, -0.36, 0.6, hooded ? 1.9 : 1.54, 0.62],
    arm: armOut,
    armBox,
    fist: fist.sdf,
    fistBox: fist.box,
    rig: { shoulder: SHOULDER_OUT, elbow: pose.elbow, wrist: wristOut, hand: fistPlace, turn, sword: sword.m, swordLength: sword.length },
    scene,
  };
}

