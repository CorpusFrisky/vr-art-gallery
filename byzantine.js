// The Byzantine room: Hyperspeed Nostalgia's Late Roman / Byzantine mosaics ↔ Early Diffusion era.
// A gallery doing an impression of a domed church, the way an early diffusion model would remember
// one: blue starry domes with gold ribs that don't quite meet, gold-void walls of blocky tesserae,
// inscriptions in almost-text, mismatched columns, lamps whose glow bleeds too far.
//
// Layout (meters): the nave spans x -6..6 and z from z0 (the lobby doorway) back to zEnd, in square-ish
// domed bays, with a semicircular apse beyond zEnd.
import * as THREE from 'three';
import { rng, makeCanvas } from './glass.js';
import { doorwayPath } from './cave.js';

export const BYZ = { W: 12, H: 9, BAY: 10, APSE_R: 4.2, APSE_SPRING: 4.5, DOME_H: 4.5 };
const V3 = THREE.Vector3;
const rect = (minX, maxX, minZ, maxZ) => ({ type: 'rect', minX, maxX, minZ, maxZ });
const pick = (arr, r) => arr[Math.floor(r() * arr.length)];

function tex(canvas, { pixelated = false, repeat = null } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  if (pixelated) { t.magFilter = THREE.NearestFilter; } // the blocky upscale look of early outputs
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  t.anisotropy = 8;
  return t;
}

// Tesserae: jitter every pixel a little, and let some colors bleed into their neighbors.
function tessellate(ctx, W, H, r, { jitter = 22, bleed = 0.06 } = {}) {
  const img = ctx.getImageData(0, 0, W, H), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const j = (r() - 0.5) * jitter;
    d[i] += j; d[i + 1] += j * 0.9; d[i + 2] += j * 0.8;
    if (r() < bleed && i > W * 4) { // color bleeding: borrow the pixel above
      const k = i - W * 4;
      d[i] = d[k]; d[i + 1] = d[k + 1]; d[i + 2] = d[k + 2];
    }
  }
  ctx.putImageData(img, 0, 0);
}

// Almost-text: letter-like marks that never become letters.
function almostText(ctx, x0, y0, width, h, r, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, h * 0.12);
  ctx.lineCap = 'round';
  let x = x0;
  while (x < x0 + width - h) {
    const w = h * (0.45 + r() * 0.35);
    ctx.beginPath();
    const strokes = 2 + Math.floor(r() * 3);
    for (let k = 0; k < strokes; k++) {
      const kind = r();
      const ax = x + r() * w, ay = y0 + r() * h;
      if (kind < 0.35) { ctx.moveTo(x + w * r(), y0); ctx.lineTo(x + w * r(), y0 + h); }             // stem
      else if (kind < 0.6) { ctx.moveTo(x, ay); ctx.lineTo(x + w, ay + (r() - 0.5) * h * 0.3); }      // bar
      else if (kind < 0.8) { ctx.moveTo(ax, ay); ctx.arc(ax, ay, h * (0.15 + r() * 0.2), 0, Math.PI * (1 + r())); } // bowl
      else { ctx.moveTo(x, y0 + h); ctx.lineTo(x + w / 2, y0); ctx.lineTo(x + w, y0 + h); }           // peak
    }
    ctx.stroke();
    x += w + h * (r() < 0.15 ? 0.9 : 0.25); // occasional word gap
  }
}

function star(ctx, x, y, s, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, rad = k % 2 ? s * 0.28 : s * (k % 4 === 0 ? 1 : 0.6);
    const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
    if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.fill();
}

// Each dome gets its own colors, as if every bay were a separate attempt at the same prompt.
const DOME_PALETTES = [
  { field: ['#2638a8', '#17206e'], gold: ['#f3c24c', '#e8b23a', '#ffd76a', '#d79a2a'], pend: '#c99a3e' }, // cobalt
  { field: ['#1f6f8c', '#0f3a52'], gold: ['#e9d27a', '#d6b85a', '#f4e39a', '#c49b3c'], pend: '#b8a052' }, // teal, pale gold
  { field: ['#4b2f9e', '#221459'], gold: ['#f0a94a', '#e08f32', '#ffc56a', '#c9762a'], pend: '#c08440' }, // violet, orange gold
  { field: ['#1c2c78', '#0a1238'], gold: ['#f6dc8c', '#e6c76a', '#fff0b0', '#d4b052'], pend: '#cfb470' }, // midnight
  { field: ['#1f5e4e', '#0c3027'], gold: ['#e4c25a', '#d1aa3c', '#f2d878', '#b98f2c'], pend: '#b7973c' }, // malachite
];

// The dome: deep blue tesserae, gold stars, gold ribs radiating from a gold medallion,
// a second smaller medallion, and pendentive gold outside the circle. Rendered small and
// shown pixelated.
function domeTexture(seed, { field = 'blue', palette = DOME_PALETTES[0] } = {}) {
  const S = 384, C = S / 2;
  const [c, ctx] = makeCanvas(S, S);
  const r = rng(seed);
  const gold = palette.gold;
  // pendentive gold all over, then the blue field inside the circle
  ctx.fillStyle = palette.pend;
  ctx.fillRect(0, 0, S, S);
  const fieldG = ctx.createRadialGradient(C, C, 0, C, C, C);
  if (field === 'blue') { fieldG.addColorStop(0, palette.field[0]); fieldG.addColorStop(1, palette.field[1]); }
  else { fieldG.addColorStop(0, '#f0c662'); fieldG.addColorStop(1, '#b98428'); }
  ctx.fillStyle = fieldG;
  ctx.beginPath(); ctx.arc(C, C, C * 0.97, 0, Math.PI * 2); ctx.fill();
  // stars
  for (let k = 0; k < 120; k++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * C * 0.92;
    star(ctx, C + Math.cos(a) * d, C + Math.sin(a) * d, 2 + r() * 5, field === 'blue' ? pick(gold, r) : '#2a3aa0');
  }
  // ribs: some stop short, some miss the medallion (nothing quite connects)
  const ribs = 12 + Math.floor(r() * 4);
  for (let k = 0; k < ribs; k++) {
    const a = (k / ribs) * Math.PI * 2 + (r() - 0.5) * 0.12;
    const r0 = C * (0.13 + r() * 0.05), r1 = C * (r() < 0.2 ? 0.6 + r() * 0.2 : 0.97);
    const bend = (r() - 0.5) * 0.25;
    for (const [w, col] of [[7, '#8a5a12'], [5, pick(gold, r)], [1.5, '#fff0b0']]) {
      ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(C + Math.cos(a) * r0, C + Math.sin(a) * r0);
      const am = a + bend, rm = (r0 + r1) / 2;
      ctx.quadraticCurveTo(C + Math.cos(am) * rm, C + Math.sin(am) * rm, C + Math.cos(a) * r1, C + Math.sin(a) * r1);
      ctx.stroke();
    }
  }
  // pointed arches between some ribs near the edge
  ctx.strokeStyle = '#e8b23a'; ctx.lineWidth = 3;
  for (let k = 0; k < ribs; k++) {
    if (r() < 0.4) continue;
    const a0 = (k / ribs) * Math.PI * 2, a1 = ((k + 1) / ribs) * Math.PI * 2, am = (a0 + a1) / 2;
    ctx.beginPath();
    ctx.moveTo(C + Math.cos(a0) * C * 0.95, C + Math.sin(a0) * C * 0.95);
    ctx.quadraticCurveTo(C + Math.cos(am) * C * 0.62, C + Math.sin(am) * C * 0.62, C + Math.cos(a1) * C * 0.95, C + Math.sin(a1) * C * 0.95);
    ctx.stroke();
  }
  // the medallions; the small one has the suggestion of a face that isn't quite there
  const medal = (x, y, rad) => {
    const g = ctx.createRadialGradient(x - rad * 0.3, y - rad * 0.3, 0, x, y, rad);
    g.addColorStop(0, '#ffe08a'); g.addColorStop(0.7, '#e3a531'); g.addColorStop(1, '#9a6410');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#7a4c0c'; ctx.lineWidth = 2; ctx.stroke();
  };
  medal(C, C, C * 0.14);
  const sx = C + (r() - 0.5) * 8, sy = C + C * 0.42;
  medal(sx, sy, C * 0.07);
  ctx.fillStyle = 'rgba(90,50,20,0.6)';
  for (const [dx, dy, s] of [[-0.3, -0.15, 0.13], [0.28, -0.12, 0.12], [0, 0.32, 0.16]]) {
    ctx.beginPath(); ctx.ellipse(sx + dx * C * 0.07, sy + dy * C * 0.07, s * C * 0.07, s * C * 0.04, 0, 0, Math.PI * 2); ctx.fill();
  }
  // border band of almost-text
  ctx.strokeStyle = '#9a6a1c'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(C, C, C * 0.98, 0, Math.PI * 2); ctx.stroke();
  // halo bleed: the gold glows into the blue
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.18;
  ctx.filter = 'blur(4px)';
  ctx.drawImage(c, 0, 0);
  ctx.filter = 'none';
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  tessellate(ctx, S, S, r);
  return tex(c, { pixelated: true });
}

function goldWallTexture() {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  const r = rng(31);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const q = r();
    ctx.fillStyle = q < 0.02 ? '#2c3f9a' : q < 0.03 ? '#2f6a4a' : `hsl(${40 + r() * 8}, ${60 + r() * 20}%, ${45 + r() * 20}%)`;
    ctx.fillRect(x, y, 1, 1);
  }
  return tex(c, { pixelated: true, repeat: [1, 1] });
}

function sparkleTexture() { // the "hypnotizing glimmer": stray bright tesserae
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  const r = rng(55);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, S, S);
  for (let k = 0; k < 500; k++) {
    ctx.fillStyle = `rgba(255,${220 + r() * 35},${150 + r() * 80},${0.4 + r() * 0.6})`;
    ctx.fillRect(Math.floor(r() * S), Math.floor(r() * S), 1, 1);
  }
  const t = tex(c, { pixelated: true, repeat: [1, 1] });
  return t;
}

function inscriptionTexture(seed) {
  const W = 2048, H = 96;
  const [c, ctx] = makeCanvas(W, H);
  const r = rng(seed);
  ctx.fillStyle = '#1b2678';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#c99a3e';
  ctx.fillRect(0, 0, W, 8);
  ctx.fillRect(0, H - 8, W, 8);
  almostText(ctx, 20, 24, W - 40, 48, r, '#f0c45a');
  return tex(c, { repeat: [1, 1] });
}

function marbleTexture(seed) {
  const W = 1024, H = 512; // one 4m x 2.6m stretch of wall panels
  const [c, ctx] = makeCanvas(W, H);
  const r = rng(seed);
  const stones = [['#d9d2c4', '#9c9384'], ['#5d7a5f', '#2e4a33'], ['#8a3b33', '#4e1c18'], ['#c9b48f', '#8a7552']];
  const panel = (x, y, w, h) => {
    const [base, vein] = pick(stones, r);
    ctx.fillStyle = base; ctx.fillRect(x, y, w, h);
    for (let k = 0; k < 18; k++) { // bookmatched veins (mirrored across the panel's center)
      ctx.strokeStyle = vein; ctx.globalAlpha = 0.2 + r() * 0.4; ctx.lineWidth = 0.6 + r() * 2.5;
      const yy = y + r() * h, bend = (r() - 0.5) * h * 0.6;
      ctx.beginPath(); ctx.moveTo(x, yy); ctx.quadraticCurveTo(x + w / 4, yy + bend, x + w / 2, yy + bend * 0.3); ctx.quadraticCurveTo(x + (3 * w) / 4, yy + bend, x + w, yy); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#3a2f22'; ctx.lineWidth = 3; ctx.strokeRect(x, y, w, h);
  };
  panel(0, 0, W, H * 0.16);                       // cornice strip
  panel(0, H * 0.16, W / 2, H * 0.68); panel(W / 2, H * 0.16, W / 2, H * 0.68);
  panel(0, H * 0.84, W, H * 0.16);                // skirting
  return tex(c, { repeat: [1, 1] });
}

function floorTexture(seed) {
  const W = 1024, H = 853; // one bay, 12m x 10m: opus sectile
  const [c, ctx] = makeCanvas(W, H);
  const r = rng(seed);
  ctx.fillStyle = '#e6dccb'; ctx.fillRect(0, 0, W, H);
  for (let k = 0; k < 60; k++) {
    ctx.strokeStyle = `rgba(150,135,110,${0.15 + r() * 0.2})`; ctx.lineWidth = 1 + r() * 2;
    ctx.beginPath(); const y = r() * H; ctx.moveTo(0, y); ctx.bezierCurveTo(W / 3, y + (r() - 0.5) * 200, (2 * W) / 3, y + (r() - 0.5) * 200, W, y + (r() - 0.5) * 100); ctx.stroke();
  }
  // guilloche border
  ctx.strokeStyle = '#7a2a24'; ctx.lineWidth = 10;
  ctx.strokeRect(40, 40, W - 80, H - 80);
  ctx.strokeStyle = '#2f5a3a'; ctx.lineWidth = 5;
  for (let x = 60; x < W - 60; x += 46) { ctx.beginPath(); ctx.arc(x, 40, 16, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(x, H - 40, 16, 0, Math.PI * 2); ctx.stroke(); }
  // quincunx: a great porphyry roundel and four smaller ones, none quite round
  const disc = (x, y, rad, inner, outer) => {
    const sq = 1 + (r() - 0.5) * 0.12;
    ctx.fillStyle = outer; ctx.beginPath(); ctx.ellipse(x, y, rad * sq, rad / sq, r() * 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = inner; ctx.beginPath(); ctx.ellipse(x, y, rad * 0.78 * sq, (rad * 0.78) / sq, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,220,0.25)'; ctx.lineWidth = 2; ctx.stroke();
  };
  disc(W / 2, H / 2, 170, '#7a1f1c', '#d8c39a');
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) disc(W / 2 + dx * 290, H / 2 + dy * 250, 70, '#2f5a3a', '#c9b48f');
  return tex(c, { repeat: [1, 1] });
}

function glowTexture() {
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,214,140,0.9)');
  g.addColorStop(0.3, 'rgba(255,180,90,0.35)');
  g.addColorStop(1, 'rgba(255,160,60,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return tex(c);
}

function signTexture(text) {
  const [c, ctx] = makeCanvas(1600, 200);
  ctx.fillStyle = '#1b2678'; ctx.fillRect(0, 0, 1600, 200);
  ctx.strokeStyle = '#c99a3e'; ctx.lineWidth = 8; ctx.strokeRect(10, 10, 1580, 180);
  ctx.fillStyle = '#f0c45a'; ctx.font = '500 64px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 800, 104);
  return tex(c);
}

// A dome over a rectangular bay: starts as the bay's rectangle and rounds into a dome (a sail vault).
// The shell is ribbed into lobes like a melon and pushed into a few random hills, mostly bulging down
// toward you, so they loom as you walk underneath. Its rim and crown stay put. UVs are a top-down
// projection of the dome texture.
function sailDome(a0, b0, height, seed) {
  const r = rng(Math.floor(seed * 1000) + 7);
  const segs = 160, rings = 56, pos = [], uv = [], idx = [];
  const lobes = 6 + Math.floor(r() * 7);               // 6..12 ribs
  const ribDepth = 0.35 + r() * 0.35;                    // how deep the scallops between ribs go
  const hills = Array.from({ length: 5 + Math.floor(r() * 5) }, () => ({
    th: r() * Math.PI * 2, t: 0.2 + r() * 0.6,
    amp: (r() < 0.85 ? -1 : 1) * (0.9 + r() * 1.4),      // mostly toward you, up to ~2.3m
    wth: 0.22 + r() * 0.4, wt: 0.07 + r() * 0.11,
  }));
  const twist = (r() - 0.5) * 0.5;                       // the ribs spiral a little
  for (let j = 0; j <= rings; j++) {
    const t = j / rings, rs = Math.cos((t * Math.PI) / 2), y0 = height * Math.sin((t * Math.PI) / 2);
    const p = 40 + (2 - 40) * Math.min(1, t * 2.2) ** 0.5;
    const env = Math.sin(Math.PI * t) ** 1.2;            // zero at the rim and the crown
    for (let i = 0; i <= segs; i++) {
      const th = (i / segs) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      let x = a0 * rs * Math.sign(c) * Math.abs(c) ** (2 / p);
      let z = b0 * rs * Math.sign(s) * Math.abs(s) ** (2 / p);
      let y = y0;
      // displacement along the dome's own outward direction (negative = down toward the room)
      let d = -ribDepth * (1 - Math.abs(Math.cos((lobes * (th + twist * t)) / 2)) ** 0.5);
      for (const h of hills) {
        const dth = Math.atan2(Math.sin(th - h.th), Math.cos(th - h.th));
        d += h.amp * Math.exp(-((dth / h.wth) ** 2) - ((t - h.t) / h.wt) ** 2);
      }
      d *= env;
      const n = new V3(x / (a0 * a0), y / (height * height) || 1e-6, z / (b0 * b0)).normalize();
      x += n.x * d; y += n.y * d; z += n.z * d;
      pos.push(x, y, z);
      uv.push(x / (2 * a0) + 0.5, z / (2 * a0) + 0.5);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < segs; i++) {
    const a = j * (segs + 1) + i, b = a + segs + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Baked shading (the mosaic material is unlit): faces turned toward a soft light from one side
  // and below are brighter, so the ribs and hills read as shape.
  const nrm = g.attributes.normal, col = [];
  const L = new V3(-0.45, -0.8, 0.35).normalize(), n = new V3();
  for (let i = 0; i < nrm.count; i++) {
    n.fromBufferAttribute(nrm, i);
    if (n.y > 0) n.negate(); // the side facing into the room
    const shade = 0.45 + 0.75 * Math.max(0, n.dot(L)) ** 0.9;
    col.push(shade, shade, shade * 0.97);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// ---------- Build ----------
// z0: the doorway from the lobby (the room extends toward -z). artCount: pieces to make room for.
export function buildByzantine(scene, { z0 = 0, name = 'The Byzantine Room', artCount = 0, hideable = (o) => o, lobbyName = 'Lobby' } = {}) {
  const { W, H, BAY, APSE_R, APSE_SPRING, DOME_H } = BYZ;
  const bays = Math.max(3, Math.ceil(artCount / 2));
  const L = bays * BAY, zEnd = z0 - L, cz = z0 - L / 2;
  const r = rng(1453);
  const obstacles = [], glimmers = [], lamps = [];
  const add = (m, x, y, z) => { m.position.set(x, y, z); scene.add(m); return m; };
  const basic = (map, opts = {}) => new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, ...opts });

  const goldTex = goldWallTexture();
  const goldMat = (w, h) => { const t = goldTex.clone(); t.repeat.set(w / 2, h / 2); t.needsUpdate = true; return basic(t, { color: 0xa69677 }); };

  // Floor: opus sectile, one roundel pattern per bay
  const ft = floorTexture(7); ft.repeat.set(1, bays);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, L), new THREE.MeshStandardMaterial({ map: ft, roughness: 0.35 }));
  floor.rotation.x = -Math.PI / 2;
  add(floor, 0, 0, cz);
  const apseFloor = new THREE.Mesh(new THREE.CircleGeometry(APSE_R, 32, 0, Math.PI), new THREE.MeshStandardMaterial({ color: 0xd8ccb6, roughness: 0.4 }));
  apseFloor.rotation.x = -Math.PI / 2;
  add(apseFloor, 0, 0.002, zEnd);

  // Side walls: marble panels below, gold above, an almost-text inscription at the top
  const marbleH = 2.6;
  for (const sx of [-1, 1]) {
    const ry = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
    const mt = marbleTexture(11 + sx); mt.wrapS = THREE.RepeatWrapping; mt.repeat.set(L / 4, 1);
    const lower = new THREE.Mesh(new THREE.PlaneGeometry(L, marbleH), new THREE.MeshStandardMaterial({ map: mt, roughness: 0.3 }));
    lower.rotation.y = ry; add(lower, sx * W / 2, marbleH / 2, cz);
    const upper = new THREE.Mesh(new THREE.PlaneGeometry(L, H - marbleH), goldMat(L, H - marbleH));
    upper.rotation.y = ry; add(upper, sx * W / 2, (H + marbleH) / 2, cz);
    const it = inscriptionTexture(20 + sx); it.wrapS = THREE.RepeatWrapping; it.repeat.set(L / 9, 1);
    const band = new THREE.Mesh(new THREE.PlaneGeometry(L, 0.45), basic(it, { side: THREE.FrontSide, color: 0xb9b0a0 }));
    band.rotation.y = ry; add(band, sx * (W / 2 - 0.02), H - 0.6, cz);
  }

  // Entrance wall (gold, with the doorway back to the lobby) and far wall (opening into the apse)
  const endWall = (z, facing, hole) => {
    const shape = new THREE.Shape([new THREE.Vector2(-W / 2, 0), new THREE.Vector2(W / 2, 0), new THREE.Vector2(W / 2, H), new THREE.Vector2(-W / 2, H)]);
    shape.holes.push(hole);
    const m = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24), goldMat(W, H));
    m.material.map.repeat.set(1 / 2, 1 / 2); // shape UVs are in meters
    m.rotation.y = facing;
    return add(m, 0, 0, z);
  };
  endWall(z0 - 0.01, Math.PI, doorwayPath(new THREE.Path()));
  const apseArch = new THREE.Path();
  apseArch.moveTo(-APSE_R, 0); apseArch.lineTo(-APSE_R, APSE_SPRING); apseArch.absarc(0, APSE_SPRING, APSE_R, Math.PI, 0, true); apseArch.lineTo(APSE_R, 0); apseArch.lineTo(-APSE_R, 0);
  endWall(zEnd, 0, apseArch);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.3), basic(signTexture(`${lobbyName} →`), { side: THREE.FrontSide }));
  sign.rotation.y = Math.PI; add(sign, 0, 3.3, z0 - 0.03);

  // The apse: a half-cylinder and a gold semi-dome
  const apseWall = new THREE.Mesh(new THREE.CylinderGeometry(APSE_R, APSE_R, APSE_SPRING, 40, 1, true, Math.PI / 2, Math.PI), goldMat(APSE_R * Math.PI, APSE_SPRING));
  add(apseWall, 0, APSE_SPRING / 2, zEnd);
  const semi = new THREE.Mesh(new THREE.SphereGeometry(APSE_R, 40, 20, Math.PI, Math.PI, 0, Math.PI / 2), basic(domeTexture(99, { field: 'gold' }), { color: 0xa69677 }));
  add(semi, 0, APSE_SPRING, zEnd);

  // Domes over each bay, with their glimmer
  const sparkle = sparkleTexture();
  for (let k = 0; k < bays; k++) {
    const bz = z0 - BAY * (k + 0.5);
    const geo = sailDome(W / 2 + 0.2, BAY / 2 + 0.05, DOME_H, r() * 6); // edges tucked just behind the walls
    const palette = DOME_PALETTES[k % DOME_PALETTES.length];
    add(new THREE.Mesh(geo, basic(domeTexture(300 + k, { palette }), { color: 0xc4baa8, vertexColors: true })), 0, H, bz);
    const st = sparkle.clone(); st.needsUpdate = true;
    const glim = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: st, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    glim.scale.setScalar(0.995);
    add(glim, 0, H - 0.01, bz);
    glimmers.push({ mat: glim.material, map: st, seed: r() * 10 });
  }

  // Columns at the bay boundaries, mismatched, under a transverse arch of gold
  const stoneMats = [0x6e1f1f, 0x2f5a3a, 0x9a948a, 0x5a4a6a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.25, metalness: 0.05 }));
  const capMat = new THREE.MeshStandardMaterial({ color: 0xd4a43c, roughness: 0.35, metalness: 0.7 });
  const archMat = basic(goldTex, { color: 0xae9a70 });
  const colH = 6.5;
  for (let k = 0; k <= bays; k++) {
    const z = Math.min(z0 - 0.45, Math.max(zEnd + 0.45, z0 - BAY * k));
    for (const sx of [-1, 1]) {
      const g = new THREE.Group();
      const shortBy = r() < 0.2 ? 0.15 : 0; // one column a little short, propped on an extra plinth
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, colH - shortBy, 20), pick(stoneMats, r));
      shaft.position.y = (colH - shortBy) / 2 + shortBy + 0.2;
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.2 + shortBy, 0.85), capMat);
      base.position.y = (0.2 + shortBy) / 2;
      const capital = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.34, 0.6, 4), capMat);
      capital.rotation.y = Math.PI / 4;
      capital.position.y = colH + 0.2 + 0.3 + (r() < 0.12 ? 0.06 : 0); // occasionally floating, just slightly
      const impost = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.25, 1.0), capMat);
      impost.position.y = colH + 0.2 + 0.6 + 0.12;
      g.add(shaft, base, capital, impost);
      g.position.set(sx * (W / 2 - 0.4), 0, z);
      scene.add(hideable(g));
      obstacles.push({ minX: sx * (W / 2 - 0.4) - 0.45, maxX: sx * (W / 2 - 0.4) + 0.45, minZ: z - 0.45, maxZ: z + 0.45 });
    }
    if (k > 0 && k < bays) { // transverse arch between domes
      const curve = new THREE.EllipseCurve(0, 0, W / 2 - 0.4, H - 7.45, 0, Math.PI, false);
      const pts = curve.getPoints(40).map((p) => new V3(p.x, 7.45 + p.y, z));
      add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.3, 8), archMat), 0, 0, 0);
    }
  }

  // Alabaster windows high in each bay, glowing; their light bleeds too far
  const glow = glowTexture();
  for (let k = 0; k < bays; k++) {
    const bz = z0 - BAY * (k + 0.5);
    for (const sx of [-1, 1]) {
      const shape = new THREE.Shape();
      shape.moveTo(-0.5, 0); shape.lineTo(-0.5, 1.9); shape.absarc(0, 1.9, 0.5, Math.PI, 0, true); shape.lineTo(0.5, 0); shape.lineTo(-0.5, 0);
      const win = new THREE.Mesh(new THREE.ShapeGeometry(shape, 16), new THREE.MeshBasicMaterial({ color: 0xd8bc90, toneMapped: false }));
      win.rotation.y = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
      add(win, sx * (W / 2 - 0.03), 4.6, bz);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.4 }));
      halo.scale.set(3.2, 3.2, 1);
      add(halo, sx * (W / 2 - 0.4), 5.8, bz);
    }
  }

  // Hanging lamp-rings (polycandela) in each bay, halos far too big
  for (let k = 0; k < bays; k++) {
    const bz = z0 - BAY * (k + 0.5);
    const g = new THREE.Group();
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, H + DOME_H - 4.6, 6), capMat);
    chain.position.y = 4.6 + (H + DOME_H - 4.6) / 2;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.03, 8, 40), capMat);
    ring.rotation.x = Math.PI / 2; ring.position.y = 4.6;
    g.add(chain, ring);
    const flames = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const cup = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffc070, toneMapped: false }));
      cup.position.set(Math.cos(a) * 0.8, 4.62, Math.sin(a) * 0.8);
      const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false }));
      h.position.copy(cup.position); h.scale.set(0.7, 0.7, 1);
      g.add(cup, h); flames.push(h);
    }
    const big = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.3 }));
    big.position.y = 4.7; big.scale.set(4.5, 4.5, 1);
    g.add(big);
    g.position.set(0, 0, bz);
    scene.add(hideable(g));
    lamps.push({ flames, big, seed: k * 2.1 });
  }

  // Places to hang art: the middle of each bay, on both side walls (gold frames, like icons)
  const slots = [];
  for (let k = 0; k < bays; k++) {
    const bz = z0 - BAY * (k + 0.5);
    slots.push({ pos: new V3(-W / 2 + 0.01, 0, bz), rot: Math.PI / 2 }, { pos: new V3(W / 2 - 0.01, 0, bz), rot: -Math.PI / 2 });
  }

  const update = (t) => {
    for (const g of glimmers) { // stray tesserae catch the light
      g.mat.opacity = 0.22 + 0.16 * Math.sin(t * 0.9 + g.seed) + 0.06 * Math.sin(t * 2.3 + g.seed * 2);
      g.map.offset.set(Math.floor(t * 1.5 + g.seed) * 0.37 % 1, Math.floor(t * 1.1 + g.seed) * 0.61 % 1);
    }
    for (const l of lamps) {
      l.flames.forEach((f, i) => { const s = 0.6 + 0.12 * Math.sin(t * 9 + i + l.seed); f.scale.set(s, s, 1); });
      l.big.material.opacity = 0.26 + 0.05 * Math.sin(t * 3 + l.seed);
    }
  };

  return {
    zEnd, slots, update,
    walkable: [
      { type: 'rect', minX: -W / 2 + 0.6, maxX: W / 2 - 0.6, minZ: zEnd + 0.5, maxZ: z0 - 0.5 },
      { type: 'ellipse', cx: 0, cz: zEnd, a: APSE_R - 0.7, b: APSE_R - 0.7 },
    ],
    obstacles,
    map: {
      rooms: [
        { name: '', shape: { type: 'ellipse', cx: 0, cz: zEnd, a: APSE_R, b: APSE_R }, fill: 'byzantine' },
        { name, shape: rect(-W / 2, W / 2, zEnd, z0), fill: 'byzantine' },
      ],
      openings: [{ shape: rect(-APSE_R + 0.1, APSE_R - 0.1, zEnd - 0.15, zEnd + 0.15), fill: 'byzantine' }],
      features: [
        ...Array.from({ length: bays }, (_, k) => ({ kind: 'dome', shape: { type: 'ellipse', cx: 0, cz: z0 - BAY * (k + 0.5), a: 4.4, b: 4.4 } })),
        ...obstacles.map((o) => ({ kind: 'pier', shape: rect(o.minX, o.maxX, o.minZ, o.maxZ) })),
      ],
    },
  };
}
