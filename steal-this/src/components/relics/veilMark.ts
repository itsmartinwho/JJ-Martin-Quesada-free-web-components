import { VEIL_FRAG } from "./veilShader";

/*
 * The music's mark, set as the entry titles are: the Veil (veilShader.ts) on
 * a play triangle or two bars instead of letters. The titles are drawn on the
 * relics' canvas, which travels with the page; the mark stays put in the
 * screen's corner, and a thing drawn each frame on a canvas the browser is
 * scrolling would trail it. So the mark has a small canvas of its own, fixed
 * with it: a bare WebGL context (no three.js: this is on the page from its
 * first paint), one quad, the same shader. It is a few thousand pixels, drawn
 * thirty times a second while the tab shows; one still under reduced motion.
 */

/** Room round the glyph for its wisps and shadow, in CSS px. */
export const MARK_PAD = { x: 30, top: 46, bottom: 22 };

export type Glyph = "play" | "pause";

export interface VeilMark {
  /** Which glyph, and whether it is waiting on the sound (it breathes until the sound comes). */
  set(glyph: Glyph, waiting: boolean): void;
  /** Pointer over it or focus on it: steadier and brighter, as an engaged title is. */
  engage(on: boolean): void;
  dispose(): void;
}

const VERT = /* glsl */ `
  attribute vec2 aAt;
  uniform vec4 uBox; // where the canvas is on the screen: x, y, w, h (CSS px)
  varying vec2 vUv;
  varying vec2 vWorldPx;
  void main() {
    vUv = aAt;
    vWorldPx = uBox.xy + vec2(aAt.x, 1.0 - aAt.y) * uBox.zw;
    gl_Position = vec4(aAt * 2.0 - 1.0, 0.0, 1.0);
  }`;

/** The glyph, red on nothing: the mask the Veil reads. Drawn as a letter's strokes are, not filled. */
function drawGlyph(mask: HTMLCanvasElement, glyph: Glyph, size: number, dpr: number) {
  const ctx = mask.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, mask.width, mask.height);
  ctx.translate(MARK_PAD.x, MARK_PAD.top);
  ctx.strokeStyle = "#ff0000";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1.6, size * 0.075);
  ctx.beginPath();
  if (glyph === "play") {
    // A little right of the box's middle: a triangle's weight is toward its upright.
    ctx.moveTo(size * 0.2, size * 0.08);
    ctx.lineTo(size * 0.92, size * 0.5);
    ctx.lineTo(size * 0.2, size * 0.92);
    ctx.closePath();
  } else {
    ctx.moveTo(size * 0.3, size * 0.1);
    ctx.lineTo(size * 0.3, size * 0.9);
    ctx.moveTo(size * 0.7, size * 0.1);
    ctx.lineTo(size * 0.7, size * 0.9);
  }
  ctx.stroke();
}

/**
 * Sets the mark on `canvas`, whose glyph is `size` CSS px square with
 * MARK_PAD round it. Null where there is no WebGL: the caller keeps its plain
 * drawing.
 */
export function createVeilMark(canvas: HTMLCanvasElement, size: number, reduced: boolean): VeilMark | null {
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" });
  if (!gl) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = size + MARK_PAD.x * 2;
  const h = size + MARK_PAD.top + MARK_PAD.bottom;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);

  const shader = (type: number, source: string) => {
    const made = gl.createShader(type);
    if (!made) return null;
    gl.shaderSource(made, source);
    gl.compileShader(made);
    return made;
  };
  const vert = shader(gl.VERTEX_SHADER, VERT);
  const frag = shader(gl.FRAGMENT_SHADER, VEIL_FRAG);
  const program = gl.createProgram();
  if (!vert || !frag || !program) return null;
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, "aAt");
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);

  const mask = document.createElement("canvas");
  mask.width = canvas.width;
  mask.height = canvas.height;
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
  for (const [name, value] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ]) {
    gl.texParameteri(gl.TEXTURE_2D, name, value);
  }

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const uBox = uniform("uBox");
  const uTime = uniform("uTime");
  const uVeil = uniform("uVeil");
  const uEngaged = uniform("uEngaged");
  gl.uniform1i(uniform("uText"), 0);
  gl.uniform2f(uniform("uTextPx"), mask.width, mask.height);
  gl.uniform1f(uniform("uSeed"), 61.7);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0);
  gl.disable(gl.BLEND);

  let shown: Glyph | null = null;
  let waiting = false;
  let engaged = 0;
  let wantEngaged = 0;
  let veil = reduced ? 1 : 0;
  let raf = 0;
  let then = 0;
  let gone = false;
  const began = performance.now();

  const draw = (now: number) => {
    const t = reduced ? 3 : (now - began) / 1000;
    const dt = Math.min(0.1, (now - then) / 1000);
    then = now;
    engaged = reduced ? wantEngaged : engaged + (wantEngaged - engaged) * Math.min(1, dt * 6);
    // It comes in as a title does; waiting on the sound, it breathes.
    const wantVeil = waiting && !reduced ? 0.62 + 0.3 * Math.sin(t * 5.2) : 1;
    veil = reduced ? 1 : veil + (wantVeil - veil) * Math.min(1, dt * 3.8);
    const box = canvas.getBoundingClientRect();
    gl.uniform4f(uBox, box.left, box.top, box.width, box.height);
    gl.uniform1f(uTime, t);
    gl.uniform1f(uVeil, veil);
    gl.uniform1f(uEngaged, engaged);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  // Thirty a second while the tab shows; nothing when it does not.
  const tick = (now: number) => {
    raf = 0;
    if (gone || document.hidden) return;
    if (now - then >= 30) draw(now);
    raf = requestAnimationFrame(tick);
  };
  const wake = () => {
    if (gone) return;
    if (reduced) draw(performance.now());
    else if (!raf && !document.hidden) raf = requestAnimationFrame(tick);
  };
  const lost = (e: Event) => {
    e.preventDefault();
    gone = true;
    cancelAnimationFrame(raf);
    canvas.dataset.lost = "";
  };
  document.addEventListener("visibilitychange", wake);
  canvas.addEventListener("webglcontextlost", lost);

  return {
    set(glyph, wait) {
      waiting = wait;
      if (glyph !== shown) {
        shown = glyph;
        drawGlyph(mask, glyph, size, dpr);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask);
        // The new glyph comes up out of the smoke rather than cutting in.
        if (!reduced) veil = Math.min(veil, 0.25);
      }
      wake();
    },
    engage(on) {
      wantEngaged = on ? 1 : 0;
      wake();
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", wake);
      canvas.removeEventListener("webglcontextlost", lost);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
