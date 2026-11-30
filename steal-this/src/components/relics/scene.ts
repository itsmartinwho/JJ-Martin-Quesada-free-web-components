import * as THREE from "three";
import { disposeArtifact, loadArtifact, madeIn, prefetchArtifact, type Artifact } from "./artifacts";
import { loseContext, makeContext } from "./context";
import { makeGovernor } from "./governor";
import type { Glow } from "./glows";
import { makeGroundLayer } from "./groundLayer";
import { groundFromUrl, makeGround, type Ground, type GroundFrame } from "./grounds";
import { glowTexture, lightOnly, makeKit, type Frame, type Kit, type Shared } from "./kit";
import { guessLevel, LADDER } from "./quality";
import { makeRelicPipeline, type CompositeBounds } from "./relicLayer";
import { RELICS, type RelicId } from "./relics";
import { makeRelicStats } from "./stats";
import { createVeilTitles } from "./veilTitles";

/*
 * /steal-this's picture, in two lean layers driven from one frame loop:
 *
 * 1. The ground (`grounds/`) is created synchronously on mount and paints on
 *    the very first frame (~40 ms), fixed behind the page at 0.55x CSS px.
 * 2. The relics + Veil smoke titles live on a transparent canvas (126lvh) that
 *    travels with the page on the browser's 120 Hz compositor. Relics load in
 *    stages prioritized by viewport proximity and scroll velocity (in-view
 *    first, approaching next), stop rendering as soon as scrolled past, and on
 *    constrained/touch GPUs hibernate their GPU buffers far off-screen while
 *    re-warming seamlessly before scroll returns.
 */

export interface RelicsOptions {
  reduced: boolean;
  coarse: boolean;
  freeze: number | null;
  words: string[];
  titles?: HTMLElement[];
}

export interface RelicsHandle {
  engage(index: number | null): void;
  destroy(): void;
}

export interface RelicsCanvases {
  ground: HTMLCanvasElement;
  layer: HTMLElement;
  relics: HTMLCanvasElement;
}

const FOV = 30;
const CAMERA_Z = 20;
const STILL = 7;
/** CSS pixel padding around active relics' canvas bounds so 4-mip bloom tails never clip. */
const BLOOM_PAD_PX = 124;

function eclipseLight(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(10, 36, 18),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          float y = vDir.y;
          vec3 c = mix(vec3(0.9, 0.16, 0.06), vec3(0.008, 0.004, 0.004), smoothstep(0.0, 0.35, y));
          c = mix(c, vec3(0.004, 0.002, 0.002), smoothstep(0.0, -0.2, y));
          vec3 behind = normalize(vec3(0.35, 0.3, -0.88));
          float d = dot(vDir, behind);
          c += vec3(5.0, 1.1, 0.35) * smoothstep(0.93, 0.975, d) * (1.0 - smoothstep(0.985, 0.99, d));
          c += vec3(0.5, 0.08, 0.03) * smoothstep(0.6, 0.97, d);
          c += vec3(0.35, 0.12, 0.08) * smoothstep(0.7, 1.0, dot(vDir, normalize(vec3(-0.5, 0.5, 0.7))));
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  scene.add(sphere);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(scene, 0.02).texture;
  pmrem.dispose();
  sphere.geometry.dispose();
  (sphere.material as THREE.Material).dispose();
  return env;
}

/** Conservative CSS-pixel reach of each relic around its spot center `(x, y)`. */
function reachOf(kind: RelicId, s: number, viewW: number, viewH: number) {
  switch (kind) {
    case "kings":
      // (Above: the swords, raised.)
      return { rx: viewW, top: viewH * 0.64, bottom: viewH * 0.56 };
    case "eye":
      return { rx: viewW, top: Math.max(s * 1.65, viewH * 0.65), bottom: Math.max(s * 1.85, viewH * 0.85) };
    case "janus":
      return { rx: s * 1.15, top: s * 0.95, bottom: s * 1.38 };
    default:
      return { rx: s * 1.15, top: s * 1.05, bottom: s * 1.15 };
  }
}

interface Placed {
  kind: RelicId;
  kit: Kit;
  holder: THREE.Group;
  artifact: Artifact | null;
  loading: Promise<Artifact | null> | null;
  prefetched: boolean;
  lastNearAt: number;
  halo: THREE.Sprite;
  core: THREE.Sprite;
  x: number;
  y: number;
  s: number;
  engaged: number;
  fadeIn: number;
}

export function mountRelics(
  canvases: RelicsCanvases,
  spots: HTMLElement[],
  kinds: RelicId[],
  opts: RelicsOptions,
  onReady: () => void,
): RelicsHandle | null {
  const { layer, relics: canvas, ground: groundCanvas } = canvases;
  const gl = makeContext(canvas, { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
  if (!gl) return null;
  // The relics are drawn into half-float targets: without them (a rare, old GPU) the page keeps its CSS ground.
  if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) {
    loseContext(gl);
    return null;
  }

  const canvasCssPx = Math.max(1, window.innerWidth * Math.max(window.innerHeight, canvas.clientHeight || window.innerHeight * 1.26));
  const meter = makeRelicStats();
  const supersample = meter?.supersample ?? 1;
  const fullRatio =
    supersample *
    Math.min(window.devicePixelRatio || 1, opts.coarse ? 1.2 : 1.4, Math.sqrt((opts.coarse ? 1.1e6 : 2.6e6) / canvasCssPx));
  const gpuInfo = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = String((gpuInfo && gl.getParameter(gpuInfo.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || "");
  meter?.set("gpu", gpu.slice(0, 70));
  meter?.set("coarse", opts.coarse ? 1 : 0);
  meter?.set("parallel", gl.getExtension("KHR_parallel_shader_compile") ? 1 : 0);
  // Where on the quality ladder the page begins: full, unless the GPU's name says it is a weak one.
  const pinned = meter?.level ?? null;
  let quality = LADDER[Math.min(LADDER.length - 1, pinned ?? guessLevel(gpu))];
  let pixelRatio = fullRatio * quality.relics;
  const madeGroundLayer = makeGroundLayer(groundCanvas, { coarse: opts.coarse, fullRatio });
  if (!madeGroundLayer) {
    loseContext(gl);
    return null;
  }
  const groundLayer = madeGroundLayer;

  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: false, premultipliedAlpha: true });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = false;
  renderer.setPixelRatio(pixelRatio);
  const pipeline = makeRelicPipeline(renderer, opts.coarse);
  pipeline.setMsaa(quality.msaa);
  const veilTitles = createVeilTitles(opts.titles ?? []);

  // Create the ground synchronously so frame 1 paints immediately (no waiting for Unbounded).
  const asked = groundFromUrl(window.location.search);
  const ground: Ground = makeGround(groundLayer.renderer, asked.kind, asked.seed, opts.words, opts.coarse);
  ground.setQuality(quality.ground * supersample);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 60);
  camera.position.set(0, 0, CAMERA_Z);
  let env = eclipseLight(renderer);
  scene.environment = env;
  scene.add(new THREE.HemisphereLight(0x3a0f0a, 0x050202, 0.7));
  const rim = new THREE.DirectionalLight(0xff5124, 4.2);
  rim.position.set(2.5, 3, -6);
  const key = new THREE.DirectionalLight(0xff9a70, 0.55);
  key.position.set(-4, 4, 6);
  const crest = new THREE.DirectionalLight(0xff5124, 2.2);
  crest.position.set(0.3, 1.7, 1.6);
  scene.add(rim, key, crest);

  const warmTarget = new THREE.WebGLRenderTarget(16, 16, {
    type: THREE.HalfFloatType,
    samples: pipeline.frameTarget.samples,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const glowMap = glowTexture();
  const shared: Shared = { uPx: { value: 1 }, uTime: { value: 0 } };
  const kitsByGlow = new Map<string, Kit>();
  const getKit = (glow: string) => {
    let k = kitsByGlow.get(glow);
    if (!k) {
      k = makeKit(glow, shared);
      k.weak = opts.coarse || guessLevel(gpu) > 0;
      kitsByGlow.set(glow, k);
    }
    return k;
  };

  const placed: Placed[] = kinds.map((kind) => {
    const glow = RELICS[kind].glow;
    const kit = getKit(glow);
    const holder = new THREE.Group();
    holder.visible = false;
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowMap,
        color: new THREE.Color(glow),
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        opacity: 0.32,
        toneMapped: false,
      }),
    );
    halo.position.z = -0.7;
    halo.scale.setScalar(4.2);
    const core = new THREE.Sprite(halo.material.clone());
    core.position.z = -0.4;
    core.scale.setScalar(1.7);
    (core.material as THREE.SpriteMaterial).opacity = 0.4;
    holder.add(halo, core);
    lightOnly(holder);
    scene.add(holder);
    return {
      kind,
      kit,
      holder,
      artifact: null,
      loading: null,
      prefetched: false,
      lastNearAt: 0,
      halo,
      core,
      x: 0,
      y: 0,
      s: 0,
      engaged: 0,
      fadeIn: opts.reduced || opts.freeze !== null ? 1 : 0,
    };
  });
  const engagedValues = new Array<number>(placed.length).fill(0);

  let width = 0;
  let height = 0;
  let canvasH = 0;
  let overscan = 0;
  let appliedRatio = 0;
  let pageLeft = 0;
  let pageTop = 0;
  let scrollMax = 1;
  let lastLayoutW = 0;
  let lastDocH = 0;
  let anchor = Number.NaN;
  let shift = Number.NaN;
  let groundW = 0;
  const groundBox = new THREE.Vector2();
  const groundTexture = new THREE.Vector2();
  let groundH = 0;
  let empty = true;
  let contextLost = false;
  // The ground is drawn once its shaders have compiled; the frames before that owe it their time.
  let groundReady = false;
  let groundDt = 0;
  let groundDelta = 0;

  const onContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
    cancelAnimationFrame(raf);
    raf = 0;
  };
  const onContextRestored = () => {
    contextLost = false;
    // The environment was a render target of the lost context: make it again.
    scene.environment = env = eclipseLight(renderer);
    resize(true, true);
    wake();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  groundCanvas.addEventListener("webglcontextlost", onContextLost);
  groundCanvas.addEventListener("webglcontextrestored", onContextRestored);

  const measure = () => {
    spots.forEach((spot, i) => {
      const r = spot.getBoundingClientRect();
      placed[i].x = r.left + r.width / 2 + window.scrollX;
      placed[i].y = r.top + r.height / 2 + window.scrollY;
      placed[i].s = Math.min(r.width, r.height);
    });
    const lr = layer.getBoundingClientRect();
    pageLeft = lr.left;
    pageTop = lr.top + window.scrollY;
    lastDocH = document.documentElement.scrollHeight;
    scrollMax = Math.max(1, lastDocH - window.innerHeight);
  };

  const view = () => {
    height = Math.max(1, window.innerHeight);
    scrollMax = Math.max(1, (lastDocH || document.documentElement.scrollHeight) - height);
    overscan = Math.max(0, (canvasH - height) / 2);
    camera.aspect = width / height;
    camera.setViewOffset(width, height, 0, -overscan, width, height + 2 * overscan);
    camera.updateProjectionMatrix();
    shared.uPx.value = (height * pixelRatio) / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
  };

  const resize = (forceTargets = false, forceLayout = false) => {
    const nextW = Math.max(1, layer.clientWidth);
    const nextH = Math.max(1, canvas.clientHeight);
    const layoutChanged =
      forceLayout ||
      nextW !== lastLayoutW ||
      document.documentElement.scrollHeight !== lastDocH;

    if (forceTargets || nextW !== width || nextH !== canvasH || pixelRatio !== appliedRatio) {
      width = nextW;
      canvasH = nextH;
      appliedRatio = pixelRatio;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, canvasH, false);
      pipeline.setSize(canvas.width, canvas.height);
      anchor = Number.NaN;
      empty = true;
      meter?.set("relics", `${canvas.width}x${canvas.height} @${pixelRatio.toFixed(2)}`);
    }
    const gw = Math.max(1, groundCanvas.clientWidth);
    const gh = Math.max(1, groundCanvas.clientHeight);
    if (forceTargets || gw !== groundW || gh !== groundH) {
      groundW = gw;
      groundH = gh;
      ground.resize(gw, gh);
      groundLayer.setSize(gw, gh, ground.scale);
      groundBox.set(gw, gh);
      groundTexture.set(Math.max(2, Math.round(gw * ground.scale)), Math.max(2, Math.round(gh * ground.scale)));
      pipeline.setGround(ground, groundBox, groundTexture);
      meter?.set("ground", `${groundTexture.x}x${groundTexture.y} ${asked.kind}`);
    }
    view();
    if (layoutChanged) {
      lastLayoutW = nextW;
      measure();
      veilTitles.sync(pageLeft, false);
    }
    wake();
  };

  let pointed: number | null = null;
  const look = new THREE.Vector2();
  const lookTarget = new THREE.Vector2();
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    lookTarget.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    if (!opts.reduced) wake();
  };

  const start = performance.now();
  let last = start;
  let lastDraw = 0;
  let raf = 0;
  let groundLit = false;
  let relicsLit = false;
  let disposed = false;
  let scrollVel = 0;
  const paced = !opts.reduced && opts.freeze === null;
  const frameMs = opts.coarse ? 1000 / 30 : 1000 / 60;

  const compile = (object: THREE.Object3D, target?: THREE.Scene) => {
    renderer.setRenderTarget(pipeline.frameTarget);
    const done = renderer.compileAsync(object, camera, target);
    renderer.setRenderTarget(null);
    return done;
  };
  const warm = (p: Placed) => {
    if (warmTarget.samples !== pipeline.frameTarget.samples) {
      warmTarget.samples = pipeline.frameTarget.samples;
      warmTarget.dispose();
    }
    const shown = placed.map((q) => q.holder.visible);
    placed.forEach((q) => (q.holder.visible = q === p));
    const position = p.holder.position.clone();
    const scale = p.holder.scale.x;
    p.holder.position.set(0, 0, 0);
    p.holder.scale.setScalar(1);
    renderer.setRenderTarget(warmTarget);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    p.holder.position.copy(position);
    p.holder.scale.setScalar(scale);
    placed.forEach((q, i) => (q.holder.visible = shown[i]));
  };

  // Relics build one at a time, nearest in scroll direction first. JS module fetch + CPU geometry
  // build run in parallel while the ground & relic-layer shaders compile on the GPU, and WebGL
  // shader compilation (`compile` + `warm`) waits for `layerReadyPromise` so GPU shader priority
  // (`ground` -> `relicLayer` -> `relics`) is strictly preserved without a network/CPU waterfall.
  const wanted = new Set<number>();
  const settle = new Map<number, (artifact: Artifact | null) => void>();
  let making = false;
  let layerReady = false;
  let markLayerReady!: () => void;
  const layerReadyPromise = new Promise<void>((resolve) => {
    markLayerReady = resolve;
  });

  const makeRelic = async (index: number): Promise<Artifact | null> => {
    const p = placed[index];
    const asked0 = performance.now();
    try {
      const art = await loadArtifact(p.kind, p.kit);
      if (disposed) return null;
      const built = performance.now();
      lightOnly(art.group);
      await layerReadyPromise;
      if (disposed) return null;
      const compileStart = performance.now();
      try {
        await compile(art.group, scene);
      } catch {
        // A relic whose programs did not compile ahead compiles as it is first drawn.
      }
      if (disposed) return null;
      const compiled = performance.now();
      p.artifact = art;
      p.holder.add(art.group);
      p.halo.visible = art.halo !== undefined;
      warm(p);
      const made = madeIn[p.kind] ?? 0;
      meter?.event("relic", {
        relic: p.kind,
        fetch: Math.max(0, Math.round(built - asked0 - made)),
        build: Math.round(made),
        compile: Math.round(compiled - compileStart),
        warm: Math.round(performance.now() - compiled),
      });
      if (spots[index]) spots[index].dataset.lit = "";
      wake();
      return art;
    } catch {
      return null;
    }
  };

  const makeNext = () => {
    if (making || disposed || !wanted.size) return;
    const focusY =
      window.scrollY +
      height * 0.45 +
      THREE.MathUtils.clamp(scrollVel * 0.22, -height * 0.55, height * 0.55);
    let index = -1;
    let best = Infinity;
    for (const i of wanted) {
      const far = pointed === i ? -1 : Math.abs(placed[i].y - focusY);
      if (far < best) {
        best = far;
        index = i;
      }
    }
    if (index < 0) return;
    wanted.delete(index);
    making = true;
    void makeRelic(index).then((artifact) => {
      settle.get(index)?.(artifact);
      settle.delete(index);
      making = false;
      makeNext();
    });
  };

  const ensureRelic = (index: number): Promise<Artifact | null> => {
    const p = placed[index];
    if (!p) return Promise.resolve(null);
    if (p.artifact) return Promise.resolve(p.artifact);
    if (p.loading) return p.loading;
    p.prefetched = true;
    p.loading = new Promise<Artifact | null>((resolve) => settle.set(index, resolve));
    wanted.add(index);
    makeNext();
    return p.loading;
  };

  const hibernateRelic = (index: number) => {
    const p = placed[index];
    if (!p || !p.artifact || p.loading || wanted.has(index) || pointed === index || opts.freeze !== null) return;
    p.holder.visible = false;
    p.holder.remove(p.artifact.group);
    disposeArtifact(p.artifact, p.kit);
    p.artifact = null;
    p.fadeIn = opts.reduced ? 1 : 0;
    if (spots[index]) delete spots[index].dataset.lit;
  };

  const stats = process.env.NODE_ENV !== "production" && new URLSearchParams(window.location.search).has("relicstats");
  const governor = makeGovernor({
    frameMs,
    rungs: LADDER.length - 1,
    start: LADDER.indexOf(quality),
    log: stats,
    onLevel(level, why) {
      quality = LADDER[level];
      pixelRatio = fullRatio * quality.relics;
      ground.setQuality(quality.ground * supersample);
      pipeline.setMsaa(quality.msaa);
      meter?.event("level", { level, why, ratio: +pixelRatio.toFixed(2) });
      meter?.set("level", level);
      // Resize only WebGL render targets — layout and Veil title textures stay untouched.
      resize(true, false);
    },
  });
  meter?.set("level", governor.level);

  const glowList: Glow[] = placed.map(() => ({ x: 0, y: 0, r: 0, light: new THREE.Color() }));
  const glowColours = placed.map((p) => new THREE.Color(RELICS[p.kind].glow));
  let glowCount = 0;
  const addGlow = (i: number, x: number, y: number, z: number, diameter: number, opacity: number, yShiftPx: number) => {
    const g = glowList[glowCount++];
    const f = CAMERA_Z / (CAMERA_Z - z);
    const toPx = height / viewH;
    g.x = width / 2 + x * f * toPx;
    g.y = height / 2 - y * f * toPx + yShiftPx;
    g.r = (diameter / 2) * f * toPx;
    g.light.copy(glowColours[i]).multiplyScalar(opacity);
  };
  const viewH = 2 * CAMERA_Z * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  const edges: Frame = { left: -1, right: 1, top: 1, bottom: -1, reduced: opts.reduced };
  const compositeBounds: CompositeBounds = { u0: 0, v0: 0, u1: 1, v1: 1 };
  let lastScroll = window.scrollY;
  const groundFrame: GroundFrame = { t: 0, dt: 0, prog: 0, screens: 0, delta: 0, look };

  function frame(now: number) {
    raf = 0;
    if (disposed || contextLost) return;
    if (paced) {
      if (lastDraw && now - lastDraw < frameMs - 2.5) {
        raf = requestAnimationFrame(frame);
        return;
      }
      lastDraw = now;
      if (pinned === null) governor.tick(now);
    }
    const began = meter ? performance.now() : 0;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const t = opts.freeze ?? (opts.reduced ? STILL : (now - start) / 1000);
    if (window.innerHeight !== height) view();

    const scrollY = window.scrollY;
    const dScroll = scrollY - lastScroll;
    if (dt > 1e-4) {
      const instVel = dScroll / dt;
      scrollVel = scrollVel * Math.exp(-dt * 10) + instVel * (1 - Math.exp(-dt * 10));
    }
    const margin = Math.min(28, overscan * 0.25);
    if (
      Number.isNaN(anchor) ||
      scrollY < anchor + margin ||
      scrollY + height > anchor + canvasH - margin
    ) {
      anchor = Math.round(scrollY - overscan);
      const nextShift = anchor - pageTop;
      if (nextShift !== shift) {
        shift = nextShift;
        canvas.style.transform = `translate3d(0, ${shift}px, 0)`;
      }
    }
    const viewTop = anchor + overscan;
    const scrollDeltaPx = scrollY - viewTop;
    const scrollDeltaWorld = (scrollDeltaPx / height) * viewH;
    const ease = 1 - Math.exp(-dt * 5);

    look.lerp(lookTarget, opts.reduced ? 1 : ease);
    shared.uTime.value = t;
    groundFrame.t = t;
    groundFrame.prog = THREE.MathUtils.clamp(scrollY / scrollMax, 0, 1);
    groundFrame.screens = scrollY / height;
    groundDt += dt;
    groundDelta += dScroll / height;
    lastScroll = scrollY;

    // Velocity-aware staged loading & hibernation thresholds (measured past the viewport edges).
    const hibernateFar = opts.coarse || governor.level > 0;
    const loadAbove = height * 0.95 + Math.min(height * 1.1, Math.max(0, -scrollVel) * 0.45);
    const loadBelow = height * 1.15 + Math.min(height * 1.1, Math.max(0, scrollVel) * 0.45);
    const releaseAbove = Math.max(height * 2.15, loadAbove + height * 0.85);
    const releaseBelow = Math.max(height * 2.45, loadBelow + height * 0.85);

    const viewW = viewH * (width / height);
    let middle = -1;
    if (opts.coarse) {
      let best = height * 0.24;
      placed.forEach((p, i) => {
        const d = Math.abs(p.y - scrollY - height / 2);
        if (d < best) {
          best = d;
          middle = i;
        }
      });
    }

    let drawn = 0;
    glowCount = 0;
    let minCssX = width;
    let minCssY = canvasH;
    let maxCssX = 0;
    let maxCssY = 0;

    placed.forEach((p, i) => {
      const sy = p.y - viewTop;
      const screenY = p.y - scrollY;
      const sx = p.x - window.scrollX;

      if (!p.prefetched && screenY > -height * 1.9 && screenY < height * 2.9) {
        p.prefetched = true;
        void prefetchArtifact(p.kind);
      }

      const inLoadWindow = screenY >= -loadAbove && screenY <= height + loadBelow;
      if (inLoadWindow) {
        p.lastNearAt = now;
        if (!p.artifact && !p.loading && relicsLit) {
          void ensureRelic(i);
        }
      } else if (
        hibernateFar &&
        p.artifact &&
        !p.loading &&
        now - p.lastNearAt > 1500 &&
        (screenY < -releaseAbove || screenY > height + releaseBelow)
      ) {
        hibernateRelic(i);
      }

      const reach = reachOf(p.kind, p.s, width, height);
      const cy = p.y - anchor;
      const on = p.artifact !== null && cy + reach.bottom > 0 && cy - reach.top < canvasH;
      p.holder.visible = on;
      const target = pointed === i || middle === i ? 1 : 0;
      p.engaged = opts.reduced ? target : p.engaged + (target - p.engaged) * ease;
      engagedValues[i] = p.engaged;
      if (!on || !p.artifact) return;

      p.fadeIn = opts.reduced || opts.freeze !== null ? 1 : Math.min(1, p.fadeIn + dt * 3.0);
      const radius = (p.s / height) * viewH * 0.5 * (0.94 + 0.06 * p.fadeIn);
      const bob = opts.reduced ? 0 : Math.sin(t * 0.8 + i * 1.3) * 0.045;
      p.holder.position.set((sx / width - 0.5) * viewW, (0.5 - sy / height) * viewH + bob * radius, 0);
      p.holder.scale.setScalar(radius);
      p.artifact.group.rotation.set(
        look.y * 0.12,
        Math.sin(t * 0.3 + i * 2.1) * 0.42 + look.x * 0.3 + p.engaged * Math.sin(t * 1.1) * 0.15,
        0,
      );
      edges.left = (-viewW / 2 - p.holder.position.x) / radius;
      edges.right = (viewW / 2 - p.holder.position.x) / radius;
      edges.top = (viewH / 2 - scrollDeltaWorld - p.holder.position.y) / radius;
      edges.bottom = (-viewH / 2 - scrollDeltaWorld - p.holder.position.y) / radius;
      p.artifact.update(t, p.engaged, look, edges);

      // Once a relic hides itself after completing its exit (e.g. diving through the Eye),
      // stop drawing its sprites and exclude it from canvas passes immediately.
      if (!p.artifact.group.visible) {
        p.holder.visible = false;
        p.core.visible = false;
        p.halo.visible = false;
        return;
      }

      drawn++;
      minCssX = Math.min(minCssX, sx - reach.rx - BLOOM_PAD_PX);
      maxCssX = Math.max(maxCssX, sx + reach.rx + BLOOM_PAD_PX);
      minCssY = Math.min(minCssY, cy - reach.top - BLOOM_PAD_PX);
      maxCssY = Math.max(maxCssY, cy + reach.bottom + BLOOM_PAD_PX);

      const lit = (p.artifact.halo ?? 1) * p.fadeIn;
      const haloSize = 4.2 * (1 + p.engaged * 0.14);
      const haloLight = (0.3 + p.engaged * 0.3) * lit;
      const coreLight = (0.36 + p.engaged * 0.3 + Math.sin(t * 1.7 + i) * 0.04) * lit;
      const near = screenY + reach.bottom > 0 && screenY - reach.top < height;
      p.core.visible = near;
      (p.core.material as THREE.SpriteMaterial).opacity = coreLight;
      if (p.artifact.halo === undefined) {
        if (near) addGlow(i, p.holder.position.x, p.holder.position.y, -0.7 * radius, haloSize * radius, haloLight, -scrollDeltaPx);
      } else {
        p.halo.visible = near;
        (p.halo.material as THREE.SpriteMaterial).opacity = haloLight;
        p.halo.scale.setScalar(haloSize);
      }
    });

    if (layerReady) {
      veilTitles.prepare(anchor, canvasH, Math.max(height * 1.5, loadBelow * 0.85), hibernateFar);
    }
    const hasTitles = veilTitles.hasVisible(anchor, canvasH);

    // 1. Always paint the ground immediately so the background lights on frame 1.
    if (groundReady) {
      groundFrame.dt = Math.min(0.1, groundDt);
      groundFrame.delta = groundDelta;
      groundDt = 0;
      groundDelta = 0;
      for (let pass = meter ? meter.groundLoad : 1; pass > 0; pass--) {
        const texture = ground.render(groundFrame);
        groundLayer.setGlows(glowList, glowCount);
        groundLayer.present(ground, texture);
      }
    }
    if (groundReady && !groundLit) {
      groundLit = true;
      groundCanvas.dataset.ready = "";
    }

    // 2. Paint relics + Veil smoke titles onto the travelling canvas.
    pipeline.setView(width, canvasH, scrollY - anchor);
    pipeline.setGlows(glowList, glowCount);
    pipeline.setSkyFrame(t, groundFrame.prog, look);
    if (drawn > 0) {
      compositeBounds.u0 = Math.max(0, minCssX / width);
      compositeBounds.u1 = Math.min(1, maxCssX / width);
      compositeBounds.v0 = Math.max(0, 1 - maxCssY / canvasH);
      compositeBounds.v1 = Math.min(1, 1 - minCssY / canvasH);
    }
    for (let pass = !layerReady ? 0 : meter ? meter.relicLoad : 1; pass > 0; pass--) {
      if (drawn > 0) {
        pipeline.render(scene, camera, compositeBounds);
        if (hasTitles) {
          veilTitles.render(renderer, width, canvasH, anchor, t, dt, engagedValues, opts.reduced || opts.freeze !== null);
        }
        empty = false;
      } else if (hasTitles) {
        pipeline.clear();
        veilTitles.render(renderer, width, canvasH, anchor, t, dt, engagedValues, opts.reduced || opts.freeze !== null);
        empty = false;
      } else if (!empty) {
        pipeline.clear();
        empty = true;
      }
    }

    if (!relicsLit && layerReady && (drawn > 0 || hasTitles)) {
      relicsLit = true;
      canvas.dataset.ready = "";
      onReady();
      meter?.ready();
      if (meter && meter.at !== null && placed[meter.at]) {
        document.documentElement.style.scrollBehavior = "auto";
        window.scrollTo(0, placed[meter.at].y - height / 2);
      }
    }
    meter?.frame(now, performance.now() - began);
    if (!opts.reduced && !document.hidden) raf = requestAnimationFrame(frame);
  }

  function wake() {
    if (!raf && !document.hidden && !contextLost) raf = requestAnimationFrame(frame);
  }

  const observer = new ResizeObserver(() => resize(false, false));
  observer.observe(canvas);
  observer.observe(groundCanvas);
  observer.observe(document.body);

  const spotObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const idx = spots.indexOf(entry.target as HTMLElement);
          if (idx >= 0 && relicsLit) void ensureRelic(idx);
        }
      }
    },
    { rootMargin: "115% 0px" },
  );
  spots.forEach((spot) => spotObserver.observe(spot));

  const onScroll = () => {
    if (opts.reduced) wake();
  };
  const onVisible = () => {
    if (!document.hidden) {
      last = performance.now();
      lastDraw = 0;
      wake();
    }
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("pointermove", onPointer, { passive: true });
  document.addEventListener("visibilitychange", onVisible);
  document.fonts?.ready.then(() => {
    if (disposed) return;
    measure();
    veilTitles.sync(pageLeft, true);
    wake();
  });

  // 1. Measure and size, and paint each layer as soon as its own programs have compiled off the main
  //    thread: a few frames where the GPU's compiler is quick, and never more than a couple of seconds'
  //    wait (past that the layer is painted anyway, and compiles what it lacks as it goes). The ground's
  //    are asked for first, so they are first in the compiler's queue; the relics' follow the layer's.
  resize(true, true);
  const asked0 = performance.now();
  const waits: number[] = [];
  const within = (work: Promise<unknown>, ms: number, then: () => void) => {
    let done = false;
    const go = () => {
      if (done || disposed) return;
      done = true;
      window.clearTimeout(timer);
      then();
    };
    const timer = window.setTimeout(go, ms);
    waits.push(timer);
    work.then(go, go);
  };
  within(Promise.all([ground.compile(), groundLayer.compile()]), 2000, () => {
    groundReady = true;
    meter?.event("ground", { compile: Math.round(performance.now() - asked0) });
    wake();
  });
  within(Promise.all([pipeline.compile(), veilTitles.compile(renderer)]), 2500, () => {
    layerReady = true;
    markLayerReady();
    meter?.event("layer", { compile: Math.round(performance.now() - asked0) });
    wake();
  });
  wake();

  // 2. Stage initial relics strictly by what is in view or immediately approaching (all, when frozen for
  //    a still), fetching & building the nearest relic's JS/CPU geometry in parallel while GPU layer
  //    shaders compile, and deferring far-below entries until scroll approaches them.
  const initialScrollY = window.scrollY;
  const sortedByProximity = placed
    .map((p, i) => ({
      i,
      dist: Math.abs(p.y - (initialScrollY + height * 0.45)),
      near: p.y >= initialScrollY - height * 0.8 && p.y <= initialScrollY + height * 1.85,
    }))
    .sort((a, b) => a.dist - b.dist);
  const initialTargets =
    opts.freeze !== null
      ? sortedByProximity
      : sortedByProximity.filter((item, rank) => rank === 0 || (rank === 1 && item.near));
  for (const { i } of initialTargets) void ensureRelic(i);
  // Prefetch the next upcoming relic's JS chunk over the network without building or compiling yet.
  const prefetchCandidate = sortedByProximity[initialTargets.length];
  if (prefetchCandidate && opts.freeze === null) {
    placed[prefetchCandidate.i].prefetched = true;
    void prefetchArtifact(placed[prefetchCandidate.i].kind);
  }

  return {
    engage(index) {
      pointed = index;
      if (index !== null) void ensureRelic(index);
      wake();
    },
    destroy() {
      disposed = true;
      markLayerReady();
      for (const timer of waits) window.clearTimeout(timer);
      meter?.dispose();
      ground.dispose();
      cancelAnimationFrame(raf);
      observer.disconnect();
      spotObserver.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("visibilitychange", onVisible);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      groundCanvas.removeEventListener("webglcontextlost", onContextLost);
      groundCanvas.removeEventListener("webglcontextrestored", onContextRestored);
      const seen = new Set<unknown>();
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry && !seen.has(mesh.geometry)) {
          seen.add(mesh.geometry);
          mesh.geometry.dispose();
        }
        const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
        for (const m of mats) {
          if (!seen.has(m)) {
            seen.add(m);
            m.dispose();
          }
        }
      });
      veilTitles.dispose();
      env.dispose();
      warmTarget.dispose();
      pipeline.dispose();
      renderer.dispose();
      loseContext(gl);
      groundLayer.dispose();
    },
  };
}
