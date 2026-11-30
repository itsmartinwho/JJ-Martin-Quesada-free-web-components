/*
 * The landscape behind /steal-this, as one fragment shader: rugged textured
 * volcanic mountain ranges, classical ruins (a stepped Tower of Babel citadel
 * standing on the middle ridge),
 * and a subtle two-ring celestial clockwork orrery around the living solar eclipse.
 *
 * The sun is rendered like close-up solar observatory footage: boiling
 * turbulent granulation on the sunlit crescent, limb darkening, and arching
 * magnetic plasma prominences / gas plumes rising and falling along curved
 * coronal loops off the limb. The moon carries faint cratered earthshine and
 * a rough limb that breaks the closing crescent into Baily's beads and a
 * diamond ring before totality unleashes fibrous streaming corona filaments.
 */

export const LANDSCAPE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const LANDSCAPE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec2 uRes;
uniform float uTime;
uniform float uProg;
uniform vec2 uLook;
uniform float uGalaxy;
uniform float uDecor;

const vec3 NIGHT = vec3(0.015, 0.009, 0.009);
const vec3 OXBLOOD = vec3(0.227, 0.059, 0.039);
const vec3 EMBER = vec3(0.353, 0.055, 0.024);
const vec3 VERMILION = vec3(1.0, 0.318, 0.141);
const vec3 HOT = vec3(1.0, 0.87, 0.74);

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

float fbm3(vec2 p) {
  float v = 0.54 * noise(p);
  p = p * 2.05 + 17.1;
  v += 0.28 * noise(p);
  p = p * 2.05 + 17.1;
  v += 0.15 * noise(p);
  return v;
}

// Jagged eroded alpine massif ridge: breaks up broad pyramid slopes into craggy
// sub-peaks, ledges, and jagged basalt teeth.
float alpineRidge(float x, float seed) {
  float warp = (noise(vec2(x * 0.85, seed + 2.3)) - 0.5) * 0.85;
  vec2 p = vec2(x * 1.15 + warp, seed);
  float v = 0.0;
  float a = 0.48;
  float weight = 1.0;
  for (int i = 0; i < 4; i++) {
    float n = max(0.0, 1.0 - abs(noise(p) * 2.0 - 1.0));
    float shaped = n * n * (0.55 + 0.45 * weight);
    weight = clamp(n * 1.35, 0.3, 1.0);
    v += a * shaped;
    p = p * 2.42 + vec2(4.3, 2.7);
    a *= 0.56;
  }
  // Fine rocky serration along the ridgeline.
  v += 0.045 * (noise(vec2(x * 18.0 + warp * 4.0, seed + 11.0)) - 0.5);
  return v;
}

// 2D ridged rock facet texture for internal cliff spurs & strata.
float rockRelief(vec2 p) {
  float n1 = 1.0 - abs(noise(p) * 2.0 - 1.0);
  float n2 = 1.0 - abs(noise(p * 2.3 + vec2(4.1, 2.7)) * 2.0 - 1.0);
  float n3 = noise(p * 5.2 + vec2(9.3, 1.4));
  return n1 * n1 * 0.52 + n2 * n2 * 0.30 + n3 * 0.18;
}

const float HORIZON = 0.33;
const float WATER = 0.15;

float bite() {
  return 1.0 - smoothstep(0.0, 0.74, uProg);
}

struct Sky {
  vec2 sun;
  float r;
  vec2 moon;
};

Sky skyAt(float ar) {
  Sky s;
  float big = min(1.0, ar * 1.35);
  s.r = 0.27 * big;
  s.sun = vec2(0.16 * min(ar, 1.6) * big, HORIZON + 0.1 + 0.06 * (1.0 - big));
  vec2 away = normalize(vec2(-0.78, 0.5));
  s.moon = s.sun + away * s.r * (0.12 + 0.58 * bite());
  return s;
}

/* ── Exact 2D Signed Distance Primitives for Architectural Ruins ─────────── */

float sdBox2(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// Exact C1-continuous semicircular Roman arch opening:
// flat sill at p.y = 0, vertical jambs up to springH, semicircular vault of radius halfW above.
float sdRomanArch(vec2 p, float halfW, float springH) {
  float dArch = (p.y > springH)
    ? length(vec2(p.x, p.y - springH)) - halfW
    : abs(p.x) - halfW;
  return max(dArch, -p.y);
}

// Evaluates the stepped Tower of Babel ruin standing on the middle ridge (Range 1),
// in the clear sky left of the clockwork rings. Returns vec4(rgb, coverage), anti-aliased.
vec4 evalBabelRuin(vec2 p, float ar, float drift, Sky s, float total, float pxAa) {
  const float S = 1.45;
  float par1 = drift * (0.17 / 1.26);
  float bx = -0.26 * min(ar, 1.55) - par1;
  // Seat it on the Range 1 crest at its centre, sunk a little so the ridge hides its footing.
  float ridgeX = bx * 1.26 + drift * 0.17 + 13.7;
  float baseH = (HORIZON + 0.02 - 0.068) + 0.272 * (alpineRidge(ridgeX, 5.3) * 1.65 - 0.38) - 0.03;
  vec2 q = (p - vec2(bx, baseH)) / S;
  pxAa /= S;

  if (abs(q.x) > 0.095 || q.y < -0.05 || q.y > 0.195) return vec4(0.0);

  float dTower = 1e5;
  float dCornice = 1e5;
  float dArchMin = 1e5;
  float activeHalfW = 0.078;

  // 6 diminishing cylindrical/conical tiers with ascending helical ramp cornices
  // and Bruegel-inspired stepped unfinished crown on the upper tiers.
  float yBot = -0.045;
  for (int k = 0; k < 6; k++) {
    float fk = float(k);
    float tierH = 0.034 - fk * 0.0022;
    float y0 = (k == 0) ? -0.045 : yBot;
    float y1 = (k == 0) ? 0.034 : yBot + tierH;
    float wBase = 0.078 - fk * 0.0102;

    // Asymmetric stepped ruin bounds on upper tiers (clean masonry blocks, never random noise).
    float leftX = -wBase;
    float rightX = wBase;
    if (k == 3) {
      rightX = wBase * 0.72;
    } else if (k == 4) {
      leftX = -wBase * 0.68;
      rightX = wBase * 0.56;
    } else if (k == 5) {
      leftX = -wBase * 0.48;
      rightX = wBase * 0.28;
    }

    float midX = 0.5 * (leftX + rightX);
    float halfSpan = 0.5 * (rightX - leftX);
    // Gentle classical conical batter (walls lean slightly inward as they rise)
    // plus subtle helical ramp slope along the tier top.
    float rampSlope = (k < 5 ? (k == 1 || k == 3 ? -0.045 : 0.045) : 0.0) * (q.x - midX);
    float localT = clamp((q.y - max(0.0, y0)) / max(0.005, tierH), 0.0, 1.0);
    float batter = localT * 0.0024;
    float tierTop = y1 + rampSlope;
    // Stepped secondary ruin shelf on tiers 3..5
    if (k == 3 && q.x > wBase * 0.32) tierTop -= tierH * 0.36;
    if (k == 4 && q.x < -wBase * 0.22) tierTop -= tierH * 0.42;
    if (k == 5 && q.x > -wBase * 0.04) tierTop -= tierH * 0.38;

    float halfH = 0.5 * (tierTop - y0);
    float cy = 0.5 * (tierTop + y0);
    float dTier = sdBox2(vec2(q.x - midX, q.y - cy), vec2(max(0.004, halfSpan - batter), max(0.004, halfH)));
    if (q.y >= y0 - 0.002 && q.y <= tierTop + 0.004) {
      activeHalfW = wBase;
    }
    dTower = min(dTower, dTier);

    // Projecting helical ramp cornice band along intact top edges
    if (k < 5) {
      float dLedge = sdBox2(
        vec2(q.x - midX, q.y - (tierTop - 0.0014)),
        vec2(max(0.003, halfSpan - batter + 0.0022), 0.0014)
      );
      dCornice = min(dCornice, dLedge);
      dTower = min(dTower, dLedge);
    }

    // Clean semicircular Roman colonnade arches recessed / pierced through each tier
    float sillY = max(0.003, y0) + tierH * 0.17;
    if (q.y > sillY - 0.004 && q.y < tierTop - 0.003) {
      float cols = 8.0 - fk;
      float pitch = (2.0 * wBase * 0.86) / cols;
      float cellIdx = floor(q.x / pitch + 0.5);
      float cx = cellIdx * pitch;
      float archHW = pitch * 0.27;
      float spring = tierH * 0.30;
      float archPeak = sillY + spring + archHW;
      // Only carve complete arches that sit cleanly inside intact masonry margins
      if (cx - archHW > leftX + 0.0045 && cx + archHW < rightX - 0.0045 && archPeak < tierTop - 0.0042) {
        float da = sdRomanArch(vec2(q.x - cx, q.y - sillY), archHW, spring);
        dArchMin = min(dArchMin, da);
      }
    }

    yBot += tierH;
  }

  float dSolid = max(dTower, -dArchMin);
  float alpha = smoothstep(pxAa, -pxAa, dSolid);
  if (alpha <= 0.001) return vec4(0.0);

  // Smooth 3D cylindrical drum shading + subtle horizontal ashlar masonry courses (zero noise)
  float cyl = clamp(0.5 + 0.5 * (q.x / max(0.015, activeHalfW)), 0.0, 1.0);
  float courses = 0.92 + 0.08 * sin(q.y * 920.0);
  vec3 masonry = mix(NIGHT * 0.78, OXBLOOD * 0.28, cyl * cyl) * courses;

  // Subtle highlight along helical ramp cornices
  float onCornice = smoothstep(pxAa * 1.6, 0.0, abs(dCornice));
  masonry += mix(EMBER, VERMILION, 0.4) * onCornice * (0.16 + 0.22 * cyl);

  // Crisp 1.3px warm eclipse rim-light ONLY on sun-facing right walls & sun-facing arch reveals
  float rightEdge = smoothstep(pxAa * 2.2, 0.0, abs(dTower)) * smoothstep(0.15, 0.75, cyl);
  float archIntr = smoothstep(pxAa * 2.0, 0.0, abs(dArchMin)) * step(0.0, -dTower);
  float towardSun = exp(-abs(p.x - s.sun.x) * 1.05);
  masonry += mix(VERMILION, HOT, 0.25) * (rightEdge * 0.42 + archIntr * 0.28) * towardSun * (1.0 - total * 0.2);

  return vec4(masonry, alpha);
}

// Rising & falling solar magnetic plasma plumes (prominence loops & spicules) around the sun's limb.
vec3 solarPlumes(vec2 p, Sky s, float t, float total) {
  vec2 rel = p - s.sun;
  float d = length(rel);
  float beyond = d - s.r;
  if (beyond < -0.015 * s.r || beyond > s.r * 0.95) return vec3(0.0);

  float ang = atan(rel.y, rel.x);
  float h = max(0.0, beyond) / s.r; // 0 at limb, ~1 at max loop height

  // 1. Arching magnetic prominence loops: glowing gas rising up one footpoint,
  //    arching over the top, and cascading back down into the photosphere.
  vec3 plumeCol = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float freq = 3.0 + fi * 2.0; // 3 grand loops + 5 mid loops + 7 tight eruptive arches
    float aOff = ang * freq + fi * 2.15 + t * (0.018 - fi * 0.008);
    float loopId = floor(aOff / 6.2831853);
    float phase = fract(aOff / 6.2831853);
    float gate = smoothstep(0.28, 0.62, hash(vec2(loopId, fi * 13.7 + 4.0)));
    if (gate > 0.01) {
      float archH = (0.14 + 0.25 * hash(vec2(loopId, fi * 7.3 + 9.0))) * (1.0 - fi * 0.26);
      float cycle = 0.66 + 0.34 * sin(t * (0.28 + fi * 0.14) + loopId * 2.7);
      float targetH = sin(phase * 3.14159265) * archH * cycle;
      float distArch = abs(h - targetH);
      float flowDir = mod(fi, 2.0) < 0.5 ? 1.0 : -1.0;
      float flow = fbm3(vec2(phase * 9.0 - t * 0.30 * flowDir + loopId * 3.1, h * 30.0 - t * 0.20));
      float filament = smoothstep(0.30, 0.84, flow);
      float thickness = (0.018 + 0.028 * sin(phase * 3.14159265)) * (0.5 + 0.5 * filament) * (1.0 - fi * 0.14);
      float rope = exp(-(distArch * distArch) / (thickness * thickness));
      float thread = exp(-abs(h - targetH * (0.82 + 0.22 * flow)) / (thickness * 0.52));
      float energy = (rope * 0.72 + thread * 0.62) * filament * gate * smoothstep(0.0, 0.08, phase) * smoothstep(1.0, 0.92, phase);
      vec3 col = mix(VERMILION * 1.2, HOT, smoothstep(0.18, 0.0, h) * 0.58 + energy * 0.38);
      plumeCol += col * energy * (0.88 + 0.55 * total);
    }
  }

  // 2. Fine erupting chromospheric spicules & turbulent gas fountains hugging the limb.
  if (h < 0.24) {
    float jet = fbm3(vec2(ang * 24.0 + sin(h * 18.0 - t * 0.6) * 0.45, h * 18.0 - t * 0.55));
    float jet2 = noise(vec2(ang * 56.0 - t * 0.12, h * 34.0 - t * 0.9));
    float spicule = smoothstep(0.36, 0.85, jet * 0.68 + jet2 * 0.38) * exp(-h / 0.068);
    plumeCol += mix(VERMILION * 1.25, HOT, exp(-h / 0.025) * 0.65) * spicule * (0.78 + 0.45 * total);
  }

  return plumeCol;
}

vec3 evalSky(vec2 uv, vec2 p, float ar, Sky s, float total, float dSun, float dMoon, float aa, bool reflected) {
  float t = uTime;

  // The night sky: near-black warming to deep oxblood near the sun and horizon.
  float h = uv.y - HORIZON;
  vec3 c = mix(OXBLOOD * 0.36, NIGHT * 0.6, smoothstep(0.0, 0.36, h));
  c += OXBLOOD * 0.82 * exp(-max(0.0, dSun - s.r) * 6.8);
  c += EMBER * 0.48 * exp(-h * h * 49.0) * exp(-abs(p.x - s.sun.x) * 1.15);

  // Distant stars away from the sun.
  if (!reflected && h > 0.08) {
    vec2 sp = uv * uRes / 7.0;
    vec2 cell = floor(sp);
    float r = hash(cell);
    if (r > 0.93) {
      vec2 at = cell + 0.2 + 0.6 * vec2(hash(cell + 3.1), hash(cell + 7.7));
      float d = length(sp - at) * 7.0;
      float tw = 0.6 + 0.4 * sin(t * (0.8 + r * 2.0) + r * 40.0);
      float rNorm = (r - 0.93) / 0.07;
      float rNorm2 = rNorm * rNorm;
      float bright = (0.2 + 0.8 * rNorm2 * rNorm2) * tw * smoothstep(0.1, 0.45, h);
      bright *= smoothstep(s.r * 1.4, s.r * 3.2, dSun) * (0.45 + 0.55 * total);
      c += HOT * bright * smoothstep(1.4, 0.2, d) * 0.8;
    }
  }

  // Tilted galactic dust band (fusion ground).
  if (uGalaxy > 0.0 && !reflected && h > 0.02) {
    vec2 q = p - vec2(0.1 * ar, 0.86);
    float along = q.x * 0.94 + q.y * 0.34;
    float across = -q.x * 0.34 + q.y * 0.94;
    float clear = smoothstep(s.r * 1.1, s.r * 2.4, dSun) * smoothstep(0.02, 0.22, h);
    if (clear > 0.001 && abs(across) < 0.44) {
      float width = 0.13 + 0.07 * fbm3(vec2(along * 2.2, 1.0));
      float band = across / width;
      float body = exp(-band * band);
      if (body > 0.002) {
        float dust = fbm3(vec2(along * 4.0 + t * 0.006, across * 9.0 + 2.0));
        float lanes = smoothstep(0.38, 0.72, fbm3(vec2(along * 7.0 - t * 0.004, across * 22.0 + 5.0)));
        vec3 gal = mix(OXBLOOD * 1.5, VERMILION * 0.5, dust) * body * (0.3 + 0.7 * dust) * (1.0 - 0.65 * lanes);
        c += gal * clear * uGalaxy * (0.55 + 0.45 * total);
        vec2 gp = uv * uRes / 3.5;
        vec2 gc = floor(gp);
        float gr = hash(gc + 9.0);
        if (gr > 0.986) {
          float gd = length(gp - gc - 0.5) * 3.5;
          float gtw = 0.6 + 0.4 * sin(t * (0.5 + gr * 3.0) + gr * 50.0);
          c += HOT * body * clear * smoothstep(1.1, 0.1, gd) * gtw * 0.9 * uGalaxy;
        }
      }
    }
  }

  // Celestial Clockwork Sky: strictly centered on the eclipsed sun (no un-anchored left circle),
  // simplified to two well-separated, non-overlapping orbital rings with watchmaker degree ticks.
  if (uDecor > 0.5 && !reflected && h > -0.04) {
    vec2 relS = p - s.sun;
    float dS = length(relS);
    float px = max(1.05 / uRes.y, 0.0013);
    float fadeSky = smoothstep(-0.04, 0.14, h);
    vec3 astroSum = vec3(0.0);

    // 1. Inner tilted orbit around the eclipsed sun (1.46 * s.r) + one orbiting planetoid
    {
      float spin0 = t * 0.04;
      float tilt0 = 0.28;
      vec2 rot0 = vec2(
        relS.x * cos(tilt0) - relS.y * sin(tilt0),
        (relS.x * sin(tilt0) + relS.y * cos(tilt0)) * 1.14
      );
      float dR0 = length(rot0);
      float r0 = s.r * 1.46;
      float ringA0 = atan(rot0.y, rot0.x) + spin0;
      float seg0 = 0.5 + 0.5 * smoothstep(-0.35, 0.25, sin(ringA0 * 3.0 + 0.8));
      float line0 = exp(-abs(dR0 - r0) / (px * 1.25)) * seg0;
      vec2 bead0At = vec2(cos(spin0 * 2.2 + 0.9), sin(spin0 * 2.2 + 0.9)) * r0;
      float bead0 = exp(-length(rot0 - bead0At) / (s.r * 0.036));
      astroSum += mix(VERMILION * 1.15, HOT * 1.25, 0.45 + 0.45 * bead0) * (line0 * 0.72 + bead0 * 1.2);
    }

    // 2. Outer counter-tilted astrolabe orbit (2.06 * s.r, cleanly separated from inner orbit)
    //    carrying integrated watchmaker degree ticks & a second planetoid
    {
      float spin1 = -t * 0.024;
      float tilt1 = -0.22;
      vec2 rot1 = vec2(
        relS.x * cos(tilt1) - relS.y * sin(tilt1),
        (relS.x * sin(tilt1) + relS.y * cos(tilt1)) * 1.07
      );
      float dR1 = length(rot1);
      float r1 = s.r * 2.06;
      float ringA1 = atan(rot1.y, rot1.x) + spin1;
      float line1 = exp(-abs(dR1 - r1) / (px * 1.2));
      float subLine1 = exp(-abs(dR1 - (r1 + s.r * 0.028)) / (px * 0.85)) * 0.36;

      // Integrated 96-division degree ticks right along this outer orbit (zero extra overlapping circle)
      float ticks = 0.0;
      if (abs(dR1 - r1) < s.r * 0.075) {
        float cell = fract(ringA1 * 96.0 / 6.2831853) - 0.5;
        float arcDist = abs(cell) * (6.2831853 / 96.0) * r1;
        float major = step(0.93, cos(ringA1 * 12.0));
        float halfLen = s.r * (0.018 + 0.032 * major);
        ticks = exp(-arcDist / (px * 1.05))
          * (1.0 - smoothstep(halfLen, halfLen + px * 1.8, abs(dR1 - (r1 + halfLen * 0.35))))
          * (0.45 + 0.55 * major);
      }

      vec2 bead1At = vec2(cos(spin1 * 2.1 + 3.7), sin(spin1 * 2.1 + 3.7)) * r1;
      float bead1 = exp(-length(rot1 - bead1At) / (s.r * 0.038));
      astroSum += mix(VERMILION * 1.1, HOT * 1.25, 0.5 + 0.4 * max(ticks, bead1))
        * (line1 * 0.65 + subLine1 + ticks * 0.85 + bead1 * 1.15);
    }

    // Subtle ecliptic transit axis line through the sun/moon syzygy outside the solar disc
    vec2 axis = normalize(s.moon - s.sun);
    vec2 ortho = vec2(-axis.y, axis.x);
    float dAxis = abs(dot(relS, ortho));
    float axisMask = smoothstep(s.r * 1.18, s.r * 1.42, dS) * smoothstep(s.r * 3.1, s.r * 2.15, dS);
    astroSum += HOT * exp(-dAxis / (px * 1.05)) * axisMask * 0.42;

    c += astroSum * fadeSky;
  }

  // Fibrous coronal streamers & radial plasma filaments streaming out from behind the eclipse.
  float angle = atan(p.y - s.moon.y, p.x - s.moon.x);
  float beyond = max(0.0, dMoon - s.r);
  if (dMoon > s.r && beyond < s.r * 3.4) {
    float rNorm = beyond / s.r;
    // Domain-warped fibrous radial threads (resembling long-exposure solar corona).
    float twist = fbm3(vec2(angle * 4.0, rNorm * 2.5 - t * 0.06)) * 0.35;
    float f1 = fbm3(vec2((angle + twist * 0.18) * 5.0, rNorm * 1.6 - t * 0.05));
    float f2 = fbm3(vec2(angle * 14.0, 3.0 + rNorm * 3.0 - t * 0.08));
    float streamers = 0.45 + 0.55 * f1 + 0.42 * f2 * f2;
    float breathe = 0.93 + 0.07 * sin(t * 0.42);
    float corona = exp(-rNorm / (0.16 + 0.24 * streamers)) * (0.34 + 1.38 * total) * breathe;
    c += mix(VERMILION, HOT, exp(-rNorm / 0.055) * 0.58) * corona;
    float rn = noise(vec2(angle * 30.0 + twist * 0.4, 2.0 + rNorm * 1.4 - t * 0.04));
    float rn2 = rn * rn;
    float rays = (rn2 * rn2) * exp(-rNorm / 1.45) * (0.14 + 0.52 * total);
    c += VERMILION * rays * 0.55;
  }

  // Living solar photosphere: boiling convection granules + active filaments + limb darkening.
  float sun = smoothstep(s.r + aa, s.r - aa, dSun);
  // Subtle lunar limb crater profile so the eclipse edge feels organic, not a flat compass circle.
  float lunarEdge = (noise(vec2(angle * 28.0, 1.7)) - 0.5) * 0.004 * s.r;
  float moon = smoothstep(s.r + lunarEdge + aa, s.r + lunarEdge - aa, dMoon);
  float lit = sun * (1.0 - moon);
  if (lit > 0.0) {
    vec2 sRel = (p - s.sun) / s.r;
    float limb = clamp(dSun / s.r, 0.0, 1.0);
    // Spherical foreshortening near the limb so granules curve around the solar globe.
    float zSphere = sqrt(max(0.02, 1.0 - limb * limb));
    vec2 spUV = sRel / (0.55 + 0.45 * zSphere);
    // Churning solar convection & magnetic active regions.
    float drift = fbm3(spUV * 6.5 + vec2(t * 0.045, -t * 0.03));
    float gran = fbm3(spUV * 19.0 + drift * 2.2 + vec2(-t * 0.06, t * 0.05));
    float flare = smoothstep(0.62, 0.92, fbm3(spUV * 11.0 - drift * 1.5 + t * 0.03));
    float darkLimb = pow(zSphere, 0.52);
    vec3 plasma = mix(EMBER * 1.35, VERMILION * 1.25, smoothstep(0.15, 0.72, gran * 0.75 + darkLimb * 0.45));
    plasma = mix(plasma, HOT * 1.15, smoothstep(0.45, 0.98, darkLimb * 0.72 + gran * 0.48 + flare * 0.45));
    // Hot chromospheric rim right at the solar limb.
    plasma += VERMILION * 0.65 * smoothstep(0.84, 1.0, limb);
    c = mix(c, plasma, lit);
  }

  // Erupting solar magnetic prominence loops & chromospheric gas plumes (outside moon occlusion).
  if (moon < 0.98 && !reflected) {
    c += solarPlumes(p, s, t, total) * (1.0 - moon);
  }

  // Baily's beads & diamond ring right as totality closes.
  float closing = smoothstep(0.5, 0.74, uProg) * (1.0 - smoothstep(0.78, 0.86, uProg));
  if (closing > 0.0) {
    float edge = smoothstep(0.012, 0.0, abs(dMoon - s.r)) * sun;
    vec2 last = s.moon + normalize(s.sun - s.moon) * s.r;
    float dLast = length(p - last);
    float diamond = exp(-dLast * 60.0) * closing;
    c += HOT * (diamond * 2.6 + edge * closing * 0.65 * step(0.48, noise(vec2(angle * 42.0, 1.0))));
    c += HOT * exp(-dLast * 9.0) * closing * 0.35;
  }

  // The moon: dark rocky sphere with subtle cratered earthshine mottling (not a flat black disc).
  if (moon > 0.0) {
    vec2 mRel = (p - s.moon) / s.r;
    float mZ = sqrt(max(0.02, 1.0 - dot(mRel, mRel)));
    vec2 mUV = mRel / (0.65 + 0.35 * mZ);
    float mare = fbm3(mUV * 3.8 + vec2(2.4, 5.1));
    float craters = noise(mUV * 16.0);
    vec3 moonCol = NIGHT * (1.1 + 0.55 * mare) + OXBLOOD * (0.045 * mare + 0.025 * craters) * (0.55 + 0.45 * mZ);
    // Subtle atmospheric scatter halo hugging the lunar limb from the burning sun behind.
    float rimScatter = pow(clamp(1.0 - mZ, 0.0, 1.0), 4.2);
    moonCol += VERMILION * rimScatter * (0.14 + 0.22 * total);
    c = mix(c, moonCol, moon);
  }

  return c;
}

float rangeCrest(int i, vec2 uv, vec2 p, float ar, float drift, bool reflected, out float xOut) {
  float fi = float(i);
  float base = HORIZON + 0.02 - fi * 0.068;
  float amp = 0.34 - fi * 0.072;
  float freq = 0.68 + fi * 0.58;
  float k = 0.05 + fi * fi * 0.12;
  float x = p.x * freq + drift * k + fi * 13.7;
  xOut = x;
  if (uv.y >= base + amp * 1.48) return -10.0;
  float crest = base + amp * (alpineRidge(x, fi * 5.3) * 1.65 - 0.38);
  if (i == 1 && !reflected) {
    float sx = -0.42 * min(ar, 1.5) - drift * k / freq;
    float lean = uv.y - base;
    float one = smoothstep(0.026, 0.02, abs(p.x - sx + lean * 0.08)) * step(uv.y, base + 0.24);
    float two = smoothstep(0.022, 0.016, abs(p.x - sx - 0.075 - lean * 0.06)) * step(uv.y, base + 0.2);
    if (max(one, two) > 0.5) crest = max(crest, uv.y + 0.001);
  }
  return crest;
}

vec3 shadeRock(int i, float x, float crest, vec2 uv, vec2 p, Sky s, float total) {
  float fi = float(i);
  float below = max(0.0, crest - uv.y);
  float spurScale = 4.2 + fi * 2.2;
  float sideSign = p.x < s.sun.x ? 1.0 : -1.0;
  vec2 rockUV = vec2(x * spurScale + below * 3.8 * sideSign, below * (12.0 + fi * 4.0) + fi * 7.0);
  float relief = rockRelief(rockUV);
  float strata = 0.5 + 0.5 * sin(uv.y * (110.0 + fi * 45.0) + relief * 4.5);
  float slope = alpineRidge(x + 0.025, fi * 5.3) - alpineRidge(x - 0.025, fi * 5.3);
  float sunFace = clamp(0.5 + slope * sideSign * 4.2 + (relief - 0.45) * 0.9, 0.0, 1.0);

  vec3 baseRock = mix(OXBLOOD * 0.19, NIGHT * 0.45, fi * 0.5);
  vec3 rock = baseRock * (0.55 + 0.72 * relief) * (0.84 + 0.28 * strata);

  float toward = exp(-abs(p.x - s.sun.x) * (1.2 + fi * 0.8));
  float rim = exp(-below * (30.0 - fi * 5.0));
  rock += VERMILION * rim * toward * (0.30 + 0.55 * sunFace) * (0.52 - fi * 0.11) * (1.0 - total * 0.25);
  rock += EMBER * exp(-below * 5.2) * toward * sunFace * relief * (0.48 - fi * 0.1);
  return rock;
}

vec3 applyMist(int i, vec3 c, vec2 uv, vec2 p, Sky s, float t, bool reflected) {
  if (reflected) return c;
  float fi = float(i);
  float base = HORIZON + 0.02 - fi * 0.068;
  float dyMist = uv.y - (base - 0.032);
  if (abs(dyMist) < 0.14) {
    float mist = exp(-dyMist * dyMist * 324.0) * fbm3(vec2(p.x * 1.9 + t * 0.012 * (1.0 + fi), fi * 4.0 + t * 0.012));
    vec3 mistCol = mix(EMBER * 0.78, OXBLOOD, fi * 0.5) + VERMILION * 0.09 * exp(-abs(p.x - s.sun.x) * 2.0);
    c = mix(c, mistCol * 0.8, clamp(mist * (0.58 - fi * 0.14), 0.0, 1.0));
  }
  return c;
}

vec3 scene(vec2 uv, float ar, bool reflected) {
  vec2 p = vec2((uv.x - 0.5) * ar, uv.y);
  float t = uTime;
  Sky s = skyAt(ar);
  float total = smoothstep(0.62, 0.86, uProg);
  float dSun = length(p - s.sun);
  float dMoon = length(p - s.moon);
  // Compute screen-space derivative in uniform control flow before occlusion branches.
  float aa = max(fwidth(dSun), 0.0012);

  // Check opaque mountain ranges front-to-back first so pixels inside foreground
  // basalt skip all occluded ranges and sky noise evaluations behind them.
  float drift = uProg * 1.6 + uLook.x * 0.05;
  float pyAa = 1.0 / uRes.y;

  float x2;
  float crest2 = rangeCrest(2, uv, p, ar, drift, reflected, x2);
  float inside2 = crest2 > -5.0 ? smoothstep(crest2 + pyAa, crest2 - pyAa, uv.y) : 0.0;
  if (inside2 >= 1.0) {
    vec3 c = shadeRock(2, x2, crest2, uv, p, s, total);
    return applyMist(2, c, uv, p, s, t, reflected);
  }

  float x1;
  float crest1 = rangeCrest(1, uv, p, ar, drift, reflected, x1);
  float inside1 = crest1 > -5.0 ? smoothstep(crest1 + pyAa, crest1 - pyAa, uv.y) : 0.0;
  if (inside1 >= 1.0) {
    vec3 c = shadeRock(1, x1, crest1, uv, p, s, total);
    c = applyMist(1, c, uv, p, s, t, reflected);
    if (inside2 > 0.0) c = mix(c, shadeRock(2, x2, crest2, uv, p, s, total), inside2);
    return applyMist(2, c, uv, p, s, t, reflected);
  }

  float x0;
  float crest0 = rangeCrest(0, uv, p, ar, drift, reflected, x0);
  float inside0 = crest0 > -5.0 ? smoothstep(crest0 + pyAa, crest0 - pyAa, uv.y) : 0.0;
  // The tower stands between Range 0 and Range 1: over the far ridge, behind the near one.
  vec4 babel = (uDecor > 0.5 && !reflected) ? evalBabelRuin(p, ar, drift, s, total, pyAa * 0.9) : vec4(0.0);
  if (inside0 >= 1.0 || babel.a >= 0.999) {
    vec3 c = babel.a >= 0.999 ? babel.rgb : applyMist(0, shadeRock(0, x0, crest0, uv, p, s, total), uv, p, s, t, reflected);
    if (babel.a > 0.0 && babel.a < 0.999) c = mix(c, babel.rgb, babel.a);
    if (inside1 > 0.0) c = mix(c, shadeRock(1, x1, crest1, uv, p, s, total), inside1);
    c = applyMist(1, c, uv, p, s, t, reflected);
    if (inside2 > 0.0) c = mix(c, shadeRock(2, x2, crest2, uv, p, s, total), inside2);
    return applyMist(2, c, uv, p, s, t, reflected);
  }

  vec3 c = evalSky(uv, p, ar, s, total, dSun, dMoon, aa, reflected);
  if (inside0 > 0.0) c = mix(c, shadeRock(0, x0, crest0, uv, p, s, total), inside0);
  c = applyMist(0, c, uv, p, s, t, reflected);
  if (babel.a > 0.0) c = mix(c, babel.rgb, babel.a);
  if (inside1 > 0.0) c = mix(c, shadeRock(1, x1, crest1, uv, p, s, total), inside1);
  c = applyMist(1, c, uv, p, s, t, reflected);
  if (inside2 > 0.0) c = mix(c, shadeRock(2, x2, crest2, uv, p, s, total), inside2);
  return applyMist(2, c, uv, p, s, t, reflected);
}

void main() {
  vec2 uv = vUv;
  float ar = uRes.x / uRes.y;
  vec2 p = vec2((uv.x - 0.5) * ar, uv.y);
  float t = uTime;
  vec3 c;

  if (uv.y >= WATER) {
    c = scene(uv, ar, false);
  } else {
    float below = WATER - uv.y;
    float swell = noise(vec2(uv.x * 60.0, uv.y * 300.0 - t * 0.5)) - 0.5;
    // The ripples break the reflection sideways, and stretch it down a little more toward you, as wind on water does.
    vec2 ripple = vec2(
      sin(uv.y * 900.0 / (1.0 + below * 30.0) + t * 1.2) * 0.002 + swell * 0.005,
      swell * (0.002 + 0.03 * below)
    );
    vec3 mirrored = scene(vec2(uv.x, WATER + below) + ripple, ar, true);
    c = mirrored * 0.42;
    Sky s = skyAt(ar);
    float path = exp(-abs(p.x - s.sun.x) * (5.0 + below * 30.0));
    // The glints in perspective: fine flat dashes at the shore, wider and taller toward you (the water's plane
    // foreshortened: across by distance, down by its square). The strongest burn white-hot.
    float near = 1.0 / (below + 0.35);
    float sparkle = noise(vec2(p.x * 52.5 * near, 49.0 * near + t * 0.8));
    float glint = step(0.7, sparkle);
    float core = smoothstep(0.88, 0.98, sparkle);
    c += mix(VERMILION, HOT, core * 0.4) * path * glint * 0.7 * (1.0 + 1.6 * core) * (1.0 - smoothstep(0.0, WATER, below) * 0.6);
    c += EMBER * path * 0.12;
    c *= 1.0 - 0.6 * smoothstep(0.0, WATER, below);
  }

  // Rising embers flickering across the lower dark.
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    vec2 q = p * (14.0 - fi * 6.0) + vec2(fi * 31.0 + sin(t * 0.2 + fi) * 0.6, -t * (0.16 + fi * 0.07));
    vec2 id = floor(q);
    float r = hash(id + fi * 17.0);
    if (r > 0.84) {
      vec2 at = id + vec2(0.5 + 0.35 * sin(t * 0.9 + r * 30.0), 0.5 + 0.3 * cos(t * 0.6 + r * 20.0));
      float d = length(q - at);
      float s3 = max(0.0, 0.5 + 0.5 * sin(t * (3.0 + r * 5.0) + r * 60.0));
      float flicker = 0.4 + 0.6 * (s3 * s3 * s3);
      vec3 ember = r > 0.97 ? HOT : VERMILION;
      c += ember * smoothstep(0.1 + fi * 0.05, 0.0, d) * flicker * 0.9 * (1.0 - smoothstep(0.6, 0.95, uv.y));
    }
  }

  vec2 v = (uv - 0.5) * vec2(1.0, 1.2);
  c *= 1.0 - 1.1 * dot(v, v);
  c += (hash(gl_FragCoord.xy + fract(t * 7.0) * 100.0) - 0.5) * (5.0 / 255.0);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;
