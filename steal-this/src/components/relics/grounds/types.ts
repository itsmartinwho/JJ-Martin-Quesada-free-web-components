import type * as THREE from "three";


/**
 * The ground behind /steal-this: whatever is drawn under the relics, into a
 * texture of its own each frame, which the ground layer (groundLayer.ts)
 * presents on a small canvas of its own, fixed behind the page, under the
 * relics' canvas. Three grounds exist — the eclipse (landscape.ts), the void
 * (the essays' scene system, randomized) and the fusion of the two
 * (grounds/index.ts) — and `?ground=` picks one.
 */
export interface GroundFrame {
  /** Seconds. */
  t: number;
  dt: number;
  /** Scroll through the page, 0..1. */
  prog: number;
  /** Scroll in screens (the essays' scene measures its colour in these). */
  screens: number;
  /** How far the page moved this frame, in screens. */
  delta: number;
  /** The pointer, -1..1 each way, y down. */
  look: THREE.Vector2;
}

/**
 * A low estimate of what a ground puts under the relics, for the relic
 * layer's composite (relicLayer.ts): whether the eclipse landscape is in it
 * (and its galaxy), a gain the ground's film puts on it at least, and the
 * essays' background it is excluded against (the live vector, so it follows
 * the scroll) and the hue turn after it (live too). Everything a ground
 * adds beyond these only adds light (the essays' bloom, grain and trails,
 * the glare), so leaving it out errs dark, which is the safe side.
 */
export interface GroundEstimate {
  landscape: boolean;
  galaxy: number;
  gain: number;
  background: THREE.Vector3;
  hue: { value: number };
}

export interface Ground {
  /** Compile the ground's shaders off the main thread; resolves when it can
      be drawn without the page waiting on the GPU's compiler (which, on
      Windows's Direct3D, takes the landscape's shader a long moment). */
  compile(): Promise<unknown>;
  /** Draw this frame's ground; the texture to lay behind the relics. */
  render(frame: GroundFrame): THREE.Texture;
  /** The ground canvas's CSS size; the ground picks its own density. */
  resize(width: number, height: number): void;
  /** That density, pixels to a CSS px: the ground canvas is drawn at it, so
      the texture lands on it pixel for pixel. */
  readonly scale: number;
  /** A share of that density to draw at from now on (the governor's, on a
      slow GPU); `resize` must follow it. */
  setQuality(share: number): void;
  /** Scale the ground's colours by this as it is presented (the essays'
      grounds were made for a frame that bloomed: a bright one was dimmed so
      it would not bloom all over, and keeps the same tones). */
  readonly dim: number;
  readonly estimate: GroundEstimate;
  dispose(): void;
}
