import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { makeBloom } from "./bloom";
import { fillGlows, GLOW_PARS, makeGlowUniforms, type Glow } from "./glows";
import type { GroundEstimate } from "./grounds";
import { LANDSCAPE_FRAG, LANDSCAPE_VERT } from "./landscape";

/*
 * How the relics reach their transparent canvas laid over the ground:
 *
 * 1. The scene into a linear HDR target cleared to nothing (alpha = cover).
 * 2. Resolution-independent 4-mip pyramid bloom starting at 1/4 canvas dims
 *    (1/16 pixel area of full canvas — ~40x less bloom fill than full-res
 *    UnrealBloomPass, smooth circular glow at any DPR, NaN-clamped).
 * 3. Pre-baked low-res linear sky sketch (`skyTarget`, ~100x62 HalfFloat)
 *    folding the 5-tap min erosion, gain, exclusion, hue rotation, and 2.2
 *    gamma into one tiny pass so the full-res composite samples 1 tap.
 * 4. One composite pass to the canvas bounded tightly to the active relics'
 *    padded UV rectangle: frame + bloom added, Neutral tone mapping + sRGB,
 *    premultiplied alpha over halos + cached sky sketch.
 */

export interface CompositeBounds {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

const SKY_BAKE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

const SKY_BAKE_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D tRawSky;
  uniform vec2 uSkyTexel;
  uniform float uSkyGain;
  uniform vec3 uSkyBg;
  uniform float uSkyHue;
  uniform float uSkyDim;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tRawSky, vUv).rgb;
    c = min(c, texture2D(tRawSky, vUv + vec2(uSkyTexel.x, 0.0)).rgb);
    c = min(c, texture2D(tRawSky, vUv - vec2(uSkyTexel.x, 0.0)).rgb);
    c = min(c, texture2D(tRawSky, vUv + vec2(0.0, uSkyTexel.y)).rgb);
    c = min(c, texture2D(tRawSky, vUv - vec2(0.0, uSkyTexel.y)).rgb);
    c = clamp(c * uSkyGain, 0.0, 1.0);
    vec3 ex = mix(c + uSkyBg - 2.0 * c * uSkyBg, 1.0 - uSkyBg, step(0.5, uSkyBg));
    const vec3 k = vec3(0.57735);
    float cs = cos(uSkyHue);
    ex = ex * cs + cross(k, ex) * sin(uSkyHue) + k * dot(k, ex) * (1.0 - cs);
    gl_FragColor = vec4(pow(clamp(ex, 0.0, 1.0) * uSkyDim, vec3(2.2)), 1.0);
  }`;

const COMPOSITE_VERT = /* glsl */ `
  precision highp float;
  uniform vec4 uBounds;
  attribute vec3 position;
  attribute vec2 uv;
  varying vec2 vUv;
  void main() {
    vUv = uBounds.xy + uv * uBounds.zw;
    gl_Position = vec4(vUv * 2.0 - 1.0, position.z * 0.0, 1.0);
  }`;

const COMPOSITE_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform float uBloomScale;
  uniform float uVeil;
  // The canvas's CSS width and height, and the screen top offset inside the canvas (scrollY - anchor).
  uniform vec3 uCanvas;
  // Pre-baked linear sky sketch, and the ground canvas's CSS size.
  uniform sampler2D tSky;
  uniform float uSkyOn;
  uniform vec2 uGroundBox;
  #include <tonemapping_pars_fragment>
  #include <colorspace_pars_fragment>
  ${GLOW_PARS}
  varying vec2 vUv;
  vec3 display(vec3 x) {
    return sRGBTransferOETF(vec4(NeutralToneMapping(x), 1.0)).rgb;
  }
  vec3 skyAt(vec2 px) {
    vec2 uv = clamp(vec2(px.x / uGroundBox.x, 1.0 - px.y / uGroundBox.y), 0.0, 1.0);
    return texture2D(tSky, uv).rgb;
  }
  void main() {
    vec4 s = texture2D(tScene, vUv);
    vec3 hdr = max(s.rgb, 0.0) + texture2D(tBloom, vUv).rgb * uBloomScale;
    float c = clamp(s.a, 0.0, 1.0);
    if (c <= 0.0 && max(hdr.r, max(hdr.g, hdr.b)) < 1.5e-4) {
      gl_FragColor = vec4(0.0);
      return;
    }
    vec3 own = display(hdr);
    float cover = c > 0.0 ? 1.0 - pow(1.0 - c, 1.0 / 2.2) : 0.0;
    float light = min(1.0, uVeil * max(own.r, max(own.g, own.b)));
    float a = 1.0 - (1.0 - cover) * (1.0 - light);
    vec3 src = own;
    if (c < 1.0) {
      vec2 px = vec2(vUv.x * uCanvas.x, (1.0 - vUv.y) * uCanvas.y - uCanvas.z);
      vec3 under = glowsAt(px) + (uSkyOn > 0.5 ? skyAt(px) : vec3(0.0));
      vec3 both = display(under * (1.0 - c) + hdr);
      src = clamp(both - display(under) * (1.0 - a), 0.0, a);
    }
    gl_FragColor = vec4(src, a);
  }`;

export interface RelicPipeline {
  readonly frameTarget: THREE.WebGLRenderTarget;
  readonly uniforms: { uVeil: THREE.IUniform<number> };
  setSize(width: number, height: number): void;
  /** The frame's MSAA on or off (off on touch whatever is asked). */
  setMsaa(on: boolean): void;
  setView(width: number, height: number, screenOffsetInCanvas: number): void;
  setGlows(list: Glow[], count: number): void;
  setGround(ground: { estimate: GroundEstimate; dim: number } | null, box: THREE.Vector2, texture: THREE.Vector2): void;
  setSkyFrame(t: number, prog: number, look: THREE.Vector2): void;
  /** Compile the layer's own programs (the composite, the bloom, the sky's sketch) off the main thread. */
  compile(): Promise<unknown>;
  render(scene: THREE.Scene, camera: THREE.Camera, bounds?: CompositeBounds): void;
  clear(): void;
  dispose(): void;
}

export function makeRelicPipeline(renderer: THREE.WebGLRenderer, coarse: boolean): RelicPipeline {
  // 2x MSAA on desktop for crisp gold engravings and thin orbit rings; 0x on touch.
  const frameTarget = new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType,
    samples: coarse ? 0 : 2,
  });
  const bloom = makeBloom(coarse, undefined, 4);

  // Tiny low-rate sketch of the sky so translucent glows blend accurately over open sky.
  const skyRawTarget = new THREE.WebGLRenderTarget(2, 2, { depthBuffer: false, stencilBuffer: false });
  skyRawTarget.texture.generateMipmaps = false;
  const skyTarget = new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  });
  skyTarget.texture.generateMipmaps = false;

  const skyBakeUniforms = {
    tRawSky: { value: skyRawTarget.texture as THREE.Texture },
    uSkyTexel: { value: new THREE.Vector2(1, 1) },
    uSkyGain: { value: 1 },
    uSkyBg: { value: new THREE.Vector3() },
    uSkyHue: { value: 0 },
    uSkyDim: { value: 1 },
  };
  const skyBakeMat = new THREE.ShaderMaterial({
    vertexShader: SKY_BAKE_VERT,
    fragmentShader: SKY_BAKE_FRAG,
    uniforms: skyBakeUniforms,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
  });

  const glowUniforms = makeGlowUniforms();
  const uniforms = {
    ...glowUniforms,
    uBounds: { value: new THREE.Vector4(0, 0, 1, 1) },
    uCanvas: { value: new THREE.Vector3(1, 1, 0) },
    tScene: { value: frameTarget.texture as THREE.Texture },
    tBloom: { value: null as THREE.Texture | null },
    uBloomScale: { value: bloom.scale },
    uVeil: { value: 1 },
    toneMappingExposure: { value: 1 },
    tSky: { value: skyTarget.texture as THREE.Texture },
    uSkyOn: { value: 0 },
    uGroundBox: { value: new THREE.Vector2(1, 1) },
  };

  const skyUniforms = {
    uRes: { value: new THREE.Vector2(2, 2) },
    uTime: { value: 0 },
    uProg: { value: 0 },
    uLook: { value: new THREE.Vector2() },
    uGalaxy: { value: 0 },
    uDecor: { value: 0 },
  };
  const skyScene = new THREE.Scene();
  const skyQuad = new THREE.PlaneGeometry(2, 2);
  const skyMaterial = new THREE.ShaderMaterial({
    vertexShader: LANDSCAPE_VERT,
    fragmentShader: LANDSCAPE_FRAG,
    uniforms: skyUniforms,
    depthTest: false,
    depthWrite: false,
  });
  const skyMesh = new THREE.Mesh(skyQuad, skyMaterial);
  skyMesh.frustumCulled = false;
  skyScene.add(skyMesh);

  const skyBakeScene = new THREE.Scene();
  const skyBakeMesh = new THREE.Mesh(skyQuad, skyBakeMat);
  skyBakeMesh.frustumCulled = false;
  skyBakeScene.add(skyBakeMesh);

  const skyCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const material = new THREE.RawShaderMaterial({
    vertexShader: COMPOSITE_VERT,
    fragmentShader: COMPOSITE_FRAG,
    uniforms,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new FullScreenQuad(material);

  let skyDirty = true;
  let skyBakeDirty = true;
  let lastSkyT = -1;
  let lastSkyProg = -1;
  const lastBakeBg = new THREE.Vector3(Number.NaN, Number.NaN, Number.NaN);
  let lastBakeHue = Number.NaN;

  return {
    frameTarget,
    uniforms,
    setSize(width, height) {
      frameTarget.setSize(width, height);
      // Pyramid bloom starts at 1/4 canvas dimensions (1/16 pixel area) with normalized spread.
      bloom.setSize(Math.ceil(width / 4), Math.ceil(height / 4));
    },
    setMsaa(on) {
      const samples = on && !coarse ? 2 : 0;
      if (frameTarget.samples === samples) return;
      frameTarget.samples = samples;
      // The target is made again, at its size, the next time it is drawn into.
      frameTarget.dispose();
    },
    setView(width, height, screenOffsetInCanvas) {
      uniforms.uCanvas.value.set(width, height, screenOffsetInCanvas);
    },
    setGlows(list, count) {
      fillGlows(glowUniforms, list, count);
    },
    setGround(ground, box, texture) {
      const e = ground?.estimate;
      uniforms.uSkyOn.value = e?.landscape ? 1 : 0;
      skyBakeUniforms.uSkyGain.value = e?.gain ?? 1;
      skyBakeUniforms.uSkyBg.value = e?.background ?? new THREE.Vector3();
      skyBakeUniforms.uSkyHue = e?.hue ?? { value: 0 };
      skyBakeUniforms.uSkyDim.value = ground?.dim ?? 1;
      uniforms.uGroundBox.value.copy(box);
      skyUniforms.uGalaxy.value = e?.galaxy ?? 0;
      skyUniforms.uRes.value.copy(texture);
      const w = Math.max(2, Math.ceil(texture.x / 8));
      const h = Math.max(2, Math.ceil(texture.y / 8));
      if (w !== skyRawTarget.width || h !== skyRawTarget.height) {
        skyRawTarget.setSize(w, h);
        skyTarget.setSize(w, h);
      }
      skyBakeUniforms.uSkyTexel.value.set(1 / w, 1 / h);
      skyDirty = true;
      skyBakeDirty = true;
    },
    setSkyFrame(t, prog, look) {
      skyUniforms.uTime.value = t;
      skyUniforms.uProg.value = prog;
      skyUniforms.uLook.value.copy(look);
      if (Math.abs(prog - lastSkyProg) > 0.002 || Math.abs(t - lastSkyT) > 0.12) {
        skyDirty = true;
      }
    },
    compile() {
      const composite = new THREE.Scene();
      const mesh = new THREE.Mesh(skyQuad, material);
      mesh.frustumCulled = false;
      composite.add(mesh);
      renderer.setRenderTarget(null);
      const onCanvas = renderer.compileAsync(composite, skyCamera);
      renderer.setRenderTarget(skyRawTarget);
      const sky = renderer.compileAsync(skyScene, skyCamera);
      renderer.setRenderTarget(skyTarget);
      const skyBake = renderer.compileAsync(skyBakeScene, skyCamera);
      renderer.setRenderTarget(null);
      return Promise.all([onCanvas, sky, skyBake, bloom.compile(renderer)]);
    },
    render(scene, camera, bounds) {
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(frameTarget);
      renderer.clear();
      renderer.render(scene, camera);
      uniforms.tBloom.value = bloom.chain(renderer, frameTarget.texture);
      if (uniforms.uSkyOn.value) {
        if (skyDirty) {
          skyDirty = false;
          skyBakeDirty = true;
          lastSkyT = skyUniforms.uTime.value;
          lastSkyProg = skyUniforms.uProg.value;
          renderer.setRenderTarget(skyRawTarget);
          renderer.render(skyScene, skyCamera);
        }
        const bg = skyBakeUniforms.uSkyBg.value;
        const hueVal = skyBakeUniforms.uSkyHue.value;
        if (
          skyBakeDirty ||
          Math.abs(bg.x - lastBakeBg.x) > 1e-3 ||
          Math.abs(bg.y - lastBakeBg.y) > 1e-3 ||
          Math.abs(bg.z - lastBakeBg.z) > 1e-3 ||
          Math.abs(hueVal - lastBakeHue) > 1e-3
        ) {
          skyBakeDirty = false;
          lastBakeBg.copy(bg);
          lastBakeHue = hueVal;
          renderer.setRenderTarget(skyTarget);
          renderer.render(skyBakeScene, skyCamera);
        }
      }
      const u0 = bounds ? Math.max(0, Math.min(1, bounds.u0)) : 0;
      const v0 = bounds ? Math.max(0, Math.min(1, bounds.v0)) : 0;
      const u1 = bounds ? Math.max(u0, Math.min(1, bounds.u1)) : 1;
      const v1 = bounds ? Math.max(v0, Math.min(1, bounds.v1)) : 1;
      const partial = u0 > 0 || v0 > 0 || u1 < 1 || v1 < 1;
      renderer.setRenderTarget(null);
      if (partial) renderer.clear();
      if (u1 > u0 && v1 > v0) {
        uniforms.uBounds.value.set(u0, v0, u1 - u0, v1 - v0);
        quad.render(renderer);
      }
      renderer.autoClear = autoClear;
    },
    clear() {
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(null);
      renderer.clear();
    },
    dispose() {
      quad.dispose();
      material.dispose();
      bloom.dispose();
      frameTarget.dispose();
      skyQuad.dispose();
      skyMaterial.dispose();
      skyBakeMat.dispose();
      skyRawTarget.dispose();
      skyTarget.dispose();
    },
  };
}
