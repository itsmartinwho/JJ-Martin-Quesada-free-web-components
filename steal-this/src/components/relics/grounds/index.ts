import type * as THREE from "three";
import { sceneDisplay } from "@/scene/fonts";
import { randomDirection } from "./direction";
import { eclipseGround } from "./eclipse";
import { essayGround } from "./essay";
import type { Ground } from "./types";

export type { Ground, GroundEstimate, GroundFrame } from "./types";

export type GroundKind = "eclipse" | "void" | "fusion";

export const GROUNDS: GroundKind[] = ["eclipse", "void", "fusion"];

/** The page's ground and the direction's seed, from the URL: `?ground=` and `?seed=`. */
export function groundFromUrl(search: string): { kind: GroundKind; seed: number } {
  const params = new URLSearchParams(search);
  const asked = params.get("ground");
  const kind = (GROUNDS as string[]).includes(asked ?? "") ? (asked as GroundKind) : "fusion";
  const seed = Number(params.get("seed"));
  return { kind, seed: Number.isInteger(seed) && seed > 0 ? seed : 1 + Math.floor(Math.random() * 9999) };
}

/**
 * Create the ground synchronously so the live eclipse renders on the very
 * first frame without blocking on webfont download. The essay overlays (wall,
 * plates, knot) paint once Unbounded has loaded.
 */
export function makeGround(renderer: THREE.WebGLRenderer, kind: GroundKind, seed: number, words: string[], coarse: boolean): Ground {
  if (kind === "eclipse") return eclipseGround(renderer, coarse);
  const family = sceneDisplay.style.fontFamily;
  const direction = randomDirection(seed, kind, words);
  if (process.env.NODE_ENV !== "production") console.info(`[relics] ground ${kind}, seed ${seed}`, direction);
  const fontSpec = `900 100px ${family}`;
  const fontLoaded =
    typeof document !== "undefined" && document.fonts ? document.fonts.check(fontSpec) : true;
  const fontReady =
    !fontLoaded && typeof document !== "undefined" && document.fonts
      ? document.fonts.load(fontSpec).then(() => undefined, () => undefined)
      : undefined;
  return essayGround(renderer, { direction, words, family, coarse, fontLoaded, fontReady });
}
