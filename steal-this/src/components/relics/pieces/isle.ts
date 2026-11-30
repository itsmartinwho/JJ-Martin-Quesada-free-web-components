import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { glowTexture, motes, plume, rnd, sprite, taperedTube, TAU, type Artifact, type Kit } from "../kit";

/*
 * The apartment hunter's relic: a floating island with a New York walk-up on
 * it, all in black — the one relic that is a scene, so the one with the most
 * in it. The rock is carved in stepped basalt strata and craggy facets with
 * one glowing oxblood seam, vines hanging from it with lanterns at their ends;
 * a broad waterfall pours off its edge, glassy at the lip, breaking into
 * streaks, fraying to spray and mist. On the turf: the house in black brick,
 * its windows burning behind curtains (some going dark and lighting again,
 * all of them burning when the relic is engaged), a fire escape, a chimney
 * smoking and a water tower on the roof; a bare black tree with embers for
 * buds, a lamp post, grass and ember-spores. Crows go round it.
 */

let cachedBrickTex: THREE.CanvasTexture | null = null;
function brickTexture() {
  if (cachedBrickTex) return cachedBrickTex;
  const w = 128;
  const h = 256;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = "#2c0e0b";
  g.fillRect(0, 0, w, h);
  const bh = 8;
  const bw = 20;
  for (let row = 0; row * bh < h; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let x = -off; x < w; x += bw) {
      const k = rnd(row * 31 + Math.round(x), 2);
      g.fillStyle = `rgb(${18 + k * 20}, ${8 + k * 5}, ${8 + k * 4})`;
      g.fillRect(x + 1, row * bh + 1, bw - 2, bh - 2);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.userData.shared = true;
  cachedBrickTex = t;
  return t;
}

let cachedWindowTex: THREE.CanvasTexture | null = null;
/** A window from outside at night: warm light, two curtains, the sash bars. */
function windowTexture() {
  if (cachedWindowTex) return cachedWindowTex;
  const w = 64;
  const h = 88;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const glow = g.createRadialGradient(w / 2, h * 0.52, 3, w / 2, h * 0.52, w * 0.85);
  glow.addColorStop(0, "#ffd8b8");
  glow.addColorStop(0.45, "#ff7a45");
  glow.addColorStop(1, "#d93814");
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);
  // Subtle interior ceiling/wall shadow and warm lamp falloff
  g.fillStyle = "rgba(35, 8, 5, 0.42)";
  g.fillRect(0, 0, w, h * 0.18);
  // Draped curtains on left and right
  g.fillStyle = "rgba(16, 4, 4, 0.88)";
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(w * 0.3, h * 0.38, w * 0.08, h);
  g.lineTo(0, h);
  g.fill();
  g.beginPath();
  g.moveTo(w, 0);
  g.quadraticCurveTo(w * 0.7, h * 0.38, w * 0.92, h);
  g.lineTo(w, h);
  g.fill();
  // Crisp brownstone window sash & mullions
  g.fillStyle = "#080303";
  g.fillRect(w / 2 - 1.5, 0, 3, h);
  g.fillRect(0, h * 0.48 - 2, w, 4);
  g.strokeStyle = "#160605";
  g.lineWidth = 6;
  g.strokeRect(0, 0, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData.shared = true;
  cachedWindowTex = t;
  return t;
}

/**
 * Fractured, stepped columnar basalt cliff monolith: angular geological
 * terraces, vertical columnar fracture planes, and a glowing oxblood/vermilion
 * mineral fault-line cutting across the rock face.
 */
function rock() {
  const radSegs = 44;
  const hSegs = 24;
  const profile: [number, number][] = [
    [0.0, -1.08],
    [0.045, -1.01],
    [0.14, -0.88],
    [0.29, -0.71],
    [0.44, -0.52],
    [0.59, -0.34],
    [0.72, -0.18],
    [0.82, -0.06],
    [0.81, 0.0],
  ];
  const curve = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r, y)));
  const geometry = new THREE.LatheGeometry(curve.getPoints(hSegs), radSegs);
  // Non-indexed or vertex-colored cliff strata with sharp facets
  const nonIndexed = geometry.toNonIndexed();
  geometry.dispose();
  const pos = nonIndexed.attributes.position;
  const colours = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();

  // Displace each vertex deterministically by its original position so shared
  // corners stay watertight while flat triangle normals give crisp rock facets.
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const a = Math.atan2(v.z, v.x);
    const r = Math.hypot(v.x, v.z);
    // Columnar basalt vertical ribs (18 columns around the island) + stepped horizontal shelves
    const colAngle = Math.floor(((a + Math.PI) / TAU) * 18) / 18;
    const colNoise = Math.sin(colAngle * TAU * 3 + 0.7) * 0.5 + Math.cos(colAngle * TAU * 7) * 0.5;
    const rawWobble = Math.sin(a * 3 + v.y * 4.5) * 0.45 + Math.sin(a * 7 - v.y * 8 + 1.2) * 0.35 + colNoise * 0.25;
    const depthFade = Math.min(1, -v.y * 3.2 + 0.15);
    const shelf = Math.sin(v.y * 28 + Math.sin(a * 2) * 1.4) * 0.018 * depthFade;
    const k = Math.max(0.25, 1 + (0.14 * rawWobble + shelf) * depthFade);
    const yStep = v.y + (r < 0.72 ? Math.floor(rawWobble * 4) * 0.012 * depthFade : 0);
    pos.setXYZ(i, v.x * k, yStep, v.z * k);

    // Geological strata: dark basalt bands, one glowing oxblood/vermilion mineral seam, dark turf rim
    const seamY = -0.31 + 0.045 * Math.sin(a * 2 + 0.6);
    const seamDist = Math.abs(v.y - seamY);
    const band = Math.sin((v.y + rawWobble * 0.035) * 56);
    let cr = 0.042;
    let cg = 0.022;
    let cb = 0.02;
    if (band > 0.25) {
      cr = 0.068;
      cg = 0.032;
      cb = 0.028;
    } else if (band < -0.55) {
      cr = 0.022;
      cg = 0.011;
      cb = 0.011;
    }
    if (seamDist < 0.038) {
      const hot = 1 - seamDist / 0.038;
      cr = 0.26 + hot * 0.42;
      cg = 0.055 + hot * 0.1;
      cb = 0.03 + hot * 0.04;
    } else if (v.y > -0.065) {
      cr = 0.085;
      cg = 0.026;
      cb = 0.022;
    }
    colours[i * 3] = cr;
    colours[i * 3 + 1] = cg;
    colours[i * 3 + 2] = cb;
  }
  nonIndexed.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  nonIndexed.computeVertexNormals();
  return new THREE.Mesh(
    nonIndexed,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.12 }),
  );
}

export function isle(k: Kit): Artifact {
  const group = new THREE.Group();
  group.add(rock());
  const turf = new THREE.Mesh(
    new THREE.CylinderGeometry(0.8, 0.82, 0.05, 56),
    new THREE.MeshStandardMaterial({ color: 0x120504, roughness: 0.88 }),
  );
  turf.position.y = 0.02;
  group.add(turf);

  // Fine dark sedge grass tufts and delicate pinpoint ember-spores over the turf, clear of the house.
  const free = (x: number, z: number) => !(x > -0.18 && x < 0.3 && z > -0.28 && z < 0.18);
  const tufts = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.007, 0.055, 4),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }),
    96,
  );
  const flowers = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.0055, 6, 5),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    28,
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const tint = new THREE.Color();
  let tuftCount = 0;
  let flowerCount = 0;
  for (let i = 0; tuftCount < 96 && i < 360; i++) {
    const a = rnd(i, 21) * TAU;
    const r = Math.sqrt(rnd(i, 22)) * 0.74;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (!free(x, z)) continue;
    q.setFromEuler(new THREE.Euler((rnd(i, 23) - 0.5) * 0.45, rnd(i, 26) * TAU, (rnd(i, 24) - 0.5) * 0.45));
    s.setScalar(0.65 + rnd(i, 25) * 0.65);
    m.compose(p.set(x, 0.062, z), q, s);
    tufts.setMatrixAt(tuftCount, m);
    tufts.setColorAt(tuftCount, tint.setHSL(0.01, 0.5, 0.04 + rnd(i, 27) * 0.06));
    tuftCount++;
    if (flowerCount < 28 && rnd(i, 28) < 0.3) {
      m.compose(p.set(x + 0.012, 0.078, z), q.identity(), s.setScalar(0.75 + rnd(i, 29) * 0.5));
      flowers.setMatrixAt(flowerCount, m);
      flowers.setColorAt(flowerCount, flowerCount % 3 ? tint.copy(k.glow).multiplyScalar(1.5) : tint.setRGB(1.9, 1.3, 0.95));
      flowerCount++;
    }
  }
  tufts.count = tuftCount;
  flowers.count = flowerCount;
  group.add(tufts, flowers);

  // The New York Brownstone / Walk-up: static parts merged by material for minimal draw calls.
  const house = new THREE.Group();
  house.position.set(0.06, 0.045, -0.05);
  const bricks = brickTexture();
  const brick = new THREE.MeshStandardMaterial({ map: bricks, roughness: 0.84 });
  bricks.repeat.set(1.3, 2.4);
  const iron = new THREE.MeshStandardMaterial({ color: 0x0a0505, roughness: 0.42, metalness: 0.48 });
  const stone = new THREE.MeshStandardMaterial({ color: 0x260d0a, roughness: 0.72 });

  const HW = 0.36;
  const HH = 0.64;
  const HD = 0.3;

  const brickParts: THREE.BufferGeometry[] = [];
  const stoneParts: THREE.BufferGeometry[] = [];
  const ironParts: THREE.BufferGeometry[] = [];
  const addBox = (target: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx || ry || rz) {
      m.makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
      g.applyMatrix4(m);
    }
    g.translate(x, y, z);
    target.push(g);
  };

  // Main brick body + rooftop chimney stack
  addBox(brickParts, HW, HH, HD, 0, HH / 2, 0);
  addBox(brickParts, 0.048, 0.105, 0.048, -0.12, HH + 0.06, -0.08);
  house.add(new THREE.Mesh(mergeGeometries(brickParts, false), brick));

  // Rusticated brownstone ground-floor plinth, belt course, corner quoins, cornice dentils, and front stoop
  addBox(stoneParts, HW + 0.012, 0.17, HD + 0.012, 0, 0.085, 0);
  addBox(stoneParts, HW + 0.022, 0.016, HD + 0.022, 0, 0.172, 0);
  addBox(stoneParts, 0.058, 0.014, 0.058, -0.12, HH + 0.112, -0.08); // chimney cap
  for (let i = 0; i < 16; i++) {
    addBox(stoneParts, 0.013, 0.018, 0.014, -HW / 2 + 0.02 + i * ((HW - 0.04) / 15), HH - 0.016, HD / 2 + 0.008);
  }
  // Stepped brownstone stoop with side cheek-walls
  for (let step = 0; step < 4; step++) {
    addBox(stoneParts, 0.105, 0.016, 0.058 - step * 0.012, 0, 0.008 + step * 0.016, HD / 2 + 0.034 - step * 0.006);
  }
  for (const side of [-1, 1]) {
    addBox(stoneParts, 0.014, 0.068, 0.056, side * 0.056, 0.034, HD / 2 + 0.028);
  }

  // Windows (lit/dark) batched into one InstancedMesh + stone sills and lintels
  const winTex = windowTexture();
  const lit = new THREE.MeshBasicMaterial({ map: winTex, color: new THREE.Color(1.75, 1.32, 1.1) });
  const winMat = new THREE.MeshBasicMaterial({ map: winTex, color: 0xffffff });
  const litColour = new THREE.Color(1.75, 1.32, 1.1);
  const darkColour = new THREE.Color(0.06, 0.02, 0.02);
  const pane = new THREE.PlaneGeometry(0.068, 0.092);
  const windowCount = 12;
  const windowsMesh = new THREE.InstancedMesh(pane, winMat, windowCount);
  let winIdx = 0;
  const addWindow = (x: number, y: number, z: number, turn: number) => {
    m.compose(p.set(x, y, z), q.setFromEuler(new THREE.Euler(0, turn, 0)), s.setScalar(1));
    windowsMesh.setMatrixAt(winIdx, m);
    windowsMesh.setColorAt(winIdx, litColour);
    winIdx++;
    const sx = x + Math.sin(turn) * 0.008;
    const sz = z + Math.cos(turn) * 0.008;
    // Projecting sill below and hooded lintel above
    addBox(stoneParts, 0.086, 0.011, 0.02, sx, y - 0.052, sz, 0, turn, 0);
    addBox(stoneParts, 0.09, 0.014, 0.022, sx, y + 0.053, sz, 0, turn, 0);
  };
  for (let floor = 0; floor < 3; floor++) {
    const y = 0.25 + floor * 0.14;
    for (const col of [-1, 1]) {
      addWindow(col * 0.086, y, HD / 2 + 0.007, 0);
      addWindow(HW / 2 + 0.007, y, col * 0.075, Math.PI / 2);
    }
  }
  house.add(windowsMesh);

  // Door, glowing transom, and cornice/parapet/fire-escape/water-tower in iron/trim
  const door = new THREE.Mesh(
    new THREE.PlaneGeometry(0.072, 0.115),
    new THREE.MeshStandardMaterial({ color: 0x240705, roughness: 0.48 }),
  );
  door.position.set(0, 0.112, HD / 2 + 0.008);
  const transom = new THREE.Mesh(new THREE.PlaneGeometry(0.072, 0.026), lit);
  transom.position.set(0, 0.188, HD / 2 + 0.008);
  house.add(door, transom);

  // Projecting roof cornice and stepped parapet
  addBox(ironParts, HW + 0.052, 0.032, HD + 0.052, 0, HH + 0.008, 0);
  addBox(ironParts, HW + 0.024, 0.022, HD + 0.024, 0, HH + 0.032, 0);

  // Cast-iron fire escape: 3 balconies, vertical rails, corner posts, and zig-zag diagonal stair flights
  for (const y of [0.21, 0.35, 0.49]) {
    addBox(ironParts, 0.205, 0.007, 0.048, 0.085, y, HD / 2 + 0.026);
    addBox(ironParts, 0.205, 0.004, 0.004, 0.085, y + 0.044, HD / 2 + 0.048);
    addBox(ironParts, 0.205, 0.003, 0.003, 0.085, y + 0.022, HD / 2 + 0.048);
    for (const x of [-0.015, 0.035, 0.085, 0.135, 0.185]) {
      addBox(ironParts, 0.0035, 0.044, 0.0035, x, y + 0.022, HD / 2 + 0.048);
    }
  }
  // Diagonal stair stringers between fire-escape landings + drop ladder
  addBox(ironParts, 0.006, 0.165, 0.006, 0.085, 0.28, HD / 2 + 0.038, 0, 0, 0.58);
  addBox(ironParts, 0.006, 0.165, 0.006, 0.085, 0.42, HD / 2 + 0.038, 0, 0, -0.58);
  addBox(ironParts, 0.005, 0.14, 0.004, 0.175, 0.16, HD / 2 + 0.045);

  // Water tower on the roof: steel trestle legs + cross-braces + wooden stave tank + iron hoops + conical roof
  const tx = 0.075;
  const ty = HH + 0.035;
  const tz = -0.01;
  for (const [lx, lz] of [
    [-0.044, -0.044],
    [0.044, -0.044],
    [-0.044, 0.044],
    [0.044, 0.044],
  ]) {
    const leg = new THREE.CylinderGeometry(0.0045, 0.0055, 0.085, 6);
    leg.translate(tx + lx, ty + 0.042, tz + lz);
    ironParts.push(leg);
  }
  addBox(ironParts, 0.096, 0.004, 0.004, tx, ty + 0.042, tz - 0.044, 0, 0, 0.65);
  addBox(ironParts, 0.096, 0.004, 0.004, tx, ty + 0.042, tz + 0.044, 0, 0, -0.65);
  for (const hy of [0.105, 0.145, 0.185]) {
    const hoop = new THREE.TorusGeometry(0.071, 0.0035, 6, 24);
    hoop.rotateX(Math.PI / 2);
    hoop.translate(tx, ty + hy, tz);
    ironParts.push(hoop);
  }
  const cap = new THREE.ConeGeometry(0.082, 0.068, 24);
  cap.translate(tx, ty + 0.242, tz);
  ironParts.push(cap);

  // Rooftop glass conservatory / studio skylight hut beside the water tower:
  // iron mullions & ridge bar merged into ironParts, glowing amber glass panes inside.
  const hutX = -0.065;
  const hutY = HH + 0.032;
  const hutZ = 0.035;
  for (const fx of [-0.068, 0, 0.068]) {
    addBox(ironParts, 0.006, 0.082, 0.13, hutX + fx, hutY + 0.04, hutZ);
  }
  addBox(ironParts, 0.145, 0.008, 0.008, hutX, hutY + 0.128, hutZ);

  for (const g of stoneParts) g.deleteAttribute("uv");
  for (const g of ironParts) g.deleteAttribute("uv");
  house.add(new THREE.Mesh(mergeGeometries(stoneParts, false), stone));
  house.add(new THREE.Mesh(mergeGeometries(ironParts, false), iron));

  const hutGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.05, 1.38, 0.95) });
  const hutBody = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.078, 0.125), hutGlow);
  hutBody.position.set(hutX, hutY + 0.039, hutZ);
  const hutRoof = new THREE.Mesh(new THREE.ConeGeometry(0.098, 0.052, 4), hutGlow);
  hutRoof.rotation.y = Math.PI / 4;
  hutRoof.position.set(hutX, hutY + 0.104, hutZ);
  const hutHalo = sprite(glowTexture(), new THREE.Color(1.0, 0.48, 0.22), 0.72);
  hutHalo.position.set(hutX, hutY + 0.07, hutZ);
  hutHalo.scale.set(0.42, 0.3, 1);
  house.add(hutBody, hutRoof, hutHalo);

  const wood = new THREE.MeshStandardMaterial({ color: 0x1a0907, roughness: 0.62, metalness: 0.18 });
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.067, 0.071, 0.13, 24), wood);
  tank.position.set(tx, ty + 0.145, tz);
  house.add(tank);
  group.add(house);

  const smoke = plume(k, {
    count: 26,
    origin: [house.position.x - 0.12, house.position.y + HH + 0.12, house.position.z - 0.08],
    spread: [0.02, 0.01, 0.02],
    velocity: [0.03, 0.18, 0],
    scatter: [0.05, 0.05, 0.05],
    life: 3.2,
    size: [0.04, 0.16],
    sway: 0.06,
    colour: new THREE.Color(0.55, 0.12, 0.06),
    strength: 0.7,
  });
  group.add(smoke.points);

  // A bare black tree, its limbs merged into one mesh, its buds embers, sparks lifting off it.
  const tree = new THREE.Group();
  tree.position.set(-0.42, 0.04, 0.16);
  const treeParts: THREE.BufferGeometry[] = [];
  const addLimb = (pts: [number, number, number][], r: number) => {
    const g = taperedTube(
      new THREE.CatmullRomCurve3(pts.map((pt) => new THREE.Vector3(...pt))),
      (u) => r * (1 - u * 0.8),
      18,
      7,
    );
    g.deleteAttribute("uv");
    treeParts.push(g);
  };
  addLimb([[0, 0, 0], [0.02, 0.14, 0], [-0.02, 0.26, 0.01], [0.0, 0.36, 0]], 0.028);
  const tips: THREE.Vector3[] = [];
  const branches: [number, number, number][][] = [
    [[0, 0.22, 0], [-0.1, 0.32, 0.02], [-0.2, 0.42, 0.0]],
    [[0, 0.26, 0], [0.1, 0.36, -0.02], [0.18, 0.47, 0.02]],
    [[0, 0.34, 0], [-0.04, 0.46, 0.03], [-0.02, 0.58, 0.0]],
    [[-0.1, 0.32, 0.02], [-0.17, 0.35, 0.06], [-0.26, 0.34, 0.08]],
    [[0.1, 0.36, -0.02], [0.17, 0.4, -0.08], [0.24, 0.38, -0.12]],
  ];
  branches.forEach((b) => {
    addLimb(b, 0.012);
    tips.push(new THREE.Vector3(...b[b.length - 1]));
  });
  tree.add(new THREE.Mesh(mergeGeometries(treeParts, false), k.obsidian));
  const budGeom = new THREE.SphereGeometry(0.014, 8, 6);
  const budMat = k.light(2.4);
  const budsMesh = new THREE.InstancedMesh(budGeom, budMat, tips.length);
  tree.add(budsMesh);
  group.add(tree);
  const sparksOff = plume(k, {
    count: 22,
    origin: [-0.42, 0.5, 0.16],
    spread: [0.3, 0.2, 0.15],
    velocity: [0.02, 0.12, 0],
    scatter: [0.06, 0.05, 0.04],
    life: 3,
    size: [0.02, 0.006],
    sway: 0.08,
    strength: 2,
  });
  group.add(sparksOff.points);

  // A lamp post at the turf's edge.
  const lamp = new THREE.Group();
  lamp.position.set(0.44, 0.04, 0.34);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.009, 0.24, 8), iron);
  pole.position.y = 0.12;
  const lantern = new THREE.Mesh(
    new THREE.SphereGeometry(0.02, 12, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.2, 0.75) }),
  );
  lantern.position.y = 0.25;
  const halo = sprite(glowTexture(), new THREE.Color(1, 0.4, 0.2), 0.7);
  halo.position.y = 0.25;
  halo.scale.setScalar(0.16);
  lamp.add(pole, lantern, halo);
  group.add(lamp);

  // Vines hanging from the rim, merged into one mesh, lanterns at their ends.
  const vine = new THREE.MeshStandardMaterial({ color: 0x120605, roughness: 0.8 });
  const vineParts: THREE.BufferGeometry[] = [];
  const bulbGeom = new THREE.SphereGeometry(0.018, 10, 8);
  const bulbMat = k.light(2.2);
  const lanternPos: THREE.Vector3[] = [];
  for (let i = 0; i < 5; i++) {
    const a = 0.6 + i * 0.55;
    const top = new THREE.Vector3(Math.cos(a) * 0.78, -0.02, Math.sin(a) * 0.78);
    const drop = 0.22 + rnd(i, 41) * 0.22;
    const curve = new THREE.CatmullRomCurve3([
      top,
      top.clone().add(new THREE.Vector3(Math.cos(a) * 0.04, -drop * 0.4, Math.sin(a) * 0.04)),
      top.clone().add(new THREE.Vector3(Math.cos(a) * 0.02, -drop, Math.sin(a) * 0.02)),
    ]);
    const vg = taperedTube(curve, () => 0.0055, 14, 5);
    vg.deleteAttribute("uv");
    vineParts.push(vg);
    lanternPos.push(curve.getPoint(1));
  }
  const lanternsMesh = new THREE.InstancedMesh(bulbGeom, bulbMat, lanternPos.length);
  group.add(new THREE.Mesh(mergeGeometries(vineParts, false), vine), lanternsMesh);

  // The waterfall: two sheets of water pouring off the front edge — glassy
  // where they roll over the lip, breaking into streaks as they fall, their
  // edges fraying, thinning to spray — and a spray of drops and a billow of
  // mist below.
  const fallCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.3, 0.03, 0.72),
    new THREE.Vector3(-0.31, -0.04, 0.84),
    new THREE.Vector3(-0.32, -0.4, 0.93),
    new THREE.Vector3(-0.33, -1.0, 0.97),
  ]);
  const sheet = (spread: number, shift: number) => {
    const geometry = new THREE.BufferGeometry();
    const positions: number[] = [];
    const uvs: number[] = [];
    const index: number[] = [];
    const steps = 28;
    const across = 6;
    const at = new THREE.Vector3();
    for (let i = 0; i <= steps; i++) {
      fallCurve.getPointAt(i / steps, at);
      const w = (0.13 + (i / steps) * 0.1) * spread;
      for (let j = 0; j <= across; j++) {
        const u = j / across;
        positions.push(at.x + (u - 0.5) * 2 * w, at.y, at.z + shift + Math.sin(u * Math.PI) * 0.025);
        uvs.push(u, i / steps);
        if (i < steps && j < across) {
          const a = i * (across + 1) + j;
          const b = a + across + 1;
          index.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(index);
    return geometry;
  };
  const waterVert = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
  const waterFrag = /* glsl */ `
        uniform float uTime;
        uniform float uSeed;
        varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        void main() {
          float x = vUv.x;
          float y = vUv.y; // 0 at the lip, 1 at the foot
          float t = uTime + uSeed;
          vec2 q = vec2(x * 24.0 + uSeed * 3.0, y * 2.4 - t * 1.7);
          float n = noise(q) * 0.5 + noise(q * vec2(2.2, 2.0) + 7.0) * 0.3 + noise(q * vec2(5.0, 3.5) + 3.0) * 0.2;
          float fine = noise(vec2(x * 80.0, y * 7.0 - t * 3.4));
          float streaks = smoothstep(0.3, 0.85, n * 0.75 + fine * 0.4);
          float lip = smoothstep(0.14, 0.0, y);
          float body = mix(streaks, 0.9, lip);
          float fray = noise(vec2(y * 9.0 - t * 1.4, x * 3.0 + uSeed));
          float edge = smoothstep(0.0, 0.1 + 0.16 * y, x - fray * 0.14 * y) * smoothstep(1.0, 0.9 - 0.16 * y, x + fray * 0.14 * y);
          float fade = smoothstep(1.0, 0.55, y) * (0.8 + 0.2 * noise(vec2(x * 12.0, y * 4.0 - t * 2.0)));
          float a = body * edge * fade;
          float fine2 = fine * fine;
          vec3 c = vec3(1.3, 0.42, 0.2) * (0.55 + 0.9 * n) + vec3(1.7, 1.05, 0.72) * (fine2 * fine2 * fine) * 1.1 + vec3(1.8, 1.1, 0.8) * lip * 0.45;
          gl_FragColor = vec4(c * a, a * 0.9);
        }`;
  const water = (seed: number) =>
    new THREE.ShaderMaterial({
      vertexShader: waterVert,
      fragmentShader: waterFrag,
      uniforms: { uTime: k.shared.uTime, uSeed: { value: seed } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
  group.add(new THREE.Mesh(sheet(1, 0), water(0)), new THREE.Mesh(sheet(0.86, 0.02), water(4.7)));
  const drops = plume(k, {
    count: 90,
    origin: [-0.31, -0.02, 0.8],
    spread: [0.26, 0.02, 0.03],
    velocity: [0, -0.15, 0.12],
    scatter: [0.16, 0.12, 0.08],
    gravity: [0, -1.1, 0],
    life: 1.2,
    size: [0.018, 0.01],
    colour: new THREE.Color(1.0, 0.45, 0.22),
    strength: 1.6,
  });
  const mistBank = plume(k, {
    count: 40,
    origin: [-0.33, -1.0, 0.97],
    spread: [0.42, 0.06, 0.16],
    velocity: [0, 0.07, 0.03],
    scatter: [0.14, 0.04, 0.08],
    life: 3,
    size: [0.1, 0.34],
    sway: 0.05,
    colour: new THREE.Color(0.6, 0.16, 0.08),
    strength: 0.5,
  });
  group.add(drops.points, mistBank.points);

  // Three crows wheeling round, wings beating on the GPU (zero per-frame buffer uploads).
  const birdGeometry = new THREE.BufferGeometry();
  birdGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [
        0, 0, 0.032, // 0: beak
        0, 0, -0.028, // 1: tail
        -0.036, 0.006, 0.002, // 2: left inner wing
        -0.075, 0, -0.014, // 3: left wingtip
        0.036, 0.006, 0.002, // 4: right inner wing
        0.075, 0, -0.014, // 5: right wingtip
      ],
      3,
    ),
  );
  birdGeometry.setIndex([0, 1, 2, 2, 1, 3, 0, 4, 1, 4, 5, 1]);
  const birdVert = /* glsl */ `
        uniform float uTime;
        uniform float uPhase;
        void main() {
          vec3 p = position;
          float span = abs(p.x) / 0.075;
          float flap = sin(uTime * 11.0 + uPhase * 3.0 - span * 0.6) * 0.038 * span;
          p.y += flap;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`;
  const birdFrag = /* glsl */ `
        void main() { gl_FragColor = vec4(0.012, 0.006, 0.006, 1.0); }`;
  const birds = [0, 1, 2].map((i) => {
    const phase = i * 2.1;
    const mat = new THREE.ShaderMaterial({
      vertexShader: birdVert,
      fragmentShader: birdFrag,
      uniforms: { uTime: k.shared.uTime, uPhase: { value: phase } },
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(birdGeometry, mat);
    group.add(mesh);
    return { mesh, r: 0.95 + i * 0.12, h: 0.75 + i * 0.1, speed: 0.5 + i * 0.12, phase };
  });

  const dust = motes(k, 40, 0.9, 1.3, [-0.4, 0.9]);
  group.add(dust.points);

  const ahead = new THREE.Vector3();
  const instMat = new THREE.Matrix4();
  const instQuat = new THREE.Quaternion();
  const instScale = new THREE.Vector3();
  let lastWinMask = (1 << windowCount) - 1;
  return {
    group,
    update(t, engaged) {
      // The windows come and go, each at its own pace; engaged, all are lit.
      let winMask = 0;
      for (let i = 0; i < windowCount; i++) {
        if (engaged > 0.5 || Math.sin(t * 0.21 + i * 2.7) > -0.55) winMask |= 1 << i;
      }
      if (winMask !== lastWinMask) {
        lastWinMask = winMask;
        for (let i = 0; i < windowCount; i++) {
          windowsMesh.setColorAt(i, winMask & (1 << i) ? litColour : darkColour);
        }
        if (windowsMesh.instanceColor) windowsMesh.instanceColor.needsUpdate = true;
      }
      tree.rotation.z = Math.sin(t * 0.9) * 0.03;
      for (let i = 0; i < tips.length; i++) {
        instScale.setScalar(0.8 + Math.max(0, Math.sin(t * 1.7 + i * 1.9)) * 0.7);
        instMat.compose(tips[i], instQuat, instScale);
        budsMesh.setMatrixAt(i, instMat);
      }
      budsMesh.instanceMatrix.needsUpdate = true;
      for (let i = 0; i < lanternPos.length; i++) {
        instScale.setScalar(1 + Math.sin(t * 2 + i) * 0.15);
        instMat.compose(lanternPos[i], instQuat, instScale);
        lanternsMesh.setMatrixAt(i, instMat);
      }
      lanternsMesh.instanceMatrix.needsUpdate = true;
      birds.forEach((b) => {
        const a = t * b.speed * (1 + engaged * 0.8) + b.phase;
        b.mesh.position.set(Math.cos(a) * b.r, b.h + Math.sin(a * 2) * 0.05, Math.sin(a) * b.r * 0.5);
        ahead.set(Math.cos(a + 0.1) * b.r, b.h, Math.sin(a + 0.1) * b.r * 0.5);
        b.mesh.lookAt(ahead.applyMatrix4(group.matrixWorld));
      });
      smoke.uniforms.uRate.value = 1 + engaged * 0.6;
      dust.uniforms.uEngaged.value = engaged;
    },
  };
}
