// The cave: Hyperspeed Nostalgia Part 1 (Cave Paintings ↔ DeepDream).
// A rough rock tunnel leads from the gallery's entrance wall into a domed cave lit only by
// flickering torches. Paintings sit on the rock, dim in the firelight, and come alive when
// you pick them up.
//
// Lighting here is its own small shader (torches + a warm spill from the gallery doorway),
// so the gallery's sunlight can't leak in and the torches don't cost the gallery anything.
import * as THREE from 'three';
import { rng, makeCanvas } from './glass.js';

export const CAVE = {
  RX: 7.8, RY: 8, RZ: 8, CY: -1.5, // dome: ellipsoid radii and center height (the floor cuts it at y = 0).
                                   // RX < 8 keeps the cave out of view of the lobby's glass wall (x = -8).
  TR: 1.8, TCY: 1.2,               // tunnel radius and axis height (floor cut at y = 0, top at 3.0)
  TUNNEL: 7,                       // tunnel length from the doorway to the cave mouth
  DOOR_HALF: 1.1, DOOR_SPRING: 1.9, // doorway: half width, height where the arch starts (top = 3.0)
};
const MAX_TORCHES = 10;
const V3 = THREE.Vector3;
const rect = (minX, maxX, minZ, maxZ) => ({ type: 'rect', minX, maxX, minZ, maxZ });
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// The doorway outline (in the wall's own x/y), shared by the wall hole and its stone frame.
export function doorwayPath(path, grow = 0) {
  const w = CAVE.DOOR_HALF + grow, s = CAVE.DOOR_SPRING;
  path.moveTo(-w, 0);
  path.lineTo(-w, s);
  path.absarc(0, s, w, Math.PI, 0, true);
  path.lineTo(w, 0);
  path.lineTo(-w, 0);
  return path;
}

// ---------- Textures ----------
function rockTexture() {
  const S = 1024;
  const [c, ctx] = makeCanvas(S, S);
  const r = rng(1312);
  ctx.fillStyle = '#7a6551';
  ctx.fillRect(0, 0, S, S);
  const blot = (x, y, rad, col) => { // wraps around the edges so the texture tiles
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
    }
  };
  const tones = ['214,196,168', '160,104,58', '46,32,22', '128,118,104', '188,150,110'];
  for (let k = 0; k < 280; k++) blot(r() * S, r() * S, 20 + r() * r() * 240, `rgba(${tones[Math.floor(r() * tones.length)]},${0.12 + r() * 0.25})`);
  // DeepDream pareidolia: faint concentric "eyes" and ripples in the stone
  for (let k = 0; k < 90; k++) {
    const x = r() * S, y = r() * S, rad = 5 + r() * 22;
    for (let j = 1; j <= 4; j++) {
      ctx.strokeStyle = j % 2 ? `rgba(255,236,210,${0.06 + r() * 0.1})` : `rgba(30,20,14,${0.08 + r() * 0.12})`;
      ctx.lineWidth = 1 + r() * 1.5;
      ctx.beginPath();
      ctx.arc(x, y, (rad * j) / 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(20,12,8,0.35)';
    ctx.beginPath();
    ctx.arc(x, y, rad * 0.12, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let k = 0; k < 900; k++) { // ripple marks
    const x = r() * S, y = r() * S, a = r() * Math.PI, len = 6 + r() * 16;
    ctx.strokeStyle = `rgba(255,240,220,${0.03 + r() * 0.05})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + 3, y + Math.sin(a) * len * 0.5 - 3, x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  for (let k = 0; k < 40; k++) { // cracks
    let x = r() * S, y = r() * S;
    ctx.strokeStyle = `rgba(22,14,10,${0.25 + r() * 0.3})`;
    ctx.lineWidth = 0.8 + r() * 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let t = 0; t < 12; t++) { x += (r() - 0.5) * 40; y += (r() - 0.3) * 30; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  for (let k = 0; k < 6000; k++) { // mineral speckles
    ctx.fillStyle = r() < 0.5 ? `rgba(255,250,240,${r() * 0.12})` : `rgba(0,0,0,${r() * 0.15})`;
    ctx.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function flameTexture() {
  const [c, ctx] = makeCanvas(128, 256);
  const g = ctx.createRadialGradient(64, 190, 2, 64, 170, 120);
  g.addColorStop(0, 'rgba(255,250,220,1)');
  g.addColorStop(0.2, 'rgba(255,205,110,0.95)');
  g.addColorStop(0.5, 'rgba(255,120,30,0.6)');
  g.addColorStop(1, 'rgba(160,30,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); // teardrop
  ctx.moveTo(64, 10);
  ctx.bezierCurveTo(100, 90, 118, 170, 64, 240);
  ctx.bezierCurveTo(10, 170, 28, 90, 64, 10);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function glowTexture() {
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,170,80,0.55)');
  g.addColorStop(0.4, 'rgba(255,120,40,0.18)');
  g.addColorStop(1, 'rgba(255,90,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------- Torchlight shader ----------
const torch = {
  torchPos: { value: Array.from({ length: MAX_TORCHES }, () => new V3()) },
  torchColor: { value: Array.from({ length: MAX_TORCHES }, () => new THREE.Color(0xff9a4a)) },
  torchPower: { value: new Array(MAX_TORCHES).fill(0) },
  torchCount: { value: 0 },
  ambient: { value: new THREE.Color(0x050403) },
  doorGlow: { value: new THREE.Color(0xfff0d8).multiplyScalar(0.55) }, // gallery light spilling in
  doorZ: { value: 0 },
  exitPoint: { value: new V3(1e6, 0, 0) }, // the exit tunnel's end (the next room's light spills in from there)
  exitDir: { value: new V3(1, 0, 0) },
};

const VERT = /* glsl */ `
  varying vec2 vUv; varying vec3 vWorld; varying vec3 vNormal;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const FRAG = /* glsl */ `
  #define MAX_TORCHES ${MAX_TORCHES}
  uniform sampler2D map; uniform sampler2D rockMap; uniform vec2 uvScale; uniform vec3 tint; uniform float veil;
  uniform vec3 torchPos[MAX_TORCHES]; uniform vec3 torchColor[MAX_TORCHES]; uniform float torchPower[MAX_TORCHES];
  uniform int torchCount; uniform vec3 ambient; uniform vec3 doorGlow; uniform float doorZ; uniform vec3 exitPoint; uniform vec3 exitDir;
  varying vec2 vUv; varying vec3 vWorld; varying vec3 vNormal;
  void main() {
    vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 light = ambient + doorGlow * exp(-max(vWorld.z - doorZ, 0.0) / 2.2) + doorGlow * exp(-max(dot(exitPoint - vWorld, exitDir), 0.0) / 2.2);
    for (int i = 0; i < MAX_TORCHES; i++) {
      if (i >= torchCount) break;
      vec3 L = torchPos[i] - vWorld;
      float d = length(L);
      float ndl = max(dot(n, L / d), 0.0) * 0.75 + 0.25;
      light += torchColor[i] * torchPower[i] * ndl / (1.0 + d * d * 0.6); // pools of light, dark between
    }
  #ifdef PAINTING
    vec4 p = texture2D(map, vUv);
    float rk = dot(texture2D(rockMap, vUv * vec2(2.0, 1.4)).rgb, vec3(0.33));
    float e = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    float a = smoothstep(0.0, 0.08, e + (rk - 0.45) * 0.1);   // ragged pigment edge
    gl_FragColor = vec4(p.rgb * mix(0.7, 1.15, rk) * veil * light, a);
  #elif defined(TRIPLANAR)
    // Rock mapped by world position (no stretching or pinching on the dome)
    vec3 an = abs(n); an /= (an.x + an.y + an.z);
    vec3 base = texture2D(map, vWorld.zy * uvScale.x).rgb * an.x
              + texture2D(map, vWorld.xz * uvScale.x).rgb * an.y
              + texture2D(map, vWorld.xy * uvScale.x).rgb * an.z;
    gl_FragColor = vec4(base * tint * light, 1.0);
  #else
    gl_FragColor = vec4(texture2D(map, vUv * uvScale).rgb * tint * light, 1.0);
  #endif
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function torchlit({ map, uvScale = [1, 1], tint = 0xffffff, painting = false, triplanar = false, rockMap = null, veil = 1 }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...torch,
      map: { value: map }, rockMap: { value: rockMap || map },
      uvScale: { value: new THREE.Vector2(...uvScale) }, tint: { value: new THREE.Color(tint) }, veil: { value: veil },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    defines: painting ? { PAINTING: '' } : triplanar ? { TRIPLANAR: '' } : {},
    side: painting ? THREE.FrontSide : THREE.DoubleSide,
    transparent: painting,
  });
}

// Smooth 3D "noise" from a few seeded sine waves, roughly -1..1.
function makeNoise(seed) {
  const r = rng(seed);
  const waves = Array.from({ length: 6 }, (_, i) => ({
    k: new V3(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(0.35 * (i + 1)), p: r() * 6.283, a: 1 / (i + 1),
  }));
  const norm = waves.reduce((s, w) => s + w.a, 0);
  return (x, y, z) => waves.reduce((s, w) => s + Math.sin(x * w.k.x + y * w.k.y + z * w.k.z + w.p) * w.a, 0) / norm * 1.8;
}

// ---------- Build ----------
// doorZ: the z of the gallery wall the tunnel starts from (the tunnel runs toward +z).
// exitLength > 0 adds a second tunnel out the far side of the cave (toward +z), for the next room.
export function buildCave(scene, { doorZ = 0, exitLength = 0, paintingCount = 5, hideable = (o) => o, obstacles = [] } = {}) {
  const { RX, RY, RZ, CY, TR, TCY, TUNNEL } = CAVE;
  const floorS = Math.sqrt(1 - (CY / RY) ** 2);
  const headS = Math.sqrt(1 - ((1.9 - CY) / RY) ** 2);
  const zEntry = doorZ + TUNNEL;                // where the tunnel meets the cave at floor level
  const cx = 0, cz = zEntry + RZ * floorS;      // cave center
  const tunnelEnd = zEntry + 1.5;               // the tunnel pokes a little way into the cave
  const hasExit = exitLength > 0;
  // The exit leaves through the cave's north side (toward +x)
  const xFar = cx + RX * floorS;                 // north wall of the cave at floor level
  const exitX = xFar + exitLength;               // where the exit tunnel ends (the next room's doorway)
  const exitStart = xFar - 1.5;
  torch.doorZ.value = doorZ;
  torch.exitPoint.value.set(hasExit ? exitX : 1e6, 0, cz);
  const rock = rockTexture();
  const noise = makeNoise(7);

  // Points on the dome wall: angle around (π = toward the tunnel) and height
  const wallAt = (phi, y) => {
    const s = Math.sqrt(1 - ((y - CY) / RY) ** 2);
    const p = new V3(cx + RX * s * Math.sin(phi), y, cz + RZ * s * Math.cos(phi));
    const n = new V3((p.x - cx) / (RX * RX), (y - CY) / (RY * RY), (p.z - cz) / (RZ * RZ)).normalize(); // outward
    return { p, n };
  };
  const GAP = 0.62; // radians kept clear on each side of a tunnel mouth
  const count = Math.max(1, paintingCount);
  // Arcs of wall between the openings (entrance at angle π, exit at π/2). Paintings go on the arcs
  // long enough to hold them, shared out by length; short arcs just get torches.
  const openings = hasExit ? [Math.PI / 2, Math.PI] : [Math.PI];
  const arcs = openings.map((o, i) => {
    const next = openings[(i + 1) % openings.length] + (i + 1 >= openings.length ? 2 * Math.PI : 0);
    return { from: o + GAP, to: next - GAP, n: 0 };
  });
  const roomy = arcs.filter((a) => a.to - a.from > 1.2);
  const total = roomy.reduce((t, a) => t + (a.to - a.from), 0);
  let left = count;
  roomy.forEach((a, i) => { a.n = i === roomy.length - 1 ? left : Math.round((count * (a.to - a.from)) / total); left -= a.n; });
  const anchors = arcs.flatMap((a) => Array.from({ length: a.n }, (_, i) => {
    const { p, n } = wallAt(a.from + ((a.to - a.from) * (i + 0.5)) / a.n, 1.9);
    return { pos: p.clone().addScaledVector(n, -0.35), wall: p, normal: n.clone().negate() }; // normal faces into the cave
  }));

  // Torch spots: at the ends of each arc (beside the tunnel mouths) and between each pair of paintings
  const torchSpots = arcs.flatMap((a) => Array.from({ length: Math.max(1, a.n) + 1 }, (_, j) =>
    wallAt(a.from + ((a.to - a.from) * j) / Math.max(1, a.n), 2.2))).slice(0, MAX_TORCHES - (hasExit ? 2 : 1));
  const clearings = [
    ...anchors.map((a) => ({ p: a.wall, r0: 2.1, r1: 3.4 })),
    ...torchSpots.map((t) => ({ p: t.p, r0: 0.7, r1: 1.6 })),
  ];

  // Dome: a lumpy ellipsoid, smooth where paintings and torches hang, with a hole where the tunnel enters
  const shellGeo = new THREE.SphereGeometry(1, 128, 72).toNonIndexed();
  const sp = shellGeo.attributes.position, suv = shellGeo.attributes.uv;
  const keepPos = [], keepUv = [], tri = [];
  for (let i = 0; i < sp.count; i += 3) {
    let cxT = 0, cyT = 0, czT = 0, origY = 0;
    tri.length = 0;
    for (let j = 0; j < 3; j++) {
      const d = new V3(sp.getX(i + j), sp.getY(i + j), sp.getZ(i + j));
      let x = cx + d.x * RX, y = CY + d.y * RY, z = cz + d.z * RZ;
      origY += y / 3;
      let k = 1;
      for (const c of clearings) k = Math.min(k, smooth(c.r0, c.r1, Math.hypot(x - c.p.x, y - c.p.y, z - c.p.z)));
      if (z < cz - RZ * 0.5) k = Math.min(k, smooth(TR + 0.3, TR + 1.6, Math.hypot(x - cx, y - TCY)));
      if (hasExit && x > cx + RX * 0.5) k = Math.min(k, smooth(TR + 0.3, TR + 1.6, Math.hypot(z - cz, y - TCY)));
      const disp = Math.min(0.9, Math.max(0, 0.4 + 0.4 * noise(x, y, z))) * k; // inward only, capped
      x -= d.x * disp; y -= d.y * disp; z -= d.z * disp;
      if (y < 0) y = 0; // flat floor
      tri.push(x, y, z);
      cxT += x / 3; cyT += y / 3; czT += z / 3;
    }
    const inMouth = origY > 0 && (
      (czT < cz - RZ * 0.5 && Math.hypot(cxT - cx, cyT - TCY) < TR - 0.12)
      || (hasExit && cxT > cx + RX * 0.5 && Math.hypot(czT - cz, cyT - TCY) < TR - 0.12));
    if (inMouth) continue;
    keepPos.push(...tri);
    for (let j = 0; j < 3; j++) keepUv.push(suv.getX(i + j), suv.getY(i + j));
  }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(keepPos, 3));
  shell.setAttribute('uv', new THREE.Float32BufferAttribute(keepUv, 2));
  shell.computeVertexNormals();
  const rockWall = torchlit({ map: rock, triplanar: true, uvScale: [1 / 3.5, 1] });
  scene.add(new THREE.Mesh(shell, rockWall));

  // Tunnels: rough tubes with flat floors, clean where they meet a doorway (at `cleanZ`).
  // Built along z; `alongX` turns it to run along x instead, through the cave's center line.
  const tunnel = (z0, z1, cleanZ, alongX = false) => {
    const L = z1 - z0;
    const tube = new THREE.CylinderGeometry(TR, TR, L, 48, Math.ceil(L * 5), true);
    tube.rotateX(Math.PI / 2);
    tube.translate(0, TCY, z0 + L / 2);
    const tp = tube.attributes.position;
    for (let i = 0; i < tp.count; i++) {
      let x = tp.getX(i), y = tp.getY(i);
      const z = tp.getZ(i);
      const k = smooth(0.25, 2.5, Math.abs(z - cleanZ));
      const rx = x, ry = y - TCY, rl = Math.hypot(rx, ry) || 1;
      const disp = (0.15 + 0.2 * noise(x * 2, y * 2, z)) * k;
      x -= (rx / rl) * disp; y -= (ry / rl) * disp;
      if (y < 0.01) y = 0.01; // flat floor (just above the cave floor where they overlap)
      tp.setXYZ(i, x, y, z);
    }
    if (alongX) { tube.rotateY(Math.PI / 2); tube.translate(0, 0, cz); } // (x, y, z) -> (z, y, cz - x)
    tube.computeVertexNormals();
    scene.add(new THREE.Mesh(tube, rockWall));
  };
  tunnel(doorZ, tunnelEnd, doorZ);
  if (hasExit) tunnel(exitStart, exitX, exitX, true);

  // Stalagmites (obstacles) and stalactites
  const rockMat = torchlit({ map: rock, triplanar: true, uvScale: [1 / 1.5, 1], tint: 0xd8c8b0 });
  const r = rng(99);
  const rocks = [];
  const spike = (radius, height, down) => {
    const g = new THREE.ConeGeometry(radius, height, 24, 12);
    const gp = g.attributes.position, seed = r() * 100;
    for (let i = 0; i < gp.count; i++) { // lumpy, dripping rock
      const x = gp.getX(i), y = gp.getY(i), z = gp.getZ(i);
      const a = Math.atan2(z, x);
      const w = 1 + 0.22 * noise(Math.cos(a) * 3 + seed, y * 4 / height, Math.sin(a) * 3) + 0.15 * Math.sin(y * 9 / height + seed);
      gp.setXYZ(i, x * w, y, z * w);
    }
    if (down) g.rotateX(Math.PI);
    g.computeVertexNormals();
    return new THREE.Mesh(g, rockMat);
  };
  for (const [phi, frac] of [[0.55, 0.52], [2.25, 0.5], [-2.05, 0.48], [-0.6, 0.58]]) {
    const x = cx + Math.sin(phi) * RX * floorS * frac, z = cz + Math.cos(phi) * RZ * floorS * frac;
    const h = 0.8 + r() * 0.9, rad = 0.35 + r() * 0.3;
    const m = spike(rad, h, false);
    m.position.set(x, h / 2, z);
    scene.add(hideable(m));
    obstacles.push({ minX: x - rad, maxX: x + rad, minZ: z - rad, maxZ: z + rad });
    rocks.push({ kind: 'rock', shape: { type: 'ellipse', cx: x, cz: z, a: rad, b: rad } });
  }
  for (let k = 0; k < 14; k++) {
    const phi = r() * Math.PI * 2, frac = 0.15 + r() * 0.55;
    const x = cx + Math.sin(phi) * RX * frac, z = cz + Math.cos(phi) * RZ * frac;
    const top = CY + RY * Math.sqrt(Math.max(0, 1 - frac * frac)) + 0.3;
    const h = 0.8 + r() * 1.8;
    const m = spike(0.15 + r() * 0.3, h, true);
    m.position.set(x, top - h / 2, z);
    scene.add(hideable(m));
  }

  // Torches: one on each side of the tunnel mouth, one between each pair of paintings, one in the tunnel
  const flame = flameTexture(), glow = glowTexture();
  const stickMat = new THREE.MeshBasicMaterial({ color: 0x24170e });
  const torches = [];
  const addTorch = (base, outward) => {
    const g = new THREE.Group();
    const dir = outward.clone().negate().setY(0).normalize().multiplyScalar(0.55).add(new V3(0, 0.85, 0)).normalize();
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.6, 8), stickMat);
    stick.position.copy(base).addScaledVector(dir, 0.3);
    stick.quaternion.setFromUnitVectors(new V3(0, 1, 0), dir);
    g.add(stick);
    const tip = base.clone().addScaledVector(dir, 0.6);
    const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: flame, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    f.position.copy(tip).add(new V3(0, 0.16, 0));
    f.scale.set(0.26, 0.48, 1);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    halo.position.copy(f.position);
    halo.scale.set(1.8, 1.8, 1);
    g.add(f, halo);
    scene.add(hideable(g));
    const i = torches.length;
    torch.torchPos.value[i].copy(tip).add(new V3(0, 0.25, 0));
    torches.push({ flame: f, halo, base: 1.8, seed: i * 1.37 });
  };
  for (const { p, n } of torchSpots) addTorch(p.clone().addScaledVector(n, -0.12), n);
  addTorch(new V3(TR - 0.45, 1.9, doorZ + TUNNEL * 0.55), new V3(1, 0, 0)); // in the tunnel
  if (hasExit) addTorch(new V3((xFar + exitX) / 2, 1.9, cz + (TR - 0.45)), new V3(0, 0, 1)); // in the exit tunnel
  torch.torchCount.value = torches.length;

  const update = (t) => {
    torches.forEach((tc, i) => {
      const f = 0.82 + 0.1 * Math.sin(t * 8.1 + tc.seed) + 0.06 * Math.sin(t * 13.7 + tc.seed * 2.3) + 0.05 * Math.sin(t * 23.3 + tc.seed * 5.1) + (Math.random() - 0.5) * 0.04;
      torch.torchPower.value[i] = tc.base * f;
      tc.flame.scale.set(0.26 * (0.9 + 0.15 * f), 0.48 * f, 1);
      tc.halo.material.opacity = 0.75 + 0.3 * (f - 0.82);
    });
  };

  return {
    anchors,
    exit: hasExit ? { x: exitX, z: cz } : null, // the next room's doorway (facing -x)
    // For the museum map (the room's name is filled in by whoever names the room)
    map: {
      rooms: [{ name: 'The Cave', shape: { type: 'ellipse', cx, cz, a: RX * floorS, b: RZ * floorS }, fill: 'cave' }],
      passages: [
        { shape: rect(-1.3, 1.3, doorZ, zEntry + 0.8), fill: 'cave' },
        ...(hasExit ? [{ shape: rect(xFar - 0.8, exitX, cz - 1.3, cz + 1.3), fill: 'cave' }] : []),
      ],
      openings: [
        { shape: rect(-1.25, 1.25, zEntry - 0.8, zEntry + 1.0), fill: 'cave' },
        ...(hasExit ? [{ shape: rect(xFar - 1.0, xFar + 0.8, cz - 1.25, cz + 1.25), fill: 'cave' }] : []),
      ],
      features: [
        ...rocks,
        ...torch.torchPos.value.slice(0, torches.length).map((p) => ({ kind: 'torch', shape: { type: 'ellipse', cx: p.x, cz: p.z, a: 0.2, b: 0.2 } })),
      ],
    },
    walkable: [
      { type: 'rect', minX: -0.85, maxX: 0.85, minZ: doorZ - 0.9, maxZ: zEntry + 2.6 }, // tunnel, overlapping the cave floor
      // Measured at head height (the dome leans in as it rises), clear of the bulgiest rock
      { type: 'ellipse', cx, cz, a: RX * headS - 1.5, b: RZ * headS - 1.5 },
      ...(hasExit ? [{ type: 'rect', minX: cx + RX * headS - 2.2, maxX: exitX + 0.9, minZ: cz - 0.85, maxZ: cz + 0.85 }] : []), // exit tunnel
    ],
    // Paintings on the rock: dim in the firelight, with ragged pigment edges
    paintingMaterial: (texture) => torchlit({ map: texture, rockMap: rock, painting: true, veil: 0.6 }),
    update,
  };
}
