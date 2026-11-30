import * as THREE from "three";
import { mist, motes, type Artifact, type Kit } from "../kit";

/*
 * The relic for a repo without one of its own: the shell, as in Arrival — a
 * great black lens standing on its edge, hovering over the mist, a little
 * tilted, nothing on it at all.
 */

export function shell(k: Kit): Artifact {
  const group = new THREE.Group();
  const lens = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), k.obsidian);
  lens.scale.set(0.34, 0.92, 0.13);
  lens.rotation.z = 0.16;
  lens.position.y = 0.12;
  group.add(lens);
  const ground = mist(k, 2, 0.3, 0.5);
  ground.position.set(0, -0.96, 0.1);
  group.add(ground);
  const embers = motes(k, 26, 0.9, 1.35, [-0.9, 0.9]);
  group.add(embers.points);
  return {
    group,
    update(t, engaged) {
      lens.position.y = 0.12 + Math.sin(t * 0.5) * 0.03;
      lens.rotation.z = 0.16 + Math.sin(t * 0.21) * 0.02 + engaged * 0.04;
      embers.uniforms.uEngaged.value = engaged;
    },
  };
}
