import type * as THREE from "three";
import type { RelicId } from "./relics";
import type { Artifact, Kit } from "./kit";

/*
 * The relics, one to a file in pieces/, each a god in its own art style and
 * all in the kit's blacks and one vermilion (kit.ts). Each fits in a circle
 * of radius about 1 round its middle, upright, facing the camera (+z); the
 * scene places it on its link, scales it, bobs and turns it, and calls its
 * `update` each frame for what moves in it.
 *
 * Loaded in stages by viewport proximity so only the relic in view or coming
 * up next is fetched, built, and compiled; far-off relics can hibernate their
 * GPU buffers on constrained devices and re-awaken seamlessly before scroll
 * reaches them.
 */

export type { Artifact } from "./kit";

/** How long each relic took to make once its code had arrived, ms (for the instrument). */
export const madeIn: Partial<Record<RelicId, number>> = {};

type Maker = (kit: Kit) => Artifact | Promise<Artifact>;

const makerCache = new Map<RelicId, Promise<Maker>>();

function maker(id: RelicId): Promise<Maker> {
  const hit = makerCache.get(id);
  if (hit) return hit;
  const load: Promise<Maker> = (async () => {
    switch (id) {
      case "listener":
        return (await import("./pieces/listener")).listener;
      case "janus":
        return (await import("./pieces/janus")).janus;
      case "eye":
        return (await import("./pieces/eye")).eye;
      case "isle":
        return (await import("./pieces/isle")).isle;
      case "kings":
        return (await import("./pieces/kings")).kings;
      case "masks":
        return (await import("./pieces/masks")).masks;
      case "proteus":
        return (await import("./pieces/proteus")).proteus;
      default:
        return (await import("./pieces/shell")).shell;
    }
  })();
  makerCache.set(id, load);
  return load;
}

/** Preload a relic's JS chunk over the network without building geometry or touching WebGL. */
export function prefetchArtifact(id: RelicId): Promise<void> {
  return maker(id).then(
    () => undefined,
    () => undefined,
  );
}

export async function loadArtifact(id: RelicId, kit: Kit): Promise<Artifact> {
  const make = await maker(id);
  const began = performance.now();
  const artifact = await make(kit);
  madeIn[id] = performance.now() - began;
  return artifact;
}

/**
 * Release a single relic's GPU buffers & private materials/textures when
 * hibernating off-screen, preserving shared Kit materials/textures and keeping
 * cached JS Float32Arrays intact so re-awakening is near-instant.
 */
export function disposeArtifact(artifact: Artifact, kit: Kit) {
  const sharedMaterials = new Set<THREE.Material>([kit.obsidian, kit.stone, kit.white]);
  const seen = new Set<unknown>();
  artifact.group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry && !seen.has(mesh.geometry)) {
      seen.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
    for (const m of mats) {
      if (sharedMaterials.has(m) || seen.has(m)) continue;
      seen.add(m);
      const anyMat = m as unknown as Record<string, unknown>;
      const map = anyMat.map as THREE.Texture | undefined;
      if (map && map.isTexture && !map.userData?.shared && !seen.has(map)) {
        seen.add(map);
        map.dispose();
      }
      if ("uniforms" in m && m.uniforms && typeof m.uniforms === "object") {
        for (const u of Object.values(m.uniforms as Record<string, { value: unknown }>)) {
          const tex = u?.value as THREE.Texture | undefined;
          if (tex && tex.isTexture && !tex.userData?.shared && !seen.has(tex)) {
            seen.add(tex);
            tex.dispose();
          }
        }
      }
      m.dispose();
    }
  });
}
