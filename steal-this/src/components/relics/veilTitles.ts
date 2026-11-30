import * as THREE from "three";
import { VEIL_FRAG } from "./veilShader";

/*
 * Veil smoke typography for /steal-this entry titles, adapted directly from
 * the homepage Hero's Veil shader (`components/home/hero/smokeGL.ts`).
 *
 * Each entry's `<h2 data-veil-title>` is rasterised into a tight high-DPI
 * alpha/red mask texture using exact DOM glyph rects (`Range.getClientRects`),
 * then rendered directly onto the travelling `relicCanvas` in a dedicated
 * post-composite pass. Because it shares the scrolling canvas, titles stay
 * 100% locked to their selectable/accessible DOM links at 120 Hz, and because
 * each quad covers only its own title box, the GPU cost is negligible.
 */

const PAD_X = 36;
const PAD_TOP = 58;
const PAD_BOTTOM = 26;

const VEIL_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vWorldPx;
  uniform vec4 uBox; // x, y (CSS px from canvas top-left), w, h (CSS px)
  uniform vec2 uCanvasCss;
  uniform float uAnchorY;
  void main() {
    vUv = uv;
    // Map unit quad [0..1] to canvas CSS coordinates, then NDC.
    vec2 px = uBox.xy + vec2(uv.x, 1.0 - uv.y) * uBox.zw;
    vWorldPx = vec2(px.x, px.y + uAnchorY);
    vec2 ndc = vec2((px.x / uCanvasCss.x) * 2.0 - 1.0, 1.0 - (px.y / uCanvasCss.y) * 2.0);
    gl_Position = vec4(ndc, 0.0, 1.0);
  }`;

function drawElementText(ctx: CanvasRenderingContext2D, el: HTMLElement, boxLeft: number, boxTop: number) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    const parent = node.parentElement;
    if (!parent) continue;
    const cs = getComputedStyle(parent);
    const upper = cs.textTransform === "uppercase";
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    ctx.fillStyle = "#ff0000";
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";

    const refMetrics = ctx.measureText("M");
    const ascent = refMetrics.actualBoundingBoxAscent || parseFloat(cs.fontSize) * 0.72;
    const descent = refMetrics.actualBoundingBoxDescent || 0;

    const raw = node.nodeValue ?? "";
    for (let i = 0; i < raw.length; i++) {
      const ch = upper ? raw[i].toUpperCase() : raw[i];
      if (!ch.trim()) continue;
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const cr = range.getClientRects()[0];
      if (!cr || !cr.width) continue;
      const x = cr.left - boxLeft;
      const y = cr.top - boxTop + (cr.height + ascent - descent) * 0.5;
      ctx.fillText(ch, x, y);
    }
  }
}

interface TitleEntry {
  el: HTMLElement;
  /** Document coordinates of the padded box (CSS px). */
  docX: number;
  docY: number;
  w: number;
  h: number;
  /** Last measured unpadded element size + DPR, so unchanged layouts never re-rasterise. */
  rawW: number;
  rawH: number;
  rawDpr: number;
  dirty: boolean;
  texW: number;
  texH: number;
  texture: THREE.CanvasTexture | null;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  uniforms: {
    uText: { value: THREE.Texture | null };
    uTextPx: { value: THREE.Vector2 };
    uBox: { value: THREE.Vector4 };
    uCanvasCss: { value: THREE.Vector2 };
    uAnchorY: { value: number };
    uTime: { value: number };
    uVeil: { value: number };
    uEngaged: { value: number };
    uSeed: { value: number };
  };
  reveal: number;
}

export interface VeilTitles {
  /** Cheaply measure title boxes (`getBoundingClientRect` only); marks textures dirty only if size/font changed. */
  sync(pageLeft: number, forceFonts?: boolean): void;
  /** Lazily rasterise visible/approaching titles (at most 1 offscreen per frame) and optionally hibernate far ones. */
  prepare(anchorY: number, canvasH: number, lookaheadPx: number, hibernateFar: boolean): void;
  /** Render any visible Veil titles directly onto the relic canvas after its composite pass. */
  render(
    renderer: THREE.WebGLRenderer,
    canvasW: number,
    canvasH: number,
    anchorY: number,
    t: number,
    dt: number,
    engagedValues: readonly number[],
    instant: boolean,
  ): void;
  /** Compile the titles' program off the main thread. */
  compile(renderer: THREE.WebGLRenderer): Promise<unknown>;
  /** True if at least one title is currently inside the canvas bounds. */
  hasVisible(anchorY: number, canvasH: number): boolean;
  dispose(): void;
}

export function createVeilTitles(elements: HTMLElement[]): VeilTitles {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sharedGeom = new THREE.PlaneGeometry(1, 1);
  // Shift PlaneGeometry from [-0.5..0.5] to [0..1] (UVs already 0..1).
  sharedGeom.translate(0.5, 0.5, 0);

  const entries: TitleEntry[] = elements.map((el, i) => {
    const uniforms = {
      uText: { value: null as THREE.Texture | null },
      uTextPx: { value: new THREE.Vector2(1, 1) },
      uBox: { value: new THREE.Vector4(0, 0, 1, 1) },
      uCanvasCss: { value: new THREE.Vector2(1, 1) },
      uAnchorY: { value: 0 },
      uTime: { value: 0 },
      uVeil: { value: 0 },
      uEngaged: { value: 0 },
      uSeed: { value: i * 17.3 + 2.1 },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: VEIL_VERT,
      fragmentShader: VEIL_FRAG,
      uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const mesh = new THREE.Mesh(sharedGeom, mat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    scene.add(mesh);
    return {
      el,
      docX: 0,
      docY: 0,
      w: 0,
      h: 0,
      rawW: 0,
      rawH: 0,
      rawDpr: 0,
      dirty: true,
      texW: 1,
      texH: 1,
      texture: null,
      mesh,
      uniforms,
      reveal: 0,
    };
  });

  let lastPageLeft = 0;

  const measureEntry = (entry: TitleEntry, pageLeft: number, forceFonts: boolean) => {
    const rect = entry.el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    // Strip any CSS reveal translateY on the parent `.label` so the resting box is exact.
    const label = entry.el.parentElement;
    let offsetY = 0;
    if (label) {
      const tf = getComputedStyle(label).transform;
      if (tf && tf !== "none") {
        const m = tf.match(/matrix\([^,]+,[^,]+,[^,]+,[^,]+,[^,]+,\s*([^)]+)\)/);
        if (m) offsetY = parseFloat(m[1]) || 0;
      }
    }
    const boxLeft = rect.left - PAD_X;
    const boxTop = rect.top - PAD_TOP;
    const boxW = rect.width + PAD_X * 2;
    const boxH = rect.height + PAD_TOP + PAD_BOTTOM;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    entry.docX = boxLeft - pageLeft;
    entry.docY = boxTop - offsetY + window.scrollY;
    entry.w = boxW;
    entry.h = boxH;

    if (
      forceFonts ||
      Math.abs(rect.width - entry.rawW) > 0.5 ||
      Math.abs(rect.height - entry.rawH) > 0.5 ||
      dpr !== entry.rawDpr
    ) {
      entry.rawW = rect.width;
      entry.rawH = rect.height;
      entry.rawDpr = dpr;
      entry.dirty = true;
    }
  };

  const rasterise = (entry: TitleEntry) => {
    const rect = entry.el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const label = entry.el.parentElement;
    let offsetY = 0;
    if (label) {
      const tf = getComputedStyle(label).transform;
      if (tf && tf !== "none") {
        const m = tf.match(/matrix\([^,]+,[^,]+,[^,]+,[^,]+,[^,]+,\s*([^)]+)\)/);
        if (m) offsetY = parseFloat(m[1]) || 0;
      }
    }
    const boxLeft = rect.left - PAD_X;
    const boxTop = rect.top - PAD_TOP;
    const boxW = rect.width + PAD_X * 2;
    const boxH = rect.height + PAD_TOP + PAD_BOTTOM;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(2, Math.round(boxW * dpr));
    const ph = Math.max(2, Math.round(boxH * dpr));

    const off = document.createElement("canvas");
    off.width = pw;
    off.height = ph;
    const ctx = off.getContext("2d");
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, boxW, boxH);
    drawElementText(ctx, entry.el, boxLeft, boxTop);

    entry.texture?.dispose();
    const tex = new THREE.CanvasTexture(off);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;

    entry.texture = tex;
    entry.docX = boxLeft - lastPageLeft;
    entry.docY = boxTop - offsetY + window.scrollY;
    entry.w = boxW;
    entry.h = boxH;
    entry.rawW = rect.width;
    entry.rawH = rect.height;
    entry.rawDpr = dpr;
    entry.dirty = false;
    entry.texW = pw;
    entry.texH = ph;
    entry.uniforms.uText.value = tex;
    entry.uniforms.uTextPx.value.set(pw, ph);
    entry.el.dataset.veil = "on";
  };

  const releaseEntry = (entry: TitleEntry) => {
    if (!entry.texture) return;
    entry.texture.dispose();
    entry.texture = null;
    entry.uniforms.uText.value = null;
    entry.mesh.visible = false;
    entry.dirty = true;
    delete entry.el.dataset.veil;
  };

  return {
    sync(pageLeft, forceFonts = false) {
      lastPageLeft = pageLeft;
      for (const entry of entries) measureEntry(entry, pageLeft, forceFonts);
    },
    prepare(anchorY, canvasH, lookaheadPx, hibernateFar) {
      let offscreenBudget = 1;
      const releaseMargin = Math.max(canvasH * 2.2, lookaheadPx + canvasH * 0.85);
      for (const entry of entries) {
        if (!entry.w || !entry.h) continue;
        const y = entry.docY - anchorY;
        const onCanvas = y + entry.h > 0 && y < canvasH;
        if (onCanvas) {
          if (!entry.texture || entry.dirty) rasterise(entry);
          continue;
        }
        const near = y + entry.h > -lookaheadPx && y < canvasH + lookaheadPx;
        if (near) {
          if ((!entry.texture || entry.dirty) && offscreenBudget > 0) {
            offscreenBudget--;
            rasterise(entry);
          }
        } else if (hibernateFar && entry.texture && (y + entry.h < -releaseMargin || y > canvasH + releaseMargin)) {
          releaseEntry(entry);
        }
      }
    },
    compile(renderer) {
      const first = entries[0]?.mesh;
      if (!first) return Promise.resolve();
      const shown = first.visible;
      first.visible = true;
      renderer.setRenderTarget(null);
      const done = renderer.compileAsync(scene, camera);
      first.visible = shown;
      return done;
    },
    hasVisible(anchorY, canvasH) {
      for (const entry of entries) {
        if (!entry.w || !entry.h) continue;
        const y = entry.docY - anchorY;
        if (y + entry.h > 0 && y < canvasH) return true;
      }
      return false;
    },
    render(renderer, canvasW, canvasH, anchorY, t, dt, engagedValues, instant) {
      let any = false;
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (!entry.texture) {
          entry.mesh.visible = false;
          continue;
        }
        const y = entry.docY - anchorY;
        const vis = y + entry.h > 0 && y < canvasH;
        entry.mesh.visible = vis;
        if (!vis) continue;
        any = true;
        const row = entry.el.closest("li");
        const seen = !row || row.dataset.seen !== undefined || !row.parentElement?.parentElement?.dataset.watch;
        const targetReveal = seen ? 1 : 0;
        entry.reveal = instant ? targetReveal : entry.reveal + (targetReveal - entry.reveal) * Math.min(1, dt * 3.8);
        entry.uniforms.uBox.value.set(entry.docX, y, entry.w, entry.h);
        entry.uniforms.uCanvasCss.value.set(canvasW, canvasH);
        entry.uniforms.uAnchorY.value = anchorY;
        entry.uniforms.uTime.value = t;
        entry.uniforms.uVeil.value = entry.reveal;
        entry.uniforms.uEngaged.value = engagedValues[i] ?? 0;
      }
      if (!any) return;
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      renderer.autoClear = autoClear;
    },
    dispose() {
      sharedGeom.dispose();
      for (const entry of entries) {
        entry.texture?.dispose();
        entry.mesh.material.dispose();
        delete entry.el.dataset.veil;
      }
    },
  };
}
