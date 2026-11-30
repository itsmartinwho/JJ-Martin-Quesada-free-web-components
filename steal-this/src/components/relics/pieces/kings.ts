import * as THREE from "three";
import { HEAD, mist, motes, pilgrim, seam, type Artifact, type Kit } from "../kit";
import type { Arrays, CarvedKing, RigData } from "./kingsCarve";
import { BASE, bladeThick, HS, HY, HZ, WRIST_IN_FIST } from "./kingsFigure";

/*
 * The career compass's relic: the gate of kings. Two colossal figures stand
 * at the screen's two edges, as tall as it and cut off by it, as the Argonath
 * stand over the river: each raises the hand nearer the middle, palm out
 * (stop), and holds a greatsword with the other. They fade into the mist at
 * the foot and stand on nothing.
 *
 * Each is carved as one stone, in the manner of the monuments of the 1930s
 * (the Völkerschlachtdenkmal's guardians, the EUR's colossi, Juan de Ávalos's
 * at the Valle de los Caídos) and of the Argonath: a column of a body, heroic
 * in proportion (eight heads and a little), severe and frontal. The left king
 * bows his head in a hood that keeps his face in the dark, his sword planted
 * upright before him; the right, bearded under a low crown, holds his sword
 * off the body, slanting in to his forward foot.
 *
 * How: the body, the arms, the cloth and the hood are one solid (a distance
 * field, meshed once: kingsFigure.ts, solid.ts), so an arm runs into its
 * shoulder and cloth has a thickness and a hem. The head and the open hand
 * are surfaces of their own, finer than the solid's grid, and the sword is
 * flat-faced geometry. All of them are then put in the same light: how much
 * of the sky each point sees (`aCav`) and whether the key light reaches it
 * (`aSun`), read off the one field. All of one figure is one geometry and one
 * draw.
 */

const REACH = 2.08;

/**
 * How fine the solid's grid is. A laptop's is about a third of a CSS pixel of
 * the king; a phone, a weak GPU, or a machine with few cores or little memory
 * gets a coarser one — about two thirds of the points, and of the time to carve
 * them.
 */
function carvingGrid(k: Kit) {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const weak = k.weak || (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4;
  return weak ? 0.0135 : 0.0098;
}

/** A king, carved (kingsCarve.ts), as meshes. */
interface Carved {
  body: THREE.BufferGeometry;
  moving: THREE.BufferGeometry;
  rig: RigData;
}

function geometry(a: Arrays) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(a.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(a.normal, 3));
  g.setAttribute("aCav", new THREE.BufferAttribute(a.cav, 1));
  g.setAttribute("aEye", new THREE.BufferAttribute(a.eye, 1));
  g.setAttribute("aSun", new THREE.BufferAttribute(a.sun, 1));
  if (a.bend) g.setAttribute("aBend", new THREE.BufferAttribute(a.bend, 1));
  g.setIndex(new THREE.BufferAttribute(a.index, 1));
  return g;
}

/** Yield via `scheduler.yield()` where supported so task continuations stay responsive during scroll. */
const breath = (): Promise<void> => {
  const s = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  return s?.yield ? s.yield() : new Promise<void>((resolve) => window.setTimeout(resolve, 0));
};

/**
 * The kings carved off the page's thread: one worker a king where there are
 * cores to spare, one for both where there are not. The page goes on drawing
 * and scrolling as if nothing were being worked out.
 */
function carveInWorkers(grid: number): Promise<CarvedKing[]> {
  const spare = (navigator.hardwareConcurrency ?? 4) > 4;
  const workers = (spare ? [0, 1] : [0]).map(() => new Worker(new URL("./kingsCarve.worker.ts", import.meta.url), { type: "module" }));
  const done = () => workers.forEach((w) => w.terminate());
  const ask = (worker: Worker, variant: 0 | 1) =>
    new Promise<CarvedKing>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<CarvedKing>) => resolve(e.data);
      worker.onerror = (e) => reject(new Error(e.message || "the kings' worker failed"));
      worker.onmessageerror = () => reject(new Error("the kings' worker sent what could not be read"));
      worker.postMessage({ variant, grid, head: HEAD });
    });
  const both = spare ? Promise.all([ask(workers[0], 0), ask(workers[1], 1)]) : ask(workers[0], 0).then(async (left) => [left, await ask(workers[0], 1)]);
  return both.finally(done);
}

let kingBuildPromise: Promise<Carved[]> | null = null;

/** Both kings, carved once (and kept: a relic put away and brought back does not carve them again). */
function carvedKings(k: Kit) {
  kingBuildPromise ??= (async () => {
    const grid = carvingGrid(k);
    let made: CarvedKing[];
    let where = "in a worker";
    try {
      made = await carveInWorkers(grid);
    } catch {
      where = "on the page's thread";
      // No workers here (or theirs failed): on the page's own thread, in slices between its frames.
      const { carveKing } = await import("./kingsCarve");
      const left = await carveKing(0, grid, HEAD, breath);
      await breath();
      made = [left, await carveKing(1, grid, HEAD, breath)];
    }
    if (process.env.NODE_ENV !== "production") {
      made.forEach((king, i) => {
        const points = king.body.cav.length + king.moving.cav.length;
        console.info(`kings: king ${i} carved ${where} in ${Math.round(king.took)} ms, ${points} points`);
      });
    }
    return made.map((king) => ({ body: geometry(king.body), moving: geometry(king.moving), rig: king.rig }));
  })();
  return kingBuildPromise;
}

/* ── The stone ─────────────────────────────────────────────────────────── */

interface Stone {
  rimGlow: { value: THREE.Color };
  eyeGlow: { value: THREE.Color };
  /** Where the mist is, in the scene's own heights: gone below x, clear above y. */
  mist: { value: THREE.Vector2 };
}

/** Where what moves is now: the upper arm, the forearm, the fist, the sword (each from where it was carved). */
interface Bones {
  upper: THREE.Matrix4;
  fore: THREE.Matrix4;
  fist: THREE.Matrix4;
  sword: THREE.Matrix4;
}

/**
 * The stone's material. With `bones`, for what moves: each point goes with
 * its own (`aBend`: the arm's points between the upper arm and the forearm,
 * the fist's and the sword's with theirs), so all of it is one draw.
 */
function basalt(stone: Stone, bones?: Bones) {
  const material = new THREE.MeshStandardMaterial({
    color: 0x0b0807,
    roughness: 0.86,
    metalness: 0.06,
    envMapIntensity: 0.68,
    transparent: true,
  });
  if (bones) material.defines = { ...material.defines, KING_ARM: "" };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = stone.rimGlow;
    shader.uniforms.uEyes = stone.eyeGlow;
    shader.uniforms.uMist = stone.mist;
    if (bones) {
      shader.uniforms.uUpper = { value: bones.upper };
      shader.uniforms.uFore = { value: bones.fore };
      shader.uniforms.uFist = { value: bones.fist };
      shader.uniforms.uSword = { value: bones.sword };
    }
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        attribute float aCav;
        attribute float aSun;
        attribute float aEye;
        uniform vec2 uMist;
        varying vec3 vStonePos;
        varying float vCav;
        varying float vSun;
        varying float vEye;
        varying float vClear;
        #ifdef KING_ARM
          attribute float aBend;
          uniform mat4 uUpper;
          uniform mat4 uFore;
          uniform mat4 uFist;
          uniform mat4 uSword;
        #endif`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        /* glsl */ `#include <beginnormal_vertex>
        #ifdef KING_ARM
          mat4 bone = aBend > 2.5 ? uSword : aBend > 1.5 ? uFist : uUpper * (1.0 - aBend) + uFore * aBend;
          objectNormal = normalize(mat3(bone) * objectNormal);
        #endif`,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        // The stone's grain stays where it was carved, wherever the arm has gone.
        vStonePos = position;
        vCav = aCav;
        vSun = aSun;
        vEye = aEye;
        #ifdef KING_ARM
          transformed = (bone * vec4(transformed, 1.0)).xyz;
        #endif
        // The mist is at the foot, wherever this point of the stone is now: a raised sword is clear of it.
        vClear = smoothstep(uMist.x, uMist.y, (modelMatrix * vec4(transformed, 1.0)).y);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        uniform vec3 uRim;
        uniform vec3 uEyes;
        varying vec3 vStonePos;
        varying float vCav;
        varying float vSun;
        varying float vEye;
        varying float vClear;
        float sHash(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }
        float sNoise(vec3 p) {
          vec3 i = floor(p);
          vec3 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(sHash(i), sHash(i + vec3(1,0,0)), f.x), mix(sHash(i + vec3(0,1,0)), sHash(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(sHash(i + vec3(0,0,1)), sHash(i + vec3(1,0,1)), f.x), mix(sHash(i + vec3(0,1,1)), sHash(i + vec3(1,1,1)), f.x), f.y),
            f.z
          );
        }
        // Weathered stone: grain, the rain's streaks down it, and the courses it was built in.
        float stoneGrain(vec3 p) {
          float grain = sNoise(p * 15.0) * 0.6 + sNoise(p * 38.0) * 0.4;
          float streak = sNoise(vec3(p.x * 17.0, p.y * 2.1, p.z * 17.0));
          float course = p.y * 4.6 + 0.1 * sNoise(p * 1.7);
          float joint = min(fract(course), 1.0 - fract(course));
          float line = 1.0 - smoothstep(0.0, fwidth(course) * 1.6 + 0.006, joint);
          return 0.7 + 0.26 * grain - 0.16 * smoothstep(0.58, 0.9, streak) - 0.12 * line;
        }`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        float rockTex = stoneGrain(vStonePos);
        // The carving: what is closed in is dark, arrises caught.
        float carve = vCav * vCav;
        diffuseColor.rgb *= rockTex * carve;
        // Gradual fade at the bottom into dark mist.
        diffuseColor.a *= vClear;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
        vec3 vDir = normalize(vViewPosition);
        float facing = clamp(dot(normal, vDir), 0.0, 1.0);
        float rimLight = (1.0 - facing) * (1.0 - facing) * (1.0 - facing);
        // The eclipse's light rakes each king from the screen's middle and above: the far flank is left dark,
        // and so is what the stone itself stands in the way of (the carving's own shadows, baked: aSun).
        float inward = clamp(vViewPosition.x * 0.5, -1.0, 1.0);
        float key = dot(normal, normalize(vec3(0.93 * inward, 0.3, 0.2)));
        key = smoothstep(0.2, 1.0, key);
        key *= sqrt(key) * (0.22 + 0.78 * vSun);
        totalEmissiveRadiance += uRim * (rimLight * 0.34 + key * 0.95 + 0.03) * rockTex * carve;
        // Eyes smouldering under their lids on the unhooded king.
        float ex = (abs(vStonePos.x) - ${(0.118 * HS).toFixed(4)}) / ${(0.024 * HS).toFixed(4)};
        float ey = (vStonePos.y - ${(HY + 0.05 * HS).toFixed(4)}) / ${(0.009 * HS).toFixed(4)};
        totalEmissiveRadiance += uEyes * vEye * exp(-(ex * ex + ey * ey * 1.6)) * step(${(HZ + 0.2 * HS).toFixed(3)}, vStonePos.z);`,
      );
  };
  material.customProgramCacheKey = () => (bones ? "kings-basalt-v17-moving" : "kings-basalt-v17");
  return material;
}

/* ── The sword, raised ─────────────────────────────────────────────────── */

/**
 * Raised, the sword stands before the king point up, leaning thirty degrees
 * toward the screen's middle: its grip here, low enough that the blade crosses
 * the other arm below its wrist and passes the open hand on the far side.
 */
const RAISED_GRIP = new THREE.Vector3(0.085, 0.57, 0.56);
const RAISED_POINT = new THREE.Vector3(Math.sin(Math.PI / 6), Math.cos(Math.PI / 6), 0);
/** The elbow keeps to this side of the line from shoulder to wrist: out, down and a little back. */
const ELBOW_SIDE = new THREE.Vector3(-0.7, -0.66, -0.25);

/**
 * One king's sword arm: the function it returns takes how far the sword is
 * raised (0 at rest, 1 raised). The sword is turned over about the line
 * between where it points now and where it will — its point swinging out
 * toward the reader and up — and its grip carried to its new place. The fist
 * goes with the grip but stays the way up it was (thumb uppermost, knuckles to
 * the front): the sword turns in it, since a hand that turned over with the
 * sword would end palm out and thumb down. The arm bends to keep the wrist in
 * its band. It only writes where the bones are (the stone's shader moves the
 * points); nothing is allocated in it.
 */
function wielder(rig: RigData, bones: Bones, glint: THREE.Object3D) {
  const restFist = new THREE.Matrix4().fromArray(rig.hand);
  const restFistInverse = restFist.clone().invert();
  const restFistTurn = new THREE.Quaternion().setFromRotationMatrix(restFist);
  const restSword = new THREE.Matrix4().fromArray(rig.sword);
  const restSwordInverse = restSword.clone().invert();
  const restSwordTurn = new THREE.Quaternion().setFromRotationMatrix(restSword);
  const restGrip = new THREE.Vector3().setFromMatrixPosition(restSword);
  const shoulder = new THREE.Vector3(...rig.shoulder);
  const restElbow = new THREE.Vector3(...rig.elbow);
  const restWrist = new THREE.Vector3(...rig.wrist);
  const upperLength = restElbow.distanceTo(shoulder);
  const foreLength = restWrist.distanceTo(restElbow);
  const restUpper = restElbow.clone().sub(shoulder).normalize();
  const restFore = restWrist.clone().sub(restElbow).normalize();
  const wristInFist = new THREE.Vector3(...WRIST_IN_FIST);
  // The sword's point now, and the axis to turn it over about: half-way between that and where it will point.
  const point = new THREE.Vector3(0, -1, 0).applyQuaternion(restSwordTurn);
  const axis = point.clone().add(RAISED_POINT).normalize();
  // Turned the way that brings the point out toward the reader, not back through the king.
  const sign = axis.clone().cross(point).z > 0 ? 1 : -1;
  // The fist only leans, from the grip's line at rest to its line raised.
  const lean = new THREE.Quaternion().setFromUnitVectors(point.clone().negate(), RAISED_POINT);
  const upright = new THREE.Quaternion();
  // At rest the elbow is where it was carved; raised, it keeps to its side.
  const restSide = restElbow.clone().sub(shoulder).projectOnPlane(restWrist.clone().sub(shoulder).normalize()).normalize();

  const turn = new THREE.Quaternion();
  const grip = new THREE.Vector3();
  const wrist = new THREE.Vector3();
  const elbow = new THREE.Vector3();
  const reach = new THREE.Vector3();
  const side = new THREE.Vector3();
  const now = new THREE.Vector3();
  const pose = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);
  const upperTurn = new THREE.Quaternion();
  const foreTurn = new THREE.Quaternion();
  const move = new THREE.Matrix4();
  // The seam of light is on one flat of the blade: turned over, it is put on the other, which then faces the reader.
  const otherFlat = restSword.clone().multiply(move.makeScale(1, 1, -1)).multiply(restSwordInverse);
  let last = -1;

  glint.matrixAutoUpdate = false;
  return (raised: number) => {
    if (Math.abs(raised - last) < 1e-4) return;
    last = raised;
    // The grip: carried across and (mid-way) out from the body.
    const out = Math.sin(Math.PI * raised);
    grip.lerpVectors(restGrip, RAISED_GRIP, raised);
    grip.y += 0.05 * out;
    grip.z += 0.16 * out;
    // The sword, turned over about it.
    turn.setFromAxisAngle(axis, sign * Math.PI * raised).multiply(restSwordTurn);
    bones.sword.compose(grip, turn, one).multiply(restSwordInverse);
    glint.matrix.copy(bones.sword);
    if (raised > 0.5) glint.matrix.multiply(otherFlat);
    glint.matrixWorldNeedsUpdate = true;
    // The fist, leaning with the grip's line.
    turn.copy(upright).slerp(lean, raised).multiply(restFistTurn);
    pose.compose(grip, turn, one);
    bones.fist.multiplyMatrices(pose, restFistInverse);

    // The arm: the wrist is where the fist's is; the elbow where two bones of these lengths put it.
    wrist.copy(wristInFist).applyMatrix4(pose);
    reach.subVectors(wrist, shoulder);
    const far = Math.min(reach.length(), (upperLength + foreLength) * 0.998);
    reach.normalize();
    const along = (upperLength * upperLength - foreLength * foreLength + far * far) / (2 * far);
    const off = Math.sqrt(Math.max(0, upperLength * upperLength - along * along));
    side.copy(restSide).lerp(ELBOW_SIDE, raised).projectOnPlane(reach).normalize();
    elbow.copy(shoulder).addScaledVector(reach, along).addScaledVector(side, off);

    upperTurn.setFromUnitVectors(restUpper, now.subVectors(elbow, shoulder).normalize());
    bones.upper.compose(shoulder, upperTurn, one).multiply(move.makeTranslation(-shoulder.x, -shoulder.y, -shoulder.z));
    // The forearm goes with the upper arm, then on to the wrist.
    now.copy(restFore).applyQuaternion(upperTurn);
    foreTurn.setFromUnitVectors(now, side.subVectors(wrist, elbow).normalize()).multiply(upperTurn);
    bones.fore.compose(elbow, foreTurn, one).multiply(move.makeTranslation(-restElbow.x, -restElbow.y, -restElbow.z));
  };
}

export async function kings(k: Kit): Promise<Artifact> {
  const group = new THREE.Group();
  const stone: Stone = {
    rimGlow: { value: k.glow.clone().multiplyScalar(0.56) },
    eyeGlow: { value: k.glow.clone().multiplyScalar(1.85) },
    mist: { value: new THREE.Vector2(-1e4, -1e4 + 1) },
  };
  const still = basalt(stone);
  const carved = await carvedKings(k);

  const sides = ([1, -1] as const).map((side, i) => {
    const king = carved[i];
    const standing = new THREE.Group();
    const bones: Bones = { upper: new THREE.Matrix4(), fore: new THREE.Matrix4(), fist: new THREE.Matrix4(), sword: new THREE.Matrix4() };
    const body = new THREE.Mesh(king.body, still);
    const moving = new THREE.Mesh(king.moving, basalt(stone, bones));
    // A seam of light down the blade's flat, which goes where the sword does.
    const length = king.rig.swordLength;
    const swordAt = new THREE.Matrix4().fromArray(king.rig.sword);
    const along = [0.2, length * 0.55, length - 0.32].map((down) =>
      new THREE.Vector3(0, -down, bladeThick(down, length) + 0.002).applyMatrix4(swordAt),
    );
    const glint = seam(along, 0.0035, k.light(1.4));
    for (const mesh of [body, moving, glint]) mesh.frustumCulled = false;
    standing.add(body, moving, glint);
    standing.rotation.y = 0.28;
    const root = new THREE.Group();
    root.add(standing);
    group.add(root);
    return { root, side, wield: wielder(king.rig, bones, glint) };
  });

  const haze = mist(k, 1, 1, 0.42);
  const figure = pilgrim(k, 0.11);
  group.add(haze, figure);

  const embers = motes(k, 22, 1.1, 1.6, [-1.2, 1.2]);
  embers.uniforms.uStrength.value = 1.1;
  group.add(embers.points);

  let raised = 0;
  let then = -1;

  return {
    group,
    update(t, engaged, look, frame) {
      const size = ((frame.top - frame.bottom) * 0.92) / (REACH - BASE);
      const lift = -((REACH + BASE) / 2 + 0.1) * size;
      sides.forEach(({ root, side }) => {
        root.scale.set(side * size, size, size);
        const edge = side > 0 ? frame.left : frame.right;
        root.position.set(edge + side * 0.35 * size, lift + Math.sin(t * 0.35 + side) * 0.006 * size, 0);
      });
      group.rotation.set(0, look.x * 0.025, 0);

      // The reader's scroll raises the swords: at rest while the kings are coming up into the screen, up by
      // the time they stand in the middle of it. (Under reduced motion they stay as carved.)
      const below = (frame.top + frame.bottom) / (2 * (frame.top - frame.bottom));
      const want = frame.reduced ? 0 : THREE.MathUtils.smootherstep(0.34 - below, 0, 0.36);
      // Eased after the scroll a little, so a wheel's steps do not jerk the swords (the first frame is where it is).
      const dt = THREE.MathUtils.clamp(t - then, 0, 0.1);
      raised = then < 0 || Math.abs(want - raised) < 5e-4 ? want : raised + (want - raised) * Math.min(1, dt * 7);
      then = t;
      for (const king of sides) king.wield(raised);

      // Where the mist is, in the scene's heights (the relic's holder scales and places this group).
      const holder = group.parent;
      const scale = (holder ? holder.scale.y : 1) * group.scale.y;
      const foot = (holder ? holder.position.y : 0) + (holder ? holder.scale.y : 1) * group.position.y + scale * (lift + BASE * size);
      stone.mist.value.set(foot, foot + scale * 0.54 * size);

      const centreX = (frame.left + frame.right) / 2;
      figure.position.set(centreX + 0.08, lift + BASE * size * 0.85, 0.6);
      haze.position.set(centreX, lift + BASE * size * 0.85, 0.4);
      haze.scale.set(frame.right - frame.left, 0.48, 1);
      stone.eyeGlow.value.copy(k.glow).multiplyScalar(1.55 + engaged * 1.35 + Math.sin(t * 1.2) * 0.12);
      stone.rimGlow.value.copy(k.glow).multiplyScalar(0.56 + engaged * 0.26);
      embers.uniforms.uEngaged.value = engaged;
    },
  };
}
