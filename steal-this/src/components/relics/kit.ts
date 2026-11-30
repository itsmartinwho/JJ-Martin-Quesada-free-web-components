import * as THREE from "three";

/*
 * What every relic is made with (pieces/*.ts). Each relic is a god for its
 * repo, and each is made its own way — ink and smoke, carved heads, kings
 * carved as one stone, feathers, plates — but out of the same few things,
 * which is what holds them together: one glossy black (`obsidian`) and one
 * matte (`stone`, for what things stand on); one light, the vermilion, unlit
 * and brighter than white so the bloom takes it; white-hot for a point or a
 * core; nothing else (but the eye's gold). Before the Listener and the kings a
 * small figure (`pilgrim`) stands in a bank of `mist`, for their size. The forms: `glyph`
 * (an outline extruded and bevelled), `seam` (a line of light), tubes and
 * lathes.
 *
 * Shared textures (glow, glint, darkness), materials (`obsidian`, `stone`,
 * `white`, `light`) and common geometries (`pilgrim`, `featherGeometry`,
 * `headGeometry`) are built once and reused across relics so nothing paints
 * duplicate canvases or allocates duplicate PBR shaders.
 *
 * And the particles, which are most of what makes a relic feel alive rather
 * than modelled: embers circling it, and plumes (sparks, smoke, falling
 * light) that rise or fall from a point. They move on the GPU, from the
 * scene's clock alone: nothing is written to them in a frame.
 */

export const TAU = Math.PI * 2;

/** What the scene feeds every relic's particles each frame. */
export interface Shared {
  /** Pixels per world unit at one unit from the camera: a point's size scales by it over its depth. */
  uPx: { value: number };
  uTime: { value: number };
}

export interface Kit {
  glow: THREE.Color;
  shared: Shared;
  /** A phone, or a GPU whose name says it is a weak one: a relic may make itself of fewer points. */
  weak?: boolean;
  /** The relics' black: glossy, lacquered, red only where it catches the eclipse. */
  obsidian: THREE.MeshStandardMaterial;
  /** A matte black, for what things stand on: no glint to pull the eye from them. */
  stone: THREE.MeshStandardMaterial;
  /** Unlit, in the relic's colour, brighter than white: what reads as its light. */
  light: (strength?: number, opacity?: number) => THREE.MeshBasicMaterial;
  /** Unlit, white-hot (a little orange): a core, used sparingly. */
  white: THREE.MeshBasicMaterial;
}

/** Where the screen's edges are, in a relic's own units (its middle at 0, its radius 1). */
export interface Frame {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** The reader asked for reduced motion: nothing moves with the scroll but the page. */
  reduced: boolean;
}

export interface Artifact {
  group: THREE.Group;
  /** Each frame, with the scene's clock, how engaged the relic is (0–1,
      eased), where the pointer is (-1..1 each way, y down) and where the
      screen is around it (for a relic that reaches to the screen's edges,
      or comes to its middle). The scene has set the group's rotation just
      before; a relic may set it again. */
  update(t: number, engaged: number, look: THREE.Vector2, frame: Frame): void;
  /** How much of the scene's vermilion halo it wants behind it (1 unless it
      lives in a darkness of its own, which the halo would light). */
  halo?: number;
}

/** A fixed number for two integers, 0..1. */
export const rnd = (a: number, b = 0) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export function makeKit(glow: string, shared: Shared): Kit {
  const colour = new THREE.Color(glow);
  // Tuned glossy lacquer on MeshStandardMaterial (~60% less fragment ALU than
  // MeshPhysicalMaterial with clearcoat + sheen + 3x PMREM fetches), with warm
  // oxblood tint matching the velvet grazing depth of the original lacquer.
  const obsidian = new THREE.MeshStandardMaterial({
    color: 0x170807,
    roughness: 0.24,
    metalness: 0.1,
    envMapIntensity: 2.25,
  });
  const stone = new THREE.MeshStandardMaterial({
    color: 0x0d0808,
    roughness: 0.84,
    metalness: 0.04,
    envMapIntensity: 0.85,
  });
  const white = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 1.45, 1.1) });
  return {
    glow: colour,
    shared,
    obsidian,
    stone,
    light: (strength = 1.6, opacity = 1) =>
      new THREE.MeshBasicMaterial({
        color: colour.clone().multiplyScalar(strength),
        transparent: opacity < 1,
        opacity,
        depthWrite: opacity >= 1,
      }),
    white,
  };
}

/* ── Particles ──────────────────────────────────────────────────────────── */

const DOT_FRAG = /* glsl */ `
uniform vec3 uColour;
uniform float uStrength;
varying float vAlpha;
varying float vTone;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  // A soft dot with a hot middle: a speck of light, not a disc.
  float omr = 1.0 - r;
  float omr2 = omr * omr;
  float omr4 = omr2 * omr2;
  float a = omr2 + 0.6 * omr4 * omr4;
  vec3 c = mix(uColour, vec3(1.0, 0.8, 0.64), vTone);
  gl_FragColor = vec4(c * uStrength * a * vAlpha, a * vAlpha);
}
`;

/** The size of a point, in pixels, from its size in the relic's units. */
const POINT_SIZE = /* glsl */ `
float pointPx(float size, vec4 mv) {
  float scale = length(modelMatrix[0].xyz);
  return size * scale * uPx / max(0.001, -mv.z);
}
`;

const MOTES_VERT = /* glsl */ `
uniform float uPx;
uniform float uTime;
uniform float uEngaged;
attribute vec4 aOrbit; // radius, height, speed, phase
attribute vec2 aLook;  // size, tone
varying float vAlpha;
varying float vTone;
${POINT_SIZE}
void main() {
  float a = aOrbit.w + uTime * aOrbit.z * (1.0 + uEngaged * 1.4);
  float r = aOrbit.x * (1.0 + uEngaged * 0.12);
  vec3 p = vec3(cos(a) * r, aOrbit.y + sin(uTime * 0.6 + aOrbit.w * 3.0) * 0.07, sin(a) * r * 0.55);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.5 + 0.5 * sin(uTime * (1.3 + aOrbit.z * 3.0) + aOrbit.w * 11.0);
  vAlpha = (0.35 + 0.65 * tw * tw) * (0.7 + uEngaged * 0.6);
  vTone = aLook.y;
  gl_PointSize = pointPx(aLook.x, mv);
}
`;

/** Dust of the relic's colour circling it, in a flattened ring (it reads as depth). */
export function motes(kit: Kit, count = 70, inner = 0.75, outer = 1.35, lift: [number, number] = [-0.8, 0.9]) {
  const orbit = new Float32Array(count * 4);
  const look = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    orbit[i * 4] = inner + rnd(i, 1) * (outer - inner);
    orbit[i * 4 + 1] = lift[0] + rnd(i, 2) * (lift[1] - lift[0]);
    orbit[i * 4 + 2] = (0.12 + rnd(i, 3) * 0.3) * (rnd(i, 4) < 0.5 ? -1 : 1);
    orbit[i * 4 + 3] = rnd(i, 5) * TAU;
    const r6 = rnd(i, 6);
    look[i * 2] = 0.018 + r6 * r6 * r6 * 0.05;
    look[i * 2 + 1] = rnd(i, 7) < 0.25 ? 0.8 : 0.1;
  }
  const geometry = new THREE.BufferGeometry();
  // three.js wants a position to size the draw; the shader places every point itself.
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("aOrbit", new THREE.BufferAttribute(orbit, 4));
  geometry.setAttribute("aLook", new THREE.BufferAttribute(look, 2));
  const uniforms = {
    ...kit.shared,
    uEngaged: { value: 0 },
    uColour: { value: kit.glow.clone() },
    uStrength: { value: 2.2 },
  };
  const points = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      vertexShader: MOTES_VERT,
      fragmentShader: DOT_FRAG,
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  points.frustumCulled = false;
  return { points, uniforms };
}

const PLUME_VERT = /* glsl */ `
uniform float uPx;
uniform float uTime;
uniform float uRate;
uniform vec3 uOrigin;
uniform vec3 uSpread;   // the box particles are born in, about the origin
uniform vec3 uVelocity; // their speed at birth
uniform vec3 uScatter;  // how much that speed differs between them
uniform vec3 uGravity;
uniform float uLife;    // seconds
uniform vec2 uSize;     // at birth, at death
uniform float uSway;
attribute vec4 aSeed;
varying float vAlpha;
varying float vTone;
${POINT_SIZE}
void main() {
  float age = fract(uTime * uRate / uLife + aSeed.w);
  float s = age * uLife;
  vec3 born = uOrigin + (aSeed.xyz - 0.5) * uSpread;
  vec3 v = uVelocity + (aSeed.zxy - 0.5) * uScatter;
  vec3 p = born + v * s + 0.5 * uGravity * s * s;
  p.x += sin(uTime * 1.3 + aSeed.w * 40.0) * uSway * age;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  vAlpha = smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(0.55, 1.0, age));
  vTone = aSeed.y;
  gl_PointSize = pointPx(mix(uSize.x, uSize.y, age), mv);
}
`;

export interface PlumeOptions {
  count: number;
  origin: [number, number, number];
  spread: [number, number, number];
  velocity: [number, number, number];
  scatter?: [number, number, number];
  gravity?: [number, number, number];
  life: number;
  size: [number, number];
  sway?: number;
  colour?: THREE.Color;
  strength?: number;
  /** Additive (light) or over (smoke, water that is not glowing). */
  additive?: boolean;
}

/** Particles born at a point and carried off: sparks rising, smoke, falling water. */
export function plume(kit: Kit, o: PlumeOptions) {
  const seeds = new Float32Array(o.count * 4);
  for (let i = 0; i < o.count; i++) {
    seeds[i * 4] = rnd(i, 11);
    seeds[i * 4 + 1] = rnd(i, 12);
    seeds[i * 4 + 2] = rnd(i, 13);
    seeds[i * 4 + 3] = i / o.count + rnd(i, 14) * (0.6 / o.count);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(o.count * 3), 3));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
  const uniforms = {
    ...kit.shared,
    uRate: { value: 1 },
    uOrigin: { value: new THREE.Vector3(...o.origin) },
    uSpread: { value: new THREE.Vector3(...o.spread) },
    uVelocity: { value: new THREE.Vector3(...o.velocity) },
    uScatter: { value: new THREE.Vector3(...(o.scatter ?? [0, 0, 0])) },
    uGravity: { value: new THREE.Vector3(...(o.gravity ?? [0, 0, 0])) },
    uLife: { value: o.life },
    uSize: { value: new THREE.Vector2(...o.size) },
    uSway: { value: o.sway ?? 0 },
    uColour: { value: (o.colour ?? kit.glow).clone() },
    uStrength: { value: o.strength ?? 2 },
  };
  const points = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      vertexShader: PLUME_VERT,
      fragmentShader: DOT_FRAG,
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: o.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending,
    }),
  );
  points.frustumCulled = false;
  return { points, uniforms };
}

/* ── The forms ─────────────────────────────────────────────────────────── */

/** A shape made a monument: extruded thick and deeply bevelled, centred on
    its depth, so its edges are rounded enough to catch the light behind it. */
export function glyph(shape: THREE.Shape, depth: number, bevel: number, material: THREE.Material) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 4,
    curveSegments: 36,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

/** A line of light cut into a form: a single tapered tube along points. */
export function seam(points: THREE.Vector3[], radius: number, material: THREE.Material) {
  const curve = new THREE.CatmullRomCurve3(points);
  const segs = Math.max(10, points.length * 10);
  const geom = taperedTube(
    curve,
    (u) => radius * Math.sin(Math.min(1, Math.min(u, 1 - u) * 14) * Math.PI * 0.5),
    segs,
    8,
  );
  return new THREE.Mesh(geom, material);
}

let cachedGlowTex: THREE.CanvasTexture | null = null;
/** A soft round glow, white (tinted where used), shared across the scene. */
export function glowTexture() {
  if (cachedGlowTex) return cachedGlowTex;
  const size = 128;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.18, "rgba(255,255,255,0.55)");
  grad.addColorStop(0.45, "rgba(255,255,255,0.16)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData.shared = true;
  cachedGlowTex = t;
  return t;
}

let cachedGlintTex: THREE.CanvasTexture | null = null;
/** A four-pointed glint, as light catches gold, shared across the scene. */
export function glintTexture() {
  if (cachedGlintTex) return cachedGlintTex;
  const size = 128;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const m = size / 2;
  const core = g.createRadialGradient(m, m, 0, m, m, m * 0.32);
  core.addColorStop(0, "rgba(255,255,255,1)");
  core.addColorStop(0.35, "rgba(255,245,235,0.6)");
  core.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = core;
  g.fillRect(0, 0, size, size);
  for (const [w, h] of [
    [m * 0.045, m],
    [m, m * 0.045],
  ]) {
    const ray = g.createRadialGradient(m, m, 0, m, m, m);
    ray.addColorStop(0, "rgba(255,255,255,0.95)");
    ray.addColorStop(0.4, "rgba(255,240,220,0.35)");
    ray.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = ray;
    g.beginPath();
    g.ellipse(m, m, w, h, 0, 0, TAU);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData.shared = true;
  cachedGlintTex = t;
  return t;
}

/** An additive sprite of a texture in a colour. */
export function sprite(map: THREE.Texture, colour: THREE.Color, opacity = 1) {
  return new THREE.Sprite(
    new THREE.SpriteMaterial({
      map,
      color: colour,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
}

/** A tube whose radius changes along its curve (a horn, a stem, a claw). */
export function taperedTube(curve: THREE.Curve<THREE.Vector3>, radius: (u: number) => number, segments = 80, sides = 24) {
  const frames = curve.computeFrenetFrames(segments, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    curve.getPointAt(u, p);
    const r = radius(u);
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * TAU;
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      const n = frames.normals[i];
      const b = frames.binormals[i];
      positions.push(p.x + r * (cx * n.x + cy * b.x), p.y + r * (cx * n.y + cy * b.y), p.z + r * (cx * n.z + cy * b.z));
      uvs.push(u, j / sides);
      if (i < segments && j < sides) {
        const a0 = i * (sides + 1) + j;
        const b0 = a0 + sides + 1;
        index.push(a0, b0, a0 + 1, b0, b0 + 1, a0 + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** A lathe from [radius, height] pairs, smooth. */
export function lathe(profile: [number, number][], segments = 48) {
  return new THREE.LatheGeometry(
    profile.map(([x, y]) => new THREE.Vector2(x, y)),
    segments,
  );
}

let cachedPilgrimGeom: THREE.BufferGeometry | null = null;
/**
 * A lone figure in a long cloak, tiny before a relic: what makes it colossal
 * (one person before the vast thing, as in every Villeneuve film). Turned, so
 * it reads from any side; `height` tall, its feet at its origin. Merged into
 * one shared geometry so all pilgrims share one buffer and draw in one call.
 */
export function pilgrim(kit: Kit, height = 0.11) {
  if (!cachedPilgrimGeom) {
    const cloakPts: [number, number][] = [
      [0, 0],
      [0.165, 0],
      [0.148, 0.28],
      [0.122, 0.56],
      [0.138, 0.71],
      [0.095, 0.79],
      [0.05, 0.83],
      [0.082, 0.89],
      [0.078, 0.96],
      [0.04, 1.01],
      [0, 1.025],
    ];
    const body = new THREE.LatheGeometry(
      cloakPts.map(([x, y]) => new THREE.Vector2(x, y)),
      20,
    );
    // Add subtle vertical cloak folds and slight forward hood lean.
    const pos = body.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const a = Math.atan2(x, z);
      const fold = (1 - THREE.MathUtils.smoothstep(y, 0.55, 0.82)) * 0.012 * Math.cos(a * 7);
      const hood = THREE.MathUtils.smoothstep(y, 0.78, 1.0) * 0.025;
      pos.setXYZ(i, x * (1 + fold), y, z * (1 + fold) + hood);
    }
    body.computeVertexNormals();
    cachedPilgrimGeom = body;
  }
  const mesh = new THREE.Mesh(cachedPilgrimGeom, kit.obsidian);
  mesh.scale.setScalar(height);
  return mesh;
}

/** A low bank of the relic's light, for something to stand in or rise out of. */
export function mist(kit: Kit, width: number, height: number, opacity = 0.5) {
  const bank = sprite(glowTexture(), kit.glow.clone().multiplyScalar(0.6), opacity);
  bank.scale.set(width, height, 1);
  return bank;
}

/* ── Bodies ────────────────────────────────────────────────────────────── */

let cachedFeatherGeom: THREE.BufferGeometry | null = null;
/**
 * An architectural pinion blade, drawn along +x from its root (0) to its
 * chisel-tapered tip (1), faceted with a central spine ridge so it catches
 * the eclipse light like carved obsidian rather than a flat cutout.
 */
export function featherGeometry() {
  if (cachedFeatherGeom) return cachedFeatherGeom;
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(0.18, 0.085);
  s.quadraticCurveTo(0.58, 0.095, 0.86, 0.048);
  s.lineTo(1.0, 0.0);
  s.lineTo(0.88, -0.042);
  s.quadraticCurveTo(0.5, -0.062, 0.14, -0.045);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.006,
    bevelSegments: 1,
    curveSegments: 8,
  });
  g.translate(0, 0, -0.007);
  g.computeVertexNormals();
  cachedFeatherGeom = g;
  return g;
}

/** Obsidian that burns toward the +x end of its geometry (from `from`, 0..1): feathers' tips, teeth. */
export function emberTipped(kit: Kit, from: number, strength: number) {
  const material = kit.obsidian.clone();
  const burn = { value: kit.glow.clone().multiplyScalar(strength) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBurn = burn;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vAlong;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvAlong = position.x;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vAlong;\nuniform vec3 uBurn;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>\nfloat bEdge = smoothstep(${from.toFixed(2)}, 1.0, vAlong);\ntotalEmissiveRadiance += uBurn * (bEdge * bEdge);`,
      );
  };
  material.customProgramCacheKey = () => `ember-tipped-${from}-${strength}`;
  return { material, burn };
}

let cachedDarkTex: THREE.CanvasTexture | null = null;
/**
 * A soft black, for a relic that hangs in a darkness of its own: a sprite
 * that darkens what is behind it, `width` by `height`.
 */
export function darkness(width: number, height: number, opacity = 0.95) {
  if (!cachedDarkTex) {
    const size = 128;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, "rgba(0,0,0,0.92)");
    grad.addColorStop(0.5, "rgba(0,0,0,0.7)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    cachedDarkTex = new THREE.CanvasTexture(c);
    cachedDarkTex.userData.shared = true;
  }
  const dark = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: cachedDarkTex, transparent: true, depthWrite: false, opacity }),
  );
  dark.scale.set(width, height, 1);
  return dark;
}

/* ── Heads ─────────────────────────────────────────────────────────────── */

/** A head and neck, turned: [radius, height], from the neck's foot to the crown (chin about -0.36). */
export const HEAD: [number, number][] = [
  [0.195, -0.72],
  [0.188, -0.62],
  [0.184, -0.52],
  [0.195, -0.44],
  [0.245, -0.37],
  [0.315, -0.28],
  [0.365, -0.15],
  [0.405, 0.0],
  [0.422, 0.16],
  [0.402, 0.34],
  [0.335, 0.49],
  [0.205, 0.585],
  [0.0, 0.625],
];

const bump = (a: number, b: number) => Math.exp(-(a * a + b * b));

/**
 * Classical-modernist facial relief at height `y` and lateral offset `side`
 * (0 down the midline): chiseled supraorbital brow, deep orbital sockets with
 * closed lids, unbroken classical nasal bridge, high zygomatic cheekbones,
 * philtrum and sculpted lips, and a strong projecting chin and mandible line
 * that sweeps back cleanly before the neck drops.
 */
export function faceRelief(y: number, side: number) {
  const across = Math.abs(side);
  let d = 0;

  // Overall anterior facial plane: brings the lower face (maxilla, jaw, chin)
  // forward so the profile is vertical and noble rather than receding like a bulb,
  // with a crisp submental cut under the chin (y < -0.37) where the jaw runs back to the neck.
  const jawPlane =
    THREE.MathUtils.smoothstep(y, -0.42, -0.34) *
    (1 - THREE.MathUtils.smoothstep(y, 0.18, 0.42)) *
    Math.exp(-((across / 0.26) ** 2));
  d += 0.058 * jawPlane;

  // Submental tuck under the chin so the jaw clearly separates from the throat.
  d -= 0.052 * bump((y + 0.43) / 0.048, side / 0.16);

  // Supraorbital brow bar: commanding horizontal ridge across the upper orbits.
  d += 0.048 * bump((y - 0.135) / 0.042, side / 0.21);
  // Subtle glabellar furrow between the brows.
  d -= 0.012 * bump((y - 0.13) / 0.032, side / 0.022);

  // Deep orbital sockets beneath the brow ridge.
  d -= 0.062 * bump((across - 0.115) / 0.062, (y - 0.052) / 0.048);
  // Closed upper and lower eyelids resting inside the socket, with a palpebral slit.
  d += 0.028 * bump((across - 0.115) / 0.046, (y - 0.046) / 0.022);
  d -= 0.009 * bump((across - 0.115) / 0.042, (y - 0.043) / 0.005);

  // Unbroken classical nasal bridge: narrow faceted dorsum from glabella (0.12) to tip (-0.068),
  // with a crisp subnasale cut underneath.
  const noseProfile =
    y > -0.068
      ? THREE.MathUtils.clamp((0.145 - y) / 0.213, 0, 1) * THREE.MathUtils.smoothstep(y, 0.17, 0.09)
      : Math.exp(-(((y + 0.068) / 0.02) ** 2));
  const noseRidge = Math.exp(-((side / 0.036) ** 2));
  d += 0.128 * noseRidge * noseProfile;
  // Nasal alae (nostril wings) flanking the tip.
  d += 0.026 * bump((across - 0.038) / 0.022, (y + 0.068) / 0.022);

  // Zygomatic arch (high cheekbones) and buccal hollow beneath them.
  d += 0.038 * bump((across - 0.165) / 0.075, (y + 0.015) / 0.058);
  d -= 0.024 * bump((across - 0.155) / 0.065, (y + 0.15) / 0.075);

  // Maxilla / nasolabial volume and philtrum dimple.
  d += 0.028 * bump(side / 0.1, (y + 0.15) / 0.055);
  d -= 0.01 * bump(side / 0.018, (y + 0.125) / 0.028);

  // Sculpted upper and lower lips with a sharp oral fissure between them.
  const upperLip = (1 - 0.22 * Math.exp(-((side / 0.018) ** 2))) * bump(side / 0.078, (y + 0.175) / 0.022);
  const lowerLip = bump(side / 0.068, (y + 0.228) / 0.024);
  const mouthLine = bump(side / 0.076, (y + 0.201) / 0.007);
  d += 0.044 * upperLip + 0.038 * lowerLip - 0.022 * mouthLine;

  // Labiomental groove above the chin, and a chiseled projecting chin + jawline.
  d -= 0.018 * bump(side / 0.075, (y + 0.268) / 0.022);
  d += 0.068 * bump(side / 0.088, (y + 0.335) / 0.052);
  // Mandibular angle (jaw corners).
  d += 0.028 * bump((across - 0.15) / 0.055, (y + 0.27) / 0.065);

  return d;
}

const headCache = new Map<string, THREE.BufferGeometry>();
/** A whole head, its face toward +z, turned from HEAD (seam at the back) and carved with faceRelief. */
export function headGeometry(radial = 64, rows = 90) {
  const key = `${radial}:${rows}`;
  const hit = headCache.get(key);
  if (hit) return hit;
  const outline = new THREE.SplineCurve(HEAD.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(rows);
  const g = new THREE.LatheGeometry(outline, radial, Math.PI, Math.PI * 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * 0.78;
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const face = THREE.MathUtils.smoothstep(z, 0.08, 0.32) * THREE.MathUtils.smoothstep(y, -0.52, -0.4);
    // Flatten the temples slightly so the head has architectural temporal planes.
    const temple = 1 - 0.08 * THREE.MathUtils.smoothstep(y, -0.1, 0.35) * THREE.MathUtils.smoothstep(Math.abs(z), 0.0, 0.25);
    pos.setXYZ(i, x * temple, y, z + faceRelief(y, x) * face);
  }
  g.computeVertexNormals();
  headCache.set(key, g);
  return g;
}

/* ── Hands ─────────────────────────────────────────────────────────────── */

export interface Bone {
  a: number[];
  b: number[];
  r1: number;
  r2: number;
  lo: number[];
  hi: number[];
}

/** A tapering capsule's distance (Inigo Quilez's round cone). */
export function roundCone(px: number, py: number, pz: number, c: Bone) {
  const bax = c.b[0] - c.a[0];
  const bay = c.b[1] - c.a[1];
  const baz = c.b[2] - c.a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = c.r1 - c.r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pax = px - c.a[0];
  const pay = py - c.a[1];
  const paz = pz - c.a[2];
  const y = pax * bax + pay * bay + paz * baz;
  const z = y - l2;
  const xx = pax * l2 - bax * y;
  const xy = pay * l2 - bay * y;
  const xz = paz * l2 - baz * y;
  const x2 = xx * xx + xy * xy + xz * xz;
  const y2 = y * y * l2;
  const z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - c.r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - c.r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - c.r1;
}

/** A tapering capsule from a to b, radius r1 to r2, with its bounds (for skipping it far off). */
export function bone(a: number[], b: number[], r1: number, r2: number): Bone {
  const pad = Math.max(r1, r2) + 0.08;
  return { a, b, r1, r2, lo: a.map((v, i) => Math.min(v, b[i]) - pad), hi: a.map((v, i) => Math.max(v, b[i]) + pad) };
}

/** A smooth union of two distances: they flow into each other over k. */
export const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

/**
 * The relics are drawn on a transparent canvas laid over the ground, and its
 * alpha is how much of the ground each pixel covers. three's additive
 * blending adds the source's alpha into the target's too, so every glow
 * would read as cover and darken the ground under it once the browser lays
 * the canvas over the page. This keeps the colour maths of every additive
 * material under `root` and leaves the target's alpha alone: light adds,
 * it does not cover. Normal-blended and opaque materials already write
 * coverage. Called once on each relic as it loads and on the scene's halos;
 * nothing about how a relic looks changes.
 */
export function lightOnly(root: THREE.Object3D) {
  root.traverse((o) => {
    const material = (o as THREE.Mesh | THREE.Points | THREE.Sprite).material as THREE.Material | THREE.Material[] | undefined;
    if (!material) return;
    for (const m of Array.isArray(material) ? material : [material]) {
      if (m.blending !== THREE.AdditiveBlending) continue;
      m.blending = THREE.CustomBlending;
      m.blendEquation = THREE.AddEquation;
      m.blendSrc = THREE.SrcAlphaFactor;
      m.blendDst = THREE.OneFactor;
      m.blendEquationAlpha = THREE.AddEquation;
      m.blendSrcAlpha = THREE.ZeroFactor;
      m.blendDstAlpha = THREE.OneFactor;
    }
  });
}
