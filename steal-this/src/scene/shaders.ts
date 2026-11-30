/**
 * Every colour below is written dark on purpose: the film pass multiplies
 * each pixel by roughly 1.35–4.5×, and CSS then recolours the whole canvas
 * (`exclusion` over a moving background, plus `hue-rotate`). What the
 * shaders decide is value and channel balance, not the final hue.
 */

/**
 * Plates. The depth field goes into the homogeneous coordinate rather than
 * z: below 1, the divide pushes the vertex away from the plate's origin by
 * 1/w, so a dark band in the field tears the type open around itself.
 * `uSweep.x` slides the field across the plate; `uSweep.y` is how hard it
 * bites. `uSwell` inflates the whole plate along the field instead.
 */
export const PLATE_VERT = /* glsl */ `
  uniform sampler2D uDepth;
  uniform vec2 uSweep;
  uniform float uSwell;
  uniform float uWobble;
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vUv += sin(uv.x * 6.2831 + uTime) * uWobble;
    float d = texture2D(uDepth, vec2(uv.x + uSweep.x, uv.y)).r;
    float w = mix(1.0, max(d, 0.16), uSweep.y) + uSwell * d;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, w);
  }
`;

/**
 * Fill from red, outline from green. The outline is sampled with a tiny
 * per-frame jitter so it trembles against the fill. `uWindow` scales and
 * offsets the lookup (the opening slab scrolls its type through the plate).
 */
export const PLATE_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uVisible;
  uniform vec4 uWindow;
  varying vec2 vUv;
  void main() {
    vec2 uv = vUv * uWindow.xy + uWindow.zw;
    float fill = texture2D(uMap, uv).r;
    float line = texture2D(uMap, uv + sin(uTime * 97.0) * 0.0022).g;
    vec3 ink = vec3(fill * 0.5, 0.2 + line * 0.3, 0.2);
    gl_FragColor = vec4(ink, clamp(fill + line, 0.0, 1.0) * uVisible);
  }
`;

export const BASIC_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * The quote crawling along the torus knot; one side of the tube darker.
 * `uRepeat` is how many times the strip runs along the tube.
 */
export const KNOT_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uCrawl;
  uniform float uRepeat;
  uniform float uVisible;
  varying vec2 vUv;
  void main() {
    vec2 uv = vec2(vUv.x * uRepeat + uCrawl, vUv.y);
    float fill = texture2D(uMap, uv).r;
    float line = texture2D(uMap, uv + sin(uTime * 97.0) * 0.0022).g;
    float side = 0.2 + 0.6 * vUv.y;
    vec3 ink = vec3(fill * 0.6 * side, 0.15 + line * 0.12, fill * 0.1);
    gl_FragColor = vec4(ink, clamp(fill * 0.9 + line * 0.5, 0.0, 1.0) * uVisible);
  }
`;

/**
 * A wobbling window onto a long dashed-outline strip, sliding as it plays.
 * `uScale` is the fraction of the strip the plane shows at once, set so the
 * type keeps its proportions.
 */
export const STRIP_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uSlide;
  uniform float uScale;
  uniform float uVisible;
  varying vec2 vUv;
  void main() {
    float wobble = sin(vUv.x * 11.0 + uTime * 0.2) * 0.015;
    vec2 uv = vec2(vUv.x * uScale + wobble + uSlide, vUv.y);
    float dash = texture2D(uMap, uv).r;
    vec3 ink = vec3(0.06 + 0.45 * max(0.0, sin(uTime)), 0.4, 0.2);
    gl_FragColor = vec4(ink, dash * uVisible);
  }
`;

/**
 * The wordmark wall. Columns of tiles run in opposite directions, and the
 * tint drifts across the wall with time.
 */
export const WALL_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uCols;
  uniform float uRows;
  varying vec2 vUv;
  void main() {
    vec2 uv = vec2(vUv.x * uCols, vUv.y * uRows * 2.0);
    float lane = mod(floor(uv.x), 2.0) - 0.5;
    uv.y -= lane * uTime;
    float a = texture2D(uMap, uv).a;
    vec3 ink = vec3(
      0.5 + cos(uv.x * 0.1 + uTime) * 0.2,
      0.3,
      0.5 + sin(uv.x * 0.1 + uTime) * 0.2
    );
    gl_FragColor = vec4(ink, a * 0.22);
  }
`;

/** Iris: fibres from the map in red, a slow green swell, a hot rim. */
export const IRIS_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec4 t = texture2D(uMap, vUv);
    float g = (1.3 + sin(vUv.x * 6.2831 + uTime) + cos(vUv.y * 6.2831 + uTime)) * 0.1;
    float rim = pow(distance(vUv, vec2(0.25, 0.5)) * 1.35, 6.0);
    gl_FragColor = vec4(t.r * 0.5 + rim, g + t.g * 0.15 + rim, 0.2 + rim * 0.4, 1.0);
  }
`;
