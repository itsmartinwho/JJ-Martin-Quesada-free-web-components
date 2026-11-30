import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { makeBloom } from "./bloom";
import { loseContext, makeContext } from "./context";
import { fillGlows, GLOW_PARS, makeGlowUniforms, type Glow } from "./glows";
import type { Ground } from "./grounds";

/*
 * /steal-this's ground layer: a small canvas of its own inside the fixed
 * `.ground`, with its own WebGL context, drawn at the ground's own density
 * (0.55–0.6 of a CSS px, less on touch) and scaled up by CSS.
 *
 * The glare bloom runs at half the ground texture's resolution (~396x248
 * instead of 1080x675) via the resolution-independent pyramid bloom, cutting
 * glare pixel fill by ~18x while preserving the exact white-hot eclipse corona
 * and wide vermilion halo integration.
 */

const GROUND_PARS = /* glsl */ `
  ${GLOW_PARS}
  uniform vec2 uGlowBox;
  uniform float uDim;
  vec3 glows(vec2 uv) {
    return glowsAt(vec2(uv.x, 1.0 - uv.y) * uGlowBox);
  }`;

const PRESENT_VERT = /* glsl */ `
  precision highp float;
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;
  attribute vec3 position;
  attribute vec2 uv;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const PRESENT_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uMap;
  uniform sampler2D tGlare;
  uniform float uGlareScale;
  #include <tonemapping_pars_fragment>
  #include <colorspace_pars_fragment>
  ${GROUND_PARS}
  varying vec2 vUv;
  void main() {
    vec3 linear = pow(texture2D(uMap, vUv).rgb * uDim, vec3(2.2)) + glows(vUv) + texture2D(tGlare, vUv).rgb * uGlareScale;
    gl_FragColor = vec4(sRGBTransferOETF(vec4(NeutralToneMapping(linear), 1.0)).rgb, 1.0);
  }`;

export interface GroundLayer {
  renderer: THREE.WebGLRenderer;
  setSize(width: number, height: number, scale: number): void;
  setGlows(list: Glow[], count: number): void;
  /** Compile the layer's own programs (the present pass, the glare) off the main thread. */
  compile(): Promise<unknown>;
  present(ground: Ground, texture: THREE.Texture): void;
  dispose(): void;
}

export function makeGroundLayer(canvas: HTMLCanvasElement, o: { coarse: boolean; fullRatio: number }): GroundLayer | null {
  const gl = makeContext(canvas, { alpha: false, antialias: false, depth: false, stencil: false });
  if (!gl) return null;
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: false });
  renderer.setPixelRatio(1);

  const glowUniforms = {
    ...makeGlowUniforms(),
    uGlowBox: { value: new THREE.Vector2(1, 1) },
    uDim: { value: 1 },
  };
  const glare = makeBloom(
    o.coarse,
    {
      pars: GROUND_PARS,
      lines: "texel.rgb = pow( texel.rgb * uDim, vec3( 2.2 ) ) + glows( vUv );",
      uniforms: glowUniforms,
    },
    4,
  );
  const uniforms = {
    ...glowUniforms,
    uMap: { value: null as THREE.Texture | null },
    tGlare: { value: null as THREE.Texture | null },
    uGlareScale: { value: glare.scale },
    toneMappingExposure: { value: 1 },
  };
  const material = new THREE.RawShaderMaterial({
    vertexShader: PRESENT_VERT,
    fragmentShader: PRESENT_FRAG,
    uniforms,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new FullScreenQuad(material);
  let w = 0;
  let h = 0;
  let cssW = 0;
  let cssH = 0;
  return {
    renderer,
    setSize(width, height, scale) {
      if (width !== cssW || height !== cssH) {
        cssW = width;
        cssH = height;
        glowUniforms.uGlowBox.value.set(width, height);
      }
      const nw = Math.max(2, Math.round(width * scale));
      const nh = Math.max(2, Math.round(height * scale));
      if (nw === w && nh === h) return;
      w = nw;
      h = nh;
      renderer.setSize(w, h, false);
      // Half of the ground texture's pixels: resolution-independent pyramid bloom
      // keeps identical glow spread at ~1/18th the pixel fill.
      glare.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    },
    setGlows(list, count) {
      fillGlows(glowUniforms, list, count);
    },
    compile() {
      const scene = new THREE.Scene();
      const plane = new THREE.PlaneGeometry(2, 2);
      const mesh = new THREE.Mesh(plane, material);
      mesh.frustumCulled = false;
      scene.add(mesh);
      renderer.setRenderTarget(null);
      const done = renderer.compileAsync(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
      return Promise.all([done, glare.compile(renderer)]).finally(() => plane.dispose());
    },
    present(ground, texture) {
      glowUniforms.uDim.value = ground.dim;
      uniforms.uMap.value = texture;
      uniforms.tGlare.value = glare.chain(renderer, texture);
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setRenderTarget(null);
      quad.render(renderer);
      renderer.autoClear = autoClear;
    },
    dispose() {
      quad.dispose();
      material.dispose();
      glare.dispose();
      renderer.dispose();
      loseContext(gl);
    },
  };
}
