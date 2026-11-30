import * as THREE from "three";
import { glowTexture, HEAD, mist, motes, plume, sprite, type Artifact, type Kit } from "../kit";

/*
 * The arbitrage relic: Janus, the god with two faces, one looking to yes and
 * one to no — carved as a modern sculptor would, one smooth black ovoid with
 * a face on either side, the features barely raised out of it (a brow, a
 * straight nose, closed eyes burning through their lids, lips, a full chin),
 * drawn from a man's profile (`janusFace`). It is
 * split down the middle, and the two halves never touch: each stands on its
 * own neck, stretched long, tapering to a point as sharp as a blade's. Every
 * so often they are thrown further apart: inside they are molten, light
 * pours out between them and sparks go up — what is left over when yes and
 * no together cost less than the whole.
 */

/**
 * The head on a long neck tapering to a point: HEAD, with the neck drawn down
 * from its foot and the skull above the brow lowered by a fifth, so the eyes
 * sit halfway between chin and crown, as a man's do.
 */
const PROFILE: [number, number][] = [
  [0, -2.75],
  [0.016, -2.55],
  [0.052, -2.1],
  [0.098, -1.6],
  [0.145, -1.15],
  [0.182, -0.86],
  ...HEAD.map(([r, y]): [number, number] => [r, y > 0.16 ? 0.16 + (y - 0.16) * 0.8 : y]),
];

/** Front to back the head is its full depth; side to side, narrower. */
const WIDTH = 0.78;
const CYCLE = 6.2;

/* ── The face ──────────────────────────────────────────────────────────── */

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const sstep = (x: number, a: number, b: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const gauss = (x: number, w: number) => Math.exp(-(x * x) / (w * w));
const bump = (a: number, b: number) => Math.exp(-(a * a + b * b));

/** y → value through points sorted by y, as a smooth cubic (Catmull-Rom tangents); flat outside. */
function curve(pts: [number, number][]) {
  const n = pts.length;
  const m = pts.map((_, i) => {
    const a = pts[Math.max(i - 1, 0)];
    const b = pts[Math.min(i + 1, n - 1)];
    return i === 0 || i === n - 1 ? 0 : (b[1] - a[1]) / (b[0] - a[0]);
  });
  return (y: number) => {
    if (y <= pts[0][0]) return pts[0][1];
    if (y >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0;
    while (pts[i + 1][0] < y) i++;
    const [y0, v0] = pts[i];
    const [y1, v1] = pts[i + 1];
    const h = y1 - y0;
    const t = (y - y0) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * v0 + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * v1 + (t3 - t2) * h * m[i + 1];
  };
}

/** The turned head's radius at height y, as the lathe draws it (PROFILE's spline). */
const headR = (() => {
  const c = new THREE.SplineCurve(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)));
  const pts = c.getPoints(1200).map((p) => [p.y, p.x] as [number, number]);
  return (y: number) => {
    let i = 0;
    while (i < pts.length - 2 && pts[i + 1][0] < y) i++;
    const [y0, r0] = pts[i];
    const [y1, r1] = pts[i + 1];
    return r0 + (r1 - r0) * clamp((y - y0) / (y1 - y0), 0, 1);
  };
})();

// The face's plane down the midline: how far the profile stands forward of the turned head (in the head's own units:
// the crown 0.625, the brow 0.13, the eyes 0.05, the nose's foot -0.09, the mouth -0.19, the chin -0.32).
const PLANE = curve([
  [-0.47, 0],
  [-0.43, 0.262 - headR(-0.43)],
  [-0.4, 0.352 - headR(-0.4)],
  [-0.375, 0.41 - headR(-0.375)],
  [-0.35, 0.435 - headR(-0.35)],
  [-0.31, 0.443 - headR(-0.31)],
  [-0.265, 0.443 - headR(-0.265)],
  [-0.21, 0.455 - headR(-0.21)],
  [-0.17, 0.46 - headR(-0.17)],
  [-0.13, 0.459 - headR(-0.13)],
  [-0.09, 0.456 - headR(-0.09)],
  [-0.05, 0.45 - headR(-0.05)],
  [0.0, 0.446 - headR(0.0)],
  [0.05, 0.443 - headR(0.05)],
  [0.09, 0.446 - headR(0.09)],
  [0.13, 0.452 - headR(0.13)],
  [0.18, 0.445 - headR(0.18)],
  [0.22, 0.012],
  [0.26, 0.003],
  [0.3, 0],
]);
// The nose standing out of the plane: a straight bridge, a rounded tip, the columella running back up to its foot.
const NOSE = curve([
  [-0.1, 0.0],
  [-0.09, 0.0046],
  [-0.08, 0.0276],
  [-0.07, 0.0563],
  [-0.06, 0.069],
  [-0.05, 0.0725],
  [-0.04, 0.0701],
  [-0.03, 0.0644],
  [-0.01, 0.0506],
  [0.02, 0.0333],
  [0.06, 0.0138],
  [0.09, 0.0],
  [0.1, 0.0],
]);

/** How far the face stands forward of the turned head at height y and `side` across. */
function janusFace(y: number, side: number) {
  const a = Math.abs(side);
  const r = headR(y);
  let d = PLANE(y) * gauss(a, 0.25);

  const down = clamp((0.09 - y) / 0.14, 0, 1);
  const w = 0.022 + 0.02 * down;
  d += NOSE(y) * (0.75 * gauss(side, w) + 0.25 * gauss(side, w * 2.2));
  // The nostrils' wings either side of its foot, and the crease round them.
  d += 0.022 * bump((a - 0.042) / 0.022, (y + 0.074) / 0.022);
  d -= 0.008 * bump((a - 0.066) / 0.01, (y + 0.07) / 0.03);

  // Lips: the upper a little ahead of the lower, the line between them, the groove above the chin.
  d += 0.016 * bump(side / 0.072, (y + 0.163) / 0.022) * (1 - 0.25 * gauss(side, 0.014));
  d += 0.016 * bump(side / 0.062, (y + 0.218) / 0.022);
  const line = -0.19 - 0.3 * a * a;
  d -= 0.018 * gauss(y - line, 0.0065) * (1 - sstep(a, 0.062, 0.09));
  d -= 0.006 * bump(side / 0.014, (y + 0.122) / 0.026);
  d -= 0.01 * bump(side / 0.08, (y + 0.262) / 0.02);
  // The chin, round, and the jaw's angle.
  d += 0.022 * bump(side / 0.1, (y + 0.315) / 0.04);
  d += 0.028 * bump((a - 0.16) / 0.06, (y + 0.28) / 0.07);

  // The brow over each eye, the socket under it, the closed lids in it.
  const browY = 0.126 + 0.05 * a - 0.9 * (a - 0.12) * (a - 0.12);
  d += 0.026 * gauss(y - browY, 0.032) * sstep(a, 0.02, 0.07) * (1 - sstep(a, 0.2, 0.27));
  const ex = a - 0.115;
  d -= 0.056 * bump(ex / 0.068, (y - 0.055) / 0.05);
  d += 0.03 * bump(ex / 0.048, (y - 0.049) / 0.025);
  d -= 0.008 * bump(ex / 0.042, (y - 0.043) / 0.005);

  // The cheekbone and the hollow under it.
  d += 0.032 * bump((a - 0.175) / 0.07, (y + 0.005) / 0.055);
  d -= 0.02 * bump((a - 0.155) / 0.065, (y + 0.16) / 0.075);

  // The vertex's own mask fades the carving toward the sides; down the midline it should not.
  return d / Math.max(sstep(r, 0.08, 0.32), 0.2);
}

/**
 * One half of the head, the face looking along +x, open at x = 0. Its rows
 * are spaced along the outline, three times as close over the face, so the
 * profile is drawn as a curve rather than a few facets; the long lower neck
 * is chiselled into an obsidian blade.
 */
function half(variant: 1 | -1) {
  const fine = new THREE.SplineCurve(PROFILE.map(([r, y]) => new THREE.Vector2(r, y))).getSpacedPoints(1200);
  const weight = new Float32Array(fine.length);
  for (let k = 1; k < fine.length; k++) {
    const y = fine[k].y;
    weight[k] = weight[k - 1] + 1 + 2 * sstep(y, -0.52, -0.46) * (1 - sstep(y, 0.24, 0.32));
  }
  const rows = 150;
  const outline: THREE.Vector2[] = [];
  for (let j = 0, k = 0; j <= rows; j++) {
    const want = (j / rows) * weight[fine.length - 1];
    while (k < fine.length - 2 && weight[k + 1] < want) k++;
    outline.push(fine[k].clone().lerp(fine[k + 1], clamp((want - weight[k]) / (weight[k + 1] - weight[k]), 0, 1)));
  }
  const g = new THREE.LatheGeometry(outline, 64, 0, Math.PI);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i) * WIDTH;
    const face = sstep(x, 0.08, 0.32);
    // Flatten the temples and chisel the lower neck into a sharp diamond-section blade
    const temple = 1 - 0.09 * sstep(y, -0.1, 0.35) * sstep(Math.abs(z), 0.0, 0.24);
    const bladeFactor = 1 - sstep(y, -2.6, -0.65);
    z *= temple * (1 - 0.32 * bladeFactor);
    // Subtle ridge along the outer spine of the blade-neck
    const spineRidge = bladeFactor * 0.018 * Math.exp(-((z / 0.045) ** 2));
    // Subtle character difference between the two faces (Yes vs No)
    const browShift = variant > 0 ? 0 : -0.008 * Math.exp(-(((y - 0.12) / 0.04) ** 2)) * Math.exp(-((z / 0.14) ** 2));
    x = x + (janusFace(y, z) + browShift) * face + spineRidge;
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Where the head is cut: its section at x = 0, facing -x.
 * Carries normalized edge-distance in UV so the molten fracture shader can
 * draw a dark obsidian crust around the perimeter and glowing magma strata within.
 */
function cut() {
  const curve = new THREE.SplineCurve(PROFILE.map(([r, y]) => new THREE.Vector2(r * WIDTH, y)));
  const rows = 44;
  const cols = 6;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let iy = 0; iy <= rows; iy++) {
    const v = iy / rows;
    const pt = curve.getPoint(v);
    const halfW = pt.x * (1 - 0.32 * (1 - THREE.MathUtils.smoothstep(pt.y, -2.6, -0.65)));
    for (let ix = 0; ix <= cols; ix++) {
      const u = (ix / cols) * 2 - 1; // -1..1 across the cut width
      positions.push(0, pt.y, u * halfW);
      uvs.push(u, pt.y);
      if (iy < rows && ix < cols) {
        const a = iy * (cols + 1) + ix;
        const b = a + cols + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

const MOLTEN_VERT = /* glsl */ `
varying vec2 vCut;
void main() {
  vCut = uv; // x: -1..1 across the section, y: world height
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const MOLTEN_FRAG = /* glsl */ `
uniform vec3 uGlow;
uniform float uTime;
uniform float uShine;
varying vec2 vCut;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  float edge = abs(vCut.x); // 0 at center spine, 1 at outer obsidian skin
  float y = vCut.y;
  // Dark cooled obsidian rind around the outer edge so it never reads as a flat pink cutout
  float coreMask = smoothstep(0.96, 0.22, edge) * smoothstep(-2.72, -1.9, y) * smoothstep(0.62, 0.42, y);
  // Architectural strata & molten fracture veins inside the cleaved monolith
  float n1 = noise(vec2(vCut.x * 7.0, y * 5.5 - uTime * 0.25));
  float n2 = noise(vec2(vCut.x * 18.0 + n1 * 2.5, y * 14.0 - uTime * 0.4));
  float veins = pow(clamp(1.0 - abs(n2 * 2.0 - 1.0), 0.0, 1.0), 3.0);
  float strata = 0.65 + 0.35 * sin(y * 58.0 + n1 * 4.0);
  float spine = exp(-edge * edge * 5.5) * smoothstep(-2.4, -0.4, y);

  float heat = coreMask * (0.45 + 0.55 * strata + 0.7 * veins) * (0.55 + 0.85 * uShine);
  float whiteHot = spine * coreMask * (0.35 + 0.65 * veins) * (0.4 + 0.9 * uShine);

  vec3 crust = vec3(0.02, 0.008, 0.007);
  vec3 c = crust + uGlow * heat * 1.45 + vec3(2.2, 1.5, 1.1) * whiteHot * 1.25;
  gl_FragColor = vec4(c, 1.0);
}
`;

export function janus(k: Kit): Artifact {
  const group = new THREE.Group();
  group.position.y = 0.5;
  group.scale.setScalar(0.72);

  // The obsidian, with the eyes burning through their closed lids and a faint
  // molten rim along the cleaved seam at x = 0.
  const stone = k.obsidian.clone();
  const eyes = { value: k.glow.clone().multiplyScalar(2) };
  stone.onBeforeCompile = (shader) => {
    shader.uniforms.uEyes = eyes;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCarved;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCarved = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCarved;\nuniform vec3 uEyes;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float lx = (abs(vCarved.z) - 0.112) / 0.036;
        float ly = (vCarved.y - 0.045) / 0.0085;
        float lid = exp(-(lx * lx + ly * ly * 1.3));
        float seamGlow = exp(-vCarved.x * 26.0) * smoothstep(-2.3, -0.4, vCarved.y) * 0.28;
        totalEmissiveRadiance += uEyes * (lid * step(0.18, vCarved.x) + seamGlow);`,
      );
  };
  stone.customProgramCacheKey = () => "janus";

  const cutGeometry = cut();
  const moltenUniforms = {
    uGlow: { value: k.glow.clone() },
    uTime: k.shared.uTime,
    uShine: { value: 0 },
  };
  const molten = new THREE.ShaderMaterial({
    vertexShader: MOLTEN_VERT,
    fragmentShader: MOLTEN_FRAG,
    uniforms: moltenUniforms,
    side: THREE.DoubleSide,
  });

  const halves = ([1, -1] as const).map((side) => {
    const pivot = new THREE.Group();
    const body = new THREE.Group();
    body.add(new THREE.Mesh(half(side), stone), new THREE.Mesh(cutGeometry, molten));
    body.scale.x = side;
    pivot.add(body);
    group.add(pivot);
    return { pivot, side };
  });

  // The light between the halves, and what rises from it.
  const column = sprite(glowTexture(), k.glow.clone().multiplyScalar(1.35), 0);
  column.scale.set(0.45, 3.6, 1);
  column.position.y = -0.9;
  group.add(column);
  const sparks = plume(k, {
    count: 40,
    origin: [0, -0.9, 0],
    spread: [0.05, 2.6, 0.3],
    velocity: [0, 0.22, 0.12],
    scatter: [0.2, 0.1, 0.2],
    life: 2,
    size: [0.03, 0.008],
    strength: 2.4,
  });
  group.add(sparks.points);

  // The mist at its foot.
  const ground = mist(k, 2.4, 0.3, 0.3);
  ground.position.set(0, -3.0, 0.2);
  group.add(ground);

  const embers = motes(k, 30, 1.0, 1.6, [-2.6, 0.8]);
  group.add(embers.points);

  return {
    group,
    update(t, engaged) {
      const u = (t % CYCLE) / CYCLE;
      // Whole, then split and thrown apart (overshooting), breathing, then whole again.
      const open = THREE.MathUtils.smoothstep(u, 0.3, 0.38) * (1 + Math.sin(THREE.MathUtils.clamp((u - 0.38) / 0.12, 0, 1) * Math.PI) * 0.2);
      const shut = THREE.MathUtils.smoothstep(u, 0.86, 0.93);
      const breathe = 1 + Math.sin(t * 2) * 0.06;
      const gap = Math.max(engaged, open * (1 - shut)) * 0.15 * breathe;
      // Never touching: always a gap, the points further apart than the crowns.
      halves.forEach(({ pivot, side }) => {
        pivot.position.x = side * (0.038 + gap);
        pivot.rotation.z = side * (0.015 + gap * 0.25);
      });
      const shine = gap / 0.15;
      moltenUniforms.uShine.value = shine;
      (column.material as THREE.SpriteMaterial).opacity = shine * 0.82;
      column.scale.set(0.14 + shine * 0.46, 3.6, 1);
      sparks.uniforms.uStrength.value = 2.4 * shine;
      const flicker = 0.9 + Math.sin(t * 17) * 0.05 + Math.sin(t * 7.3) * 0.05;
      eyes.value.copy(k.glow).multiplyScalar((1.6 + shine * 2.4) * flicker);
      embers.uniforms.uEngaged.value = engaged;
    },
  };
}
