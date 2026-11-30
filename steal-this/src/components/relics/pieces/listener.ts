import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { glintTexture, mist, motes, pilgrim, sprite, taperedTube, TAU, type Artifact, type Kit } from "../kit";

/*
 * The scribe's relic: the Listener, and a healer's staff. A god that only
 * listens and writes, as the visitors in Arrival do: in a luminous fog, a
 * ring of burning ink is
 * written round from the top, thick and thin, blots and tendrils thrown off
 * it, the pen's point white-hot where it writes; it hangs there whole, then
 * goes to smoke, and the next is begun — every one different. The ring
 * crowns a staff, the Rod of Asclepius, medicine's sign: a tall black rod
 * with a serpent of the same burning ink coiled up it, fire running up its
 * body to its head under the ring. One small figure stands before it.
 */

/** The plane the ring is drawn on, and the ring's radius, in relic units. */
const SIZE = 2.3;
const RING = 0.52;
const CENTRE = 0.43;
/** The staff it crowns, from the ground to the ring's foot. */
const FOOT = -1.0;
const STAFF_TOP = CENTRE - RING - 0.015;
/** Seconds to write one, hold it, and let it go. */
const CYCLE = 8.5;

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const NOISE = /* glsl */ `
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm3(vec2 p) {
  float v = 0.54 * noise(p);
  p = p * 2.03 + 17.0;
  v += 0.27 * noise(p);
  p = p * 2.03 + 17.0;
  v += 0.14 * noise(p);
  return v;
}
`;

const INK_FRAG = /* glsl */ `
uniform float uTime;
uniform float uWrite; // how far round it is written, 0..1 (a little over when whole)
uniform float uGone;  // how far it has gone to smoke, 0..1
uniform float uSeed;
uniform vec3 uGlow;
varying vec2 vUv;
${NOISE}
// Noise along the ring that closes on itself: sampled round a circle from precomputed unit dir.
float alongDir(vec2 dir, float freq, float seed) {
  return fbm3(dir * freq + seed * 13.7);
}
void main() {
  vec2 p = (vUv - 0.5) * ${SIZE.toFixed(2)};
  float r0 = length(p);
  if (r0 > 1.12 || r0 < 0.14) discard;
  float shrink = 1.0 - uGone * 0.14;
  float warp = 0.7072 * (0.032 + uGone * 0.36);
  if (r0 < (${RING.toFixed(2)} - 0.29) / shrink - warp || r0 > (${RING.toFixed(2)} + 0.29) / shrink + warp) discard;

  // Smoke warp: subtle fluid curl while held, expanding as it dissolves.
  vec2 w = vec2(fbm3(p * 2.4 + uSeed + uTime * 0.06), fbm3(p * 2.4 - uSeed + 3.1 - uTime * 0.06)) - 0.5;
  p += w * (0.032 + uGone * 0.36);
  p *= 1.0 - uGone * 0.14;
  float r = length(p);
  float ang = atan(p.x, p.y);
  float u = fract(ang / 6.2831853 + 1.0); // 0 at the top, round clockwise
  vec2 cdir = vec2(cos(u * 6.2831853), sin(u * 6.2831853));

  // Primary calligraphic heptapod ring: organic radius undulation + heavy ink reservoirs
  // alternating with razor-thin hairline bridges.
  float wave = alongDir(cdir, 1.6, uSeed) - 0.5;
  float R = ${RING.toFixed(2)} + 0.042 * wave;
  float reservoir = pow(clamp(alongDir(cdir, 3.6, uSeed + 1.0) * 1.42 - 0.28, 0.0, 1.0), 2.4);
  float clauseBase = clamp(alongDir(cdir, 7.5, uSeed + 4.2) * 1.35 - 0.32, 0.0, 1.0);
  float clause = clauseBase * clauseBase;
  float weight = 0.009 + 0.095 * reservoir + 0.038 * clause;
  float asym = (alongDir(cdir, 2.5, uSeed + 2.0) - 0.5) * 1.4;
  float d = r - R - asym * weight * 0.45;
  float written = smoothstep(uWrite + 0.003, uWrite - 0.014, u);

  // Core stroke with calligraphic split/hollow inside the thickest blots (like Arrival ink).
  float stroke = smoothstep(weight, weight * 0.18, abs(d));
  float hollow = smoothstep(weight * 0.38, weight * 0.08, abs(d - 0.008)) * step(0.065, weight) * 0.38;
  float ink = (stroke - hollow) * written;

  // Secondary concentric calligraphic arc-clauses hugging the main ring.
  float splitGap = 0.048 * (alongDir(cdir, 2.8, uSeed + 6.1) - 0.38);
  float secMask = smoothstep(0.46, 0.62, alongDir(cdir, 4.2, uSeed + 8.3)) * written;
  float dSec = abs(r - (R + splitGap));
  float secStroke = smoothstep(0.011, 0.002, dSec) * secMask;
  ink = max(ink, secStroke * 0.85);

  // Curled calligraphic tendrils & vortical wisps (sweeping tangentially, never rigid triangles).
  for (int k = 0; k < 12; k++) {
    float fk = float(k);
    float at = hash(vec2(fk, uSeed));
    float grown = clamp((uWrite - at) * 12.0, 0.0, 1.0);
    if (grown <= 0.0) continue;
    float len = (0.065 + 0.19 * pow(hash(vec2(fk, uSeed + 5.0)), 1.6)) * grown;
    float dir = hash(vec2(fk, uSeed + 9.0)) < 0.6 ? 1.0 : -1.0;
    float reach = (r - R) * dir;
    if (reach < -0.01 || reach > len) continue;
    float t = clamp(reach / max(len, 0.001), 0.0, 1.0);
    float sweep = (0.9 + 1.8 * hash(vec2(fk, uSeed + 3.0))) * (hash(vec2(fk, uSeed + 11.0)) < 0.5 ? -1.0 : 1.0);
    float du = u - at;
    du -= floor(du + 0.5);
    float curveOffset = sweep * (reach * 0.65 + reach * reach * 3.8);
    float arc = du * 6.2831853 * r - curveOffset;
    float thick = (0.005 + 0.016 * hash(vec2(fk, uSeed + 7.0))) * pow(1.0 - t, 1.55);
    float wisp = smoothstep(thick, thick * 0.12, abs(arc)) * smoothstep(-0.008, 0.004, reach);
    float bead = step(0.55, hash(vec2(fk, uSeed + 13.0))) * smoothstep(0.014, 0.003, length(vec2(arc, reach - len * 0.92)));
    ink = max(ink, max(wisp, bead * 0.75));
  }

  // Fine ink mist & satellite micro-droplets around the reservoirs.
  vec2 cell = floor(p * 14.0);
  vec2 inCell = fract(p * 14.0) - 0.5;
  float dropR = hash(cell + uSeed * 3.0);
  float near = smoothstep(0.22, 0.0, abs(r - R));
  float drop = step(0.86, dropR) * near * written * smoothstep(0.11, 0.03, length(inCell - (vec2(hash(cell + 1.0), hash(cell + 2.0)) - 0.5) * 0.55));
  ink = max(ink, drop * 0.75);

  // Volumetric smoke texture inside the ink, eroding as uGone advances.
  float smoke = fbm3(p * 8.0 + w * 3.5 + uTime * 0.14);
  float fine = noise(p * 22.0 - w * 5.0);
  float density = ink * (0.45 + 0.75 * smoke + 0.25 * fine);
  if (uGone > 0.001) {
    float n = fbm3(p * 3.2 + 7.0 + uSeed);
    density *= smoothstep(uGone * 1.3 - 0.28, uGone * 1.3, n);
  }

  // Fresh ink burns hotter; the nib's point is white-hot.
  float fresh = written * exp(-max(0.0, uWrite - u) * 7.5) * step(uWrite, 1.0);
  float hu = u - uWrite;
  hu -= floor(hu + 0.5);
  float hx = hu * 6.2831853 * R;
  float hy = r - R;
  float head = exp(-(hx * hx + hy * hy) / 0.0018) * step(uWrite, 1.0);
  vec3 c = uGlow * (1.05 + 1.45 * density + 1.5 * fresh) + vec3(2.3, 1.6, 1.15) * (head * 1.7 + fresh * density * 0.55);
  gl_FragColor = vec4(c, clamp(density + head, 0.0, 1.0));
}
`;

const FOG_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uGlow;
varying vec2 vUv;
${NOISE}
void main() {
  vec2 p = (vUv - 0.5) * 2.6;
  float r = length(p * vec2(1.0, 0.85));
  if (r > 1.26) discard;
  float drift = fbm3(p * 1.4 + vec2(uTime * 0.03, -uTime * 0.02));
  float body = fbm3(p * 3.0 + drift * 2.0 - uTime * 0.04);
  float fog = smoothstep(1.25, 0.1, r) * (0.45 + 0.55 * body);
  gl_FragColor = vec4(uGlow * 0.55, fog * 0.78);
}
`;

const SERPENT_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalMatrix * normal;
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const SERPENT_FRAG = /* glsl */ `
uniform vec3 uGlow;
uniform float uTime;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float along = vUv.x; // 0 at the tail, 1 at the head
  float around = vUv.y * 6.2831853;
  // Architectural articulated spine & glowing ink veins: dark obsidian dorsal
  // plates with burning vermilion energy pulsing between the segments up to the head.
  float ndv = abs(dot(normalize(vNormal), normalize(vView)));
  float core = pow(ndv, 0.65);
  float rim = pow(1.0 - ndv, 2.2);
  float pulse = 0.55 + 0.45 * sin(along * 64.0 - uTime * 3.4);
  // Diamond scale & rib articulation along the body
  float rib = smoothstep(-0.2, 0.6, sin(along * 340.0 + cos(around * 4.0) * 1.2));
  float dorsal = 0.7 + 0.3 * cos(around * 2.0);
  float tail = smoothstep(0.0, 0.09, along);
  float headGlow = pow(along, 11.0);
  vec3 c = uGlow * ((0.75 + 1.15 * pulse) * (0.65 + 0.35 * rib) * dorsal * core + rim * 1.4);
  c += vec3(2.2, 1.5, 1.1) * (headGlow * 1.35 + pulse * rib * 0.22 * core);
  gl_FragColor = vec4(c * tail, tail * clamp(core * 0.92 + rim * 0.5, 0.0, 1.0));
}
`;

/**
 * The monolithic obsidian Rod of Asclepius: a tapered, fluted architectural
 * spire with precision-turned collar rings and a bifurcated crescent chalice
 * finial at the top that cradles the floating ink logogram above it.
 */
function buildStaffGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const height = STAFF_TOP - FOOT;

  // 1. Fluted tapered obsidian shaft with architectural collar nodes
  const profile: [number, number][] = [];
  const steps = 48;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const y = FOOT + u * (height - 0.055);
    // Taper gently toward the foot and flare subtly at precision collar rings
    let r = 0.014 + 0.018 * Math.pow(u, 0.45) * (1 - 0.18 * u);
    const ring1 = Math.exp(-(((u - 0.28) / 0.012) ** 2)) * 0.009;
    const ring2 = Math.exp(-(((u - 0.62) / 0.012) ** 2)) * 0.01;
    const ring3 = Math.exp(-(((u - 0.91) / 0.014) ** 2)) * 0.013;
    const groove = -Math.exp(-(((u - 0.95) / 0.01) ** 2)) * 0.006;
    r += ring1 + ring2 + ring3 + groove;
    profile.push([r, y]);
  }
  const shaft = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    24,
  );
  // Subtle vertical architectural flutes along the obsidian shaft
  const pos = shaft.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const a = Math.atan2(x, z);
    const flute = 1 + 0.045 * Math.cos(a * 8);
    pos.setXYZ(i, x * flute, y, z * flute);
  }
  shaft.deleteAttribute("uv");
  shaft.computeVertexNormals();
  parts.push(shaft);

  // 2. Bifurcated crescent finial (tuning-fork cradle) crowning the staff
  //    under the ring — replaces the old lollipop sphere with a sleek Foundation-style fork.
  for (const side of [-1, 1]) {
    const tineCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, STAFF_TOP - 0.075, 0),
      new THREE.Vector3(side * 0.032, STAFF_TOP - 0.038, 0),
      new THREE.Vector3(side * 0.072, STAFF_TOP - 0.005, 0),
      new THREE.Vector3(side * 0.095, STAFF_TOP + 0.035, 0),
    ]);
    const tine = taperedTube(
      tineCurve,
      (u) => 0.016 * (1 - 0.72 * Math.pow(u, 1.3)),
      16,
      10,
    );
    tine.scale(1, 1, 0.65);
    tine.deleteAttribute("uv");
    parts.push(tine);
  }

  const merged = mergeGeometries(parts, false);
  merged.computeVertexNormals();
  return merged;
}

export function listener(k: Kit): Artifact {
  const group = new THREE.Group();

  // The fog it is written in.
  const fogUniforms = { uTime: k.shared.uTime, uGlow: { value: k.glow.clone() } };
  const fog = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 2.6),
    new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FOG_FRAG,
      uniforms: fogUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  fog.position.set(0, CENTRE, -0.3);
  group.add(fog);

  // The ring.
  const ink = {
    uTime: k.shared.uTime,
    uWrite: { value: 0 },
    uGone: { value: 0 },
    uSeed: { value: 0 },
    uGlow: { value: k.glow.clone() },
  };
  const ring = new THREE.Mesh(
    new THREE.PlaneGeometry(SIZE, SIZE),
    new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: INK_FRAG,
      uniforms: ink,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  ring.position.y = CENTRE;
  group.add(ring);
  const point = sprite(glintTexture(), new THREE.Color(1, 0.75, 0.55), 0.9);
  group.add(point);

  // The monolithic obsidian staff, and the serpent of burning ink coiled up it.
  const staff = new THREE.Mesh(buildStaffGeometry(), k.obsidian);
  group.add(staff);

  // Natural anatomical serpent coil: tighter near the tail, sweeping wider in
  // graceful sinuous turns up the middle, then lifting free in an S-curve poise
  // beneath the crescent finial.
  const coil: THREE.Vector3[] = [];
  const steps = 110;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    // Non-uniform pitch: slower turns in the muscular middle, tighter at tail
    const phase = (u + 0.08 * Math.sin(u * Math.PI * 2)) * 3.25 * TAU;
    const y = FOOT + 0.07 + Math.pow(u, 0.94) * (STAFF_TOP - FOOT - 0.19);
    const r = 0.042 + 0.048 * Math.sin(Math.pow(u, 0.8) * Math.PI) + 0.008 * Math.cos(u * Math.PI * 5);
    coil.push(new THREE.Vector3(Math.sin(phase) * r, y, Math.cos(phase) * r));
  }
  // Neck & poised head rising clear beneath the ring's lower arc
  const neckBase = coil[coil.length - 1];
  coil.push(new THREE.Vector3(neckBase.x * 1.45 + 0.025, STAFF_TOP - 0.07, neckBase.z * 1.35 + 0.045));
  coil.push(new THREE.Vector3(0.095, STAFF_TOP - 0.02, 0.105));
  coil.push(new THREE.Vector3(0.145, STAFF_TOP + 0.005, 0.135));

  const serpentUniforms = { uGlow: { value: k.glow.clone() }, uTime: k.shared.uTime };
  const serpent = new THREE.Mesh(
    taperedTube(
      new THREE.CatmullRomCurve3(coil),
      (u) => {
        // Tapered tail -> muscular mid-body -> slender neck -> angular viper head hood -> snout tip
        const body = 0.004 + 0.023 * Math.sin(Math.min(1, u * 1.12) * Math.PI * 0.5);
        const neckPinch = 1 - 0.28 * Math.exp(-(((u - 0.9) / 0.045) ** 2));
        const headHood = 1 + 0.55 * Math.exp(-(((u - 0.965) / 0.024) ** 2));
        const snoutTaper = THREE.MathUtils.smoothstep(1.0, 0.985, u) * 0.85 + 0.15;
        return body * neckPinch * headHood * snoutTaper;
      },
      150,
      10,
    ),
    new THREE.ShaderMaterial({
      vertexShader: SERPENT_VERT,
      fragmentShader: SERPENT_FRAG,
      uniforms: serpentUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  group.add(serpent);

  // The one who stands before it, in a bank of mist.
  const ground = mist(k, 1.6, 0.22, 0.45);
  ground.position.set(0, FOOT + 0.02, 0.1);
  const figure = pilgrim(k);
  figure.position.set(0.3, FOOT - 0.02, 0.35);
  group.add(ground, figure);

  const embers = motes(k, 30, 1.0, 1.4, [-0.8, 1.0]);
  group.add(embers.points);

  let last = -1;
  let clock = 0;
  return {
    group,
    update(t, engaged) {
      const dt = last < 0 ? 0 : THREE.MathUtils.clamp(t - last, 0, 0.1);
      if (last < 0) clock = t;
      last = t;
      clock += dt * (1 + engaged * 1.2);
      const n = Math.floor(clock / CYCLE);
      const u = (clock % CYCLE) / CYCLE;
      // Written round over the first half, held, then let go to smoke.
      const write = THREE.MathUtils.smootherstep(u, 0.02, 0.55);
      ink.uWrite.value = u < 0.56 ? write : 1.05;
      ink.uGone.value = THREE.MathUtils.smoothstep(u, 0.74, 1);
      ink.uSeed.value = (n % 97) * 1.618;
      // The pen's point, where it writes.
      const a = write * Math.PI * 2;
      point.position.set(Math.sin(a) * RING, CENTRE + Math.cos(a) * RING, 0.02);
      const writing = u > 0.02 && u < 0.56 ? 1 : 0;
      (point.material as THREE.SpriteMaterial).opacity = writing * (0.75 + Math.sin(t * 23) * 0.15);
      point.scale.setScalar(0.32 + engaged * 0.1);
      embers.uniforms.uEngaged.value = engaged;
    },
  };
}
