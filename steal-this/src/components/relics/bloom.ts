import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

/*
 * Resolution-independent Dual-Filter Pyramid Bloom (CoD:AW / Kawase style),
 * replacing three's 12-pass UnrealBloomPass across /steal-this.
 *
 * Allocates only `nMips` HalfFloat targets (no extra composite or copy target):
 *   1. High-pass + 4-tap box prefilter (NaN-clamped) -> mip[0]
 *   2. Progressive 5-tap downsamples -> mip[1..n-1]
 *   3. Progressive additive 4-tap tent upsamples -> mip[n-2..0]
 * Returns `mip[0].texture` directly; the consumer multiplies by `scale` in its
 * own composite pass, saving an extra full-screen FBO pass per bloom chain.
 */

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

const DOWNSAMPLE_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D tMap;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    vec2 d = uTexel;
    vec3 c = texture2D(tMap, vUv).rgb * 0.25;
    c += texture2D(tMap, vUv + vec2(-d.x, -d.y)).rgb * 0.1875;
    c += texture2D(tMap, vUv + vec2( d.x, -d.y)).rgb * 0.1875;
    c += texture2D(tMap, vUv + vec2(-d.x,  d.y)).rgb * 0.1875;
    c += texture2D(tMap, vUv + vec2( d.x,  d.y)).rgb * 0.1875;
    gl_FragColor = vec4(c, 1.0);
  }`;

const UPSAMPLE_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D tMap;
  uniform vec2 uSpread;
  uniform float uWeight;
  varying vec2 vUv;
  void main() {
    vec2 d = uSpread;
    vec3 c =
      texture2D(tMap, vUv + vec2(-d.x, -d.y)).rgb +
      texture2D(tMap, vUv + vec2( d.x, -d.y)).rgb +
      texture2D(tMap, vUv + vec2(-d.x,  d.y)).rgb +
      texture2D(tMap, vUv + vec2( d.x,  d.y)).rgb;
    gl_FragColor = vec4(c * (0.25 * uWeight), 1.0);
  }`;

export interface BloomReadHook {
  pars: string;
  lines: string;
  uniforms: Record<string, THREE.IUniform>;
}

export interface BloomOptions {
  strength: number;
  radius: number;
  threshold: number;
  mips?: number;
  read?: BloomReadHook;
}

export interface BloomChain {
  strength: number;
  radius: number;
  threshold: number;
  /** Energy multiplier the consumer applies when adding the returned bloom texture. */
  readonly scale: number;
  setSize(width: number, height: number): void;
  /** Compile the chain's three programs off the main thread. */
  compile(renderer: THREE.WebGLRenderer): Promise<unknown>;
  chain(renderer: THREE.WebGLRenderer, texture: THREE.Texture): THREE.Texture;
  dispose(): void;
}

export function createPyramidBloom(opts: BloomOptions): BloomChain {
  const nMips = Math.max(3, Math.min(5, opts.mips ?? 4));
  const targets: THREE.WebGLRenderTarget[] = [];
  for (let i = 0; i < nMips; i++) {
    const rt = new THREE.WebGLRenderTarget(2, 2, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    rt.texture.generateMipmaps = false;
    targets.push(rt);
  }

  const read = opts.read;
  const highPassUniforms: Record<string, THREE.IUniform> = {
    tDiffuse: { value: null as THREE.Texture | null },
    uTexel: { value: new THREE.Vector2(1 / 256, 1 / 256) },
    uThreshold: { value: opts.threshold },
    ...(read?.uniforms ?? {}),
  };

  const highPassMat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D tDiffuse;
      uniform vec2 uTexel;
      uniform float uThreshold;
      varying vec2 vUv;
      ${read?.pars ?? ""}
      vec3 sampleTap(vec2 uv) {
        vec4 texel = texture2D(tDiffuse, uv);
        ${read?.lines ?? ""}
        texel = clamp(texel, 0.0, 64.0);
        float luma = dot(texel.rgb, vec3(0.2126, 0.7152, 0.0722));
        float keep = smoothstep(uThreshold, uThreshold + 0.015, luma);
        return texel.rgb * keep;
      }
      void main() {
        vec2 d = uTexel * 0.5;
        vec3 c = 0.25 * (
          sampleTap(vUv + vec2(-d.x, -d.y)) +
          sampleTap(vUv + vec2( d.x, -d.y)) +
          sampleTap(vUv + vec2(-d.x,  d.y)) +
          sampleTap(vUv + vec2( d.x,  d.y))
        );
        gl_FragColor = vec4(c, 1.0);
      }`,
    uniforms: highPassUniforms,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
  });

  const downUniforms = {
    tMap: { value: null as THREE.Texture | null },
    uTexel: { value: new THREE.Vector2(1 / 128, 1 / 128) },
  };
  const downMat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: DOWNSAMPLE_FRAG,
    uniforms: downUniforms,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
  });

  const upUniforms = {
    tMap: { value: null as THREE.Texture | null },
    uSpread: { value: new THREE.Vector2(1 / 128, 1 / 128) },
    uWeight: { value: 1 },
  };
  const upMat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: UPSAMPLE_FRAG,
    uniforms: upUniforms,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

  const quad = new FullScreenQuad(highPassMat);
  let baseW = 2;
  let baseH = 2;

  const normForMips = nMips === 5 ? 0.34 : nMips === 4 ? 0.42 : 0.52;

  const api: BloomChain = {
    strength: opts.strength,
    radius: opts.radius,
    threshold: opts.threshold,
    get scale() {
      return api.strength * normForMips;
    },
    setSize(width, height) {
      baseW = Math.max(2, Math.round(width));
      baseH = Math.max(2, Math.round(height));
      let w = baseW;
      let h = baseH;
      for (let i = 0; i < nMips; i++) {
        if (targets[i].width !== w || targets[i].height !== h) {
          targets[i].setSize(w, h);
        }
        w = Math.max(2, Math.ceil(w / 2));
        h = Math.max(2, Math.ceil(h / 2));
      }
    },
    compile(renderer) {
      const scene = new THREE.Scene();
      const plane = new THREE.PlaneGeometry(2, 2);
      for (const material of [highPassMat, downMat, upMat]) {
        const mesh = new THREE.Mesh(plane, material);
        mesh.frustumCulled = false;
        scene.add(mesh);
      }
      renderer.setRenderTarget(targets[0]);
      const done = renderer.compileAsync(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
      renderer.setRenderTarget(null);
      return done.finally(() => plane.dispose());
    },
    chain(renderer, texture) {
      const oldAutoClear = renderer.autoClear;
      renderer.autoClear = false;

      // 1. High-pass + box prefilter straight into mip 0.
      highPassUniforms.tDiffuse.value = texture;
      highPassUniforms.uTexel.value.set(1 / Math.max(2, baseW), 1 / Math.max(2, baseH));
      highPassUniforms.uThreshold.value = api.threshold;
      quad.material = highPassMat;
      renderer.setRenderTarget(targets[0]);
      quad.render(renderer);

      // 2. Progressive 5-tap downsamples.
      quad.material = downMat;
      for (let i = 1; i < nMips; i++) {
        const src = targets[i - 1];
        downUniforms.tMap.value = src.texture;
        downUniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        renderer.setRenderTarget(targets[i]);
        quad.render(renderer);
      }

      // 3. Progressive additive tent upsamples back into mip 0.
      const spreadScale = 0.9 + api.radius * 0.95;
      const mipFalloff = 0.72 + api.radius * 0.16;
      quad.material = upMat;
      for (let i = nMips - 1; i >= 1; i--) {
        const src = targets[i];
        const dst = targets[i - 1];
        upUniforms.tMap.value = src.texture;
        upUniforms.uSpread.value.set(spreadScale / src.width, spreadScale / src.height);
        upUniforms.uWeight.value = mipFalloff;
        renderer.setRenderTarget(dst);
        quad.render(renderer);
      }

      renderer.autoClear = oldAutoClear;
      return targets[0].texture;
    },
    dispose() {
      quad.dispose();
      highPassMat.dispose();
      downMat.dispose();
      upMat.dispose();
      for (const rt of targets) rt.dispose();
    },
  };
  return api;
}

export function makeBloom(coarse: boolean, read?: BloomReadHook, mips = 4): BloomChain {
  return createPyramidBloom({
    strength: coarse ? 0.7 : 0.9,
    radius: 0.62,
    threshold: 0.86,
    mips,
    read,
  });
}
