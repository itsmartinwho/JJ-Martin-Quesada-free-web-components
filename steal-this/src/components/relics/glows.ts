import * as THREE from "three";

/*
 * The relics' halos, as both of /steal-this's layers know them. Each relic
 * but the eye has a wide, soft vermilion halo behind it; scene.ts works out
 * each frame where the camera would put it (a centre and a radius in CSS px
 * from the screen's top left, and its light, linear) and hands the same
 * list to both layers in the same frame. The ground layer adds the halos to
 * the ground in linear light (groundLayer.ts); the relic layer, knowing
 * exactly what halo lies under each of its pixels, lays its own light over
 * it so the two add as they would in one frame (relicLayer.ts).
 *
 * `GLOW_PARS` is the GLSL both use: `glowsAt(px)` is the halos' light at a
 * point, px in CSS px from the screen's left and top, through the kit's
 * glow texture's profile (kit.ts glowTexture).
 */

/** Halos the layers hold at once. */
export const GLOWS = 8;

/** One halo: where it is on the screen (CSS px, from the top left), its radius, and its light. */
export interface Glow {
  x: number;
  y: number;
  r: number;
  light: THREE.Color;
}

export const GLOW_PARS = /* glsl */ `
  #define GLOWS ${GLOWS}
  uniform int uGlowCount;
  // Centre x, y (CSS px from the screen's left and top) and radius (CSS px).
  uniform vec3 uGlowAt[GLOWS];
  // Linear colour × opacity.
  uniform vec3 uGlowLight[GLOWS];
  // The kit's glow texture: 1 at the middle, 0.55 at 18% of the radius,
  // 0.16 at 45%, 0 at the rim.
  float glowProfile(float r) {
    return r < 0.18 ? mix(1.0, 0.55, r / 0.18) : r < 0.45 ? mix(0.55, 0.16, (r - 0.18) / 0.27) : mix(0.16, 0.0, clamp((r - 0.45) / 0.55, 0.0, 1.0));
  }
  vec3 glowsAt(vec2 px) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < GLOWS; i++) {
      if (i >= uGlowCount) break;
      sum += uGlowLight[i] * glowProfile(length(px - uGlowAt[i].xy) / uGlowAt[i].z);
    }
    return sum;
  }`;

export function makeGlowUniforms() {
  return {
    uGlowCount: { value: 0 },
    uGlowAt: { value: Array.from({ length: GLOWS }, () => new THREE.Vector3(0, 0, 1)) },
    uGlowLight: { value: Array.from({ length: GLOWS }, () => new THREE.Vector3()) },
  };
}

export type GlowUniforms = ReturnType<typeof makeGlowUniforms>;

/** Put the first `count` of `list` in the uniforms: the largest eight, if
    there are more (the list is reordered, in place). */
export function fillGlows(u: GlowUniforms, list: Glow[], count: number) {
  if (count > GLOWS) {
    for (let i = 1; i < count; i++) {
      const g = list[i];
      let j = i - 1;
      while (j >= 0 && list[j].r < g.r) {
        list[j + 1] = list[j];
        j--;
      }
      list[j + 1] = g;
    }
  }
  const n = Math.min(GLOWS, count);
  u.uGlowCount.value = n;
  for (let i = 0; i < n; i++) {
    const g = list[i];
    u.uGlowAt.value[i].set(g.x, g.y, Math.max(1e-3, g.r));
    u.uGlowLight.value[i].set(g.light.r, g.light.g, g.light.b);
  }
}
