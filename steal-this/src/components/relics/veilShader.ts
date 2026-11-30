/*
 * The Veil: /steal-this's smoke type, as a fragment shader (GLSL ES 1, so it
 * runs as it is under three.js or a bare WebGL context). It reads a mask (red
 * where the letterform is, `uText`, `uTextPx` its size in pixels) and sets it
 * in warm bone marbled by rising smoke, wisps of ember pulled up off it and a
 * dark shadow under it. `vUv` is the mask's own 0–1; `vWorldPx` where the
 * pixel is in CSS px (the smoke is one field over the page); `uVeil` fades it
 * in, `uEngaged` steadies and brightens it.
 *
 * Its own module, without three.js, so the entry titles (veilTitles.ts, on
 * the relics' canvas) and the music's mark (veilMark.ts, a small canvas of
 * its own) set the same type.
 */

export const VEIL_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uText;
  uniform vec2 uTextPx;
  uniform float uTime;
  uniform float uVeil;
  uniform float uEngaged;
  uniform float uSeed;
  varying vec2 vUv;
  varying vec2 vWorldPx;

  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  // Stretched upright rising smoke field (echoing smokeField.ts's rising convection).
  float smokeField(vec2 wp, float t) {
    vec2 q = vec2(wp.x * 0.0042, wp.y * 0.0022 + t * 0.16);
    float w1 = noise(q + vec2(uSeed, 0.0));
    float w2 = noise(q * 2.15 + vec2(w1 * 1.4 - t * 0.05, t * 0.11 + 3.7));
    float w3 = noise(q * 4.2 + vec2(-w2 * 1.1, t * 0.19 + 9.2));
    return clamp(w1 * 0.5 + w2 * 0.34 + w3 * 0.16, 0.0, 1.0);
  }

  float sampleMask(vec2 uv) {
    if (uv.x <= 0.001 || uv.x >= 0.999 || uv.y <= 0.001 || uv.y >= 0.999) return 0.0;
    return texture2D(uText, uv).r;
  }

  // 8-tap ring + center optical scatter (matching smokeGL.ts).
  float scatterMask(vec2 uv, float rPx) {
    vec2 d = rPx / uTextPx;
    float c = sampleMask(uv) * 0.24;
    float s = 0.0;
    s += sampleMask(uv + vec2( d.x,  0.0));
    s += sampleMask(uv + vec2(-d.x,  0.0));
    s += sampleMask(uv + vec2( 0.0,  d.y));
    s += sampleMask(uv + vec2( 0.0, -d.y));
    vec2 diag = d * 0.70710678;
    s += sampleMask(uv + vec2( diag.x,  diag.y));
    s += sampleMask(uv + vec2(-diag.x,  diag.y));
    s += sampleMask(uv + vec2( diag.x, -diag.y));
    s += sampleMask(uv + vec2(-diag.x, -diag.y));
    return c + s * 0.095;
  }

  // Directional upward long-exposure wisp pulled off letterforms along rising currents.
  float risingWisp(vec2 uv, vec2 driftPx) {
    float acc = 0.0;
    acc += scatterMask(uv - driftPx * 0.28 / uTextPx, 2.6) * 0.36;
    acc += scatterMask(uv - driftPx * 0.62 / uTextPx, 5.2) * 0.28;
    acc += scatterMask(uv - driftPx * 1.05 / uTextPx, 8.6) * 0.22;
    acc += scatterMask(uv - driftPx * 1.55 / uTextPx, 12.0) * 0.14;
    return acc;
  }

  void main() {
    if (uVeil <= 0.001) discard;
    // Live rising convection gradient & foreground current (as in Hero smokeGL.ts).
    float sC = smokeField(vWorldPx, uTime);
    float sR = smokeField(vWorldPx + vec2(26.0, 0.0), uTime);
    float sT = smokeField(vWorldPx + vec2(0.0, -26.0), uTime);
    vec2 smokeFlow = vec2(sR - sC, sT - sC);
    float fore = smokeField(vWorldPx + vec2(32.0 * sin(uTime * 0.22 + vWorldPx.y * 0.004), 48.0), uTime * 1.15);
    float crossS = smokeField(vWorldPx + vec2(110.0 + 24.0 * cos(uTime * 0.15), -24.0), uTime * 0.85);

    float emberLocal = smoothstep(0.28, 0.78, sC);
    float emberDeep = smoothstep(0.32, 0.82, max(sC, fore * 0.94));
    float flame = smoothstep(0.56, 0.90, max(sC, fore)) + uEngaged * 0.32;
    float flowMag = clamp(length(smokeFlow) * 5.2, 0.0, 1.0);
    float veilDensity = clamp(
      smoothstep(0.34, 0.82, fore) * 0.62 +
      smoothstep(0.38, 0.86, crossS) * 0.28 +
      flowMag * 0.22,
      0.0,
      1.0
    );

    // Liquid heat-haze advection: subtle organic breathing/wavering along rising currents.
    vec2 shimmerPx = vec2(
      smokeFlow.x * 20.0 + (fore - sC) * 7.0,
      smokeFlow.y * 28.0 + (emberDeep - 0.35) * 6.5
    ) * (0.45 + 0.65 * emberDeep + 0.4 * flowMag);
    // Keep crisp legibility on hover while intensifying ember glow.
    shimmerPx *= (1.0 - uEngaged * 0.35);
    vec2 textUV = vUv + shimmerPx / uTextPx;

    float sharp = sampleMask(textUV);
    float scatterAmt = clamp(veilDensity * 0.65 + flowMag * 0.32, 0.0, 1.0) * (1.0 - uEngaged * 0.35);
    float mid = scatterMask(textUV, 1.6 + scatterAmt * 3.8);
    float wide = scatterMask(textUV, 6.0 + scatterAmt * 7.5);
    vec2 wispDrift = vec2(smokeFlow.x * 22.0 + (crossS - 0.45) * 7.0, 12.0 + 19.0 * (emberDeep + flowMag * 0.5 + uEngaged * 0.35));
    float wisp = risingWisp(textUV, wispDrift);

    float glyph = mix(sharp, mid, clamp(scatterAmt * 0.46, 0.0, 0.52));

    // Early out outside any glow/wisp/shadow footprint.
    if (glyph < 0.002 && wide < 0.003 && wisp < 0.003) discard;

    // 1. Subtle dark displacement shadow so bone type reads effortlessly over the bright corona.
    float shadowA = clamp(wide * 0.72 + sharp * 0.25, 0.0, 1.0) * 0.58 * uVeil;
    vec3 outRgb = vec3(0.015, 0.007, 0.006) * shadowA;
    float outA = shadowA;

    // 2. Rising smoky ember wisps bleeding upward off the letterforms.
    vec3 trailCol = mix(
      vec3(0.68, 0.25, 0.16),
      vec3(1.0, 0.50, 0.28),
      clamp(emberLocal * 0.55 + flame * 0.65, 0.0, 1.0)
    );
    float trailAmt = clamp(wisp - sharp * 0.42, 0.0, 1.0) * (0.28 + 0.42 * emberDeep + 0.34 * flame) * uVeil;
    outRgb += trailCol * trailAmt;
    outA = max(outA, clamp(trailAmt * 0.88, 0.0, 1.0));

    // 3. Luminous ember scatter halo around lit letterforms.
    vec3 haloCol = mix(vec3(0.54, 0.18, 0.11), vec3(1.0, 0.52, 0.30), clamp(emberLocal * 0.6 + flame * 0.65, 0.0, 1.0));
    float haloAmt = wide * (0.14 + 0.30 * emberLocal + 0.32 * flame) * uVeil;
    outRgb += haloCol * haloAmt;
    outA = max(outA, clamp(haloAmt * 0.78, 0.0, 1.0));

    // 4. Chiaroscuro letter body: luminous warm bone & ember-bone marbled by rising smoke.
    if (glyph > 0.002) {
      vec3 abyssInk = vec3(0.86, 0.80, 0.76);
      vec3 boneInk = vec3(1.0, 0.95, 0.90);
      vec3 emberInk = vec3(1.0, 0.84, 0.70);
      float lit = clamp(emberLocal * 0.78 + flowMag * 0.32 + flame * 0.45 + uEngaged * 0.35, 0.0, 1.0);
      vec3 ink = mix(abyssInk, boneInk, smoothstep(0.04, 0.82, lit));
      ink = mix(ink, emberInk, clamp(flame * 0.58 + emberLocal * veilDensity * 0.28, 0.0, 1.0));
      float foreCut = mix(1.0, 0.78, smoothstep(0.24, 0.92, veilDensity) * (1.0 - uEngaged * 0.55));
      float bodyA = clamp(glyph * mix(0.84, 0.99, lit) * foreCut * uVeil, 0.0, 0.99);
      outRgb = ink * bodyA + outRgb * (1.0 - bodyA);
      outA = bodyA + outA * (1.0 - bodyA);
      float frontWisp = smoothstep(0.42, 0.86, fore) * veilDensity * glyph * (0.22 + 0.16 * flame) * uVeil;
      outRgb += vec3(1.0, 0.46, 0.24) * frontWisp;
    }

    // Clamp premultiplied RGB <= alpha so browser compositing stays valid.
    float finalA = clamp(max(outA, max(outRgb.r, max(outRgb.g, outRgb.b))), 0.0, 1.0);
    gl_FragColor = vec4(min(outRgb, vec3(finalA)), finalA);
  }`;
