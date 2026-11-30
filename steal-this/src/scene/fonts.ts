import { Martian_Mono, Unbounded } from "next/font/google";

/**
 * The scene's own type, separate from the site's. Unbounded is drawn into
 * canvases (the quote plates, the wallpaper tile), so the engine waits on
 * `document.fonts.load` before it paints a plate; Martian Mono is the HUD,
 * set condensed through its width axis.
 */
export const sceneDisplay = Unbounded({
  subsets: ["latin", "latin-ext"],
  weight: ["900"],
  display: "block",
  preload: false,
});

export const sceneMono = Martian_Mono({
  subsets: ["latin", "latin-ext"],
  axes: ["wdth"],
  display: "swap",
  preload: false,
});
