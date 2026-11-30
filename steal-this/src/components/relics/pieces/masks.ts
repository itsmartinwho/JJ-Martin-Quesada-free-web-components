import * as THREE from "three";
import { mist, motes, rnd, seam, TAU, type Artifact, type Kit } from "../kit";

/*
 * The pundit tracker's relic: the Many-Faced. A great black mask, its mouth
 * shut and its eyes burning, hangs in the air; round it, on a tilted ring,
 * eight lesser masks go — the pundits — each with its mouth open, speaking.
 * Light is inside every one of them. As each comes round to the front it
 * speaks (its mouth flares white), and then its verdict shows: the ones that
 * came true keep burning; the ones that did not go dark and bow their heads.
 * Out of sight, behind, each is judged again.
 */

const COUNT = 8;
const ORBIT = 0.8;
const SPEAK_WHITE = new THREE.Color(2.2, 1.5, 1.1);

const bump = (a: number, b: number) => Math.exp(-(a * a + b * b));

/** Signed distance (< 0 inside) to either almond eye opening in mask (x, y) coords. */
function eyeDistance(x: number, y: number) {
  const ax = Math.abs(x);
  const cx = 0.082;
  const dx = ax - cx;
  // Slight upward tilt from inner canthus to outer canthus.
  const tilt = -0.14 * dx;
  const dy = y - (0.062 + tilt);
  const rx = 0.05;
  const ry = 0.021 * (1 - 0.28 * Math.min(1, (dx / rx) ** 2));
  return Math.hypot(dx / rx, dy / Math.max(0.006, ry)) - 1;
}

/** Signed distance (< 0 inside) to the open speaking mouth in mask (x, y) coords. */
function mouthDistance(x: number, y: number) {
  const ax = Math.abs(x);
  const rx = 0.052;
  const arch = -0.004 * Math.cos(Math.min(1, ax / rx) * Math.PI);
  const dy = y - (-0.158 + arch);
  const ry = 0.032 * (1 - 0.22 * Math.min(1, (ax / rx) ** 2));
  return Math.hypot(ax / rx, dy / Math.max(0.006, ry)) - 1;
}

/** Outer silhouette half-width as a function of normalized vertical coordinate v in [-1, 1]. */
function maskHalfWidth(v: number) {
  // Classical mask proportion: arched cranium, broad temples/zygoma, tapered jaw and chin.
  const crown = Math.sqrt(Math.max(0, 1 - v * v));
  const temple = 0.215 * crown;
  const cheek = 0.024 * Math.exp(-(((v - 0.06) / 0.36) ** 2));
  const jawTaper = v < -0.1 ? 0.038 * Math.pow(Math.min(1, (-0.1 - v) / 0.9), 1.35) : 0;
  return Math.max(0.002, temple + cheek - jawTaper);
}

/** Classical sculptural relief of the mask front surface at (x, y). */
function sculpt(x: number, y: number, speaking: boolean) {
  const ax = Math.abs(x);
  // Base vaulted curvature of the mask plate.
  let z = -(1.55 * x * x + 0.42 * y * y);

  // Forehead dome and sharp architectural supraorbital brow bar.
  z += 0.022 * Math.exp(-(((y - 0.19) / 0.095) ** 2)) * Math.exp(-((ax / 0.165) ** 2));
  const browY = 0.104 + 0.012 * Math.cos(Math.min(1, ax / 0.16) * Math.PI);
  z += 0.026 * Math.exp(-(((y - browY) / 0.024) ** 2)) * Math.exp(-((ax / 0.165) ** 2));
  // Subtle glabellar furrow between the brows.
  z -= 0.006 * bump(x / 0.018, (y - 0.108) / 0.028);

  // Orbital hollows around the eyes and crisp eyelid rims.
  const eDist = eyeDistance(x, y);
  z -= 0.024 * bump((ax - 0.082) / 0.062, (y - 0.058) / 0.042);
  // Eyelid ridge framing the eye socket.
  z += 0.012 * Math.exp(-(((eDist - 0.08) / 0.18) ** 2));

  // Unbroken classical nasal bridge, dorsum, tip, and alar wings.
  const noseProgress = THREE.MathUtils.clamp((0.115 - y) / 0.195, 0, 1);
  const noseMask =
    y >= -0.08
      ? Math.sin(Math.min(1, Math.max(0, (0.13 - y) / 0.035)) * (Math.PI * 0.5))
      : Math.exp(-(((y + 0.08) / 0.016) ** 2));
  const bridgeW = THREE.MathUtils.lerp(0.022, 0.027, noseProgress);
  const bridgeH = THREE.MathUtils.lerp(0.032, 0.064, Math.pow(noseProgress, 0.85));
  z += bridgeH * Math.exp(-((ax / bridgeW) ** 2)) * noseMask;
  // Nasal tip and nostrils.
  z += 0.014 * bump(x / 0.022, (y + 0.068) / 0.018);
  z += 0.013 * bump((ax - 0.024) / 0.014, (y + 0.072) / 0.014);

  // High zygomatic cheekbones and hollow sub-malar cheeks.
  const zygY = 0.005 - (ax - 0.11) * 0.18;
  z += 0.024 * bump((ax - 0.125) / 0.052, (y - zygY) / 0.045);
  z -= 0.014 * bump((ax - 0.105) / 0.045, (y + 0.115) / 0.055);

  // Philtrum and sculpted lips.
  z += 0.01 * bump(x / 0.048, (y + 0.11) / 0.028);
  z -= 0.005 * bump(x / 0.011, (y + 0.108) / 0.022);

  if (speaking) {
    // Parted lips framing the open speaking mouth.
    const mDist = mouthDistance(x, y);
    z += 0.018 * Math.exp(-(((mDist - 0.08) / 0.22) ** 2));
    if (mDist < 0.12) {
      const recess = THREE.MathUtils.smoothstep(0.12, -0.18, mDist);
      z -= 0.042 * recess;
    }
  } else {
    // Sealed classical lips with Cupid's bow and vermilion border.
    const cupidsBow = -0.145 - 0.004 * Math.cos(Math.min(1, ax / 0.045) * Math.PI * 2);
    z += 0.019 * bump(x / 0.054, (y - cupidsBow) / 0.014);
    z -= 0.007 * bump(x / 0.056, (y + 0.162) / 0.006);
    z += 0.021 * bump(x / 0.048, (y + 0.178) / 0.016);
  }

  // Deep recess inside the eye sockets so the inner fire shines from within.
  if (eDist < 0.12) {
    const recess = THREE.MathUtils.smoothstep(0.12, -0.18, eDist);
    z -= 0.042 * recess;
  }

  // Mentolabial sulcus and projecting classical chin.
  z -= 0.008 * bump(x / 0.045, (y + 0.208) / 0.016);
  z += 0.024 * bump(x / 0.052, (y + 0.258) / 0.042);

  return z;
}

const shellCache = new Map<boolean, THREE.BufferGeometry>();

/** A sculpted obsidian mask with smooth structured topology and beveled rim. */
function shell(speaking: boolean) {
  const cached = shellCache.get(speaking);
  if (cached) return cached;

  const cols = speaking ? 30 : 48;
  const rows = speaking ? 40 : 60;
  const positions: number[] = [];
  const indices: number[] = [];

  // Front sculpted surface: structured grid mapped smoothly to the mask silhouette.
  for (let r = 0; r <= rows; r++) {
    const v = 1 - (r / rows) * 2; // +1 at crown, -1 at chin
    const y = v * 0.315 - 0.015;
    const halfW = maskHalfWidth(v);
    for (let c = 0; c <= cols; c++) {
      const u = (c / cols) * 2 - 1; // -1..+1 across width
      const x = u * halfW;
      const edgeRoll = Math.pow(Math.abs(u), 6) * 0.016 + Math.pow(Math.abs(v), 8) * 0.012;
      const z = sculpt(x, y, speaking) - edgeRoll;
      positions.push(x, y, z);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = a + 1;
      const d = (r + 1) * stride + c;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  // Beveled outer perimeter skirt and solid back cap so orbiting masks are opaque from behind.
  const perimeterIndices: number[] = [];
  for (let r = 0; r <= rows; r++) perimeterIndices.push(r * stride + cols);
  for (let r = rows - 1; r >= 0; r--) perimeterIndices.push(r * stride);

  const rimCount = perimeterIndices.length;
  const backRingStart = positions.length / 3;
  for (let i = 0; i < rimCount; i++) {
    const idx = perimeterIndices[i] * 3;
    const x = positions[idx];
    const y = positions[idx + 1];
    const z = positions[idx + 2];
    positions.push(x * 0.96, y * 0.97, z - 0.028);
  }
  const backCenterIdx = positions.length / 3;
  positions.push(0, -0.015, -0.068);

  for (let i = 0; i < rimCount; i++) {
    const next = (i + 1) % rimCount;
    const f0 = perimeterIndices[i];
    const f1 = perimeterIndices[next];
    const b0 = backRingStart + i;
    const b1 = backRingStart + next;
    indices.push(f0, b0, f1, f1, b0, b1);
    indices.push(b0, backCenterIdx, b1);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  shellCache.set(speaking, g);
  return g;
}

const insideCache = new Map<boolean, THREE.BufferGeometry>();

/** The burning light nestled inside the recessed eye sockets (and open mouth of speakers). */
function inside(speaking: boolean) {
  const cached = insideCache.get(speaking);
  if (cached) return cached;

  const positions: number[] = [];
  const indices: number[] = [];
  const segs = 36;

  // Almond ocular fire-plates seated inside the recessed orbital sockets.
  for (const side of [-1, 1]) {
    const centerIdx = positions.length / 3;
    const cx = side * 0.082;
    const cy = 0.062;
    const cz = -(1.55 * cx * cx + 0.42 * cy * cy) - 0.014;
    positions.push(cx, cy, cz);

    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * TAU;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const dx = ca * 0.047;
      const ry = 0.019 * (1 - 0.26 * ca * ca);
      const x = cx + dx;
      const y = cy - 0.14 * (x - cx) * side + sa * ry;
      const z = -(1.55 * x * x + 0.42 * y * y) - 0.022;
      positions.push(x, y, z);
    }
    for (let i = 0; i < segs; i++) {
      indices.push(centerIdx, centerIdx + 1 + i, centerIdx + 2 + i);
    }
  }

  // Oral fire-plate for the speaking pundit masks.
  if (speaking) {
    const centerIdx = positions.length / 3;
    const cy = -0.158;
    const cz = -(0.42 * cy * cy) - 0.012;
    positions.push(0, cy, cz);

    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * TAU;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const x = ca * 0.049;
      const arch = -0.004 * Math.cos(Math.abs(ca) * Math.PI);
      const ry = 0.029 * (1 - 0.2 * ca * ca);
      const y = cy + arch + sa * ry;
      const z = -(1.55 * x * x + 0.42 * y * y) - 0.022;
      positions.push(x, y, z);
    }
    for (let i = 0; i < segs; i++) {
      indices.push(centerIdx, centerIdx + 1 + i, centerIdx + 2 + i);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  insideCache.set(speaking, g);
  return g;
}

function mask(k: Kit, geometry: THREE.BufferGeometry, light: THREE.BufferGeometry) {
  const inner = k.light(2);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, k.obsidian), new THREE.Mesh(light, inner));
  return { group, inner };
}

export function masks(k: Kit): Artifact {
  const group = new THREE.Group();
  group.position.y = 0.12;

  // The god: one great mask, its mouth shut, a seam for its lips and brow diadem.
  const god = mask(k, shell(false), inside(false));
  god.group.scale.setScalar(2.1);
  const lips = [-0.048, -0.024, 0, 0.024, 0.048].map(
    (x) => new THREE.Vector3(x, -0.162 - (Math.abs(x) < 0.01 ? 0.004 : 0), 0.005 + sculpt(x, -0.162, false))
  );
  god.group.add(seam(lips, 0.0045, k.light(1.4)));
  group.add(god.group);

  // The ring of speakers round it.
  const ring = new THREE.Group();
  ring.rotation.set(0.26, 0, -0.08);
  group.add(ring);
  const speaking = shell(true);
  const speakerLight = inside(true);
  const speakers = Array.from({ length: COUNT }, () => {
    const m = mask(k, speaking, speakerLight);
    m.group.scale.setScalar(0.78);
    const holder = new THREE.Group();
    holder.add(m.group);
    ring.add(holder);
    return { holder, ...m, lit: 1 };
  });

  // The one below, looking up.
  const ground = mist(k, 1.6, 0.2, 0.4);
  ground.position.set(0, -1.08, 0.2);
  group.add(ground);

  const embers = motes(k, 30, 1.05, 1.4, [-0.9, 0.9]);
  group.add(embers.points);

  let last = -1;
  let turn = 0;
  return {
    group,
    update(t, engaged) {
      const dt = last < 0 ? 0 : THREE.MathUtils.clamp(t - last, 0, 0.1);
      if (last < 0) turn = t * 0.22;
      last = t;
      turn += dt * (0.22 + engaged * 0.35);
      speakers.forEach((s, i) => {
        // Where it is round the ring: 0 at the front.
        const a = turn + (i / COUNT) * TAU;
        const round = Math.floor((a + Math.PI) / TAU);
        const at = ((a % TAU) + TAU) % TAU;
        s.holder.position.set(Math.sin(a) * ORBIT, Math.sin(t * 1.3 + i) * 0.03, Math.cos(a) * ORBIT);
        s.holder.rotation.y = a;
        // Judged afresh each time round, out of sight behind.
        const came = rnd(round, i) < 0.62 ? 1 : 0;
        // Speaking as it comes to the front; its verdict once past.
        const front = at < Math.PI ? at : at - TAU; // -π..π, 0 at the front
        const speak = Math.exp(-Math.pow((front + 0.35) / 0.22, 2));
        const shown = THREE.MathUtils.smoothstep(front, -0.1, 0.3);
        const verdict = THREE.MathUtils.lerp(1, came, shown);
        s.lit += (verdict - s.lit) * 0.12;
        s.inner.color.copy(k.glow).multiplyScalar(0.12 + 2.1 * s.lit + engaged * 0.4);
        if (speak > 0.02) s.inner.color.lerp(SPEAK_WHITE, speak * 0.8);
        // The false bow their heads and sink a little.
        s.group.rotation.x = (1 - s.lit) * 0.5;
        s.group.position.y = -(1 - s.lit) * 0.08;
      });
      const flicker = 0.92 + Math.sin(t * 11) * 0.04 + Math.sin(t * 4.7) * 0.04;
      god.inner.color.copy(k.glow).multiplyScalar((2 + engaged * 1.2) * flicker);
      god.group.rotation.y = Math.sin(t * 0.4) * 0.12;
      embers.uniforms.uEngaged.value = engaged;
    },
  };
}

