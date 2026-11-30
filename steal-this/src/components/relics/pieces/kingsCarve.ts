import * as THREE from "three";
import { carveSolid, sampleField, shade, soften, type Box, type Breath, type Part, type Sdf } from "../solid";
import { bladeThick, BOW, figure, HS, HY, HZ, WRIST_IN, type V3 } from "./kingsFigure";

/*
 * The kings, carved: everything that is worked out once, before they are
 * first drawn, and is nothing but arithmetic — so it can be done off the
 * page's own thread (kingsCarve.worker.ts) and handed over as plain arrays.
 * kings.ts makes the meshes of them and moves what moves.
 *
 * The body, the raised arm, the cloth and the hood are one solid
 * (kingsFigure.ts, meshed by solid.ts); the sword arm another, which bends at
 * the elbow; the fist a third, finer. The head and the open hand are surfaces
 * of their own, finer than the solid's grid, and the sword is flat-faced
 * geometry. What stands still is put in one light: how much of the sky each
 * point sees (`cav`) and whether the key light reaches it (`sun`).
 */

const TAU = Math.PI * 2;

/** The kit's head in profile ([radius, height] up it), given by whoever asks for a king: the kit is the page's, not a worker's. */
let HEAD: [number, number][] = [];
/** Gives the page a frame between slices of the work (nothing, in a worker). */
let breath: Breath = async () => {};

/* ── Small maths ───────────────────────────────────────────────────────── */

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const sstep = (x: number, a: number, b: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const gauss = (x: number, w: number) => Math.exp(-(x * x) / (w * w));
const bump = (a: number, b: number) => Math.exp(-(a * a + b * b));
/** 1 between a and b, with edges `e` soft. */
const band = (x: number, a: number, b: number, e: number) => sstep(x, a - e, a + e) * (1 - sstep(x, b - e, b + e));
const fract = (x: number) => x - Math.floor(x);


/** A smooth curve through [y, value] keys. */
function spline1(keys: [number, number][]) {
  const n = keys.length;
  const m = keys.map((_, i) => {
    const a = keys[Math.max(0, i - 1)];
    const b = keys[Math.min(n - 1, i + 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  });
  return (y: number) => {
    if (y <= keys[0][0]) return keys[0][1];
    if (y >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0;
    while (y > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0];
    const t = (y - keys[i][0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * keys[i][1] +
      (t3 - 2 * t2 + t) * h * m[i] +
      (-2 * t3 + 3 * t2) * keys[i + 1][1] +
      (t3 - t2) * h * m[i + 1]
    );
  };
}

/* ── Carved parts ──────────────────────────────────────────────────────── */

/**
 * Shared normal & horizon-regularized curvature baker for `(nu + 1) x (nv + 1)`
 * grids. Normalizing each neighbour chord by its own world length cancels
 * non-uniform row/bearing steps identically on flat slopes, while regularizing
 * by physical horizon scales `d0` keeps narrow skin creases naturally shallower
 * than wide, deep drapery chasms.
 */
function bakeNormalsAndCav(
  nu: number,
  nv: number,
  wrap: boolean,
  pos: Float32Array,
  nor: Float32Array,
  cav: Float32Array,
  weights: Float32Array,
  idx: Uint32Array,
  unitScale = 1,
) {
  const W = nu + 1;
  const count = W * (nv + 1);
  let q = 0;
  const face = (a: number, b: number, c: number) => {
    const ax = pos[a * 3];
    const ay = pos[a * 3 + 1];
    const az = pos[a * 3 + 2];
    const ux = pos[b * 3] - ax;
    const uy = pos[b * 3 + 1] - ay;
    const uz = pos[b * 3 + 2] - az;
    const vx = pos[c * 3] - ax;
    const vy = pos[c * 3 + 1] - ay;
    const vz = pos[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const area = Math.hypot(nx, ny, nz) || 1;
    const wx = nx / area;
    const wy = ny / area;
    const wz = nz / area;
    for (const k of [a, b, c]) {
      nor[k * 3] += wx;
      nor[k * 3 + 1] += wy;
      nor[k * 3 + 2] += wz;
    }
    idx[q++] = a;
    idx[q++] = b;
    idx[q++] = c;
  };
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * W + i;
      face(a, a + 1, a + W);
      face(a + 1, a + W + 1, a + W);
    }
  }
  if (wrap) {
    for (let j = 0; j <= nv; j++) {
      const a = j * W * 3;
      const b = (j * W + nu) * 3;
      for (let k = 0; k < 3; k++) {
        const s = nor[a + k] + nor[b + k];
        nor[a + k] = s;
        nor[b + k] = s;
      }
    }
  }
  for (let p = 0; p < count * 3; p += 3) {
    const l = Math.hypot(nor[p], nor[p + 1], nor[p + 2]) || 1;
    nor[p] /= l;
    nor[p + 1] /= l;
    nor[p + 2] /= l;
  }
  const at = (i: number, j: number) => {
    const ii = wrap ? ((i % nu) + nu) % nu : clamp(i, 0, nu);
    return (clamp(j, 0, nv) * W + ii) * 3;
  };
  const curve = (p: number, a: number, b: number, d0: number) => {
    const dxa = pos[a] - pos[p];
    const dya = pos[a + 1] - pos[p + 1];
    const dza = pos[a + 2] - pos[p + 2];
    const dxb = pos[b] - pos[p];
    const dyb = pos[b + 1] - pos[p + 1];
    const dzb = pos[b + 2] - pos[p + 2];
    const da = Math.hypot(dxa, dya, dza) * unitScale;
    const db = Math.hypot(dxb, dyb, dzb) * unitScale;
    if (da < 1e-8 || db < 1e-8) return 0;
    const sa = ((dxa * nor[p] + dya * nor[p + 1] + dza * nor[p + 2]) * unitScale) / da;
    const sb = ((dxb * nor[p] + dyb * nor[p + 1] + dzb * nor[p + 2]) * unitScale) / db;
    return (2 * (sa + sb)) / (da + db + d0);
  };
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const k = j * W + i;
      const p = k * 3;
      const fine = curve(p, at(i - 1, j), at(i + 1, j), 0.022) + curve(p, at(i, j - 1), at(i, j + 1), 0.022);
      const mid = curve(p, at(i - 3, j), at(i + 3, j), 0.032) + curve(p, at(i, j - 3), at(i, j + 3), 0.032);
      const wide = curve(p, at(i - 6, j), at(i + 6, j), 0.048) + curve(p, at(i, j - 6), at(i, j + 6), 0.048);
      const ny = nor[p + 1];
      const lying = ny * ny;
      const up = Math.max(0, ny);
      let raw = (fine * 0.0055 + mid * 0.016 + wide * 0.038) * weights[k];
      raw *= raw >= 0 ? 1 - 0.85 * up * up * up * up : 1 - 0.9 * lying * lying;
      cav[k] = raw >= 0 ? 1 - 0.8 * (1 - Math.exp(-raw * 1.3)) : 1 + 0.36 * (1 - Math.exp(raw * 1.35));
    }
  }
}

/**
 * A surface on a grid of (nu + 1) × (nv + 1) points, `fn` giving `[x, y, z]`
 * and optionally `out[3]` (cavity weight).
 */
function gridPart(
  nu: number,
  nv: number,
  wrap: boolean,
  fn: (i: number, j: number, out: number[]) => void,
  defaultWeight = 1,
  unitScale = 1,
): Part {
  const W = nu + 1;
  const count = W * (nv + 1);
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const cav = new Float32Array(count);
  const weights = new Float32Array(count);
  const idx = new Uint32Array(nu * nv * 6);
  const out = [0, 0, 0, defaultWeight];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      out[3] = defaultWeight;
      fn(i, j, out);
      const k = j * W + i;
      const p = k * 3;
      pos[p] = out[0];
      pos[p + 1] = out[1];
      pos[p + 2] = out[2];
      weights[k] = out[3];
    }
  }
  bakeNormalsAndCav(nu, nv, wrap, pos, nor, cav, weights, idx, unitScale);
  return { pos, nor, cav, idx };
}

/** A three.js geometry as a part, placed by `m` (mirrored, if `m` mirrors). */
function geometryPart(g: THREE.BufferGeometry, m?: THREE.Matrix4, shade = 1): Part {
  const c = g.clone();
  c.deleteAttribute("uv");
  if (m) c.applyMatrix4(m);
  const flip = m ? m.determinant() < 0 : false;
  const count = c.attributes.position.count;
  const idx = c.index ? Uint32Array.from(c.index.array) : Uint32Array.from({ length: count }, (_, i) => i);
  if (flip) {
    for (let i = 0; i < idx.length; i += 3) {
      const t = idx[i + 1];
      idx[i + 1] = idx[i + 2];
      idx[i + 2] = t;
    }
  }
  c.setIndex(new THREE.BufferAttribute(idx, 1));
  c.computeVertexNormals();
  const part = {
    pos: Float32Array.from(c.attributes.position.array),
    nor: Float32Array.from(c.attributes.normal.array),
    cav: new Float32Array(count).fill(shade),
    idx,
  };
  c.dispose();
  return part;
}

/** Moves a part by `m` (a rotation, an even scale, a translation). */
function placePart(p: Part, m: THREE.Matrix4): Part {
  const v = new THREE.Vector3();
  const n = new THREE.Matrix3().getNormalMatrix(m);
  for (let i = 0; i < p.pos.length; i += 3) {
    v.fromArray(p.pos, i).applyMatrix4(m).toArray(p.pos, i);
    v.fromArray(p.nor, i).applyMatrix3(n).normalize().toArray(p.nor, i);
  }
  return p;
}

/** A flat-faced prism between two outlines (each [x, z] round the same way), from y0 up to y1. */
function prismPart(bottom: [number, number][], y0: number, top: [number, number][], y1: number, shade = 1): Part {
  const g = new THREE.BufferGeometry();
  const v: number[] = [];
  const n = bottom.length;
  for (let k = 0; k < n; k++) {
    const a = bottom[k];
    const b = bottom[(k + 1) % n];
    const c = top[k];
    const d = top[(k + 1) % n];
    v.push(a[0], y0, a[1], b[0], y0, b[1], c[0], y1, c[1], b[0], y0, b[1], d[0], y1, d[1], c[0], y1, c[1]);
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  return geometryPart(g, undefined, shade);
}

/** A mesh as plain arrays: what a worker can hand over. */
export interface Arrays {
  position: Float32Array;
  normal: Float32Array;
  cav: Float32Array;
  eye: Float32Array;
  sun: Float32Array;
  bend?: Float32Array;
  index: Uint32Array;
}

const tagged = (part: Part, as: number) => {
  part.bend = new Float32Array(part.cav.length).fill(as);
  return part;
};

function pack(parts: Part[]): Arrays {
  let verts = 0;
  let tris = 0;
  for (const p of parts) {
    verts += p.cav.length;
    tris += p.idx.length;
  }
  const position = new Float32Array(verts * 3);
  const normal = new Float32Array(verts * 3);
  const cav = new Float32Array(verts);
  const eye = new Float32Array(verts);
  const sun = new Float32Array(verts).fill(1);
  const bend = parts.some((p) => p.bend) ? new Float32Array(verts) : undefined;
  const index = new Uint32Array(tris);
  let v = 0;
  let t = 0;
  for (const p of parts) {
    position.set(p.pos, v * 3);
    normal.set(p.nor, v * 3);
    cav.set(p.cav, v);
    if (p.eye) eye.set(p.eye, v);
    if (p.sun) sun.set(p.sun, v);
    if (p.bend && bend) bend.set(p.bend, v);
    for (let i = 0; i < p.idx.length; i++) index[t + i] = p.idx[i] + v;
    v += p.cav.length;
    t += p.idx.length;
  }
  return { position, normal, cav, eye, sun, bend, index };
}

/**
 * Bearings round an axis: 0 is the front (+z), positive toward +x. Most of
 * them are in front, where the carving is; `inner` puts more still on the
 * flank toward +x (where the mantle hangs from the raised arm).
 */
function bearings(nu: number, inner = 0, face = 0) {
  const steps = 720;
  const sum = new Float32Array(steps + 1);
  for (let k = 0; k < steps; k++) {
    const a = -Math.PI + ((k + 0.5) / steps) * TAU;
    const density = 0.45 + 2 * (1 - sstep(Math.abs(a), 1.5, 2.1)) + inner * band(a, 0.5, 1.75, 0.12) + face * (1 - sstep(Math.abs(a), 0.85, 1.15));
    sum[k + 1] = sum[k] + density;
  }
  const sin = new Float32Array(nu + 1);
  const cos = new Float32Array(nu + 1);
  const ang = new Float32Array(nu + 1);
  let k = 0;
  for (let i = 0; i <= nu; i++) {
    const want = (i / nu) * sum[steps];
    while (k < steps - 1 && sum[k + 1] < want) k++;
    const a = -Math.PI + ((k + (want - sum[k]) / (sum[k + 1] - sum[k])) / steps) * TAU;
    ang[i] = a;
    sin[i] = i === 0 || i === nu ? 0 : Math.sin(a);
    cos[i] = i === 0 || i === nu ? -1 : Math.cos(a);
  }
  return { sin, cos, ang };
}

/* ── The head & shroud ─────────────────────────────────────────────────── */

/**
 * A king's face: how far it stands forward of the turned head at height `y`
 * and `x` across (chin -0.36, mouth -0.2, nose foot -0.07, eyes 0.05, brow
 * 0.13). Broad sculptural planes with softened oral/labiomental slits so
 * facial creases stay subtler than drapery folds.
 */
function kingFace(y: number, x: number) {
  const a = Math.abs(x);
  let d = 0;

  d += 0.052 * sstep(y, -0.42, -0.33) * (1 - sstep(y, 0.16, 0.4)) * gauss(a, 0.27);
  d -= 0.048 * bump((y + 0.435) / 0.05, x / 0.17);

  const browY = 0.126 + 0.05 * a - 0.9 * (a - 0.12) * (a - 0.12);
  d += 0.038 * gauss(y - browY, 0.032) * sstep(a, 0.012, 0.06) * (1 - sstep(a, 0.2, 0.275));
  d += 0.014 * bump((y - 0.125) / 0.04, x / 0.045);

  const ex = a - 0.118;
  d -= 0.054 * bump(ex / 0.07, (y - 0.058) / 0.05);
  d += 0.029 * bump(ex / 0.05, (y - 0.052) / 0.026);
  const upper = 0.068 - 2.4 * ex * ex;
  const lower = 0.034 + 1.7 * ex * ex;
  const eye = gauss(ex, 0.052);
  d += 0.008 * gauss(y - upper, 0.009) * eye - 0.006 * gauss(y - upper - 0.021, 0.009) * eye;
  d += 0.0045 * gauss(y - lower, 0.008) * eye - 0.0035 * gauss(y - lower + 0.02, 0.011) * eye;

  const down = clamp((0.125 - y) / 0.185, 0, 1);
  const height = y > -0.06 ? (0.024 + 0.102 * down) * sstep(y, 0.18, 0.105) : 0.126 * gauss(y + 0.06, 0.022);
  const wide = 0.027 + 0.017 * down;
  d += height * (0.8 * gauss(x, wide) + 0.2 * gauss(x, wide * 2.3));
  d += 0.026 * bump((a - 0.05) / 0.024, (y + 0.066) / 0.026);

  d += 0.031 * bump((a - 0.175) / 0.072, (y + 0.005) / 0.056);
  d -= 0.018 * bump((a - 0.155) / 0.068, (y + 0.16) / 0.078);
  d -= 0.0025 * gauss(a - 0.07 - (-0.07 - y) * 0.3, 0.022) * band(y, -0.2, -0.09, 0.03);

  d += 0.024 * bump(x / 0.105, (y + 0.155) / 0.06);
  d -= 0.006 * bump(x / 0.016, (y + 0.118) / 0.026);
  const line = -0.196 - 0.3 * a * a;
  d += 0.018 * bump(x / 0.068, (y + 0.176) / 0.018) * (1 - 0.2 * gauss(x, 0.016));
  d += 0.021 * bump(x / 0.054, (y + 0.224) / 0.021);
  d -= 0.014 * gauss(y - line, 0.0085) * (1 - sstep(a, 0.068, 0.094));
  d -= 0.005 * bump((a - 0.09) / 0.018, (y - line) / 0.018);

  d -= 0.012 * bump(x / 0.072, (y + 0.266) / 0.022);
  d += 0.068 * bump(x / 0.085, (y + 0.325) / 0.055);
  d += 0.03 * bump((a - 0.165) / 0.06, (y + 0.27) / 0.07);

  return d;
}

async function carveHead(variant: 0 | 1): Promise<Part> {
  const NU = 150;
  const NV = 170;
  const { sin, cos, ang } = bearings(NU, 0, 3);
  const profile: [number, number][] =
    variant === 0
      ? [
          [0.23, -0.92],
          [0.218, -0.72],
          [0.208, -0.58],
          [0.2, -0.49],
          ...HEAD.filter(([, y]) => y >= -0.44 && y <= 0.17),
        ]
      : [[0.2, -1.04], [0.198, -0.88], ...HEAD.filter(([, y]) => y <= 0.17)];
  const crown: [number, number][] =
    variant === 0
      ? [
          [0.414, 0.23],
          [0.38, 0.34],
          [0.302, 0.45],
          [0.182, 0.53],
          [0.0, 0.56],
        ]
      : [
          [0.428, 0.3],
          [0.4, 0.47],
          [0.335, 0.63],
          [0.238, 0.77],
          [0.128, 0.875],
          [0.045, 0.925],
          [0.0, 0.94],
        ];
  const fine = new THREE.SplineCurve([...profile, ...crown].map(([r, y]) => new THREE.Vector2(r, y))).getSpacedPoints(900);
  const weight = new Float32Array(fine.length);
  for (let k = 1; k < fine.length; k++) weight[k] = weight[k - 1] + 1 + 2.4 * band(fine[k].y, -0.44, 0.24, 0.05);
  const outline: THREE.Vector2[] = [];
  for (let j = 0, k = 0; j <= NV; j++) {
    const want = (j / NV) * weight[fine.length - 1];
    while (k < fine.length - 2 && weight[k + 1] < want) k++;
    outline.push(fine[k].clone().lerp(fine[k + 1], clamp((want - weight[k]) / (weight[k + 1] - weight[k]), 0, 1)));
  }

  const beardFront = spline1([
    [-0.93, 0.47],
    [-0.86, 0.585],
    [-0.6, 0.585],
    [-0.36, 0.52],
    [-0.1, 0.4],
  ]);
  const beardWide = spline1([
    [-0.93, 0.04],
    [-0.85, 0.12],
    [-0.6, 0.205],
    [-0.3, 0.255],
    [-0.1, 0.26],
  ]);

  const part = await gridPartSliced(NU, NV, true, (i, j, out) => {
    const r = outline[j].x;
    const y0 = outline[j].y;
    const y = y0;
    const s = sin[i];
    const c = cos[i];
    const theta = ang[i];
    const at = Math.abs(theta);

    let x = r * s * 0.78;
    let z = r * c;

    if (variant === 0) {
      // Bare head pitched 24° downward around the upper neck; no crown, helm, diadem or cheek-pieces.
      const temple = 1 - 0.07 * sstep(y0, -0.08, 0.32) * (1 - Math.abs(c));
      x *= temple * (1 + 0.08 * gauss(y0 + 0.27, 0.13));
      const face = sstep(z, 0.08, 0.32) * sstep(y0, -0.52, -0.4);
      z += kingFace(y0, x) * face;

      // Sternocleidomastoid cords & suprasternal hollow on the shadowed throat inside the shroud's V-slot.
      if (y0 < -0.4 && c > 0.15) {
        const cordX = 0.022 + 0.115 * clamp((y0 + 0.7) / 0.28, 0, 1);
        const neckMask = band(y0, -0.72, -0.43, 0.04) * sstep(c, 0.2, 0.65);
        z += (0.015 * gauss(Math.abs(x) - cordX, 0.025) - 0.016 * gauss(x, 0.028) * (1 - sstep(y0, -0.58, -0.46))) * neckMask;
      }

      const pitch = BOW * sstep(y0, -0.86, -0.42);
      const ca = Math.cos(pitch);
      const sa = Math.sin(pitch);
      const dy = y0 - -0.38;
      const dz = z - -0.02;
      out[0] = x * HS;
      out[1] = 1.53 + (-0.38 + dy * ca - dz * sa) * HS;
      out[2] = 0.008 + (-0.02 + dy * sa + dz * ca) * HS;
      out[3] = 0.54;
      return;
    }

    // Variant 1: crowned helm + sculptural parted moustache & asymmetric broad-locked beard.
    const brow = 0.21 - 0.035 * gauss(theta, 0.16);
    const opening = 1.04 - 0.15 * sstep(-y, 0.0, 0.3);
    const foot = -0.3 - 0.2 * sstep(at, 1.3, 2.5);
    const bowl = sstep(y, brow - 0.005, brow + 0.005);
    const cheek = sstep(at, opening - 0.042, opening + 0.042) * sstep(y, foot - 0.014, foot + 0.014);
    const helm = Math.max(bowl, cheek);

    const face = sstep(z, 0.08, 0.32) * sstep(y, -0.52, -0.4) * (1 - 0.85 * helm);
    x *= 1 + 0.08 * gauss(y + 0.27, 0.13);
    const fx = x;
    const fa = Math.abs(fx);
    let relief = kingFace(y, fx);
    const line = -0.132 - 1.05 * Math.pow(fa, 1.3);
    relief += 0.028 * gauss(y - line, 0.022) * (1 - sstep(fa, 0.12, 0.165)) * (1 - 0.26 * gauss(fx, 0.018));
    z += relief * face;

    let plate = 0.036 * helm;
    plate += 0.014 * band(y, brow, brow + 0.075, 0.005);
    plate += 0.008 * cheek * (1 - bowl) * (1 - sstep(at, opening + 0.05, opening + 0.1));
    plate += 0.008 * cheek * (1 - bowl) * gauss(y - foot - 0.03, 0.018);
    const top = y - brow;
    const u = Math.abs(fract((theta * 8) / TAU + 0.5) - 0.5) * 2;
    const point = brow + 0.075 + 0.13 * Math.max(0, 1 - u * 2.3);
    plate += 0.018 * (1 - sstep(y, point - 0.006, point + 0.006)) * sstep(top, 0.07, 0.08);
    plate += 0.007 * Math.pow(Math.abs(Math.cos(theta * 4)), 10) * sstep(top, 0.24, 0.32);
    plate += 0.008 * band(y, 0.7, 0.735, 0.005);
    x += plate * s;
    z += plate * c;

    let beardMask = 0;
    if (c > 0.1) {
      const upper = -0.262 + 0.2 * sstep(at, 0.15, 1.0);
      const m = sstep(upper - y, 0, 0.04) * (1 - sstep(at, 1.05, 1.3)) * sstep(y, -0.93, -0.89);
      beardMask = m;
      if (m > 0) {
        const t = clamp(theta / 1.25, -1, 1) * (Math.PI / 2);
        const ts = t + 0.085 * Math.sin(y * 5.0 + 0.4) * (1 - 0.45 * Math.abs(t));
        const w = beardWide(y);
        // Four unequal sculpted stone locks of varying width and groove depth, plus a shorter lower split.
        let locks = 0.012 * gauss(ts - 0.2, 0.26) + 0.009 * gauss(ts + 0.28, 0.21);
        locks -= 0.023 * gauss(ts + 0.07, 0.095);
        locks -= 0.015 * gauss(ts - 0.52, 0.11);
        locks -= 0.012 * gauss(ts + 0.49, 0.125);
        locks -= 0.0075 * gauss(ts - 0.23, 0.08) * sstep(-0.46 - y, 0, 0.22);
        locks *= sstep(-0.28 - y, 0, 0.08);
        const front = beardFront(y) + locks;
        const bxp = (w + locks * 0.45) * Math.sin(t);
        const bzp = 0.14 + (front - 0.14) * Math.pow(Math.max(0, Math.cos(t)), 0.62);
        x += (bxp - x) * m;
        z = z + (Math.max(z, bzp) - z) * m;
      }
    }

    out[0] = x * HS;
    out[1] = HY + y * HS;
    out[2] = HZ + z * HS;
    out[3] = 1 - 0.42 * face * (1 - helm) * (1 - beardMask);
  });

  if (variant === 1) {
    part.eye = new Float32Array(part.cav.length).fill(1);
  }
  return part;
}

/* ── The raised arm, the hand, the sword ───────────────────────────────── */

const HAND = 0.34;
const FINGERS = [
  { x: -0.148, y: 0.455, len: 0.435, w: 0.053, lean: -0.035 },
  { x: -0.04, y: 0.485, len: 0.485, w: 0.056, lean: -0.006 },
  { x: 0.067, y: 0.465, len: 0.445, w: 0.052, lean: 0.022 },
  { x: 0.162, y: 0.415, len: 0.35, w: 0.045, lean: 0.058 },
];

const squared = (sa: number, ca: number, n: number) => Math.pow(Math.pow(Math.abs(sa), n) + Math.pow(Math.abs(ca), n), -1 / n);

function fingerPart(f: (typeof FINGERS)[number]): Part {
  const NU = 16;
  const NV = 24;
  return gridPart(
    NU,
    NV,
    true,
    (i, j, out) => {
      const t = 1 - Math.pow(1 - j / NV, 1.5);
      const a = (i / NU) * TAU - Math.PI;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const cap = t > 0.87 ? Math.sqrt(Math.max(0, 1 - ((t - 0.87) / 0.13) ** 2)) : 1;
      const j1 = gauss(t - 0.42, 0.048);
      const j2 = gauss(t - 0.72, 0.044);
      const hw = f.w * (1 - 0.16 * t) * (1 + 0.04 * (j1 + j2)) * cap;
      let hd = f.w * 0.86 * (1 - 0.24 * t) * cap;
      hd *= ca > 0 ? 1 - 0.085 * (j1 + j2 + gauss(t - 0.1, 0.045)) * ca : 1 + 0.055 * (j1 + j2);
      const k = squared(sa, ca, 2.5);
      const along = t * f.len;
      out[0] = f.x + f.lean * along + sa * k * hw;
      out[1] = f.y + along;
      out[2] = 0.004 + 0.07 * t * t * f.len + ca * k * hd;
    },
    0.5,
    HAND,
  );
}

function palmPart(): Part {
  const NU = 44;
  const NV = 40;
  const top = spline1([
    [-0.23, 0.455],
    [-0.15, 0.5],
    [-0.04, 0.525],
    [0.065, 0.505],
    [0.16, 0.46],
    [0.23, 0.42],
  ]);
  const halfW = spline1([
    [-0.1, 0.14],
    [0, 0.15],
    [0.14, 0.198],
    [0.3, 0.222],
    [0.55, 0.226],
  ]);
  const halfD = spline1([
    [-0.1, 0.092],
    [0, 0.096],
    [0.2, 0.086],
    [0.5, 0.064],
  ]);
  return gridPart(
    NU,
    NV,
    true,
    (i, j, out) => {
      const v = j / NV;
      const a = (i / NU) * TAU - Math.PI;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const k = squared(sa, ca, 2.6);
      const y = -0.1 + v * (top(sa * k * halfW(0.3)) + 0.1);
      const topCap = v > 0.88 ? Math.sqrt(Math.max(0, 1 - ((v - 0.88) / 0.12) ** 2)) : 1;
      // Close & taper the heel smoothly inside the forearm wrist so tilting the palm never leaves a step seam.
      const basePinch = v < 0.06 ? Math.sqrt(Math.max(0, 1 - ((0.06 - v) / 0.06) ** 2)) : 1;
      const baseTaper = (v < 0.16 ? 0.9 + 0.1 * sstep(v, 0, 0.16) : 1) * basePinch;
      let x = sa * k * halfW(y) * baseTaper;
      if (sa < 0) x += 0.036 * sa * gauss(y - 0.16, 0.12) * baseTaper;
      let z = ca * k * halfD(y) * topCap * baseTaper;
      if (ca > 0) {
        let rel = 0.042 * bump((x + 0.13) / 0.1, (y - 0.17) / 0.15);
        rel += 0.022 * bump((x - 0.14) / 0.075, (y - 0.16) / 0.16);
        rel -= 0.016 * bump(x / 0.105, (y - 0.3) / 0.105);
        rel += 0.01 * gauss(y - 0.44, 0.045);
        rel -= 0.0048 * gauss(Math.hypot(x + 0.21, y - 0.1) - 0.22, 0.017) * band(y, 0.05, 0.36, 0.03);
        rel -= 0.0042 * gauss(y - (0.385 - 0.12 * x), 0.017) * band(x, -0.12, 0.2, 0.03);
        rel -= 0.0036 * gauss(y - (0.325 + 0.2 * x), 0.018) * band(x, -0.2, 0.1, 0.03);
        z += rel * Math.sqrt(ca) * topCap * sstep(v, 0.05, 0.18);
      }
      out[0] = x;
      out[1] = y;
      out[2] = z;
    },
    0.5,
    HAND,
  );
}

function thumbPart(): Part {
  const NU = 16;
  const NV = 26;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.055, 0.055, 0.028),
    new THREE.Vector3(-0.225, 0.175, 0.066),
    new THREE.Vector3(-0.305, 0.345, 0.072),
    new THREE.Vector3(-0.335, 0.515, 0.064),
  ]);
  const radius = spline1([
    [0, 0.078],
    [0.4, 0.068],
    [0.62, 0.06],
    [0.72, 0.063],
    [0.88, 0.054],
  ]);
  const p = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const across = new THREE.Vector3();
  return gridPart(
    NU,
    NV,
    true,
    (i, j, out) => {
      const t = 1 - Math.pow(1 - j / NV, 1.4);
      if (i === 0) {
        curve.getPoint(t, p);
        curve.getTangent(t, tan);
        forward.set(0, 0, 1).addScaledVector(tan, -tan.z).normalize();
        across.crossVectors(tan, forward);
      }
      const a = (i / NU) * TAU - Math.PI;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      const tipCap = t > 0.88 ? Math.sqrt(Math.max(0, 1 - ((t - 0.88) / 0.12) ** 2)) : 1;
      const rootCap = t < 0.14 ? Math.sqrt(Math.max(0, 1 - ((0.14 - t) / 0.14) ** 2)) : 1;
      const k = squared(sa, ca, 2.3);
      const r = radius(Math.min(t, 0.88)) * tipCap * rootCap * k;
      const flat = ca > 0 ? 1 - 0.07 * gauss(t - 0.66, 0.045) * ca : 1;
      out[0] = p.x + across.x * sa * r + forward.x * ca * r * 0.9 * flat;
      out[1] = p.y + across.y * sa * r + forward.y * ca * r * 0.9 * flat;
      out[2] = p.z + across.z * sa * r + forward.z * ca * r * 0.9 * flat;
    },
    0.5,
    HAND,
  );
}

/** The open hand on the raised arm's wrist (the arm itself is the solid's). */
function carveOpenHand(): Part[] {
  const place = new THREE.Matrix4().compose(
    new THREE.Vector3(WRIST_IN[0], WRIST_IN[1], WRIST_IN[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.17, -0.1, 0.03)),
    new THREE.Vector3(HAND, HAND, HAND),
  );
  return [palmPart(), thumbPart(), ...FINGERS.map(fingerPart)].map((p) => placePart(p, place));
}

/**
 * A greatsword in its own frame — the middle of the grip at the origin, the
 * pommel up y, the blade down to its point `length` away, its flat to z — set
 * in the figure's by `place`.
 */
function carveSword(length: number, place: THREE.Matrix4): Part[] {
  const parts: Part[] = [];
  const pommel = new THREE.CylinderGeometry(0.05, 0.05, 0.036, 24);
  pommel.rotateX(Math.PI / 2);
  parts.push(geometryPart(pommel, new THREE.Matrix4().makeTranslation(0, 0.118, 0), 1.05));
  parts.push(geometryPart(new THREE.SphereGeometry(0.024, 14, 10), new THREE.Matrix4().makeTranslation(0, 0.118, 0.014), 1.1));
  parts.push(geometryPart(new THREE.CylinderGeometry(0.019, 0.022, 0.215, 12), new THREE.Matrix4().makeTranslation(0, -0.022, 0)));
  // The guard: a bar thickest at the blade, its ends turned down a little and cut square.
  const bar = (w: number, t: number): [number, number][] => [
    [-w, -t],
    [-w, t],
    [w, t],
    [w, -t],
  ];
  parts.push(prismPart(bar(0.2, 0.024), -0.176, bar(0.186, 0.029), -0.128, 1.05));
  for (const side of [-1, 1]) {
    parts.push(geometryPart(new THREE.BoxGeometry(0.036, 0.082, 0.066), new THREE.Matrix4().makeTranslation(side * 0.2, -0.158, 0), 1.05));
  }
  parts.push(geometryPart(new THREE.BoxGeometry(0.4, 0.012, 0.062), new THREE.Matrix4().makeTranslation(0, -0.124, 0), 1.1));
  // The blade: six faces, a flat down the middle of each side, drawn to a point over its last hand's breadths.
  const blade = (w: number, t: number): [number, number][] => [
    [-w, 0],
    [-w * 0.3, t],
    [w * 0.3, t],
    [w, 0],
    [w * 0.3, -t],
    [-w * 0.3, -t],
  ];
  const shoulder = length - 0.24;
  parts.push(prismPart(blade(0.041, bladeThick(shoulder, length)), -shoulder, blade(0.058, 0.019), -0.176, 1.05));
  parts.push(prismPart(blade(0.0015, 0.001), -length, blade(0.041, bladeThick(shoulder, length)), -shoulder, 1.05));
  for (const p of parts) placePart(p, place);
  return parts;
}

/** Async sliceable variant of `gridPart` for the heavy head grids on phones. */
async function gridPartSliced(
  nu: number,
  nv: number,
  wrap: boolean,
  fn: (i: number, j: number, out: number[]) => void,
  defaultWeight = 1,
  unitScale = 1,
): Promise<Part> {
  const W = nu + 1;
  const count = W * (nv + 1);
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const cav = new Float32Array(count);
  const weights = new Float32Array(count);
  const idx = new Uint32Array(nu * nv * 6);
  const out = [0, 0, 0, defaultWeight];
  let sliceStart = performance.now();
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      out[3] = defaultWeight;
      fn(i, j, out);
      const k = j * W + i;
      const p = k * 3;
      pos[p] = out[0];
      pos[p + 1] = out[1];
      pos[p + 2] = out[2];
      weights[k] = out[3];
    }
    if ((j & 15) === 15 && performance.now() - sliceStart > 7) {
      await breath();
      sliceStart = performance.now();
    }
  }
  if (performance.now() - sliceStart > 7) {
    await breath();
  }
  bakeNormalsAndCav(nu, nv, wrap, pos, nor, cav, weights, idx, unitScale);
  return { pos, nor, cav, idx };
}

/**
 * Toward the key light, in a king's own space: the shader's (from the screen's
 * middle and a little above, see `basalt`) through the figure's turn. The same
 * for both, since the right king is the left's mirror.
 */
const LIGHT: [number, number, number] = [0.84, 0.3, 0.45];

/** The sword arm at rest, in numbers (see `Rig` in kingsFigure.ts; the matrices column by column). */
export interface RigData {
  shoulder: V3;
  elbow: V3;
  wrist: V3;
  hand: number[];
  sword: number[];
  swordLength: number;
}

/** Which part of what moves a point is, in `bend`: the arm's points are 0 (upper arm) to 1 (forearm). */
export const FIST = 2;
export const SWORD = 3;

/**
 * A king, carved: what stands still, and what moves — the sword arm (which
 * bends), the fist and the sword (each rigid), all one mesh, each point
 * saying in `bend` which it is.
 */
export interface CarvedKing {
  body: Arrays;
  moving: Arrays;
  rig: RigData;
  /** How long the carving took, in ms. */
  took: number;
}

/**
 * Carves a king on a grid `grid` apart. `profile` is the kit's HEAD; `breathe`
 * gives the page a frame between slices (leave it out in a worker).
 */
export async function carveKing(variant: 0 | 1, grid: number, profile: [number, number][], breathe?: Breath): Promise<CarvedKing> {
  HEAD = profile;
  breath = breathe ?? (async () => {});
  const began = performance.now();
  const fig = figure(variant, grid);
  const stone = await carveSolid(fig.body, fig.box, grid, breath);
  await breath();
  const head = await carveHead(variant);
  const still = [head, ...carveOpenHand()];
  const around: Box = [fig.box[0] - 0.08, fig.box[1] - 0.06, fig.box[2] - 0.08, fig.box[3] + 0.08, fig.box[4] + 0.1, fig.box[5] + 0.1];
  // Far shade only (the near steps are read off the stone itself), so the field can be coarse.
  const field = await sampleField(fig.scene, around, grid * 2.6, breath);
  await shade(stone, field, fig.scene, { light: LIGHT, bend: true }, breath);
  soften(stone);
  for (const p of still) await shade(p, field, fig.scene, { light: LIGHT, floor: variant === 0 ? 0.08 : 0.2 }, breath);
  if (variant === 0) {
    // Under the hood the face is in its shadow: black from the brow down to the nose's end, the mouth and chin
    // just caught. (The field's shade alone left it readable, and less of a presence.)
    for (let v = 0, p = 0; v < head.cav.length; v++, p += 3) {
      const y = head.pos[p + 1];
      const line = 1.398 - 0.12 * Math.abs(head.pos[p]);
      const dark = sstep(y, line - 0.03, line + 0.02);
      head.cav[v] *= (1 - 0.86 * dark) * (0.72 + 0.28 * sstep(head.pos[p + 2], 0.12, 0.26));
      head.sun![v] *= 1 - dark;
    }
  }

  // What moves is shaded by itself alone, and only by how closed-in it is: a shadow would not follow it.
  const self = (part: Part, sdf: Sdf) => shade(part, { at: sdf }, sdf, { light: LIGHT, bend: true }, breath).then(() => part.sun!.fill(1));
  const arm = await carveSolid(fig.arm, fig.armBox, Math.min(grid, 0.009), breath);
  await self(arm, fig.arm);
  soften(arm);
  // Each point of the arm is the upper arm's, the forearm's, or (round the elbow) between.
  const { shoulder, elbow, wrist } = fig.rig;
  const upper = new THREE.Vector3(elbow[0] - shoulder[0], elbow[1] - shoulder[1], elbow[2] - shoulder[2]).normalize();
  const fore = new THREE.Vector3(wrist[0] - elbow[0], wrist[1] - elbow[1], wrist[2] - elbow[2]).normalize();
  const across = upper.add(fore).normalize();
  arm.bend = new Float32Array(arm.cav.length);
  for (let v = 0, p = 0; v < arm.cav.length; v++, p += 3) {
    const past = (arm.pos[p] - elbow[0]) * across.x + (arm.pos[p + 1] - elbow[1]) * across.y + (arm.pos[p + 2] - elbow[2]) * across.z;
    arm.bend[v] = sstep(past, -0.05, 0.05);
  }
  const fist = await carveSolid(fig.fist, fig.fistBox, grid < 0.011 ? 0.0042 : 0.0055, breath);
  await self(fist, fig.fist);
  soften(fist);
  placePart(fist, fig.rig.hand);

  const { hand, sword, swordLength } = fig.rig;
  return {
    body: pack([stone, ...still]),
    moving: pack([arm, tagged(fist, FIST), ...carveSword(swordLength, sword).map((p) => tagged(p, SWORD))]),
    rig: { shoulder, elbow, wrist, hand: hand.toArray(), sword: sword.toArray(), swordLength },
    took: performance.now() - began,
  };
}
