import * as THREE from "three";
import { faceRelief, HEAD, mist, motes, rnd, TAU, type Artifact, type Kit } from "../kit";

/*
 * The motion offcuts' relic: Proteus, who will not keep one shape. The
 * offcuts are the site's cut motion — a figure that turns to type and the
 * type to pixels in the rain, cards strung on a leaning helix, a grid that
 * swells — and so this is all of them at once: a colossal bust made of
 * small black plates, a few of them lit like letters, which unwinds from the
 * top into a leaning helix of cards, spins, pours down as burning pixels in
 * columns, and gathers itself again from the ground up. It is all done on
 * the GPU, from the clock.
 */

const PLATES = 3000;
const CYCLE = 6.5;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uCycle;
attribute vec3 aBust;
attribute vec3 aNormal;
attribute vec4 aSeed; // height 0..1, two randoms, whether it is a lit letter
varying vec3 vNormal;
varying vec3 vView;
varying vec2 vUv;
varying vec2 vGlyph;
varying float vGlow;
mat3 facing(vec3 n) {
  vec3 up = abs(n.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 t = normalize(cross(up, n));
  return mat3(t, cross(n, t), n);
}
void main() {
  float h = aSeed.x;
  vUv = position.xy / 0.04 + 0.5;
  vGlyph = aSeed.yz;
  // The helix: cards on a spiral whose axis leans, turning briskly.
  float a = h * 6.2831853 * 3.0 + aSeed.y * 0.6 + uTime * 1.15;
  float radius = 0.5 + 0.16 * sin(h * 3.14159);
  vec3 helix = vec3(cos(a) * radius, mix(-0.95, 0.95, h), sin(a) * radius);
  helix.x += helix.y * 0.28;
  vec3 helixNormal = normalize(vec3(cos(a), 0.0, sin(a)));
  // The rain: brief delicate shimmer cascade between the helix and re-assembly.
  float column = floor(aBust.x / 0.06 + 0.5) * 0.06;
  float fall = fract(aSeed.z + uTime * (0.55 + aSeed.y * 0.22));
  vec3 rain = vec3(column, mix(1.0, -1.05, fall), aBust.z * 0.2);
  // Brisk 6.5s cycle: quick bust hold -> snappy unwind into helix -> energetic
  // helix spin -> brief shimmer -> swift re-assembly back into the bust.
  float u = uCycle;
  float unwind = smoothstep(0.14 + (1.0 - h) * 0.13, 0.27 + (1.0 - h) * 0.13, u);
  float pourIn = smoothstep(0.73 + (1.0 - h) * 0.04, 0.78 + (1.0 - h) * 0.04, u);
  float gather = smoothstep(0.77 + h * 0.11, 0.89 + h * 0.07, u);
  float pour = pourIn * (1.0 - gather) * 0.34;
  vec3 p = mix(mix(mix(aBust, helix, unwind), rain, pour), aBust, gather);
  vec3 n = normalize(mix(mix(mix(aNormal, helixNormal, unwind), vec3(0.0, 0.0, 1.0), pour), aNormal, gather) + vec3(0.0, 0.0, 0.0001));
  // Finer lamellar plates across the face, broader architectural plates on the chest and helix.
  float faceFine = mix(1.08, 0.78, smoothstep(0.38, 0.58, h) * (1.0 - smoothstep(0.86, 0.98, h)));
  float size = mix(mix(mix(faceFine, 1.85, unwind), 0.86, pour), faceFine, gather);
  vec4 mv = modelViewMatrix * vec4(p + facing(n) * (position * size), 1.0);
  vNormal = normalize(normalMatrix * n);
  vView = -mv.xyz;
  vGlow = mix(aSeed.w * (0.55 + unwind * 0.65), 1.0, pour * (0.35 + 0.65 * step(0.45, aSeed.y)));
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uGlow;
varying vec3 vNormal;
varying vec3 vView;
varying vec2 vUv;
varying vec2 vGlyph;
varying float vGlow;
void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(vView);
  // Crisp beveled edge on each obsidian tile.
  vec2 edgeDist = min(vUv, 1.0 - vUv);
  float tileEdge = smoothstep(0.0, 0.09, min(edgeDist.x, edgeDist.y));
  float bevel = smoothstep(0.04, 0.14, min(edgeDist.x, edgeDist.y));
  // Black stone: warm key light from the front, vermilion rim from behind.
  float key = max(0.0, dot(n, normalize(vec3(-0.38, 0.58, 0.72))));
  float fill = max(0.0, dot(n, normalize(vec3(0.55, 0.2, 0.65))));
  float rim = pow(1.0 - abs(dot(n, v)), 2.2);
  vec3 c = vec3(0.022, 0.013, 0.011) + vec3(0.15, 0.06, 0.04) * (key * 0.85 + fill * 0.35) * bevel + uGlow * rim * 1.35;
  c *= 0.55 + 0.45 * tileEdge;

  // Lit plates carry an incised typographic glyph bar pattern inside the tile frame.
  vec2 guv = (vUv - 0.5) * 1.55;
  float frame = step(max(abs(guv.x), abs(guv.y)), 0.58);
  float stem = smoothstep(0.14, 0.05, abs(guv.x - (vGlyph.x - 0.5) * 0.28));
  float bar1 = smoothstep(0.12, 0.04, abs(guv.y - 0.24)) * step(abs(guv.x), 0.38);
  float bar2 = smoothstep(0.12, 0.04, abs(guv.y + 0.18)) * step(abs(guv.x), 0.32 + 0.12 * step(0.5, vGlyph.y));
  float glyph = max(frame * 0.42, max(stem, max(bar1, bar2)) * frame);

  c += uGlow * vGlow * (0.85 + 1.15 * glyph) + vec3(1.0, 0.74, 0.52) * vGlow * vGlow * glyph * 0.55;
  gl_FragColor = vec4(c, 1.0);
}
`;

// Unified profile [rx, rz, y] from the bust chest pediment (-0.98) through shoulders, neck, and head crown (0.82).
const BUST_PROFILE: [number, number, number][] = [
  [0.66, 0.27, -0.98],
  [0.75, 0.31, -0.88],
  [0.79, 0.33, -0.76],
  [0.73, 0.3, -0.66],
  [0.54, 0.24, -0.58],
  [0.31, 0.2, -0.5],
  [0.21, 0.18, -0.42],
  ...HEAD.slice(2).map(([r, yh]): [number, number, number] => [r * 0.86, r * 0.94, yh + 0.2]),
];

let cachedBust: { positions: Float32Array; normals: Float32Array } | null = null;

/** Evaluates a point on the continuous sculpted bust at height `y` and azimuth `theta` (0 = +z front). */
function bustPoint(
  rxCurve: THREE.SplineCurve,
  rzCurve: THREE.SplineCurve,
  u: number,
  theta: number,
  target: THREE.Vector3,
) {
  const rxP = rxCurve.getPoint(u);
  const rzP = rzCurve.getPoint(u);
  const y = rxP.y;
  const rx = rxP.x;
  const rz = rzP.x;

  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  let x = sinT * rx;
  let z = cosT * rz;

  // Facial relief on the head and neck above y = -0.32 (yh = y - 0.2).
  if (y > -0.32 && cosT > -0.15) {
    const yh = y - 0.2;
    const frontWeight = THREE.MathUtils.smoothstep(cosT, -0.1, 0.35);
    const relief = faceRelief(yh, x / 1.08) * frontWeight;
    z += relief;
    // Slight temple and cheek planar definition on the sides of the head.
    const temple = Math.exp(-(((yh - 0.08) / 0.22) ** 2)) * Math.exp(-(((Math.abs(x) - 0.26) / 0.08) ** 2));
    x -= Math.sign(x) * 0.016 * temple;
  }

  // Sculpted sternocleidomastoid tendons, sternal notch, and clavicles on the bust chest.
  if (y < -0.25 && cosT > 0) {
    const ax = Math.abs(x);
    // Clavicle ridge sweeping out from the sternal notch (y = -0.54) toward the deltoids (y = -0.64).
    const clavY = -0.54 - 0.14 * Math.min(1, ax / 0.58);
    const clavicle = Math.exp(-(((y - clavY) / 0.042) ** 2)) * Math.exp(-(((ax - 0.26) / 0.28) ** 2));
    z += 0.032 * clavicle * cosT;
    // Suprasternal hollow at the base of the throat.
    const notch = Math.exp(-(((y + 0.49) / 0.045) ** 2)) * Math.exp(-((ax / 0.065) ** 2));
    z -= 0.024 * notch * cosT;
    // Pectoral architectural plane on the lower chest.
    const chestPlane = THREE.MathUtils.smoothstep(y, -0.98, -0.68) * (1 - THREE.MathUtils.smoothstep(y, -0.68, -0.52));
    z += 0.025 * chestPlane * Math.exp(-((ax / 0.48) ** 2)) * cosT;
  }

  return target.set(x, y, z);
}

/** The bust the plates make: ordered horizontal lamellar courses across a sculpted classical head and chest. */
function bustSamples() {
  if (cachedBust) return cachedBust;

  const rxCurve = new THREE.SplineCurve(BUST_PROFILE.map(([rx, , y]) => new THREE.Vector2(rx, y)));
  const rzCurve = new THREE.SplineCurve(BUST_PROFILE.map(([, rz, y]) => new THREE.Vector2(rz, y)));

  const courses = 84;
  const courseU: number[] = [];
  const weights: number[] = [];
  let totalWeight = 0;

  for (let r = 0; r < courses; r++) {
    // Non-linear vertical spacing so courses pack more tightly across the facial features.
    const t = (r + 0.5) / courses;
    const u = THREE.MathUtils.clamp(t + 0.065 * Math.sin(t * TAU), 0.004, 0.992);
    courseU.push(u);
    const rx = rxCurve.getPoint(u).x;
    const rz = rzCurve.getPoint(u).x;
    const y = rxCurve.getPoint(u).y;
    // Chest is mostly front-facing arc; head goes full circle with extra density on the face.
    const isChest = y < -0.44;
    const perim = Math.PI * (rx + rz) * (isChest ? 0.62 : 1.18);
    const faceBoost = y > -0.22 && y < 0.48 ? 1.42 : 1.0;
    const w = Math.max(0.08, perim * faceBoost);
    weights.push(w);
    totalWeight += w;
  }

  const counts = weights.map((w) => Math.max(1, Math.floor((w / totalWeight) * PLATES)));
  let diff = PLATES - counts.reduce((a, b) => a + b, 0);
  let cursor = Math.floor(courses * 0.55);
  while (diff !== 0) {
    const idx = cursor % courses;
    if (diff > 0) {
      counts[idx]++;
      diff--;
    } else if (counts[idx] > 4) {
      counts[idx]--;
      diff++;
    }
    cursor += 7;
  }

  const positions = new Float32Array(PLATES * 3);
  const normals = new Float32Array(PLATES * 3);
  const p = new THREE.Vector3();
  const pu1 = new THREE.Vector3();
  const pu2 = new THREE.Vector3();
  const pt1 = new THREE.Vector3();
  const pt2 = new THREE.Vector3();
  const duVec = new THREE.Vector3();
  const dtVec = new THREE.Vector3();
  const n = new THREE.Vector3();

  let outIdx = 0;
  for (let r = 0; r < courses; r++) {
    const u = courseU[r];
    const y = rxCurve.getPoint(u).y;
    const count = counts[r];
    // On the lower bust pediment, sweep across the front and shoulders (-0.58π .. +0.58π);
    // on the neck and head, wrap all the way around (-π .. +π) with angular concentration on the front face.
    const chestBlend = THREE.MathUtils.smoothstep(y, -0.52, -0.38);
    const maxAngle = THREE.MathUtils.lerp(Math.PI * 0.56, Math.PI, chestBlend);
    const stagger = (r % 2) * 0.5;

    for (let c = 0; c < count; c++) {
      const frac = (c + stagger) / count; // 0..1
      const s = frac * 2 - 1; // -1..+1
      // Concentrate plates slightly toward theta = 0 (+z face) so nose, eyes, and lips have crisp definition.
      const warped = s - 0.24 * Math.sin(s * Math.PI) * chestBlend;
      const theta = warped * maxAngle;

      bustPoint(rxCurve, rzCurve, u, theta, p);
      const epsU = 0.004;
      const epsT = 0.018;
      bustPoint(rxCurve, rzCurve, Math.min(0.998, u + epsU), theta, pu1);
      bustPoint(rxCurve, rzCurve, Math.max(0.002, u - epsU), theta, pu2);
      bustPoint(rxCurve, rzCurve, u, theta + epsT, pt1);
      bustPoint(rxCurve, rzCurve, u, theta - epsT, pt2);
      duVec.subVectors(pu1, pu2);
      dtVec.subVectors(pt1, pt2);
      n.crossVectors(dtVec, duVec).normalize();

      positions[outIdx * 3] = p.x;
      positions[outIdx * 3 + 1] = p.y;
      positions[outIdx * 3 + 2] = p.z;
      normals[outIdx * 3] = n.x;
      normals[outIdx * 3 + 1] = n.y;
      normals[outIdx * 3 + 2] = n.z;
      outIdx++;
    }
  }

  cachedBust = { positions, normals };
  return cachedBust;
}

export function proteus(k: Kit): Artifact {
  const group = new THREE.Group();
  group.position.y = 0.08;

  const { positions, normals } = bustSamples();
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < PLATES; i++) {
    low = Math.min(low, positions[i * 3 + 1]);
    high = Math.max(high, positions[i * 3 + 1]);
  }
  const seeds = new Float32Array(PLATES * 4);
  for (let i = 0; i < PLATES; i++) {
    seeds.set([(positions[i * 3 + 1] - low) / (high - low), rnd(i, 51), rnd(i, 52), rnd(i, 53) < 0.16 ? 1 : 0], i * 4);
  }
  const plate = new THREE.PlaneGeometry(0.04, 0.04);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = plate.index;
  geometry.setAttribute("position", plate.attributes.position);
  geometry.setAttribute("aBust", new THREE.InstancedBufferAttribute(positions, 3));
  geometry.setAttribute("aNormal", new THREE.InstancedBufferAttribute(normals, 3));
  geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = PLATES;
  const uniforms = { uTime: k.shared.uTime, uCycle: { value: 0 }, uGlow: { value: k.glow.clone() } };
  const plates = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, side: THREE.DoubleSide }));
  plates.frustumCulled = false;
  group.add(plates);

  const ground = mist(k, 2.2, 0.26, 0.4);
  ground.position.set(0, -1.02, 0.3);
  group.add(ground);

  const embers = motes(k, 26, 1.05, 1.45, [-0.9, 0.9]);
  group.add(embers.points);

  let last = -1;
  let clock = 0;
  return {
    group,
    update(t, engaged) {
      const dt = last < 0 ? 0 : THREE.MathUtils.clamp(t - last, 0, 0.1);
      if (last < 0) clock = t;
      last = t;
      clock += dt * (1 + engaged * 0.8);
      uniforms.uCycle.value = (clock % CYCLE) / CYCLE;
      embers.uniforms.uEngaged.value = engaged;
    },
  };
}

