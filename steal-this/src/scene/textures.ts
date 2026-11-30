import * as THREE from "three";

/**
 * Everything the scene samples is painted here at runtime, on canvas, from
 * the essay's own words. Nothing is loaded.
 *
 * Plates carry two layers in one texture, on black: the type's fill in the
 * red channel and a misregistered outline of it in the green. The fragment
 * shaders read them apart and recolour each, so one canvas gives a fill and
 * an outline that can drift independently.
 */

/** Faux-italic shear on every plate line (the face has no italic). */
const SHEAR = 0.2;
/** Line advance, in em. Caps only, so it can sit tight. */
const LEADING = 0.86;

function canvas2d(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  return { canvas, ctx };
}

function wrapGreedy(words: string[], maxChars: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Wrap to at most `maxChars` a line, then even the lines out. */
export function wrapWords(text: string, maxChars: number): string[] {
  const words = text.toUpperCase().split(/\s+/).filter(Boolean);
  const greedy = wrapGreedy(words, maxChars);
  if (greedy.length <= 1) return greedy;
  const total = words.join(" ").length;
  for (let target = Math.ceil(total / greedy.length); target <= maxChars; target++) {
    const balanced = wrapGreedy(words, target);
    if (balanced.length <= greedy.length) return balanced;
  }
  return greedy;
}

function sheared(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  draw: () => void
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.transform(1, 0, -SHEAR, 1, 0, 0);
  draw();
  ctx.restore();
}

function capRatio(ctx: CanvasRenderingContext2D, family: string) {
  ctx.font = `900 100px ${family}`;
  return (ctx.measureText("H").actualBoundingBoxAscent || 72) / 100;
}

/** The two outline passes: offset x, offset y, line width — all in em. */
const OUTLINE_PASSES: [number, number, number][] = [
  [-0.05, -0.045, 0.017],
  [0.035, 0.055, 0.009],
];

export interface PlateSpec {
  /** Lines to set; an empty string is a blank line. */
  lines: string[];
  width: number;
  /** Omit to size the canvas to the block (type then fits by width alone). */
  height?: number;
  family: string;
  /** Fraction of the width the widest line may take. */
  fill?: number;
  /** Fraction of the height the block may take. */
  block?: number;
}

export interface PaintedPlate {
  canvas: HTMLCanvasElement;
  /** Top of the first line's caps and bottom of the last line, in px. */
  top: number;
  bottom: number;
}

/** A block of centred, sheared caps: fill → red, outline → green. */
export function paintPlate(spec: PlateSpec): PaintedPlate {
  const { lines, width: W, family } = spec;
  const probe = canvas2d(1, 1).ctx;
  const cap = capRatio(probe, family);
  let widest = 1;
  for (const line of lines) widest = Math.max(widest, probe.measureText(line).width / 100);
  const n = lines.length;
  const blockEm = (n - 1) * LEADING + cap;
  const byWidth = (W * (spec.fill ?? 0.9)) / (widest + SHEAR * cap);
  const H = spec.height ?? Math.ceil(blockEm * byWidth + byWidth * 0.6);
  const byHeight = (H * (spec.block ?? 0.8)) / blockEm;
  const size = Math.min(byWidth, byHeight);

  const { canvas, ctx } = canvas2d(W, H);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  ctx.font = `900 ${size}px ${family}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  ctx.globalCompositeOperation = "lighter";

  const advance = LEADING * size;
  const capPx = cap * size;
  const firstBaseline = (H - ((n - 1) * advance + capPx)) / 2 + capPx;
  // The shear leans the caps right; centre the block on its middle.
  const cx = W / 2 - (SHEAR * capPx) / 2;

  ctx.fillStyle = "#ff0000";
  lines.forEach((line, i) => {
    if (line) sheared(ctx, cx, firstBaseline + i * advance, () => ctx.fillText(line, 0, 0));
  });

  ctx.strokeStyle = "#00ff00";
  for (const [dx, dy, lw] of OUTLINE_PASSES) {
    ctx.lineWidth = lw * size;
    lines.forEach((line, i) => {
      if (!line) return;
      sheared(ctx, cx + dx * size, firstBaseline + i * advance + dy * size, () =>
        ctx.strokeText(line, 0, 0)
      );
    });
  }
  return {
    canvas,
    top: firstBaseline - capPx,
    bottom: firstBaseline + (n - 1) * advance,
  };
}

const MAX_STRIP = 8192;

/**
 * The dashed strip: one line of text in a dashed outline (red), repeated
 * until the strip is at least `minAspect` wide, so it wraps seamlessly in u.
 * `aspect` is the result's width / height.
 */
export function paintDashedStrip(opts: {
  text: string;
  height: number;
  family: string;
  capFraction: number;
  minAspect: number;
}): { canvas: HTMLCanvasElement; aspect: number } {
  const { family } = opts;
  const probe = canvas2d(1, 1).ctx;
  const cap = capRatio(probe, family);
  const unit = `${opts.text.toUpperCase()}  •  `;
  let H = opts.height;
  let size = (H * opts.capFraction) / cap;
  probe.font = `900 ${size}px ${family}`;
  let unitW = probe.measureText(unit).width;
  const reps = Math.max(1, Math.ceil((opts.minAspect * H) / unitW));
  if (unitW * reps > MAX_STRIP) {
    const scale = MAX_STRIP / (unitW * reps);
    H = Math.max(64, Math.round(H * scale));
    size *= scale;
    unitW *= scale;
  }
  const W = Math.round(unitW * reps);

  const { canvas, ctx } = canvas2d(W, H);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  ctx.font = `900 ${size}px ${family}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#ff0000";
  ctx.lineWidth = Math.max(2, size * 0.018);
  ctx.setLineDash([size * 0.035, size * 0.03]);
  const step = W / reps;
  const baseline = (H + cap * size) / 2;
  // One extra unit at each end, so glyphs cut by the seam continue.
  for (let k = -1; k <= reps; k++) {
    sheared(ctx, k * step, baseline, () => ctx.strokeText(unit, 0, 0));
  }
  return { canvas, aspect: W / H };
}

/**
 * The knot's strip: the quote broken into short phrases, set small and
 * stepping down and across the top of a tall strip, the rest left empty.
 * Wrapped on the tube, that reads as lines of type winding round a form
 * that is otherwise see-through.
 */
export function paintKnotStrip(text: string, family: string): HTMLCanvasElement {
  const W = 4096;
  const H = 952;
  const words = text.toUpperCase().split(/\s+/).filter(Boolean);
  const rows = Math.min(5, Math.max(2, Math.ceil(words.length / 3)));
  const per = Math.ceil(words.length / rows);
  const phrases: string[] = [];
  for (let k = 0; k < rows; k++) {
    const phrase = words.slice(k * per, (k + 1) * per).join(" ");
    if (phrase) phrases.push(phrase);
  }

  const probe = canvas2d(1, 1).ctx;
  const cap = capRatio(probe, family);
  // Each phrase starts a little past the middle of the one above.
  const layout = (size: number) => {
    probe.font = `900 ${size}px ${family}`;
    const xs: number[] = [];
    let x = 0;
    let extent = 0;
    for (const phrase of phrases) {
      const w = probe.measureText(phrase).width;
      xs.push(x);
      extent = Math.max(extent, x + w + SHEAR * cap * size);
      x += w * 0.58;
    }
    return { xs, extent };
  };
  let size = (0.1 * H) / cap;
  let { xs, extent } = layout(size);
  if (extent > W * 0.96) {
    size *= (W * 0.96) / extent;
    ({ xs, extent } = layout(size));
  }

  const { canvas, ctx } = canvas2d(W, H);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  ctx.font = `900 ${size}px ${family}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  ctx.globalCompositeOperation = "lighter";
  const capPx = cap * size;
  const left = (W - extent) / 2;
  phrases.forEach((phrase, k) => {
    const x = left + xs[k];
    const y = H * 0.08 + capPx + k * capPx * 1.05;
    ctx.fillStyle = "#ff0000";
    sheared(ctx, x, y, () => ctx.fillText(phrase, 0, 0));
    ctx.strokeStyle = "#00ff00";
    for (const [dx, dy, lw] of OUTLINE_PASSES) {
      ctx.lineWidth = lw * size;
      sheared(ctx, x + dx * size, y + dy * size, () => ctx.strokeText(phrase, 0, 0));
    }
  });
  return canvas;
}

/** Deterministic PRNG, so the still (reduced-motion) frame never changes. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth value noise on a wrapping grid, 0..1. */
function valueNoise(
  w: number,
  h: number,
  cellsX: number,
  cellsY: number,
  rand: () => number
): Float32Array {
  const grid = new Float32Array(cellsX * cellsY).map(() => rand());
  const out = new Float32Array(w * h);
  const s = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < h; y++) {
    const gy = (y / h) * cellsY;
    const y0 = Math.floor(gy);
    const fy = s(gy - y0);
    const r0 = (y0 % cellsY) * cellsX;
    const r1 = ((y0 + 1) % cellsY) * cellsX;
    for (let x = 0; x < w; x++) {
      const gx = (x / w) * cellsX;
      const x0 = Math.floor(gx);
      const fx = s(gx - x0);
      const c0 = x0 % cellsX;
      const c1 = (x0 + 1) % cellsX;
      const a = grid[r0 + c0] + (grid[r0 + c1] - grid[r0 + c0]) * fx;
      const b = grid[r1 + c0] + (grid[r1 + c1] - grid[r1 + c0]) * fx;
      out[y * w + x] = a + (b - a) * fy;
    }
  }
  return out;
}

/**
 * The depth field the plates read per vertex, stored in red. Mostly 1 (calm)
 * with one turbulent band across u; the vertex shader puts it in `w`, and
 * the band sweeps across the type as the act plays. It tiles in both axes.
 */
export function paintDepth(seed = 7): HTMLCanvasElement {
  const W = 256;
  const H = 128;
  const rand = mulberry32(seed);
  const coarse = valueNoise(W, H, 8, 4, rand);
  const fine = valueNoise(W, H, 32, 12, rand);
  const { canvas, ctx } = canvas2d(W, H);
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W;
      // A soft bump centred on u = .5, wrapping cleanly at 0/1.
      const band = Math.pow(Math.sin(Math.PI * u), 6);
      const i = y * W + x;
      const n = 0.55 * coarse[i] + 0.45 * fine[i];
      const d = 1 - band * (0.2 + 0.75 * n);
      const v = Math.round(Math.max(0, Math.min(1, d)) * 255);
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** The wallpaper tile: a small, distressed wordmark on transparent. */
export function paintWallTile(family: string, word: string): HTMLCanvasElement {
  const W = 256;
  const H = 128;
  const { canvas, ctx } = canvas2d(W, H);
  ctx.clearRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let size = 40;
  ctx.font = `900 ${size}px ${family}`;
  size *= (W * 0.78) / ctx.measureText(word).width;
  ctx.font = `900 ${size}px ${family}`;
  ctx.fillStyle = "#fff";
  // Two strikes, slightly off register, like a worn stamp.
  ctx.globalAlpha = 0.55;
  ctx.fillText(word, W / 2 + 1.5, H / 2 - 1);
  ctx.globalAlpha = 1;
  ctx.fillText(word, W / 2, H / 2);

  const rand = mulberry32(3);
  const img = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < W * H; i++) {
    if (rand() < 0.22) img.data[i * 4 + 3] *= rand() * 0.5;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Sphere maps (equirectangular): on three's SphereGeometry the side facing
 * +z, toward the camera, is u = .25, v = .5.
 */
const FRONT_U = 0.25;

/** Iris: radial fibres in red around the front of the sphere. */
export function paintIris(): HTMLCanvasElement {
  const W = 1024;
  const H = 512;
  const { canvas, ctx } = canvas2d(W, H);
  ctx.fillStyle = "rgb(30, 60, 160)";
  ctx.fillRect(0, 0, W, H);
  const cx = W * FRONT_U;
  const cy = H / 2;
  const rand = mulberry32(11);
  ctx.lineCap = "round";
  for (let k = 0; k < 900; k++) {
    const a = rand() * Math.PI * 2;
    const r0 = 34 + rand() * 30;
    const r1 = 95 + rand() * 45;
    const shade = 120 + Math.floor(rand() * 135);
    ctx.strokeStyle = `rgba(${shade}, ${Math.floor(rand() * 120)}, 90, ${0.35 + rand() * 0.5})`;
    ctx.lineWidth = 0.6 + rand() * 1.6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 128, 0, Math.PI * 2);
  ctx.stroke();
  return canvas;
}

/** Lens: a dark pupil carrying a "+" and a ring of tiny type. */
export function paintLens(family: string, ring: string): HTMLCanvasElement {
  const W = 1024;
  const H = 512;
  const { canvas, ctx } = canvas2d(W, H);
  ctx.fillStyle = "#b9a3a6";
  ctx.fillRect(0, 0, W, H);
  const cx = W * FRONT_U;
  const cy = H / 2;
  const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 120);
  g.addColorStop(0, "#050505");
  g.addColorStop(0.55, "#0b0b0b");
  g.addColorStop(1, "rgba(30, 20, 24, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(cx - 160, cy - 160, 320, 320);

  ctx.fillStyle = "#fff";
  ctx.fillRect(cx - 2, cy - 14, 4, 28);
  ctx.fillRect(cx - 14, cy - 2, 28, 4);

  ctx.font = `900 9px ${family}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const text = `${ring} • `.repeat(3).toUpperCase();
  const r = 58;
  const step = (Math.PI * 2) / text.length;
  for (let k = 0; k < text.length; k++) {
    const a = k * step;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(text[k], 0, 0);
    ctx.restore();
  }
  return canvas;
}

/**
 * Photocopier grain: mid-grey speckle with blotches and a few vertical
 * streaks. Laid over the whole stage with `lighten`, it lifts the blacks and
 * gives the colour a printed tooth.
 */
export function paintGrain(): string {
  const W = 512;
  const H = 512;
  const { canvas, ctx } = canvas2d(W, H);
  const rand = mulberry32(5);
  const blot = valueNoise(W, H, 6, 6, rand);
  const streak = new Float32Array(W).map(() => (rand() < 0.04 ? 0.06 + rand() * 0.08 : 0));
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const v = 0.24 + (blot[i] - 0.5) * 0.12 + (rand() - 0.5) * 0.22 + streak[x];
      const c = Math.round(Math.max(0, Math.min(1, v)) * 255);
      img.data[i * 4] = c;
      img.data[i * 4 + 1] = c;
      img.data[i * 4 + 2] = c;
      img.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

export function toTexture(
  canvas: HTMLCanvasElement,
  opts: { repeat?: boolean; anisotropy?: number; mipmaps?: boolean } = {}
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.generateMipmaps = opts.mipmaps ?? true;
  texture.minFilter = texture.generateMipmaps
    ? THREE.LinearMipmapLinearFilter
    : THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = opts.anisotropy ?? 4;
  if (opts.repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
  }
  texture.needsUpdate = true;
  return texture;
}
