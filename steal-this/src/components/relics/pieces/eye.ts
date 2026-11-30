import * as THREE from "three";
import { darkness, glowTexture, glyph, motes, rnd, sprite, TAU, type Artifact, type Kit } from "../kit";

/*
 * The forecast ledger's relic: an eye the size of a world, in a darkness of
 * its own. A thin almond outline in black and a thicker rim round it, both
 * engraved all over in fine lines of glowing gold, as a banknote or a watch
 * is: lines following the lids, waves crossing them, ticks and beads. In it
 * a black eye whose iris is a spiral galaxy turning, its pupil a black hole
 * ringed white-hot — and a real opening: through it is the page's own sky.
 * It watches the pointer, glances off on its own, blinks. Round it, orbits
 * so wide they run off the screen's sides, and small things faintly lit:
 * moons, a speck of white, a black lens tumbling.
 *
 * Scrolled past, it comes to the middle of the screen, looks straight at
 * you, and you go into it: it grows until its pupil is the whole screen,
 * which is then the sky behind the page, where the next relic waits.
 */

const SIZE = 1.32;
const IRIS = 0.27;
const BALL = 0.4;
/** How far into the eye the scroll takes you: its pupil then covers any screen. */
const DIVE = 60;

const IRIS_VERT = /* glsl */ `
varying vec3 vPos;
void main() {
  vPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const IRIS_FRAG = /* glsl */ `
uniform vec3 uGlow;
uniform float uPupil;
uniform float uTime;
uniform float uRing;
varying vec3 vPos;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 p = vPos.xy / ${IRIS.toFixed(3)};
  float r = length(p);
  // The pupil is an opening: through it, whatever is behind the eye.
  if (r < uPupil - 0.012) discard;
  float a = atan(p.y, p.x);
  // A galaxy: spiral arms wound round the middle, turning, with fine radial iris filaments.
  float wind = a - log(r + 0.04) * 2.5 - uTime * 0.12;
  float arms = pow(max(0.0, 0.5 + 0.5 * cos(2.0 * wind)), 2.4);
  float subArms = pow(max(0.0, 0.5 + 0.5 * cos(5.0 * wind + 1.2)), 3.0) * 0.45;
  float dust = noise(p * 15.0 + vec2(uTime * 0.05, 0.0)) * 0.6 + noise(p * 36.0) * 0.4;
  float body = (arms + subArms) * smoothstep(1.0, 0.22, r) * (0.42 + 0.58 * dust) + 0.16 * smoothstep(1.0, 0.0, r);
  // Stars as soft points, not cells, so they stay points as you go in; they thin out as you do.
  vec2 cell = floor(p * 72.0);
  float stars = step(0.975, hash(cell)) * smoothstep(0.28, 0.0, length(fract(p * 72.0) - 0.5)) * smoothstep(1.0, 0.35, r) * uRing;
  vec3 c = uGlow * body * 1.75 + vec3(2.0, 1.4, 1.0) * stars * 0.9;
  // The pupil a black hole: a razor-sharp white-hot photon ring and relativistic accretion glow.
  float off = r - uPupil;
  float ring = exp(-off * off / 0.00065);
  c += vec3(2.5, 1.7, 1.25) * ring * 1.4 * uRing + uGlow * exp(-off * off / 0.012) * 0.85 * uRing;
  c *= smoothstep(1.03, 0.86, r);
  // Darker as you go in, so the way through is a dark one.
  c *= 0.25 + 0.75 * uRing;
  // Never a NaN: pow of a negative base here once blacked out the screen (scene.ts, the bloom).
  gl_FragColor = vec4(max(c, vec3(0.0)), 1.0);
}
`;

/**
 * Flowing, irregular Elven / Tengwar-inspired calligraphic runes glowing in
 * molten gold along the curved obsidian eyelids (evoking the One Ring's
 * cursive script: italic ~24° slant, variable-width irregular glyphs with
 * sweeping stems, cursive bows, ligature flourishes, and floating diacritic
 * tehtar marks above and below).
 */
const ENGRAVING = /* glsl */ `
float eHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float inkStroke(float dist, float halfW) {
  float f = max(fwidth(dist), 0.004);
  return 1.0 - smoothstep(halfW - f, halfW + f, dist);
}
// Distance to a segment from a to b.
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(1e-5, dot(ba, ba)), 0.0, 1.0);
  return length(pa - ba * h);
}
// Calligraphic Tengwar-style rune evaluated inside an irregular cursive cell.
float elvenGlyph(vec2 cellPos, float cellId, float bandSeed) {
  float h1 = eHash(vec2(cellId, bandSeed + 1.7));
  float h2 = eHash(vec2(cellId, bandSeed + 5.3));
  float h3 = eHash(vec2(cellId, bandSeed + 11.9));
  float h4 = eHash(vec2(cellId, bandSeed + 19.1));
  float h5 = eHash(vec2(cellId, bandSeed + 27.4));

  // Occasional word break (irregular spacing like real written lines of script).
  if (h1 < 0.14) return 0.0;

  // Signature Tolkien cursive italic slant (~24 degrees) + subtle per-glyph wobble.
  vec2 q = cellPos;
  q.x -= q.y * 0.44 + (h2 - 0.5) * 0.1;

  // 1. Primary sweeping calligraphic stem (telco): ascender, descender, or tall flourish.
  float yBot = h2 < 0.38 ? -0.44 : (h2 < 0.72 ? -0.22 : -0.34);
  float yTop = h2 > 0.62 ?  0.46 : (h2 > 0.28 ?  0.22 :  0.34);
  float stemX = -0.2 + (h3 - 0.5) * 0.12 + 0.055 * sin(q.y * 5.2 + h4 * 6.28);
  float stemD = sdSeg(q, vec2(stemX, yBot), vec2(stemX + 0.04 * (h5 - 0.5), yTop));
  // Tapered quill-pen width: thicker at mid-stem, razor-thin at finials.
  float stemT = clamp((q.y - yBot) / max(0.05, yTop - yBot), 0.0, 1.0);
  float nibW = 0.034 + 0.022 * sin(stemT * 3.14159);
  float g = inkStroke(stemD, nibW);

  // Curved top or bottom finial hook on the stem.
  if (h3 > 0.35) {
    vec2 tip = h3 > 0.68 ? vec2(stemX + 0.09, yTop - 0.04) : vec2(stemX - 0.08, yBot + 0.04);
    vec2 orig = h3 > 0.68 ? vec2(stemX, yTop) : vec2(stemX, yBot);
    g = max(g, inkStroke(sdSeg(q, orig, tip), 0.024));
  }

  // 2. Cursive bow(s) (luva) sweeping off the stem — single, doubled, or inverted arch.
  float bowR = 0.14 + 0.06 * h4;
  float bowY = (h5 < 0.45 ? 0.02 : -0.06) + (h1 - 0.5) * 0.06;
  vec2 c1 = vec2(stemX + bowR * 0.92, bowY);
  vec2 d1 = (q - c1) / vec2(bowR, bowR * (0.85 + 0.35 * h3));
  float arc1 = abs(length(d1) - 1.0) * bowR;
  // Open on the bottom or top depending on glyph kind so it reads like cursive ink.
  float openMask = h4 < 0.5 ? smoothstep(-0.45, 0.15, d1.y) : smoothstep(0.45, -0.15, d1.y);
  float bowNib = 0.028 + 0.018 * abs(d1.x);
  g = max(g, inkStroke(arc1, bowNib) * openMask);

  // Second paired bow on ~55% of runes (like double-bowed Tengwar letters).
  if (h5 > 0.44) {
    vec2 c2 = vec2(c1.x + bowR * 1.38, bowY - 0.02);
    vec2 d2 = (q - c2) / vec2(bowR * 0.88, bowR * 0.92);
    float arc2 = abs(length(d2) - 1.0) * bowR * 0.88;
    float open2 = h5 > 0.72 ? smoothstep(-0.35, 0.25, d2.y) : smoothstep(-0.6, 0.1, d2.y);
    g = max(g, inkStroke(arc2, 0.026 + 0.016 * abs(d2.x)) * open2);
  }

  // Sweeping cursive ligature tail / cross-bar stroke on ~45% of runes.
  if (h1 > 0.54) {
    float barY = -0.18 + 0.34 * h2;
    float tail = sdSeg(q, vec2(stemX - 0.08, barY), vec2(stemX + 0.34, barY + 0.07 * (h3 - 0.5)));
    g = max(g, inkStroke(tail, 0.022));
  }

  // 3. Floating Elven tehtar (diacritics above/below: triple dots, acute dash, or curl).
  if (h4 > 0.32) {
    float ty = h2 > 0.5 ? 0.34 : -0.34;
    vec2 tp = q - vec2(0.06, ty);
    if (h3 > 0.62) {
      // Iconic Tengwar three-dot vowel triangle (∴).
      float dot1 = length(tp - vec2(0.0, 0.055));
      float dot2 = length(tp - vec2(-0.06, -0.025));
      float dot3 = length(tp - vec2(0.06, -0.025));
      g = max(g, inkStroke(min(dot1, min(dot2, dot3)), 0.032));
    } else if (h3 > 0.3) {
      // Swept acute accent dash (´).
      g = max(g, inkStroke(sdSeg(tp, vec2(-0.06, -0.03), vec2(0.07, 0.06)), 0.024));
    } else {
      // Small delicate vowel curl.
      g = max(g, inkStroke(abs(length(tp) - 0.055), 0.022) * smoothstep(-0.04, 0.03, tp.x));
    }
  }
  return g;
}
float engraving(vec2 p, float t) {
  float q = max(0.04, 1.0 - (p.x / 1.32) * (p.x / 1.32));
  float rho = abs(p.y) / q;
  float upperSign = p.y >= 0.0 ? 1.0 : -1.0;

  // Organic warped coordinate along the almond curve so glyph widths vary irregularly.
  float along = p.x * 1.15;
  float uWarp = along * 10.5 + 0.38 * sin(along * 6.7 + upperSign * 1.2) + 0.22 * cos(along * 13.4);

  float g = 0.0;

  // 1. Primary bold Elven script band along the thicker outer lid rim (rho ~ 0.54..0.72).
  float outerY = (rho - 0.625) / 0.145 * upperSign;
  if (abs(outerY) < 0.62) {
    float cId = floor(uWarp);
    vec2 cPos = vec2(fract(uWarp) - 0.5, outerY);
    g = max(g, elvenGlyph(cPos, cId, 3.0 + upperSign * 7.0));
    // Neighbor bleed check so italic slants & ligature tails never clip at cell edges.
    g = max(g, elvenGlyph(vec2(cPos.x - 1.0, outerY), cId + 1.0, 3.0 + upperSign * 7.0));
    g = max(g, elvenGlyph(vec2(cPos.x + 1.0, outerY), cId - 1.0, 3.0 + upperSign * 7.0));
  }

  // 2. Finer secondary Elven micro-inscription along the thin inner lid (rho ~ 0.43..0.52).
  float innerY = (rho - 0.478) / 0.075 * upperSign;
  if (abs(innerY) < 0.62) {
    float uInner = uWarp * 1.35 + 4.2;
    float cId2 = floor(uInner);
    vec2 cPos2 = vec2(fract(uInner) - 0.5, innerY);
    g = max(g, elvenGlyph(cPos2, cId2, 23.0 + upperSign * 11.0) * 0.92);
    g = max(g, elvenGlyph(vec2(cPos2.x - 1.0, innerY), cId2 + 1.0, 23.0 + upperSign * 11.0) * 0.92);
  }

  // 3. Delicate tapered gold filigree framing lines along the lid bevel edges.
  float edge1 = inkStroke(abs(rho - 0.532), 0.0055) * 0.42;
  float edge2 = inkStroke(abs(rho - 0.708), 0.0055) * 0.42;
  g = max(g, max(edge1, edge2));

  // Living fiery gold-ink shimmer sweeping organically along the runes (like the Ring in fire).
  float shimmer = 0.62 + 0.42 * sin(along * 2.8 - t * 0.85 + rho * 5.0) + 0.14 * sin(along * 7.2 + t * 1.3);
  return clamp(g, 0.0, 1.0) * clamp(shimmer, 0.35, 1.25);
}
`;

/** Obsidian engraved with the gold. */
function engraved(k: Kit, time: { value: number }) {
  const material = k.obsidian.clone();
  const gold = { value: new THREE.Color(1.0, 0.72, 0.32).multiplyScalar(1.15) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGold = gold;
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCarved;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCarved = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vCarved;\nuniform vec3 uGold;\nuniform float uTime;\n${ENGRAVING}`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += uGold * engraving(vCarved.xy, uTime);");
  };
  material.customProgramCacheKey = () => "eye-elven-runes-v1";
  return material;
}

function almond(w: number, h: number) {
  const s = new THREE.Shape();
  s.moveTo(-w, 0);
  s.quadraticCurveTo(0, h * 2, w, 0);
  s.quadraticCurveTo(0, -h * 2, -w, 0);
  return s;
}

/**
 * Curves an extruded almond lid in 3D depth so it wraps spherically around
 * the ocular globe rather than sitting like a flat 2D frame.
 */
function curveLid(mesh: THREE.Mesh, archZ: number) {
  const pos = mesh.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const bend = -archZ * (x * x * 0.65 + y * y * 0.9);
    pos.setZ(i, z + bend);
  }
  mesh.geometry.computeVertexNormals();
  return mesh;
}

export function eye(k: Kit): Artifact {
  const group = new THREE.Group();

  // The darkness it hangs in, and faint stars far off in it.
  const dark = darkness(5.2, 3.6);
  dark.position.z = -2.2;
  group.add(dark);
  const starCount = 90;
  const starPos = new Float32Array(starCount * 3);
  const starLook = new Float32Array(starCount * 2);
  for (let i = 0; i < starCount; i++) {
    const a = rnd(i, 21) * TAU;
    const r = 0.6 + Math.sqrt(rnd(i, 22)) * 2.4;
    starPos.set([Math.cos(a) * r, Math.sin(a) * r * 0.8, -1.8], i * 3);
    const r23 = rnd(i, 23);
    starLook.set([0.006 + r23 * r23 * r23 * r23 * 0.022, rnd(i, 24) * TAU], i * 2);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  starGeometry.setAttribute("aLook", new THREE.BufferAttribute(starLook, 2));
  const stars = new THREE.Points(
    starGeometry,
    new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        uniform float uPx;
        uniform float uTime;
        attribute vec2 aLook;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          vAlpha = 0.35 + 0.35 * sin(uTime * (0.6 + aLook.y * 0.3) + aLook.y * 9.0);
          gl_PointSize = aLook.x * length(modelMatrix[0].xyz) * uPx / max(0.001, -mv.z);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uGlow;
        varying float vAlpha;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          if (r > 1.0) discard;
          float omr = 1.0 - r;
          float a = omr * omr * vAlpha;
          gl_FragColor = vec4(mix(uGlow, vec3(1.0, 0.85, 0.7), 0.5) * 1.6 * a, a);
        }`,
      uniforms: { ...k.shared, uGlow: { value: k.glow.clone() } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  group.add(stars);

  // Orbits so wide they leave the frame, tilted, razor-thin; a moon on each.
  const orbitMaterial = k.light(0.85, 0.48);
  const orbits = [
    { radius: 2.6, tilt: 1.36, turn: -0.07, speed: 0.05, moon: 0.072 },
    { radius: 4.2, tilt: 1.42, turn: 0.05, speed: -0.03, moon: 0.048 },
    { radius: 1.45, tilt: 1.18, turn: 0.32, speed: 0.11, moon: 0.034 },
  ].map((o, i) => {
    const plane = new THREE.Group();
    plane.rotation.set(o.tilt, 0, o.turn);
    const line = new THREE.Mesh(
      new THREE.TorusGeometry(o.radius, 0.0032 + i * 0.0008, 6, 160),
      orbitMaterial,
    );
    plane.add(line);
    const moon = new THREE.Mesh(new THREE.SphereGeometry(o.moon, 20, 14), k.obsidian);
    const halo = sprite(glowTexture(), k.glow.clone().multiplyScalar(0.7), 0.35);
    halo.scale.setScalar(o.moon * 6);
    const holder = new THREE.Group();
    holder.add(moon, halo);
    plane.add(holder);
    group.add(plane);
    return { ...o, holder, phase: i * 2.2 };
  });

  // Smaller, nearer, stranger: a white speck, and a black lens tumbling.
  const speck = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), k.white);
  const speckHalo = sprite(glowTexture(), new THREE.Color(1, 0.7, 0.5), 0.5);
  speckHalo.scale.setScalar(0.16);
  const speckHolder = new THREE.Group();
  speckHolder.add(speck, speckHalo);
  group.add(speckHolder);
  const lens = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), k.obsidian);
  lens.scale.set(0.05, 0.13, 0.02);
  lens.position.set(-1.35, 0.95, 0.2);
  const lensHalo = sprite(glowTexture(), k.glow.clone().multiplyScalar(0.6), 0.3);
  lensHalo.scale.setScalar(0.5);
  lensHalo.position.copy(lens.position).setZ(0.1);
  group.add(lens, lensHalo);

  // The eye.
  const body = new THREE.Group();
  body.scale.setScalar(SIZE);
  body.position.set(0.05, -0.02, 0);
  group.add(body);
  const gold = engraved(k, k.shared.uTime);
  // A thin curved inner lid, and a thicker curved astrolabe rim round it.
  const outline = almond(1.0, 0.5);
  const opening = new THREE.Path();
  opening.moveTo(-0.92, 0);
  opening.quadraticCurveTo(0, 0.9, 0.92, 0);
  opening.quadraticCurveTo(0, -0.9, -0.92, 0);
  outline.holes.push(opening);
  const lid = curveLid(glyph(outline, 0.055, 0.02, gold), 0.18);
  lid.position.z = 0.2;
  const rimShape = almond(1.28, 0.67);
  const inside = new THREE.Path();
  inside.moveTo(-1.08, 0);
  inside.quadraticCurveTo(0, 1.12, 1.08, 0);
  inside.quadraticCurveTo(0, -1.12, -1.08, 0);
  rimShape.holes.push(inside);
  const rim = curveLid(glyph(rimShape, 0.075, 0.028, gold), 0.16);
  rim.position.z = 0.14;
  body.add(lid, rim);

  // The eye itself, turning in the socket; its iris; a catch of light that stays put.
  const ball = new THREE.Group();
  // The ball is open where the iris is, so the pupil is a way through.
  const capAngle = Math.asin(IRIS / BALL);
  const globe = new THREE.SphereGeometry(BALL, 48, 36, 0, TAU, capAngle, Math.PI - capAngle);
  globe.rotateX(Math.PI / 2);
  ball.add(new THREE.Mesh(globe, k.obsidian));
  const irisUniforms = { uGlow: { value: k.glow.clone() }, uPupil: { value: 0.3 }, uTime: k.shared.uTime, uRing: { value: 1 } };
  const cap = new THREE.SphereGeometry(BALL + 0.003, 72, 24, 0, TAU, 0, capAngle);
  cap.rotateX(Math.PI / 2);
  ball.add(new THREE.Mesh(cap, new THREE.ShaderMaterial({ vertexShader: IRIS_VERT, fragmentShader: IRIS_FRAG, uniforms: irisUniforms })));
  body.add(ball);
  const glint = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), k.white);
  glint.position.set(-0.1, 0.12, 0.42);
  body.add(glint);

  const embers = motes(k, 24, 1.6, 2.4, [-1.0, 1.0]);
  embers.uniforms.uStrength.value = 1.2;
  group.add(embers.points);

  const gaze = new THREE.Vector2();
  const darkMaterial = dark.material as THREE.SpriteMaterial;
  const self: Artifact = {
    group,
    halo: 0.2,
    update(t, engaged, look, frame) {
      // How far it has been scrolled up past the screen's middle, and so how
      // far you have gone into it. Completes cleanly before the next row
      // (Apartment hunter) settles in the middle of the screen.
      const above = -(frame.top + frame.bottom) / 2;
      const past = frame.reduced ? 0 : THREE.MathUtils.clamp((above - 0.12) / 1.25, 0, 1);
      const dive = past * past * (3 - 2 * past);
      if (dive >= 0.995) {
        group.visible = false;
        self.halo = 0;
        return;
      }
      group.visible = true;
      const pull = THREE.MathUtils.smoothstep(past, 0, 0.35);
      const zoom = Math.exp(dive * Math.log(DIVE));
      const centreX = (frame.left + frame.right) / 2;
      const centreY = (frame.top + frame.bottom) / 2;
      // Brought to the middle, straight on, coming forward of everything, then grown.
      group.position.set(
        pull * (centreX - body.position.x * zoom),
        pull * (centreY - body.position.y * zoom),
        dive * 3,
      );
      group.scale.set(zoom, zoom, 1);
      const steady = 1 - Math.min(1, pull * 1.4);
      group.rotation.x *= steady;
      group.rotation.y *= steady;
      darkMaterial.opacity = 0.95 * (1 - dive);
      self.halo = 0.2 * (1 - dive);
      irisUniforms.uRing.value = 1 - THREE.MathUtils.smoothstep(dive, 0.18, 0.62);
      orbitMaterial.opacity = 0.48 * (1 - THREE.MathUtils.smoothstep(dive, 0, 0.28));
      const far = dive < 0.15;
      stars.visible = far;
      embers.points.visible = far;
      speckHolder.visible = far;
      lens.visible = far;
      lensHalo.visible = far;
      orbits.forEach((o) => (o.holder.visible = far));
      // Where it looks: at the pointer, darting off to glances of its own.
      const glance = Math.floor(t / 1.9);
      const own = (rnd(glance, 1) - 0.5) * 1.2;
      const ownY = (rnd(glance, 2) - 0.5) * 0.8;
      const toPointer = 0.6 + engaged * 0.4;
      gaze.set(look.x * toPointer + own * (1 - toPointer), look.y * toPointer + ownY * (1 - toPointer));
      // As you are drawn in, it looks straight at you, and stops blinking.
      ball.rotation.y += (gaze.x * 0.5 * steady - ball.rotation.y) * 0.3;
      ball.rotation.x += (gaze.y * 0.38 * steady - ball.rotation.x) * 0.3;
      const b = (t % 5.3) / 5.3;
      const blink = b > 0.95 && pull < 0.05 ? Math.sin(((b - 0.95) / 0.05) * Math.PI) : 0;
      ball.scale.set(1, 1 - blink * 0.92, 1);
      glint.visible = blink < 0.5 && far;
      irisUniforms.uPupil.value = 0.28 + engaged * 0.16 * steady + Math.sin(t * 1.1) * 0.015 * steady;
      // The far things go round.
      orbits.forEach((o) => {
        const a = o.phase + t * o.speed;
        o.holder.position.set(Math.cos(a) * o.radius, Math.sin(a) * o.radius, 0);
      });
      speckHolder.position.set(Math.cos(t * 0.23 + 1) * 1.15, 0.62 + Math.sin(t * 0.23 + 1) * 0.3, Math.sin(t * 0.23) * 0.6);
      lens.rotation.set(t * 0.13, t * 0.21, t * 0.07);
      lens.position.y = 0.95 + Math.sin(t * 0.4) * 0.04;
      embers.uniforms.uEngaged.value = engaged;
    },
  };
  return self;
}
