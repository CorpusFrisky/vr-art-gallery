// The lobby: where you start. The stained-glass hall opens off one end, the cave tunnel off the
// other. A glass wall looks out on a plaza, trees, hills and sky you can't walk out to. A ticket
// kiosk sits under a mezzanine, and a roped-off staircase leads up to a level that's coming soon.
//
// Layout (meters): the lobby spans x -8..8 and z z0..z0+14. The hall is behind it (z < z0),
// the cave tunnel starts at its far wall (z0 + 14). The glass wall is at x = -8.
import * as THREE from 'three';
import { rng, makeCanvas } from './glass.js';
import { doorwayPath } from './cave.js';

export const LOBBY = { W: 16, D: 14, H: 9, MEZZ_Y: 4.5 };
const V3 = THREE.Vector3;
const rect = (minX, maxX, minZ, maxZ) => ({ type: 'rect', minX, maxX, minZ, maxZ });

function texture(canvas, { repeat = null } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}

function signTexture(lines, { w = 1024, h = 256, bg = '#2a211a', fg = '#efe2c6', border = '#c9a25a' } = {}) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  if (border) { ctx.strokeStyle = border; ctx.lineWidth = 6; ctx.strokeRect(10, 10, w - 20, h - 20); }
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach(({ text, size = 64, font = 'Georgia, serif', weight = 500, color }, i) => {
    ctx.font = `${weight} ${size}px ${font}`;
    if (color) ctx.fillStyle = color;
    ctx.fillText(text, w / 2, (h * (i + 1)) / (lines.length + 1));
  });
  return texture(c);
}

function marbleTexture() {
  const S = 1024, T = 256; // 4x4 tiles per texture; one tile = 1m
  const [c, ctx] = makeCanvas(S, S);
  const r = rng(404);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    ctx.fillStyle = (x + y) % 2 ? '#d3ccc1' : '#f1ece3';
    ctx.fillRect(x * T, y * T, T, T);
  }
  for (let k = 0; k < 120; k++) { // veins
    ctx.strokeStyle = `rgba(120,112,100,${0.05 + r() * 0.12})`;
    ctx.lineWidth = 0.6 + r() * 1.8;
    ctx.beginPath();
    const x = r() * S, y = r() * S;
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + (r() - 0.5) * 300, y + (r() - 0.5) * 300, x + (r() - 0.5) * 300, y + (r() - 0.5) * 300, x + (r() - 0.5) * 400, y + (r() - 0.5) * 400);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(90,84,76,0.5)';
  for (let i = 0; i <= 4; i++) { ctx.fillRect(i * T - 1, 0, 2, S); ctx.fillRect(0, i * T - 1, S, 2); }
  return texture(c);
}

function skyTexture() {
  const [c, ctx] = makeCanvas(2048, 512);
  const r = rng(77);
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#4f86cc');
  g.addColorStop(0.45, '#8fbde9');
  g.addColorStop(0.82, '#dcebf5');
  g.addColorStop(0.92, '#f6eadb');
  g.addColorStop(1, '#efe2cf');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 2048, 512);
  const sun = ctx.createRadialGradient(1300, 250, 0, 1300, 250, 260); // a warm glow low in the sky
  sun.addColorStop(0, 'rgba(255,250,230,0.95)');
  sun.addColorStop(0.08, 'rgba(255,240,200,0.6)');
  sun.addColorStop(1, 'rgba(255,230,190,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, 2048, 512);
  for (let k = 0; k < 70; k++) { // soft clouds
    const x = r() * 2048, y = 180 + r() * 240, w = 60 + r() * 200;
    for (let j = 0; j < 6; j++) {
      const cx = x + (r() - 0.5) * w, cy = y + (r() - 0.5) * w * 0.15, rad = w * (0.2 + r() * 0.3);
      const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      cg.addColorStop(0, `rgba(255,255,255,${0.25 + r() * 0.3})`);
      cg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rad, rad * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return texture(c);
}

function groundTexture(kind) {
  const [c, ctx] = makeCanvas(512, 512);
  const r = rng(kind === 'grass' ? 11 : 12);
  if (kind === 'grass') {
    ctx.fillStyle = '#6d8f45';
    ctx.fillRect(0, 0, 512, 512);
    for (let k = 0; k < 9000; k++) {
      ctx.fillStyle = `hsla(${80 + r() * 30},${35 + r() * 25}%,${25 + r() * 25}%,0.5)`;
      ctx.fillRect(r() * 512, r() * 512, 1 + r() * 2, 2 + r() * 4);
    }
  } else { // paving
    ctx.fillStyle = '#c9c2b6';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) {
      ctx.fillStyle = `hsl(36, 10%, ${70 + r() * 10}%)`;
      ctx.fillRect(x * 128 + (y % 2) * 64 + 2, y * 64 + 2, 124, 60);
    }
  }
  return texture(c, { repeat: [1, 1] });
}

// ---------- Build ----------
// z0: the hall's entrance wall (the lobby extends from there toward +z).
// caveName: if set, the far wall opens into the cave tunnel, with this name over the archway.
export function buildLobby(scene, { z0 = 0, hallName = 'The Hall', caveName = null, onTicket = () => {} } = {}) {
  const { W, D, H, MEZZ_Y } = LOBBY;
  const x0 = -W / 2, x1 = W / 2, z1 = z0 + D, cz = z0 + D / 2;
  const obstacles = [], clickables = [];
  const plaster = new THREE.MeshStandardMaterial({ color: 0xf3eee6, emissive: 0x4a4640, roughness: 0.95, side: THREE.DoubleSide });
  const marble = new THREE.MeshStandardMaterial({ color: 0xffffff, map: marbleTexture(), roughness: 0.25 });
  marble.map.wrapS = marble.map.wrapT = THREE.RepeatWrapping;
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.45, metalness: 0.5 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc8a050, roughness: 0.3, metalness: 0.8 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a30, roughness: 0.6 });
  const glass = new THREE.MeshStandardMaterial({ color: 0xd6e8f2, transparent: true, opacity: 0.14, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide });
  const stone = new THREE.MeshStandardMaterial({ color: 0xe6dcc9, roughness: 0.9 });
  const add = (mesh, x, y, z) => { mesh.position.set(x, y, z); scene.add(mesh); return mesh; };
  const box = (w, h, d, mat, x, y, z) => add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z);

  // Floor and ceiling
  const floorMap = marble.map;
  floorMap.repeat.set(W / 4, D / 4);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), marble);
  floor.rotation.x = -Math.PI / 2;
  add(floor, 0, 0, cz);
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshBasicMaterial({ color: 0xe9e5de }));
  ceiling.rotation.x = Math.PI / 2;
  add(ceiling, 0, H, cz);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { // recessed light panels
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), new THREE.MeshBasicMaterial({ color: 0xfffaf0 }));
    p.rotation.x = Math.PI / 2;
    add(p, -4.5 + i * 4.5, H - 0.01, z0 + 4 + j * 6);
  }

  // Walls with archways: back wall into the hall, far wall into the cave
  const wallWithDoor = (z, facing, door) => {
    const shape = new THREE.Shape([new THREE.Vector2(x0, 0), new THREE.Vector2(x1, 0), new THREE.Vector2(x1, H), new THREE.Vector2(x0, H)]);
    if (door) shape.holes.push(doorwayPath(new THREE.Path()));
    const m = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24), plaster);
    m.rotation.y = facing;
    return add(m, 0, 0, z);
  };
  wallWithDoor(z0 + 0.02, 0, true);            // faces +z, into the lobby
  wallWithDoor(z1, Math.PI, !!caveName);       // faces -z
  const side = new THREE.Mesh(new THREE.PlaneGeometry(D, H), plaster);
  side.rotation.y = -Math.PI / 2;
  add(side, x1, H / 2, cz);
  const baseboard = (z, door) => { // stops either side of a doorway
    if (!door) { box(W, 0.16, 0.06, stone, 0, 0.08, z); return; }
    const w = W / 2 - 1.1 - 0.3;
    for (const sx of [-1, 1]) box(w, 0.16, 0.06, stone, sx * (W / 2 - w / 2), 0.08, z);
  };
  baseboard(z0 + 0.08, true);
  baseboard(z1 - 0.08, !!caveName);

  // Door surrounds and plaques
  const archway = (z, facing, name, rocky) => {
    const surround = doorwayPath(new THREE.Shape(), rocky ? 0.45 : 0.28);
    surround.holes.push(doorwayPath(new THREE.Path()));
    const frame = new THREE.Mesh(new THREE.ShapeGeometry(surround, 24),
      rocky ? new THREE.MeshStandardMaterial({ color: 0x6e5844, roughness: 1 }) : stone);
    frame.rotation.y = facing;
    add(frame, 0, 0, z + (facing === 0 ? 0.03 : -0.03));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.4), new THREE.MeshBasicMaterial({ map: signTexture([{ text: name, size: 60 }], { w: 1600, h: 200 }) }));
    sign.rotation.y = facing;
    add(sign, 0, 3.55, z + (facing === 0 ? 0.04 : -0.04));
  };
  archway(z0 + 0.02, 0, `← ${hallName}`, false);
  if (caveName) archway(z1, Math.PI, `${caveName} →`, true);

  // ---------- Glass wall onto the outside (x = -8) ----------
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(D, H), glass);
  pane.rotation.y = Math.PI / 2;
  add(pane, x0, H / 2, cz);
  for (let z = z0; z <= z1 + 0.01; z += 2) box(0.14, H, 0.14, darkMetal, x0, H / 2, z);
  for (const y of [0.05, 3, 6, H - 0.05]) box(0.16, 0.12, D, darkMetal, x0, y, cz);

  // ---------- Outside: plaza, lawn, trees, hills, sky ----------
  const paving = groundTexture('paving'); paving.repeat.set(4, D / 3);
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(14, D + 60), new THREE.MeshStandardMaterial({ map: paving, roughness: 0.9 }));
  plaza.rotation.x = -Math.PI / 2;
  add(plaza, x0 - 7, -0.02, cz);
  const grass = groundTexture('grass'); grass.repeat.set(60, 120);
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(300, 600), new THREE.MeshStandardMaterial({ map: grass, roughness: 1 }));
  lawn.rotation.x = -Math.PI / 2;
  add(lawn, x0 - 14 - 150, -0.03, cz);
  const r = rng(2026);
  const bark = new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 1 });
  const leaves = [0x4f7a3a, 0x5f8c42, 0x3f6a34, 0x6f9448].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true }));
  for (let k = 0; k < 40; k++) {
    const x = x0 - 18 - r() * 55, z = cz - 60 + r() * 120, s = 0.8 + r() * 0.9; // in front of the hills
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * s, 0.25 * s, 2.6 * s, 7), bark);
    add(trunk, x, 1.3 * s, z);
    for (let j = 0; j < 3; j++) {
      const blob = new THREE.Mesh(new THREE.IcosahedronGeometry((1.2 + r() * 0.8) * s, 1), leaves[Math.floor(r() * leaves.length)]);
      add(blob, x + (r() - 0.5) * 1.4 * s, (2.8 + r() * 1.4) * s, z + (r() - 0.5) * 1.4 * s);
    }
  }
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x7d9a62, roughness: 1, flatShading: true });
  for (let k = 0; k < 9; k++) { // distant hills (the haze softens them)
    const g = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    const hill = new THREE.Mesh(g, hillMat);
    hill.scale.set(30 + r() * 40, 10 + r() * 22, 30 + r() * 40);
    add(hill, x0 - 75 - r() * 45, -1, cz - 160 + k * 40 + r() * 20);
  }
  // A grassy knoll outside, beside the cave wing
  {
    const g = new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    const gp = g.attributes.position;
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i), y = gp.getY(i), z = gp.getZ(i);
      const w = 1 + 0.06 * Math.sin(x * 7 + z * 5) + 0.05 * Math.sin(z * 11 - x * 3);
      gp.setXYZ(i, x * w, y * w, z * w);
    }
    g.computeVertexNormals();
    const mound = new THREE.Mesh(g, hillMat);
    mound.scale.set(14, 7, 16);
    add(mound, x0 - 34, -0.5, z1 + 26);
  }
  // Sky: a half dome over the outside only (it's never seen from anywhere else)
  const skyGeo = new THREE.SphereGeometry(320, 48, 16, -Math.PI / 2 - 0.35, Math.PI + 0.7, 0, Math.PI / 2 + 0.12);
  const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false }));
  add(sky, 0, -20, cz);

  // ---------- Mezzanine, stairs, and the level that's coming soon ----------
  const mx0 = 3.5, mz0 = z0 + 8.5;
  box(x1 - mx0, 0.3, z1 - mz0, plaster, (mx0 + x1) / 2, MEZZ_Y - 0.15, (mz0 + z1) / 2); // slab
  for (const z of [mz0 + 0.15, z1 - 0.15]) {
    const col = add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, MEZZ_Y - 0.3, 16), stone), mx0 + 0.16, (MEZZ_Y - 0.3) / 2, z);
    obstacles.push({ minX: col.position.x - 0.16, maxX: col.position.x + 0.16, minZ: z - 0.16, maxZ: z + 0.16 });
  }
  const rail = (x, z, len, alongZ) => { // glass balustrade with a brass handrail
    box(alongZ ? 0.03 : len, 1.0, alongZ ? len : 0.03, glass, x, MEZZ_Y + 0.5, z);
    box(alongZ ? 0.06 : len, 0.06, alongZ ? len : 0.06, brass, x, MEZZ_Y + 1.0, z);
  };
  rail(mx0, (mz0 + z1) / 2, z1 - mz0, true);
  rail((mx0 + 5.8) / 2, mz0, 5.8 - mx0, false);
  // Stairs along the right wall, rising toward the mezzanine
  const steps = 25, rise = MEZZ_Y / steps, run = 0.28, sx0 = 5.8, sz0 = mz0 - steps * run;
  for (let k = 0; k < steps; k++) box(x1 - sx0, rise * (k + 1), run, marble, (sx0 + x1) / 2, (rise * (k + 1)) / 2, sz0 + run * (k + 0.5));
  const slope = Math.atan2(MEZZ_Y, steps * run), len = Math.hypot(MEZZ_Y, steps * run);
  for (const [h, w, mat] of [[1.0, 0.03, glass], [0.06, 0.06, brass]]) {
    const m = box(w, h, len, mat, sx0, MEZZ_Y / 2 + (h === 1.0 ? 0.5 : 1.0), sz0 + (steps * run) / 2);
    m.rotation.x = -slope;
  }
  obstacles.push({ minX: sx0 - 0.1, maxX: x1, minZ: sz0 - 0.5, maxZ: mz0 });
  // Velvet rope across the bottom step
  const posts = [sx0 + 0.3, x1 - 0.3].map((x) => {
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.0, 12), brass), x, 0.5, sz0 - 0.35);
    add(new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), brass), x, 1.02, sz0 - 0.35);
    return new V3(x, 0.95, sz0 - 0.35);
  });
  const sag = new V3().addVectors(posts[0], posts[1]).multiplyScalar(0.5).setY(0.72);
  scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(posts[0], sag, posts[1]), 24, 0.025, 8),
    new THREE.MeshStandardMaterial({ color: 0x8a1622, roughness: 0.7 })));
  const ropeSign = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.36), new THREE.MeshBasicMaterial({
    map: signTexture([{ text: 'Upper level', size: 70 }, { text: 'opening soon', size: 56, color: '#c9a25a' }], { w: 640, h: 256 }),
  }));
  ropeSign.rotation.y = Math.PI;
  add(ropeSign, (sx0 + x1) / 2, 0.55, sz0 - 0.38);
  // A closed door at the top, waiting for Level 2
  box(2.2, 2.8, 0.1, wood, (mx0 + x1) / 2 + 0.6, MEZZ_Y + 1.4, z1 - 0.06);
  box(0.03, 2.7, 0.12, darkMetal, (mx0 + x1) / 2 + 0.6, MEZZ_Y + 1.4, z1 - 0.07);
  const l2 = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.5), new THREE.MeshBasicMaterial({
    map: signTexture([{ text: 'Level 2 · Coming soon', size: 66 }], { w: 1200, h: 250 }),
  }));
  l2.rotation.y = Math.PI;
  add(l2, (mx0 + x1) / 2 + 0.6, MEZZ_Y + 3.15, z1 - 0.07);

  // ---------- Ticket kiosk, under the mezzanine ----------
  const kz = (mz0 + z1) / 2;
  box(0.8, 1.1, 3.4, wood, 4.6, 0.55, kz);                    // counter
  box(0.95, 0.06, 3.5, stone, 4.55, 1.13, kz);               // counter top
  box(0.02, 1.0, 3.4, glass, 4.3, 1.66, kz);                 // glass partition
  const tix = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.55), new THREE.MeshBasicMaterial({
    map: signTexture([{ text: 'TICKETS', size: 120, weight: 700, font: 'system-ui, sans-serif', color: '#ffd77a' }], { w: 1200, h: 254, bg: '#1d1712' }),
    toneMapped: false,
  }));
  tix.rotation.y = -Math.PI / 2;
  add(tix, mx0 - 0.02, MEZZ_Y - 0.62, kz);
  obstacles.push({ minX: 4.2, maxX: 5.0, minZ: kz - 1.75, maxZ: kz + 1.75 });
  // Self-serve ticket machine
  const machine = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.55, 0.6), darkMetal);
  body.position.y = 0.775;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.5), new THREE.MeshBasicMaterial({
    map: signTexture([
      { text: 'ADMISSION', size: 56, weight: 700, font: 'system-ui, sans-serif', color: '#ffd77a' },
      { text: 'FREE', size: 110, weight: 800, font: 'system-ui, sans-serif', color: '#ffffff' },
      { text: 'click for a ticket', size: 40, font: 'system-ui, sans-serif', color: '#c9d8e8' },
    ], { w: 460, h: 500, bg: '#13314a', border: '#5aa0d8' }),
    toneMapped: false,
  }));
  screen.rotation.y = -Math.PI / 2;
  screen.position.set(-0.28, 1.15, 0);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 0.2), new THREE.MeshBasicMaterial({ color: 0x111111 }));
  slot.position.set(-0.28, 0.75, 0);
  machine.add(body, screen, slot);
  machine.position.set(2.7, 0, mz0 + 0.9);
  scene.add(machine);
  machine.traverse((m) => { if (m.isMesh) m.userData.onClick = onTicket; });
  clickables.push(machine);
  obstacles.push({ minX: 2.42, maxX: 2.98, minZ: mz0 + 0.6, maxZ: mz0 + 1.2 });

  // Benches by the window
  for (const z of [z0 + 4, z0 + 10]) {
    box(0.6, 0.45, 2.2, wood, x0 + 2.2, 0.225, z);
    obstacles.push({ minX: x0 + 1.9, maxX: x0 + 2.5, minZ: z - 1.1, maxZ: z + 1.1 });
  }

  return {
    ticketSlot: slot, // the map comes out of here
    ticketOut: new V3(-1, 0, 0),
    map: {
      rooms: [{ name: 'Lobby', shape: rect(x0, x1, z0, z1), fill: 'lobby' }],
      openings: [
        { shape: rect(-1.1, 1.1, z0 - 0.1, z0 + 0.1), fill: 'lobby' },
        ...(caveName ? [{ shape: rect(-1.1, 1.1, z1 - 0.1, z1 + 0.1), fill: 'cave' }] : []),
      ],
      features: [
        { kind: 'outside', shape: rect(x0 - 7, x0, z0 - 3, z1 + 3), label: 'Outside (look, don’t touch)' },
        { kind: 'window', shape: { type: 'line', pts: [[x0, z0], [x0, z1]] } },
        { kind: 'mezzanine', shape: rect(mx0, x1, mz0, z1) },
        { kind: 'stairs', shape: rect(sx0, x1, sz0, mz0), label: 'Stairs · Level 2 soon' },
        { kind: 'kiosk', shape: rect(4.2, 5.0, kz - 1.75, kz + 1.75) },
        { kind: 'kiosk', shape: rect(2.42, 2.98, mz0 + 0.6, mz0 + 1.2) },
        ...[z0 + 4, z0 + 10].map((z) => ({ kind: 'bench', shape: rect(x0 + 1.9, x0 + 2.5, z - 1.1, z + 1.1) })),
      ],
      labels: [{ text: '🎟 Tickets & maps', x: 1.4, z: kz + 0.4 }],
    },
    walkable: [
      { type: 'rect', minX: x0 + 0.5, maxX: x1 - 0.5, minZ: z0 + 0.5, maxZ: z1 - 0.5 },
      { type: 'rect', minX: -0.85, maxX: 0.85, minZ: z0 - 0.9, maxZ: z0 + 0.9 }, // through the archway to the hall
    ],
    obstacles,
    clickables,
    start: { x: -1.5, z: z0 + 2.5 },
  };
}
