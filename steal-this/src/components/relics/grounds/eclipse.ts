import * as THREE from "three";
import { LANDSCAPE_FRAG, LANDSCAPE_VERT } from "../landscape";
import type { Ground, GroundFrame } from "./types";

/**
 * The eclipse: the landscape shader alone, drawn small (0.6 of a CSS px,
 * 0.45 on touch) into its own target, which the ground canvas shows at
 * that size, scaled up by CSS. The page's first ground.
 */
export function eclipseGround(renderer: THREE.WebGLRenderer, coarse: boolean): Ground {
  const target = new THREE.WebGLRenderTarget(2, 2, { depthBuffer: false });
  target.texture.generateMipmaps = false;
  const uniforms = {
    uRes: { value: new THREE.Vector2(2, 2) },
    uTime: { value: 0 },
    uProg: { value: 0 },
    uLook: { value: new THREE.Vector2() },
    uGalaxy: { value: 0 },
    uDecor: { value: 1 },
  };
  const scene = new THREE.Scene();
  const quad = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({ vertexShader: LANDSCAPE_VERT, fragmentShader: LANDSCAPE_FRAG, uniforms, depthTest: false, depthWrite: false });
  scene.add(new THREE.Mesh(quad, material));
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const full = coarse ? 0.45 : 0.6;
  let k = full;
  return {
    dim: 1,
    get scale() {
      return k;
    },
    setQuality(share) {
      k = full * share;
    },
    estimate: { landscape: true, galaxy: 0, gain: 1, background: new THREE.Vector3(), hue: { value: 0 } },
    compile() {
      renderer.setRenderTarget(target);
      const done = renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(null);
      return done;
    },
    resize(width, height) {
      target.setSize(Math.max(2, Math.round(width * k)), Math.max(2, Math.round(height * k)));
      uniforms.uRes.value.set(target.width, target.height);
    },
    render(frame: GroundFrame) {
      uniforms.uTime.value = frame.t;
      uniforms.uProg.value = frame.prog;
      uniforms.uLook.value.copy(frame.look);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      return target.texture;
    },
    dispose() {
      quad.dispose();
      material.dispose();
      target.dispose();
    },
  };
}
