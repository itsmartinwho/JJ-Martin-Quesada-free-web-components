import { mulberry32 } from "@/scene/textures";

/*
 * A direction: every variable the essays' scene system is made of, drawn at
 * random from a seed. The essays' own scene (components/article/scene) has
 * one fixed setting of each; here they are all dice. Two tables of ranges:
 * the void (the system on its own, as loud as the essays are) and the
 * fusion (the same system laid over the eclipse, held to its dark vermilion:
 * slow, deep colours, a touch of hue toward crimson, grain and trails, a few
 * faint plates, and no knot: JJ found the relics' names crawling a knot
 * clutter, and the orange end of the hue a step away from the page's dark red).
 */

export type GroundMode = "void" | "fusion";

export interface Direction {
  seed: number;
  mode: GroundMode;
  fov: number;
  /** The essays' bloom (UnrealBloomPass), film pass gain and afterimage damp. */
  bloom: { strength: number; radius: number; threshold: number };
  film: number;
  trail: number;
  /** The colour system: the canvas is `exclusion` over a background whose
      channels are rectified sines of the scroll (in screens), each with a
      rate, a phase and an amplitude; and a hue rotation, another sine. */
  palette: { base: [number, number, number]; amp: [number, number, number]; rate: [number, number, number]; phase: [number, number, number]; hueBase: number; hueRate: number; hueAmp: number; huePhase: number };
  /** Photocopier grain laid over, lighten, at this opacity. */
  grain: number;
  lights: { warm: [number, number]; cool: [number, number]; sun: [number, number] };
  wall: { word: string; cols: number; speed: number; alpha: number } | null;
  eyes: { count: number; size: number; shell: number; speed: number; glow: number };
  plates: { alpha: number; kinds: ("fray" | "mirror" | "shatter")[]; depth: number; sweep: number; wobble: number };
  knot: { scale: number; repeat: number; crawl: number } | null;
}

const pick = <T>(rand: () => number, items: T[]) => items[Math.floor(rand() * items.length) % items.length];
const between = (rand: () => number, lo: number, hi: number) => lo + rand() * (hi - lo);
const hue = (h: number, s: number, l: number) => {
  // HSL → packed RGB, for the lights.
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return (Math.round(f(0) * 255) << 16) | (Math.round(f(8) * 255) << 8) | Math.round(f(4) * 255);
};

export function randomDirection(seed: number, mode: GroundMode, words: string[]): Direction {
  const rand = mulberry32(seed);
  const r = (lo: number, hi: number) => between(rand, lo, hi);
  const kinds: ("fray" | "mirror" | "shatter")[] = ["fray", "mirror", "shatter"];
  if (mode === "void") {
    const eyeCount = pick(rand, [0, 1, 1, 1, 2, 2, 2, 3]);
    return {
      seed,
      mode,
      fov: r(42, 66),
      bloom: { strength: r(0.2, 0.9), radius: r(0.6, 2.4), threshold: r(0.15, 0.5) },
      film: r(1.2, 4),
      trail: r(0.72, 0.95),
      palette: {
        base: [r(0, 0.1), r(0, 0.1), r(0, 0.1)],
        amp: [r(0.15, 0.45), r(0.2, 0.65), r(0.2, 0.65)],
        rate: [r(1.2, 3.5), r(1.2, 3.5), r(1.2, 3.5)],
        phase: [r(0, 6.283), r(0, 6.283), r(0, 6.283)],
        hueBase: 0,
        hueRate: r(1.5, 4),
        hueAmp: r(1.6, 6.283),
        huePhase: r(0, 6.283),
      },
      grain: r(0.1, 0.36),
      lights: { warm: [hue(r(0, 60), 0.9, 0.7), r(12, 40)], cool: [hue(r(180, 290), 0.9, 0.7), r(8, 30)], sun: [hue(r(40, 70), 1, 0.6), r(0.4, 1.6)] },
      wall: rand() < 0.85 ? { word: pick(rand, ["STEAL THIS", pick(rand, words)]), cols: Math.round(r(9, 30)), speed: r(0.3, 1.3), alpha: r(0.1, 0.3) } : null,
      eyes: { count: eyeCount, size: r(0.5, 1.7), shell: r(0.35, 0.8), speed: r(0.5, 1.6), glow: r(0.4, 2) },
      plates: { alpha: r(0.6, 1), kinds: words.map(() => pick(rand, kinds)), depth: r(-4, -0.5), sweep: r(0.6, 1), wobble: r(0, 0.02) },
      knot: rand() < 0.6 ? { scale: r(0.5, 1.2), repeat: r(1, 2.5), crawl: r(0.05, 0.2) } : null,
    };
  }
  const eyeCount = pick(rand, [0, 0, 0, 0, 0, 0, 0, 1, 1, 2]);
  return {
    seed,
    mode,
    fov: r(46, 60),
    bloom: { strength: r(0.1, 0.35), radius: r(0.5, 1.6), threshold: r(0.35, 0.65) },
    film: r(0.35, 1.1),
    trail: r(0.78, 0.94),
    palette: {
      // Oxblood, never leaving the vermilion's family: the hue turns a few
      // degrees toward crimson and back, never toward orange (hueBase holds
      // its swing at or under zero).
      base: [r(0.05, 0.14), r(0.006, 0.02), r(0.008, 0.03)],
      amp: [r(0.03, 0.1), r(0.003, 0.012), r(0, 0.02)],
      rate: [r(0.5, 1.4), r(0.5, 1.4), r(0.5, 1.4)],
      phase: [r(0, 6.283), r(0, 6.283), r(0, 6.283)],
      hueBase: -1,
      hueRate: r(0.5, 1.6),
      hueAmp: r(0.04, 0.12),
      huePhase: r(0, 6.283),
    },
    grain: r(0.05, 0.16),
    lights: { warm: [hue(r(2, 14), 0.9, 0.6), r(10, 30)], cool: [hue(r(340, 380) % 360, 0.6, 0.5), r(4, 14)], sun: [hue(r(14, 26), 1, 0.55), r(0.3, 1)] },
    wall: rand() < 0.7 ? { word: "STEAL THIS", cols: Math.round(r(12, 28)), speed: r(0.15, 0.6), alpha: r(0.035, 0.1) } : null,
    eyes: { count: eyeCount, size: r(0.4, 0.9), shell: r(0.25, 0.5), speed: r(0.4, 1), glow: r(0.3, 1) },
    // Expressive optical depth-warp on the background 3D artwork plates (smooth transitions, never noisy static).
    plates: { alpha: r(0.22, 0.42), kinds: words.map(() => pick(rand, kinds)), depth: r(-5, -2), sweep: r(0.58, 0.88), wobble: r(0.004, 0.012) },
    knot: null,
  };
}
