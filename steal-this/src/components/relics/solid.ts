/*
 * Carving a solid: a form given as a distance field (negative inside, about
 * the distance to the surface outside) made into a mesh, and its shading —
 * how much of the sky each point sees, and whether the key light reaches it —
 * read off the same field. For a relic whose parts have to run into each
 * other as stone does (an arm into a shoulder, cloth over an arm), which
 * separate surfaces laid through one another never do.
 *
 * The mesh is surface nets (Gibson 1998) on a grid `h` apart, evaluated only
 * in the blocks the surface passes through; each vertex is then dropped onto
 * the surface along the field's gradient, which is its normal. Everything is
 * done once, before the relic is first drawn, in slices that give the page its
 * frames back (`breath`).
 */

export type Sdf = (x: number, y: number, z: number) => number;

/** A carved part: positions, normals, the carving's shade (`cav`, squared by the shader; 1 is plain), whether the key
    light reaches it (`sun`), and where eyes may burn (`eye`). */
export interface Part {
  pos: Float32Array;
  nor: Float32Array;
  cav: Float32Array;
  sun?: Float32Array;
  eye?: Float32Array;
  /** For a part that bends: 0 on one side of the joint, 1 on the other. */
  bend?: Float32Array;
  idx: Uint32Array;
}

export type Box = [number, number, number, number, number, number];

/* ── Small maths ───────────────────────────────────────────────────────── */

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const sstep = (x: number, a: number, b: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const gauss = (x: number, w: number) => Math.exp(-(x * x) / (w * w));
/** 1 between a and b, with edges `e` soft. */
export const band = (x: number, a: number, b: number, e: number) => sstep(x, a - e, a + e) * (1 - sstep(x, b - e, b + e));

/** A smooth union of two solids, rounding their join over `k`. */
export const smin = (a: number, b: number, k: number) => {
  const h = k - Math.abs(a - b);
  return h <= 0 ? (a < b ? a : b) : (a < b ? a : b) - (h * h * 0.25) / k;
};
/** A smooth intersection (or, with `-b`, a smooth cut). */
export const smax = (a: number, b: number, k: number) => {
  const h = k - Math.abs(a - b);
  return h <= 0 ? (a > b ? a : b) : (a > b ? a : b) + (h * h * 0.25) / k;
};

/** A smooth curve through [x, value] keys, as a table: cheap to read a million times. */
export function curve(keys: [number, number][], n = 384) {
  const m = keys.map((_, i) => {
    const a = keys[Math.max(0, i - 1)];
    const b = keys[Math.min(keys.length - 1, i + 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  });
  const x0 = keys[0][0];
  const x1 = keys[keys.length - 1][0];
  const table = new Float64Array(n + 1);
  for (let s = 0, i = 0; s <= n; s++) {
    const x = x0 + ((x1 - x0) * s) / n;
    while (i < keys.length - 2 && x > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0];
    const t = clamp((x - keys[i][0]) / h, 0, 1);
    const t2 = t * t;
    const t3 = t2 * t;
    table[s] = (2 * t3 - 3 * t2 + 1) * keys[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * keys[i + 1][1] + (t3 - t2) * h * m[i + 1];
  }
  const scale = n / (x1 - x0);
  return (x: number) => {
    const f = (x - x0) * scale;
    if (f <= 0) return table[0];
    if (f >= n) return table[n];
    const i = f | 0;
    return table[i] + (table[i + 1] - table[i]) * (f - i);
  };
}

/* ── Primitives ────────────────────────────────────────────────────────── */

/**
 * A limb: a cone with rounded ends from a (radius ra) to b (radius rb), after
 * Inigo Quilez's round cone. Made once, read many times.
 */
export function roundCone(a: number[], b: number[], ra: number, rb: number): Sdf {
  const ax = a[0];
  const ay = a[1];
  const az = a[2];
  const bx = b[0] - ax;
  const by = b[1] - ay;
  const bz = b[2] - az;
  const l2 = bx * bx + by * by + bz * bz;
  const rr = ra - rb;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const srr = rr < 0 ? -1 : 1;
  return (x, y, z) => {
    const px = x - ax;
    const py = y - ay;
    const pz = z - az;
    const yy = px * bx + py * by + pz * bz;
    const zz = yy - l2;
    const qx = px * l2 - bx * yy;
    const qy = py * l2 - by * yy;
    const qz = pz * l2 - bz * yy;
    const x2 = qx * qx + qy * qy + qz * qz;
    const y2 = yy * yy * l2;
    const z2 = zz * zz * l2;
    const k = srr * rr * rr * x2;
    if ((zz < 0 ? -1 : 1) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
    if ((yy < 0 ? -1 : 1) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
    return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra;
  };
}

/** An ellipsoid (near enough, near its surface). */
export function ellipsoid(c: number[], r: number[]): Sdf {
  const [cx, cy, cz] = c;
  const ix = 1 / r[0];
  const iy = 1 / r[1];
  const iz = 1 / r[2];
  return (x, y, z) => {
    const px = (x - cx) * ix;
    const py = (y - cy) * iy;
    const pz = (z - cz) * iz;
    const k0 = Math.sqrt(px * px + py * py + pz * pz);
    if (k0 < 1e-6) return -Math.min(r[0], r[1], r[2]);
    const k1 = Math.sqrt(px * px * ix * ix + py * py * iy * iy + pz * pz * iz * iz);
    return (k0 * (k0 - 1)) / k1;
  };
}

/* ── The mesh ──────────────────────────────────────────────────────────── */

/** Gives the page a frame when a slice has run long. */
export type Breath = () => Promise<void>;

const SLICE_MS = 7;

/**
 * The surface of `sdf` inside `box`, on a grid `h` apart. `slack` is how much
 * steeper than a true distance the field may be (a block is skipped only when
 * its middle is that much further from the surface than its corner).
 */
export async function carveSolid(sdf: Sdf, box: Box, h: number, breath: Breath, slack = 1.7): Promise<Part> {
  const B = 4;
  const bx = Math.ceil((box[3] - box[0]) / (h * B));
  const by = Math.ceil((box[4] - box[1]) / (h * B));
  const bz = Math.ceil((box[5] - box[2]) / (h * B));
  const nx = bx * B;
  const ny = by * B;
  const nz = bz * B;
  const sx = nx + 1;
  const sy = ny + 1;
  const sxy = sx * sy;
  const x0 = box[0];
  const y0 = box[1];
  const z0 = box[2];

  const V = new Float32Array(sxy * (nz + 1)).fill(NaN);
  const cell = new Int32Array(nx * ny * nz).fill(-1);
  const blocks: number[] = [];
  const reach = B * h * 0.5 * Math.sqrt(3) * slack;

  let began = performance.now();
  const pause = async () => {
    if (performance.now() - began > SLICE_MS) {
      await breath();
      began = performance.now();
    }
  };

  for (let k = 0; k < bz; k++) {
    for (let j = 0; j < by; j++) {
      for (let i = 0; i < bx; i++) {
        const d = sdf(x0 + (i + 0.5) * B * h, y0 + (j + 0.5) * B * h, z0 + (k + 0.5) * B * h);
        if (d < reach && d > -reach) blocks.push(i, j, k);
      }
    }
    await pause();
  }

  const pos: number[] = [];
  const corner = new Float64Array(8);
  for (let b = 0; b < blocks.length; b += 3) {
    const i0 = blocks[b] * B;
    const j0 = blocks[b + 1] * B;
    const k0 = blocks[b + 2] * B;
    for (let k = k0; k <= k0 + B; k++) {
      for (let j = j0; j <= j0 + B; j++) {
        let at = k * sxy + j * sx + i0;
        for (let i = i0; i <= i0 + B; i++, at++) {
          if (V[at] !== V[at]) V[at] = sdf(x0 + i * h, y0 + j * h, z0 + k * h);
        }
      }
    }
    for (let k = k0; k < k0 + B; k++) {
      for (let j = j0; j < j0 + B; j++) {
        for (let i = i0; i < i0 + B; i++) {
          const at = k * sxy + j * sx + i;
          corner[0] = V[at];
          corner[1] = V[at + 1];
          corner[2] = V[at + sx];
          corner[3] = V[at + sx + 1];
          corner[4] = V[at + sxy];
          corner[5] = V[at + sxy + 1];
          corner[6] = V[at + sxy + sx];
          corner[7] = V[at + sxy + sx + 1];
          let inside = 0;
          for (let c = 0; c < 8; c++) if (corner[c] < 0) inside++;
          if (inside === 0 || inside === 8) continue;
          // The mean of where the surface crosses the cell's twelve edges.
          let px = 0;
          let py = 0;
          let pz = 0;
          let n = 0;
          for (let c = 0; c < 8; c++) {
            const va = corner[c];
            for (let axis = 0; axis < 3; axis++) {
              const bit = 1 << axis;
              if (c & bit) continue;
              const vb = corner[c | bit];
              if (va < 0 === vb < 0) continue;
              const t = va / (va - vb);
              px += (c & 1) + (axis === 0 ? t : 0);
              py += ((c >> 1) & 1) + (axis === 1 ? t : 0);
              pz += ((c >> 2) & 1) + (axis === 2 ? t : 0);
              n++;
            }
          }
          cell[(k * ny + j) * nx + i] = pos.length / 3;
          pos.push(x0 + (i + px / n) * h, y0 + (j + py / n) * h, z0 + (k + pz / n) * h);
        }
      }
    }
    if ((b & 63) === 0) await pause();
  }

  // A quad round every grid edge the surface crosses, between the four cells that share it.
  const idx: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  for (let b = 0; b < blocks.length; b += 3) {
    const i0 = blocks[b] * B;
    const j0 = blocks[b + 1] * B;
    const k0 = blocks[b + 2] * B;
    for (let k = k0; k < k0 + B; k++) {
      for (let j = j0; j < j0 + B; j++) {
        for (let i = i0; i < i0 + B; i++) {
          const c = (k * ny + j) * nx + i;
          if (cell[c] < 0) continue;
          const at = k * sxy + j * sx + i;
          const v = V[at] < 0;
          if (j > 0 && k > 0 && v !== V[at + 1] < 0) quad(cell[c], cell[c - nx], cell[c - nx - nx * ny], cell[c - nx * ny], !v);
          if (i > 0 && k > 0 && v !== V[at + sx] < 0) quad(cell[c], cell[c - nx * ny], cell[c - nx * ny - 1], cell[c - 1], !v);
          if (i > 0 && j > 0 && v !== V[at + sxy] < 0) quad(cell[c], cell[c - 1], cell[c - 1 - nx], cell[c - nx], !v);
        }
      }
    }
    if ((b & 255) === 0) await pause();
  }

  const count = pos.length / 3;
  const part: Part = {
    pos: Float32Array.from(pos),
    nor: new Float32Array(count * 3),
    cav: new Float32Array(count).fill(1),
    idx: Uint32Array.from(idx),
  };
  await dress(part, sdf, h, breath);
  return part;
}

/**
 * Drops each vertex onto the surface and gives it the field's gradient as its
 * normal; `cav` gets the surface's own bend there (an arris a little lighter,
 * a crease a little darker), which `shade` then puts in the shadow of the rest.
 */
async function dress(part: Part, sdf: Sdf, h: number, breath: Breath) {
  const { pos, nor, cav } = part;
  const e = h;
  let began = performance.now();
  for (let v = 0, p = 0; v < cav.length; v++, p += 3) {
    const x = pos[p];
    const y = pos[p + 1];
    const z = pos[p + 2];
    const d = sdf(x, y, z);
    const ax = sdf(x + e, y, z);
    const bx = sdf(x - e, y, z);
    const ay = sdf(x, y + e, z);
    const by = sdf(x, y - e, z);
    const az = sdf(x, y, z + e);
    const bz = sdf(x, y, z - e);
    const gx = ax - bx;
    const gy = ay - by;
    const gz = az - bz;
    const g = Math.hypot(gx, gy, gz) || 1;
    nor[p] = gx / g;
    nor[p + 1] = gy / g;
    nor[p + 2] = gz / g;
    // One step toward the surface (never further than the grid it was found on).
    const step = clamp((d * 2 * e) / g, -h, h);
    pos[p] = x - (gx / g) * step;
    pos[p + 1] = y - (gy / g) * step;
    pos[p + 2] = z - (gz / g) * step;
    // The surface's bend: the field's Laplacian over its slope (about twice the mean curvature).
    cav[v] = (ax + bx + ay + by + az + bz - 6 * d) / (g * 0.5 * e);
    if ((v & 1023) === 0 && performance.now() - began > SLICE_MS) {
      await breath();
      began = performance.now();
    }
  }
}

/**
 * Evens a part's shade out over its mesh, `times`: each point toward the mean
 * of its neighbours. An edge sharper than the grid leaves the points along it
 * on one face or the other by turns, and their shade with them.
 */
export function soften(part: Part, times = 2) {
  const { idx, cav } = part;
  const n = cav.length;
  const sum = new Float32Array(n);
  const count = new Float32Array(n);
  const pass = (a: Float32Array) => {
    sum.fill(0);
    count.fill(0);
    for (let t = 0; t < idx.length; t += 3) {
      const i = idx[t];
      const j = idx[t + 1];
      const k = idx[t + 2];
      const s = a[i] + a[j] + a[k];
      sum[i] += s;
      sum[j] += s;
      sum[k] += s;
      count[i] += 3;
      count[j] += 3;
      count[k] += 3;
    }
    for (let v = 0; v < n; v++) if (count[v] > 0) a[v] = sum[v] / count[v];
  };
  for (let i = 0; i < times; i++) {
    pass(cav);
    if (part.sun) pass(part.sun);
  }
}

/* ── The light ─────────────────────────────────────────────────────────── */

/** A field sampled once on a coarse grid: what the shading reads, many times a vertex. */
export interface Field {
  at: Sdf;
}

export async function sampleField(sdf: Sdf, box: Box, g: number, breath: Breath): Promise<Field> {
  const nx = Math.ceil((box[3] - box[0]) / g) + 1;
  const ny = Math.ceil((box[4] - box[1]) / g) + 1;
  const nz = Math.ceil((box[5] - box[2]) / g) + 1;
  const V = new Float32Array(nx * ny * nz);
  let began = performance.now();
  for (let k = 0, at = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++, at++) V[at] = sdf(box[0] + i * g, box[1] + j * g, box[2] + k * g);
    }
    if (performance.now() - began > SLICE_MS) {
      await breath();
      began = performance.now();
    }
  }
  const ig = 1 / g;
  const nxy = nx * ny;
  return {
    at(x, y, z) {
      const fx = clamp((x - box[0]) * ig, 0, nx - 1.001);
      const fy = clamp((y - box[1]) * ig, 0, ny - 1.001);
      const fz = clamp((z - box[2]) * ig, 0, nz - 1.001);
      const i = fx | 0;
      const j = fy | 0;
      const k = fz | 0;
      const tx = fx - i;
      const ty = fy - j;
      const tz = fz - k;
      const a = k * nxy + j * nx + i;
      const c00 = V[a] + (V[a + 1] - V[a]) * tx;
      const c10 = V[a + nx] + (V[a + nx + 1] - V[a + nx]) * tx;
      const c01 = V[a + nxy] + (V[a + nxy + 1] - V[a + nxy]) * tx;
      const c11 = V[a + nxy + nx] + (V[a + nxy + nx + 1] - V[a + nxy + nx]) * tx;
      const c0 = c00 + (c10 - c00) * ty;
      const c1 = c01 + (c11 - c01) * ty;
      // Outside the box: at least as far as the box is.
      const out = Math.max(box[0] - x, x - box[3], box[1] - y, y - box[4], box[2] - z, z - box[5], 0);
      return c0 + (c1 - c0) * tz + out;
    },
  };
}

export interface Shading {
  /** Toward the key light, in the part's own space (a unit vector). */
  light: [number, number, number];
  /** How dark a fully closed-in point goes (0 black, 1 untouched). */
  floor?: number;
  /** A carved solid's `cav` still holds its bend (from `carveSolid`): fold it in. A surface with a shade of its own keeps it. */
  bend?: boolean;
}

/**
 * Puts a part in the scene's shade: how open each point is to the sky (the
 * field a few steps out along its normal: a hollow reads less than the step),
 * and whether the key light reaches it (a march toward the light, soft where
 * something only nearly blocks it).
 */
export async function shade(part: Part, scene: Field, exact: Sdf, o: Shading, breath: Breath) {
  const { pos, nor, cav } = part;
  const sun = (part.sun ??= new Float32Array(cav.length));
  const [lx, ly, lz] = o.light;
  const floor = o.floor ?? 0.2;
  let began = performance.now();
  for (let v = 0, p = 0; v < cav.length; v++, p += 3) {
    const x = pos[p];
    const y = pos[p + 1];
    const z = pos[p + 2];
    const nx = nor[p];
    const ny = nor[p + 1];
    const nz = nor[p + 2];

    let closed = 0;
    for (let s = 0; s < 5; s++) {
      const d = s === 0 ? 0.014 : s === 1 ? 0.034 : s === 2 ? 0.075 : s === 3 ? 0.15 : 0.28;
      const w = s === 0 ? 0.16 : s === 1 ? 0.24 : s === 2 ? 0.26 : s === 3 ? 0.2 : 0.14;
      // The nearest steps off the stone itself: the coarse field is not that fine.
      const seen = s < 2 ? exact(x + nx * d, y + ny * d, z + nz * d) : scene.at(x + nx * d, y + ny * d, z + nz * d);
      closed += w * clamp(1 - seen / d, 0, 1);
    }
    let open = 1 - closed;
    open = floor + (1 - floor) * open * open;

    let lit = 1;
    const facing = nx * lx + ny * ly + nz * lz;
    if (facing <= 0.02) lit = 0;
    else {
      const sx = x + nx * 0.02;
      const sy = y + ny * 0.02;
      const sz = z + nz * 0.02;
      for (let t = 0.03, s = 0; s < 22 && t < 1.6; s++) {
        // Near the point, off the stone itself: a fold's own small shadow is finer than the coarse field.
        const d = t < 0.16 ? exact(sx + lx * t, sy + ly * t, sz + lz * t) : scene.at(sx + lx * t, sy + ly * t, sz + lz * t);
        const r = (5 * d) / t;
        if (r < lit) lit = r;
        if (lit < 0.02) {
          lit = 0;
          break;
        }
        t += d < 0.016 ? 0.016 : d > 0.12 ? 0.12 : d;
      }
    }
    sun[v] = lit;

    let own = cav[v];
    if (o.bend) {
      const bend = own;
      // Only what is sharp shows: an arris a little lighter, a crease a little darker; a limb's roundness is neither.
      own = bend > 0 ? 1 + 0.16 * sstep(bend, 40, 170) : 1 - 0.22 * sstep(-bend, 30, 150);
    }
    cav[v] = own * Math.sqrt(open);

    if ((v & 1023) === 0 && performance.now() - began > SLICE_MS) {
      await breath();
      began = performance.now();
    }
  }
}
