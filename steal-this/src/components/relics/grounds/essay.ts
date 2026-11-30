import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { BASIC_VERT, IRIS_FRAG, KNOT_FRAG, PLATE_FRAG, PLATE_VERT, WALL_FRAG } from "@/scene/shaders";
import { mulberry32, paintDepth, paintIris, paintKnotStrip, paintLens, paintPlate, paintWallTile, toTexture, wrapWords } from "@/scene/textures";
import { createPyramidBloom } from "../bloom";
import { LANDSCAPE_FRAG, LANDSCAPE_VERT } from "../landscape";
import type { Direction } from "./direction";
import type { Ground, GroundFrame } from "./types";

/*
 * The essays' scene system (components/article/scene: its shaders and painters
 * are imported untouched), as a lean ground for the relics.
 *
 * Compared to stacking EffectComposer + UnrealBloomPass + FilmPass +
 * AfterimagePass + ShaderPass (19 FBO passes per frame), this runs:
 *   1. Scene -> sceneTarget
 *   2. 4-mip Pyramid Bloom at half ground res (7 tiny passes)
 *   3. Fused Bloom-add + Film stipple + Afterimage ping-pong (1 pass, zero copy pass)
 *   4. Exclusion + Hue-rotate + Photocopier grain -> outTarget (1 pass)
 * Total: 10 low-res passes instead of 19, with leaner plate/knot/eye meshes.
 */

export interface EssayOptions {
  direction: Direction;
  words: string[];
  family: string;
  coarse: boolean;
  /** True when the Unbounded display face is already cached on mount. */
  fontLoaded?: boolean;
  /** Resolves once the Unbounded display face has loaded (so the eclipse renders before then). */
  fontReady?: Promise<void>;
}

const CAM_K = 7.7;

const EMBER_PLATE_FRAG = PLATE_FRAG.replace(
  "vec3 ink = vec3(fill * 0.5, 0.2 + line * 0.3, 0.2);",
  "vec3 ink = vec3(0.55 * fill + 0.4 * line, 0.1 * fill + 0.12 * line, 0.05 * fill + 0.04 * line);",
);

// Expressive optical depth-warp + smooth, temporally coherent transitions for
// fusion artwork plates: preserves the signature sculptural 1/w stretch and
// directional fray/shatter/drift without per-frame random vertex jitter noise.
const FUSION_PLATE_VERT = /* glsl */ `
  uniform sampler2D uDepth;
  uniform vec2 uSweep;
  uniform float uSwell;
  uniform float uWobble;
  uniform float uTime;
  uniform vec4 uFray; // x: kind (0=frayRight, 1=shatter, 2=frayBottom), y: explode, z: width, w: height
  varying vec2 vUv;
  float pHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float smoothNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(pHash(i), pHash(i + vec2(1.0, 0.0)), u.x),
      mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  void main() {
    vUv = uv;
    vUv += sin(uv.x * 6.2831 + uTime) * uWobble;
    float d = texture2D(uDepth, vec2(uv.x + uSweep.x, uv.y)).r;
    // Expressive 1/w depth-field distortion (same sculptural stretch as ArticleScene).
    float w = mix(1.0, max(d, 0.24), uSweep.y) + uSwell * d;
    vec3 pos = position;
    // Coherent fluid displacement field (smooth in space & time — zero noisy static flicker).
    float n1 = smoothNoise(position.xy * 1.15 + vec2(uTime * 0.18, -uTime * 0.12));
    float n2 = smoothNoise(position.xy * 2.1 + vec2(-uTime * 0.14, uTime * 0.22) + 5.7);
    float kind = uFray.x;
    float explode = smoothstep(0.0, 1.2, uFray.y);
    if (kind < 0.5) {
      // Smooth ribbon-fray curling off the right edge.
      float edge = uFray.z * 0.32;
      float right = smoothstep(edge - 0.55, uFray.z * 0.5, pos.x);
      pos.y -= right * (0.45 + n1 * 1.65) * (0.45 + explode * 0.9);
      pos.x += right * 0.38 * (0.5 + n2 * 0.7);
      pos.z += (right * (1.8 + 2.4 * n2) + explode * (2.6 + 3.2 * n1)) * (0.4 + 0.6 * n1);
    } else if (kind < 1.5) {
      // Sculptural wave-shatter swelling smoothly into depth on exit.
      if (explode > 0.0) {
        pos.z += explode * (1.8 + 4.2 * n1 * n2);
        pos.y += explode * (n2 - 0.5) * 1.1;
      }
    } else {
      // Smooth bottom-edge cascade draping away into depth.
      float edge = -uFray.w * 0.30;
      float bot = smoothstep(edge + 0.45, -uFray.w * 0.5, pos.y);
      pos.z += bot * (2.2 + 2.8 * n1) + explode * (1.4 + 2.6 * n2);
      pos.y -= bot * 0.55 * n2;
    }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, w);
  }`;

const VOID_PLATE_VERT = PLATE_VERT.replace(
  "varying vec2 vUv;",
  /* glsl */ `uniform vec4 uFray;
  varying vec2 vUv;
  float pHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }`,
).replace(
  "gl_Position = projectionMatrix * modelViewMatrix * vec4(position, w);",
  /* glsl */ `vec3 pos = position;
    vec2 seed = position.xy * 17.3 + fract(uTime * 13.7) * 41.0;
    float r1 = pHash(seed);
    float r2 = pHash(seed + 7.1);
    float r3 = pHash(seed + 19.3);
    float kind = uFray.x;
    float explode = uFray.y;
    if (kind < 0.5) {
      float edge = uFray.z * 0.368;
      if (pos.x > edge + (r1 * 0.5 - 0.25)) {
        pos.y = pos.y - pos.x * r2 * 3.3 + 2.0;
        pos.x = uFray.z * 0.54;
        pos.z = 20.2 * r3;
      }
      if (explode > 0.0) pos.z = 20.2 * explode * pHash(seed + 31.7);
    } else if (kind < 1.5) {
      if (explode > 0.0) pos.z = 20.2 * explode * r1;
    } else {
      float edge = -uFray.w * 0.36;
      float jitter = 0.2 + explode * 4.0;
      pos.z = pos.y < edge + (r1 * 0.05 - 0.025) ? 20.0 * r2 : jitter * r3;
    }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, w);`,
);

const EMBER_WALL_FRAG = WALL_FRAG.replace(
  /vec3 ink = vec3\([\s\S]*?\);/,
  "vec3 ink = vec3(0.45 + cos(uv.x * 0.1 + uTime) * 0.1, 0.12, 0.08);",
);

const PLATE_W = 9.25;
const EYE_MAX = 0.333;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

/** Fused Bloom add + FilmPass stipple/gain + AfterimagePass max-blend (ping-ponged, no copy pass). */
const FILM_TRAIL_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform sampler2D tOld;
  uniform float uBloomScale;
  uniform float uTime;
  uniform float uFilm;
  uniform float uDamp;
  varying vec2 vUv;
  float filmRand(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  void main() {
    vec3 base = texture2D(tScene, vUv).rgb + texture2D(tBloom, vUv).rgb * uBloomScale;
    // Pixel-space hash so film stipple is isotropic noise, never diagonal UV stripes.
    float n = filmRand(gl_FragCoord.xy + fract(uTime * 37.0) * 193.0);
    vec3 fresh = base + base * clamp(0.1 + n, 0.0, 1.0) * uFilm;
    vec3 prev = texture2D(tOld, vUv).rgb;
    prev *= uDamp * step(vec3(0.01), prev);
    gl_FragColor = vec4(max(fresh, prev), 1.0);
  }`;

const COLOUR_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D tDiffuse;
  uniform vec3 uBackground;
  uniform float uHue;
  uniform float uGrain;
  uniform vec2 uRes;
  varying vec2 vUv;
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
  vec3 hueRotate(vec3 c, float a) {
    const vec3 k = vec3(0.57735);
    float cs = cos(a);
    return c * cs + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - cs);
  }
  void main() {
    vec3 c = clamp(texture2D(tDiffuse, vUv).rgb, 0.0, 1.0);
    vec3 ex = c + uBackground - 2.0 * c * uBackground;
    ex = clamp(hueRotate(ex, uHue), 0.0, 1.0);
    vec2 px = vUv * uRes;
    float g = 0.24 + (hash(px) - 0.5) * 0.22 + (noise(px / 85.0) - 0.5) * 0.12 + step(0.965, hash(vec2(floor(px.x), 7.0))) * 0.08;
    ex = mix(ex, max(ex, vec3(g)), uGrain);
    gl_FragColor = vec4(ex, 1.0);
  }`;

class Plate {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  readonly u = {
    uMap: { value: null as THREE.Texture | null },
    uDepth: { value: null as THREE.Texture | null },
    uSweep: { value: new THREE.Vector2() },
    uSwell: { value: 0 },
    uWobble: { value: 0 },
    uTime: { value: 0 },
    uVisible: { value: 0 },
    uWindow: { value: new THREE.Vector4(1, 1, 0, 0) },
    uFray: { value: new THREE.Vector4(0, 0, 1, 1) },
  };
  private texture: THREE.Texture | null = null;
  constructor(
    scene: THREE.Scene,
    private readonly paint: () => THREE.Texture,
    depth: THREE.Texture,
    geometry: THREE.PlaneGeometry,
    private readonly w: number,
    private readonly h: number,
    vertex: string,
    fragment: string,
  ) {
    this.u.uDepth.value = depth;
    this.u.uFray.value.set(0, 0, w, h);
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: this.u,
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  ensureTexture() {
    if (!this.texture) {
      this.texture = this.paint();
      this.u.uMap.value = this.texture;
    }
  }
  repaintTexture() {
    if (this.texture) {
      this.texture.dispose();
      this.texture = this.paint();
      this.u.uMap.value = this.texture;
    }
  }
  setFray(kind: "fray" | "mirror" | "shatter", explode: number) {
    const kindCode = kind === "fray" ? 0 : kind === "mirror" ? 1 : 2;
    this.u.uFray.value.set(kindCode, Math.max(0, explode), this.w, this.h);
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.material.dispose();
    this.texture?.dispose();
  }
}

export function essayGround(renderer: THREE.WebGLRenderer, o: EssayOptions): Ground {
  const d = o.direction;
  const fusion = d.mode === "fusion";
  const rand = mulberry32(d.seed * 7 + 1);
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(d.fov, 1, 0.1, 2000);

  const rtOpts: THREE.RenderTargetOptions = {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  };
  const needsDepth = d.eyes.count > 0 || Boolean(d.knot);
  const sceneTarget = keep(
    new THREE.WebGLRenderTarget(2, 2, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: needsDepth,
      stencilBuffer: false,
    }),
  );
  sceneTarget.texture.generateMipmaps = false;
  const histA = keep(new THREE.WebGLRenderTarget(2, 2, rtOpts));
  const histB = keep(new THREE.WebGLRenderTarget(2, 2, rtOpts));
  const outTarget = keep(new THREE.WebGLRenderTarget(2, 2, rtOpts));
  histA.texture.generateMipmaps = false;
  histB.texture.generateMipmaps = false;
  outTarget.texture.generateMipmaps = false;
  let histFlip = 0;

  const bloom = keep(
    createPyramidBloom({
      strength: d.bloom.strength,
      radius: Math.min(1.4, d.bloom.radius),
      threshold: d.bloom.threshold,
      mips: 3,
    }),
  );

  const filmTrailUniforms = {
    tScene: { value: sceneTarget.texture as THREE.Texture },
    tBloom: { value: null as THREE.Texture | null },
    tOld: { value: histA.texture as THREE.Texture },
    uBloomScale: { value: bloom.scale },
    uTime: { value: 0 },
    uFilm: { value: d.film },
    uDamp: { value: d.trail },
  };
  const filmTrailMat = keep(
    new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: FILM_TRAIL_FRAG,
      uniforms: filmTrailUniforms,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    }),
  );

  const colourUniforms = {
    tDiffuse: { value: null as THREE.Texture | null },
    uBackground: { value: new THREE.Vector3() },
    uHue: { value: 0 },
    uGrain: { value: d.grain },
    uRes: { value: new THREE.Vector2(1, 1) },
  };
  const colourMat = keep(
    new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: COLOUR_FRAG,
      uniforms: colourUniforms,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    }),
  );
  const quad = keep(new FullScreenQuad(filmTrailMat));

  // The fusion: the eclipse is the back of the scene.
  const landUniforms = {
    uRes: { value: new THREE.Vector2(2, 2) },
    uTime: { value: 0 },
    uProg: { value: 0 },
    uLook: { value: new THREE.Vector2() },
    uGalaxy: { value: 1 },
    uDecor: { value: 1 },
  };
  if (fusion) {
    const land = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(2, 2)),
      keep(new THREE.ShaderMaterial({ vertexShader: LANDSCAPE_VERT, fragmentShader: LANDSCAPE_FRAG, uniforms: landUniforms, depthTest: false, depthWrite: false })),
    );
    land.frustumCulled = false;
    land.renderOrder = -1;
    scene.add(land);
  }

  // The lights (they touch the eyes alone).
  const warm = new THREE.PointLight(d.lights.warm[0], d.lights.warm[1]);
  warm.position.set(-3, 0, 4);
  const cool = new THREE.PointLight(d.lights.cool[0], d.lights.cool[1]);
  cool.position.set(4, 0, 3);
  const sun = new THREE.DirectionalLight(d.lights.sun[0], d.lights.sun[1]);
  sun.position.set(-5, 12, 21);
  if (d.eyes.count > 0) scene.add(warm, cool, sun);

  // The wall of type (painted once Unbounded is ready so cold visits never double-paint).
  let fontReadyDone = o.fontLoaded ?? !o.fontReady;
  let wallTex: THREE.Texture | null = null;
  let wallMesh: THREE.Mesh | null = null;
  const wallUniforms = { uMap: { value: null as THREE.Texture | null }, uTime: { value: 0 }, uCols: { value: 20 }, uRows: { value: 20 }, uAlpha: { value: d.wall?.alpha ?? 0 } };
  if (d.wall) {
    if (fontReadyDone) {
      wallTex = toTexture(paintWallTile(o.family, d.wall.word), { repeat: true });
      wallUniforms.uMap.value = wallTex;
    }
    const wall = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(40, 40)),
      keep(
        new THREE.ShaderMaterial({
          uniforms: wallUniforms,
          vertexShader: BASIC_VERT,
          fragmentShader: (fusion ? EMBER_WALL_FRAG : WALL_FRAG).replace("uniform float uRows;", "uniform float uRows;\n    uniform float uAlpha;").replace("a * 0.22", "a * uAlpha"),
          transparent: true,
          depthWrite: false,
        }),
      ),
    );
    wall.visible = fontReadyDone;
    wall.position.z = -10;
    scene.add(wall);
    wallMesh = wall;
  }

  // The eyes (only allocated and painted when d.eyes.count > 0).
  const irisUniforms = { uMap: { value: null as THREE.Texture | null }, uTime: { value: 0 } };
  let eyes: {
    eye: THREE.Mesh;
    iris: THREE.Mesh;
    lens: THREE.Mesh;
    x: number;
    y: number;
    vx: number;
    vy: number;
    seeded: boolean;
  }[] = [];
  if (d.eyes.count > 0) {
    const eyeGeometry = keep(new THREE.SphereGeometry(0.7, 32, 24));
    const shell = keep(new THREE.MeshPhongMaterial({ color: 0xffffff, transparent: true, opacity: d.eyes.shell }));
    irisUniforms.uMap.value = keep(toTexture(paintIris()));
    const iris = keep(new THREE.ShaderMaterial({ uniforms: irisUniforms, vertexShader: BASIC_VERT, fragmentShader: IRIS_FRAG, side: THREE.DoubleSide, transparent: true }));
    const lensMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xccaaaa, roughness: 0.4, metalness: 0.7, map: keep(toTexture(paintLens(o.family, "STEAL THIS"))), transparent: true, side: THREE.DoubleSide }));
    const irisGeometry = keep(new THREE.SphereGeometry(0.56, 24, 18));
    const lensGeometry = keep(new THREE.SphereGeometry(0.42, 16, 14));
    eyes = Array.from({ length: d.eyes.count }, (_, n) => {
      const eye = new THREE.Mesh(eyeGeometry, shell);
      const irisMesh = new THREE.Mesh(irisGeometry, iris);
      irisMesh.position.z = 0.18;
      const lens = new THREE.Mesh(lensGeometry, lensMaterial);
      lens.position.z = 0.34;
      eye.add(irisMesh, lens);
      if (n === 0) {
        const glow = new THREE.PointLight(0xff88ff, d.eyes.glow, 4.5);
        glow.position.set(0.4, 0, 0.1);
        lens.add(glow);
      }
      scene.add(eye);
      const sign = n % 2 ? -1 : 1;
      return { eye, iris: irisMesh, lens, x: 0, y: 0, vx: 0.004 * sign * d.eyes.speed, vy: 0.003 * sign * d.eyes.speed, seeded: false };
    });
  }

  // The plates: the page's words, one plate each, placed along the page.
  const depthTexture = keep(toTexture(paintDepth(), { repeat: true, mipmaps: false }));
  let sharedPlateGeometry: THREE.PlaneGeometry | null = null;
  let plates: { plate: Plate; k: number; x: number; y: number; z: number; dir: 1 | -1; kind: "fray" | "mirror" | "shatter" }[] = [];
  let knotTex: THREE.Texture | null = null;
  const knotText = o.words.join("  •  ");
  const knot = d.knot
    ? (() => {
        if (fontReadyDone) {
          knotTex = toTexture(paintKnotStrip(knotText, o.family), { repeat: true, anisotropy: 4 });
        }
        const mesh = new THREE.Mesh(
          keep(new THREE.TorusKnotGeometry(2, 1, 84, 12)),
          keep(
            new THREE.ShaderMaterial({
              uniforms: { uMap: { value: knotTex }, uTime: { value: 0 }, uCrawl: { value: 0 }, uRepeat: { value: d.knot.repeat }, uVisible: { value: fusion ? 0.45 : 0.9 } },
              vertexShader: BASIC_VERT,
              fragmentShader: KNOT_FRAG,
              transparent: true,
            }),
          ),
        );
        mesh.visible = fontReadyDone;
        return mesh;
      })()
    : null;
  if (knot) {
    knot.position.set(0, 0, -3);
    knot.scale.setScalar(d.knot!.scale);
    scene.add(knot);
  }

  let width = 1;
  let height = 1;
  let aspect = 1;
  let camZ = CAM_K;
  let halfW = 1;
  let halfH = 1;
  let builtPortrait: boolean | null = null;
  const full = o.coarse ? 0.42 : 0.55;
  let k = full;

  const buildPlates = (portrait: boolean) => {
    for (const p of plates) p.plate.dispose();
    sharedPlateGeometry?.dispose();
    const texW = portrait ? 640 : 896;
    const plateH = portrait ? PLATE_W * 1.1 : PLATE_W / 2;
    const texH = Math.round((texW * plateH) / PLATE_W);
    const segments = portrait ? 36 : 44;
    sharedPlateGeometry = new THREE.PlaneGeometry(PLATE_W, plateH, segments, segments);
    const place = mulberry32(d.seed * 13 + 5);
    plates = o.words.map((word, n) => {
      const lazyPaint = () => {
        const painted = paintPlate({ lines: wrapWords(word, portrait ? 9 : 14), width: texW, height: texH, family: o.family, fill: 0.86, block: 0.62 });
        return toTexture(painted.canvas, { anisotropy: 4, mipmaps: false });
      };
      const plate = new Plate(
        scene,
        lazyPaint,
        depthTexture,
        sharedPlateGeometry!,
        PLATE_W,
        plateH,
        fusion ? FUSION_PLATE_VERT : VOID_PLATE_VERT,
        fusion ? EMBER_PLATE_FRAG : PLATE_FRAG,
      );
      plate.u.uWobble.value = d.plates.wobble;
      if (n === 0 && fontReadyDone) plate.ensureTexture();
      return {
        plate,
        k: n,
        x: (place() - 0.5) * 0.36 * halfW,
        y: (place() - 0.5) * 0.6 * halfH,
        z: d.plates.depth + place() * 0.8,
        dir: place() < 0.5 ? 1 : -1,
        kind: d.plates.kinds[n % d.plates.kinds.length],
      };
    });
  };

  const resize = (w: number, h: number) => {
    width = Math.max(1, w);
    height = Math.max(1, h);
    aspect = width / height;
    const pw = Math.max(2, Math.round(width * k));
    const ph = Math.max(2, Math.round(height * k));
    sceneTarget.setSize(pw, ph);
    histA.setSize(pw, ph);
    histB.setSize(pw, ph);
    outTarget.setSize(pw, ph);
    bloom.setSize(Math.ceil(pw / 2), Math.ceil(ph / 2));
    colourUniforms.uRes.value.set(pw, ph);
    landUniforms.uRes.value.set(pw, ph);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    camZ = CAM_K / aspect;
    halfH = camZ * Math.tan(THREE.MathUtils.degToRad(d.fov / 2));
    halfW = halfH * aspect;
    const scale = width / 1728;
    wallUniforms.uCols.value = Math.round((d.wall?.cols ?? 20) * (0.45 + scale));
    wallUniforms.uRows.value = 9 + Math.floor(26 * scale);
    const portrait = aspect < 0.9;
    if (builtPortrait !== portrait) {
      builtPortrait = portrait;
      buildPlates(portrait);
    }
    for (const e of eyes) {
      if (e.seeded) continue;
      e.seeded = true;
      e.x = (rand() - 0.5) * halfW;
      e.y = (rand() - 0.5) * halfH;
    }
  };

  let frames = 0;
  let filmTime = 0;
  const render = (f: GroundFrame): THREE.Texture => {
    const step = Math.min(4, f.dt * 60);
    frames += step;
    filmTime += f.dt;
    const time = frames * 0.01;
    const ease = (q: number) => 1 - Math.pow(1 - q, step);
    const mx = f.look.x * 0.5;
    const my = f.look.y * 0.5;

    wallUniforms.uTime.value = time * (d.wall?.speed ?? 1);
    irisUniforms.uTime.value = time;
    landUniforms.uTime.value = f.t;
    landUniforms.uProg.value = f.prog;
    landUniforms.uLook.value.copy(f.look);

    const base = Math.min(1.8, Math.max(0.55, 2 - aspect / 1.7)) * d.eyes.size;
    const bx = halfW * 0.92;
    const by = halfH * 0.92;
    eyes.forEach((e, n) => {
      const sign = n % 2 ? -1 : 1;
      if (f.delta) {
        const floor = (v: number) => (v < 0 ? Math.min(v, -0.002) : Math.max(v, 0.002));
        e.vx = floor(Math.min(EYE_MAX, Math.max(-EYE_MAX, e.vx + sign * f.delta * 0.027)));
        e.vy = floor(Math.min(EYE_MAX, Math.max(-EYE_MAX, e.vy + sign * f.delta * 0.023)));
      }
      e.vx = Math.min(EYE_MAX, Math.max(-EYE_MAX, e.vx * Math.pow(0.993, step)));
      e.vy = Math.min(EYE_MAX, Math.max(-EYE_MAX, e.vy * Math.pow(0.993, step)));
      e.x += e.vx * step;
      e.y += e.vy * step;
      if (Math.abs(e.x) > bx) {
        e.x = Math.sign(e.x) * bx;
        e.vx *= -1;
      }
      if (Math.abs(e.y) > by) {
        e.y = Math.sign(e.y) * by;
        e.vy *= -1;
      }
      e.eye.position.set(e.x, e.y, 0);
      const lookY = sign * (mx * 2 - e.vx * 10);
      const lookX = sign * (my * 2 + e.vy * 10);
      e.eye.rotation.y += ease(0.1) * (lookY - e.eye.rotation.y);
      e.eye.rotation.x += ease(0.1) * (lookX - e.eye.rotation.x);
      const s = e.eye.scale.x + ease(0.1) * (base - e.eye.scale.x);
      e.eye.scale.setScalar(s || base);
      e.lens.rotation.z += 0.005 * step * sign;
      e.iris.rotation.z -= 0.005 * step * sign;
    });

    const n = Math.max(1, plates.length - 1);
    let prewarmBudget = 1;
    for (const item of plates) {
      const { plate } = item;
      if (!fontReadyDone) {
        plate.mesh.visible = false;
        continue;
      }
      const u = f.prog * n - item.k;
      const vis = smooth(-0.75, -0.2, u) * (1 - smooth(0.35, 0.9, u)) * d.plates.alpha;
      plate.mesh.visible = vis > 0.002;
      if (plate.mesh.visible) {
        plate.ensureTexture();
      } else {
        if (u > -1.3 && u < 1.3 && prewarmBudget > 0) {
          prewarmBudget--;
          plate.ensureTexture();
        }
        continue;
      }
      plate.u.uVisible.value = vis;
      plate.u.uTime.value = time;
      const sweep = clamp01((u + 0.75) / 1.65);
      plate.u.uSweep.value.set(item.dir * (-0.6 + 1.2 * sweep), item.kind === "fray" ? d.plates.sweep : d.plates.sweep * 0.85);
      const explode = Math.max(0, u - 0.3) * 1.4;
      plate.setFray(item.kind, explode);
      const arrive = smooth(-0.75, -0.3, u);
      plate.mesh.position.set(item.x, item.y, item.z - 6 * (1 - arrive));
      const q = ease(0.04);
      plate.mesh.rotation.y += q * (mx * 0.4 - plate.mesh.rotation.y);
      plate.mesh.rotation.x += q * (my * 0.4 - plate.mesh.rotation.x);
    }

    if (knot) {
      const u = knot.material.uniforms;
      u.uTime.value = time;
      u.uCrawl.value = f.t * d.knot!.crawl + f.prog;
      knot.rotation.z = time * 0.15;
      const q = ease(0.04);
      knot.rotation.y += q * (mx * 0.6 - knot.rotation.y);
      knot.rotation.x += q * (my * 0.6 - knot.rotation.x);
    }

    warm.position.x += Math.sin(frames * 0.004) * 0.01 * step;
    warm.position.y += Math.cos(frames * 0.0048) * 0.01 * step;
    cool.position.x += Math.sin(frames * 0.0034) * 0.012 * step;
    cool.position.y += Math.cos(frames * 0.0035) * 0.012 * step;

    const q = ease(0.04);
    camera.position.x += q * (mx - camera.position.x);
    camera.position.y += q * (-my - camera.position.y);
    camera.position.z += q * (camZ - camera.position.z);
    camera.lookAt(camera.position.x, camera.position.y, 0);

    const c = Math.max(0, f.screens - 0.5);
    const pal = d.palette;
    colourUniforms.uBackground.value.set(
      pal.base[0] + Math.max(0, Math.sin(c * pal.rate[0] + pal.phase[0])) * pal.amp[0],
      pal.base[1] + Math.max(0, Math.sin(c * pal.rate[1] + pal.phase[1])) * pal.amp[1],
      pal.base[2] + Math.max(0, Math.sin(c * pal.rate[2] + pal.phase[2])) * pal.amp[2],
    );
    colourUniforms.uHue.value = (pal.hueBase + Math.sin(c * pal.hueRate + pal.huePhase)) * pal.hueAmp;

    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(sceneTarget);
    renderer.clear();
    renderer.render(scene, camera);

    const bloomTex = bloom.chain(renderer, sceneTarget.texture);
    const prevHist = histFlip === 0 ? histA : histB;
    const nextHist = histFlip === 0 ? histB : histA;
    histFlip ^= 1;

    filmTrailUniforms.tBloom.value = bloomTex;
    filmTrailUniforms.tOld.value = prevHist.texture;
    filmTrailUniforms.uTime.value = filmTime;
    filmTrailUniforms.uDamp.value = Math.pow(d.trail, step);
    quad.material = filmTrailMat;
    renderer.setRenderTarget(nextHist);
    quad.render(renderer);

    colourUniforms.tDiffuse.value = nextHist.texture;
    quad.material = colourMat;
    renderer.setRenderTarget(outTarget);
    quad.render(renderer);

    renderer.setRenderTarget(null);
    renderer.autoClear = oldAutoClear;
    return outTarget.texture;
  };

  let disposed = false;
  const yieldStep = (): Promise<void> => {
    const s = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
    return s?.yield ? s.yield() : new Promise((resolve) => window.setTimeout(resolve, 0));
  };
  o.fontReady?.then(async () => {
    if (disposed) return;
    if (d.wall) {
      wallTex?.dispose();
      wallTex = toTexture(paintWallTile(o.family, d.wall.word), { repeat: true });
      wallUniforms.uMap.value = wallTex;
      if (wallMesh) wallMesh.visible = true;
      await yieldStep();
      if (disposed) return;
    }
    if (knot) {
      knotTex?.dispose();
      knotTex = toTexture(paintKnotStrip(knotText, o.family), { repeat: true, anisotropy: 4 });
      knot.material.uniforms.uMap.value = knotTex;
      knot.visible = true;
      await yieldStep();
      if (disposed) return;
    }
    fontReadyDone = true;
  });

  return {
    dim: fusion ? 1 : 0.82,
    get scale() {
      return k;
    },
    setQuality(share) {
      k = full * share;
    },
    estimate: {
      landscape: fusion,
      galaxy: fusion ? 1 : 0,
      gain: 1 + 0.35 * d.film,
      background: colourUniforms.uBackground.value,
      hue: colourUniforms.uHue,
    },
    compile() {
      const prevWallVis = wallMesh?.visible ?? false;
      const prevKnotVis = knot?.visible ?? false;
      const firstPlate = plates[0]?.plate.mesh;
      const prevPlateVis = firstPlate?.visible ?? false;
      if (wallMesh) wallMesh.visible = true;
      if (knot) knot.visible = true;
      if (firstPlate) firstPlate.visible = true;
      renderer.setRenderTarget(sceneTarget);
      const drawn = renderer.compileAsync(scene, camera);
      if (wallMesh) wallMesh.visible = prevWallVis;
      if (knot) knot.visible = prevKnotVis;
      if (firstPlate) firstPlate.visible = prevPlateVis;
      // The two passes after it, each into a target like the one it is drawn into.
      const passes = new THREE.Scene();
      const plane = new THREE.PlaneGeometry(2, 2);
      for (const material of [filmTrailMat, colourMat]) {
        const mesh = new THREE.Mesh(plane, material);
        mesh.frustumCulled = false;
        passes.add(mesh);
      }
      renderer.setRenderTarget(outTarget);
      const passed = renderer.compileAsync(passes, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
      renderer.setRenderTarget(null);
      return Promise.all([drawn, passed, bloom.compile(renderer)]).finally(() => plane.dispose());
    },
    resize,
    render,
    dispose() {
      disposed = true;
      wallTex?.dispose();
      knotTex?.dispose();
      for (const p of plates) p.plate.dispose();
      sharedPlateGeometry?.dispose();
      for (const x of disposables) x.dispose();
    },
  };
}
