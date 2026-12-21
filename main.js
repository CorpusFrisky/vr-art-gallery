import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import { OBB } from 'three/addons/math/OBB.js';
import { buildCave, doorwayPath, CAVE } from './cave.js';
import { buildLobby, LOBBY } from './lobby.js';
import { buildByzantine } from './byzantine.js';
import { museumMap, addToMap, drawMap } from './map.js';
import {
  STYLE, scaleStyle, rng, pick, makeCanvas, densify, polyPath, archPoints, circlePoints, makeWarp, paintGlass, bleedMask, shatter,
} from './glass.js';

// ---------- Layout constants (meters) ----------
const ROOM_W = 12;        // hall width
const ROOM_H = 7.5;       // wall height (the library tower rises above)
const SLOT = 5.0;         // wall space per artwork (a narrow window sits between each)
const END_MARGIN = 2.5;   // wall at each end of the long walls before the first slot
const EYE = 1.6;          // desktop eye height
const ART_Y = 1.65;       // artwork center height
const MAX_ART_H = 1.9;
const MAX_ART_W = 2.4;
const MAX_TEX = 2048;     // downscale huge images (helps on standalone headsets)
const WALK = 2.2, RUN = 4.5;

// Two tiers of gothic windows, split by a stone ledge (string course)
const TIER_Y = 3.55;
// Lower windows sit right next to the art, so they get softer, paler glass.
const LOWER = { w: 0.9, y0: 0.5, y1: 3.3, soft: true };
const UPPER_WIDE = { w: 2.0, y0: 3.85, y1: 7.15 };
const UPPER_NARROW = { w: 0.9, y0: 3.85, y1: 7.15 };
const VARIANTS = 5;       // distinct glass designs per window size (reused to save memory)
const PPM = 200;          // texture pixels per meter for window glass

// Several suns, each shining in through the windows on one side of the hall.
// `dir` is the direction the light travels; `side` is the wall it enters through (-1 left, 1 right).
const SUNS = [
  { color: 0xffd38c, dir: new THREE.Vector3(1, -1.25, -0.35), side: -1 }, // golden
  { color: 0xffb0cc, dir: new THREE.Vector3(1, -0.95, 0.45), side: -1 },  // rose
  { color: 0xbfe0ff, dir: new THREE.Vector3(-1, -1.5, 0.3), side: 1 },    // ice blue
].map((s) => ({ ...s, dir: s.dir.normalize() }));

const GLASS_COLORS = ['#e2372b', '#f0802a', '#f7c543', '#ffd970', '#2a64d6', '#3d8ff0', '#17a2b8', '#38ad5a', '#86c34a', '#8a3fb0', '#d5468a'];
const GLASS_PALE = ['#f4efe0', '#f9f4e6', '#d4e8f5', '#cfe3f0', '#fbe3a8', '#eef3f6'];
const GLASS = [...GLASS_COLORS, ...GLASS_PALE];
const GLASS_SOFT = [...GLASS_PALE, ...GLASS_PALE, '#e8d9b8', '#c9dbe6', '#e6cfc6', '#d6e3cf', '#e9dcc0'];
const STONE = '#e9e0ce';

// ---------- Renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.xr.enabled = true;
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0807); // only seen through gaps (e.g. in the cave)
scene.fog = new THREE.Fog(0xf1e6d2, 45, 130);

// Where room-building code puts things: usually the scene. While the stained-glass hall is being
// built, it's the hall's own group, which is turned around and moved past the far side of the cave.
let stage = scene;
// A rect in the stage's own coordinates, converted to world coordinates (for walking and the map)
function worldRect(r) {
  stage.updateMatrixWorld(true);
  const pts = [[r.minX, r.minZ], [r.maxX, r.minZ], [r.maxX, r.maxZ], [r.minX, r.maxZ]]
    .map(([x, z]) => new THREE.Vector3(x, 0, z).applyMatrix4(stage.matrixWorld));
  const xs = pts.map((v) => v.x), zs = pts.map((v) => v.z);
  return { ...r, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

// The rig is what moves around; the camera (and VR controllers) live inside it.
const rig = new THREE.Group();
scene.add(rig);
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 900); // far enough for the lobby's sky
camera.position.set(0, EYE, 0);
rig.add(camera);

const paintings = [];  // meshes we raycast against for the info HUD
const hideables = [];  // objects that vanish if a held piece would clip through them
const hideable = (obj) => { hideables.push(obj); return obj; };
const clickables = []; // things you can click that aren't artwork (e.g. the ticket machine)
const artRoom = new Map(); // artwork file -> room name (for the map's list)
let galleryTitle = 'The Gallery';
const obstacles = [];  // tables etc. you can't walk through (x/z boxes)
const walkable = [];  // regions you can stand in: rects and ellipses (gallery, tunnel, cave)
let caveUpdate = null, byzUpdate = null;
let room = { zMin: 0, zMax: 0 };

// ---------- Helpers ----------
function canvasTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

function wrapText(ctx, text, maxWidth) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; }
      else line = test;
    }
    lines.push(line);
  }
  return lines;
}

// ---------- Stained glass surfaces (the painter lives in glass.js) ----------
// ---------- Backlit stained glass ----------
// Big shards of saturated or clear glass, each lit from behind with its own gradient, fine seams,
// a soft glow, and green trees showing through some of the clear panes.
const WIN_GLASS = ['#1f4fd8', '#2a6ff0', '#173a9e', '#d8261e', '#b81c16', '#f2b81c', '#ffd24a', '#1f9a4a', '#5fbf3a', '#2bb3c9', '#ef7a1a', '#7a3fb8'];
const WIN_CLEAR = ['#f4f1e4', '#e6f0f6', '#fff6d8', '#dcecf2', '#f7ead0'];
const WIN_SOFT = [...WIN_CLEAR, '#c9dbe8', '#e8d9b0', '#d6e6cc', '#e6cfc6', '#9fc0e0', '#e8c070'];
const WOOD = '#4a2e1b', WOOD_DARK = '#24150b', WOOD_LIGHT = '#6e4a2c';

function paintLuminousGlass(canvas, W, H, r, { cell, palette, clearShare = 0.3, foliage = false, warp = (x, y) => [x, y], loose = 0 }) {
  const ctx = canvas.getContext('2d');
  // What's outside: sky, and trees where there are any
  const [out, o] = makeCanvas(W, H);
  const sky = o.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#d8ecfb'); sky.addColorStop(0.7, '#eef4ea'); sky.addColorStop(1, '#f6eccf');
  o.fillStyle = sky; o.fillRect(0, 0, W, H);
  if (foliage) {
    o.filter = `blur(${Math.max(2, Math.round(cell * 0.12))}px)`;
    for (let k = 0; k < (W * H) / (cell * cell) * 1.2; k++) {
      const y = H * (0.25 + r() * 0.8);
      o.fillStyle = `hsl(${85 + r() * 45}, ${35 + r() * 30}%, ${28 + r() * 30}%)`;
      o.beginPath(); o.arc(r() * W, y, cell * (0.3 + r() * 0.8), 0, Math.PI * 2); o.fill();
    }
    o.filter = 'none';
  }
  ctx.drawImage(out, 0, 0);
  // The shards
  const pad = Math.min(W, H) * 0.1;
  const shards = shatter(-pad, -pad, W + pad, H + pad, cell * cell, r, 0.6)
    .map((poly) => densify(poly, Math.max(4, cell / 6)).map(([x, y]) => warp(x, y)));
  for (const pts of shards) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    polyPath(ctx, pts);
    ctx.save();
    ctx.clip();
    if (r() < clearShare) { // clear glass: the outside shows through, lightly tinted
      ctx.drawImage(out, 0, 0);
      ctx.fillStyle = pick(WIN_CLEAR, r); ctx.globalAlpha = 0.35; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    } else {
      ctx.fillStyle = pick(palette, r); ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
    ctx.globalAlpha = 1;
    const g = ctx.createLinearGradient(x0 + (x1 - x0) * r(), y0, x0 + (x1 - x0) * r(), y1); // light through the glass
    g.addColorStop(0, `rgba(255,250,235,${0.25 + r() * 0.3})`);
    g.addColorStop(0.55, 'rgba(255,255,255,0)');
    g.addColorStop(1, `rgba(0,0,0,${0.08 + r() * 0.15})`);
    ctx.fillStyle = g; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.restore();
  }
  ctx.strokeStyle = 'rgba(38,26,16,0.55)';
  ctx.lineWidth = Math.max(1.2, cell * 0.035);
  ctx.lineJoin = 'round';
  for (const pts of shards) {
    if (r() < loose * 0.6) { // seams that break off before they meet
      const dash = cell * (0.25 + r());
      ctx.setLineDash([dash, dash * (0.15 + 0.5 * r())]);
      ctx.lineDashOffset = r() * dash;
    }
    polyPath(ctx, pts); ctx.stroke();
    ctx.setLineDash([]);
    if (r() < loose * 0.3) { // and some that double up
      ctx.save(); ctx.translate((r() - 0.5) * cell * 0.12, (r() - 0.5) * cell * 0.12);
      ctx.globalAlpha = 0.5; polyPath(ctx, pts); ctx.stroke(); ctx.restore();
    }
  }
  // Halation: the glass glows past its own edges
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.22;
  ctx.filter = `blur(${Math.max(3, Math.round(cell * 0.2))}px)`;
  ctx.drawImage(canvas, 0, 0);
  ctx.restore();
}

// A wooden window frame: the outline (arched top), mullions and transoms, sometimes fine leading.
// `both` paints on the window and cuts the same shapes out of the light it casts.
function windowArt(spec, seed) {
  const { w, y0, y1, soft = false } = spec;
  const h = y1 - y0;
  const margin = soft ? 0.2 : 0.4;                       // room for the glow on the wall around it
  const W = Math.round(w * PPM), H = Math.round(h * PPM), M = Math.round(margin * PPM);
  const CW = W + 2 * M, CH = H + 2 * M;
  const r = rng(seed);
  const style = soft ? scaleStyle(STYLE, 0.3) : STYLE;   // calmer beside the art
  const warp = makeWarp(CW, CH, r, style.swirl_distortion * 0.7); // the frames and shards melt
  const fr = Math.max(8, Math.round(0.08 * PPM));
  const warped = (pts, closed = true) => densify(pts, 5, closed).map(([x, y]) => warp(x, y));

  const [glass] = makeCanvas(CW, CH);
  paintLuminousGlass(glass, CW, CH, r, {
    cell: (soft ? 0.18 : 0.15 + r() * 0.08) * PPM, palette: soft ? WIN_SOFT : WIN_GLASS,
    clearShare: soft ? 0.65 : 0.2 + r() * 0.25, foliage: soft || r() < 0.55, warp, loose: style.edge_ambiguity,
  });

  const outer = warped(archPoints(M, M, W, H));
  const inner = warped(archPoints(M + fr, M + fr, W - 2 * fr, H - 2 * fr));
  const [full, f] = makeCanvas(CW, CH);
  // Warm light glowing onto the wall around the window
  const [halo, hc] = makeCanvas(CW, CH);
  hc.filter = `blur(${Math.round(M * 0.45)}px)`;
  hc.drawImage(glass, 0, 0);
  hc.filter = 'none';
  hc.globalCompositeOperation = 'destination-in';
  hc.filter = `blur(${Math.round(M * 0.4)}px)`;
  hc.fillStyle = '#fff'; polyPath(hc, outer); hc.fill();
  f.globalAlpha = soft ? 0.3 : 0.45;
  f.drawImage(halo, 0, 0);
  f.globalAlpha = 1;
  // Frame and glass
  polyPath(f, outer); f.fillStyle = WOOD; f.fill();
  f.save(); polyPath(f, inner); f.clip(); f.drawImage(glass, 0, 0); f.restore();
  f.strokeStyle = WOOD_DARK; f.lineWidth = 3; polyPath(f, inner); f.stroke();
  f.strokeStyle = WOOD_LIGHT; f.lineWidth = 1.5; polyPath(f, outer); f.stroke();

  // The light it casts: just the glass inside the frame, cropped to the window
  const [light, l] = makeCanvas(W, H);
  l.save(); l.translate(-M, -M); polyPath(l, inner); l.clip(); l.drawImage(glass, 0, 0); l.restore();

  // Mullions and transoms (and sometimes a fine lead lattice), wood on the window, shadow in the light
  const iw = W - 2 * fr, springY = M + fr + iw * 0.866, bottom = M + H - fr;
  const mw = Math.max(6, Math.round(0.055 * PPM));
  const bars = []; // [points, width]
  const cols = w > 1.2 ? 3 : 2;
  for (let i = 1; i < cols; i++) { const x = M + fr + (iw * i) / cols; bars.push([warped([[x, M], [x, M + H]], false), mw]); }
  for (const t of w > 1.2 ? [0.0, 0.42] : [0.0, 0.5]) { const y = springY + (bottom - springY) * t; bars.push([warped([[M, y], [M + W, y]], false), mw * 0.85]); }
  const lattice = soft || r() < 0.4;
  const lines = [(x) => warped([[x, M], [x, M + H]], false), (y) => warped([[M, y], [M + W, y]], false)];
  const both = (fn) => {
    for (const [ctx, erase, d] of [[f, false, 0], [l, true, -M]]) {
      ctx.save(); ctx.translate(d, d);
      polyPath(ctx, inner); ctx.clip();
      if (erase) ctx.globalCompositeOperation = 'destination-out';
      fn(ctx, erase);
      ctx.restore();
    }
  };
  both((ctx, erase) => {
    if (lattice) { // fine leading: a grid of small panes
      ctx.strokeStyle = erase ? 'rgba(0,0,0,0.5)' : 'rgba(30,22,14,0.6)';
      ctx.lineWidth = 1.5;
      const step = 0.13 * PPM;
      for (let x = M + fr; x < M + W; x += step) { polyPath(ctx, lines[0](x), false); ctx.stroke(); }
      for (let y = M + H - fr; y > M; y -= step) { polyPath(ctx, lines[1](y), false); ctx.stroke(); }
    }
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const [pts, bw] of bars) {
      ctx.strokeStyle = WOOD; ctx.lineWidth = bw; polyPath(ctx, pts, false); ctx.stroke();
      if (!erase) { ctx.strokeStyle = 'rgba(255,220,170,0.22)'; ctx.lineWidth = 2; polyPath(ctx, pts, false); ctx.stroke(); }
    }
  });
  // What lands on the floor is softer than the window: blurred, the frame bars half-dissolved,
  // the edges feathered, and the colors left to bleed into one another.
  const [cast, cc] = makeCanvas(W, H);
  const soften = Math.max(3, Math.round(0.045 * PPM));
  cc.filter = `blur(${soften}px) saturate(1.9)`;
  cc.drawImage(light, 0, 0);
  cc.filter = `blur(${soften * 3}px) saturate(2.2)`; // a wide wash so the bars and shard seams fill in
  cc.globalAlpha = 0.55;
  cc.drawImage(light, 0, 0);
  cc.globalAlpha = 1;
  cc.filter = 'none';
  const [feather, fc] = makeCanvas(W, H); // fade out toward the edges, unevenly
  const edge = Math.round(Math.min(W, H) * 0.12);
  fc.filter = `blur(${edge}px)`;
  fc.fillStyle = '#fff';
  fc.beginPath();
  fc.roundRect(edge * (0.8 + r() * 0.6), edge * (0.8 + r() * 0.6), W - edge * (1.6 + r() * 1.2), H - edge * (1.6 + r() * 1.2), edge);
  fc.fill();
  fc.filter = 'none';
  fc.globalCompositeOperation = 'destination-out'; // and a few soft dapples where the light breaks up
  for (let k = 0; k < 6; k++) {
    fc.fillStyle = `rgba(0,0,0,${0.2 + r() * 0.35})`;
    fc.filter = `blur(${edge * 0.6}px)`;
    fc.beginPath(); fc.arc(r() * W, r() * H, edge * (0.4 + r() * 0.8), 0, Math.PI * 2); fc.fill();
  }
  cc.globalCompositeOperation = 'destination-in';
  cc.drawImage(feather, 0, 0);
  return { full: canvasTexture(full), light: canvasTexture(cast), margin };
}

const ROSE_SCALE = 1.25; // rose canvas is larger than the window itself, leaving room for its glow
function roseWindowArt(seed) {
  const S = 640, R = S / (2 * ROSE_SCALE), C = S / 2;
  const r = rng(seed);
  const warp = makeWarp(S, S, r, STYLE.swirl_distortion * 0.6);
  const warped = (pts) => pts.map(([x, y]) => warp(x, y));
  const [glass] = makeCanvas(S, S);
  paintLuminousGlass(glass, S, S, r, { cell: 34, palette: WIN_GLASS, clearShare: 0.2, warp, loose: STYLE.edge_ambiguity });
  const outer = warped(circlePoints(C, C, R, 120));
  const inner = warped(circlePoints(C, C, R * 0.9, 120));
  const [c, ctx] = makeCanvas(S, S);
  ctx.save(); ctx.filter = 'blur(18px)'; ctx.globalAlpha = 0.45; ctx.drawImage(glass, 0, 0); ctx.restore(); // glow
  ctx.globalCompositeOperation = 'destination-in';
  ctx.filter = 'blur(20px)'; ctx.fillStyle = '#fff'; polyPath(ctx, outer); ctx.fill(); ctx.filter = 'none';
  ctx.globalCompositeOperation = 'source-over';
  polyPath(ctx, outer); ctx.fillStyle = WOOD; ctx.fill();
  ctx.save(); polyPath(ctx, inner); ctx.clip(); ctx.drawImage(glass, 0, 0); ctx.restore();
  ctx.strokeStyle = WOOD;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = 9;
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    polyPath(ctx, warped(densify([[C + Math.cos(a) * R * 0.26, C + Math.sin(a) * R * 0.26], [C + Math.cos(a) * R * 0.9, C + Math.sin(a) * R * 0.9]], 5, false)), false);
    ctx.stroke();
  }
  for (const rad of [0.26, 0.6]) { polyPath(ctx, warped(circlePoints(C, C, R * rad, 80))); ctx.stroke(); }
  return canvasTexture(c);
}

// Cream plaster with the glass pattern creeping and dripping down from the ceiling.
// One tile = 6m wide, full wall height.
// Dark wood paneling (walnut-toned vertical boards with rails), with the glass pattern still
// creeping and dripping down from the top. One tile = 6m wide, full wall height (~170px per meter).
function wallTexture() {
  const W = 1024, H = 1280, PX = H / ROOM_H;
  const [c, ctx] = makeCanvas(W, H);
  const r = rng(99);
  const board = Math.round(0.22 * PX);
  for (let x = 0; x < W; x += board) {
    const l = 12 + r() * 6;
    ctx.fillStyle = `hsl(${22 + r() * 6}, ${34 + r() * 10}%, ${l}%)`;
    ctx.fillRect(x, 0, board, H);
    for (let k = 0; k < 14; k++) { // grain
      const gx = x + r() * board;
      ctx.strokeStyle = r() < 0.6 ? `rgba(0,0,0,${0.15 + r() * 0.2})` : `rgba(190,130,80,${0.05 + r() * 0.08})`;
      ctx.lineWidth = 0.6 + r() * 1.4;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      for (let y = 0; y <= H; y += 80) ctx.lineTo(gx + Math.sin(y * 0.01 + k + x) * (1 + r() * 3), y);
      ctx.stroke();
    }
    if (r() < 0.35) { // a knot
      const kx = x + board * (0.3 + r() * 0.4), ky = r() * H;
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.2;
      for (let q = 1; q <= 3; q++) { ctx.beginPath(); ctx.ellipse(kx, ky, q * 2.5, q * 6, 0, 0, Math.PI * 2); ctx.stroke(); }
    }
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; // seam between boards
    ctx.fillRect(x, 0, 2, H);
  }
  for (const yM of [1.0, 3.3]) { // rails: a chair rail and one under the upper windows
    const y = H - yM * PX, h = 0.09 * PX;
    ctx.fillStyle = '#3b2416'; ctx.fillRect(0, y - h / 2, W, h);
    ctx.fillStyle = 'rgba(255,200,150,0.12)'; ctx.fillRect(0, y - h / 2, W, 2);
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, y + h / 2 - 2, W, 2);
  }
  const warp = makeWarp(W, H, r, STYLE.swirl_distortion, { tile: true });
  const [glass, g] = makeCanvas(W, H);
  paintLuminousGlass(glass, W, H, r, { cell: 46, palette: WIN_GLASS, clearShare: 0.15, warp });

  const [mask, m] = makeCanvas(W, H);
  const grad = m.createLinearGradient(0, 0, 0, H * 0.5);
  grad.addColorStop(0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  m.fillStyle = grad;
  m.fillRect(0, 0, W, H * 0.5);
  const drips = Math.round(16 * STYLE.passage_dissolution);
  for (let k = 0; k < drips; k++) { // stops well above the artwork (y < 0.55H ≈ 3.4m off the floor)
    const x = r() * W, y0 = H * 0.28, len = H * (0.06 + r() * 0.21), dw = 5 + r() * 20;
    const dg = m.createLinearGradient(0, y0, 0, y0 + len);
    dg.addColorStop(0, 'rgba(255,255,255,0.6)');
    dg.addColorStop(1, 'rgba(255,255,255,0)');
    m.fillStyle = dg;
    m.beginPath();
    m.roundRect(x - dw / 2, y0, dw, len, dw / 2);
    m.fill();
  }
  m.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < Math.round(W * H / 80 * STYLE.pointillist_breakup); k++) {
    m.fillStyle = `rgba(0,0,0,${0.3 + 0.7 * r()})`;
    m.beginPath();
    m.arc(r() * W, r() * H, 1 + r() * 3, 0, Math.PI * 2);
    m.fill();
  }
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(mask, 0, 0);
  ctx.globalAlpha = 0.6;
  ctx.drawImage(glass, 0, 0);
  ctx.globalAlpha = 1;
  return canvasTexture(c);
}

// ---------- The library tower: shelves spiraling up into a vortex sky ----------
const TOWER_H = 34;   // how far the tower rises above the top of the walls
const TOWER_R = 5.5;  // radius of the opening to the sky

function bookshelfTexture() {
  const W = 1024, H = 1024; // one tile = 6 shelves; repeats around and up the tower
  const [c, ctx] = makeCanvas(W, H);
  const r = rng(2024);
  const spines = ['#5a2a1a', '#7a3b22', '#3d2414', '#8c5a2b', '#2f3d2a', '#1f2f45', '#6b1f1f', '#a67c3d',
    '#4a3326', '#c9a25a', '#245a6b', '#7d6b4a', '#9b2d20', '#38502e', '#d8c7a0', '#3a5f8a'];
  ctx.fillStyle = '#24160d';
  ctx.fillRect(0, 0, W, H);
  const rows = 6, rowH = H / rows, board = 12;
  for (let row = 0; row < rows; row++) {
    const base = (row + 1) * rowH - board;
    let x = 0;
    while (x < W - 6) {
      if (r() < 0.035) { x += 10 + r() * 30; continue; } // gaps on the shelf
      const bw = Math.min(W - x, 8 + r() * 18);
      const bh = rowH * (0.6 + r() * 0.3);
      const lean = r() < 0.07 ? (r() - 0.5) * 0.45 : 0;
      ctx.save();
      ctx.translate(x + bw / 2, base);
      ctx.rotate(lean);
      ctx.fillStyle = pick(spines, r);
      ctx.fillRect(-bw / 2, -bh, bw, bh);
      const g = ctx.createLinearGradient(-bw / 2, 0, bw / 2, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.4)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.1)');
      g.addColorStop(1, 'rgba(0,0,0,0.45)');
      ctx.fillStyle = g;
      ctx.fillRect(-bw / 2, -bh, bw, bh);
      if (r() < 0.6) {
        ctx.fillStyle = 'rgba(214,176,92,0.75)';
        ctx.fillRect(-bw / 2, -bh * 0.86, bw, 2);
        ctx.fillRect(-bw / 2, -bh * 0.22, bw, 2);
      }
      ctx.restore();
      x += bw + 0.6;
    }
    ctx.fillStyle = '#6b4526';
    ctx.fillRect(0, base, W, board);
    ctx.fillStyle = 'rgba(255,220,170,0.25)';
    ctx.fillRect(0, base, W, 2);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, base + board - 2, W, 2);
  }
  ctx.fillStyle = '#4e321c';
  for (let x = 0; x < W; x += 256) ctx.fillRect(x, 0, 12, H); // uprights
  // A library ladder running the full tile height (so it continues up the tower)
  const lx = 300 + r() * 400;
  ctx.fillStyle = '#9a7a52';
  ctx.fillRect(lx, 0, 7, H);
  ctx.fillRect(lx + 52, 0, 7, H);
  for (let y = 20; y < H; y += 42) ctx.fillRect(lx, y, 59, 5);
  // Impasto dabs so the shelves read as paint, not wallpaper
  ctx.lineCap = 'round';
  for (let k = 0; k < 7000; k++) {
    const x = r() * W, y = r() * H, a = (r() - 0.5) * 1.2, len = 4 + r() * 12;
    ctx.strokeStyle = r() < 0.5 ? `rgba(255,214,150,${0.05 + r() * 0.1})` : `rgba(20,10,4,${0.05 + r() * 0.12})`;
    ctx.lineWidth = 1.5 + r() * 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  const tex = canvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// The open sky at the top: a swirling impasto vortex, bright at the eye.
function vortexSkyTexture() {
  const S = 1024, C = S / 2;
  const [c, ctx] = makeCanvas(S, S);
  const r = rng(77);
  const g = ctx.createRadialGradient(C, C, 0, C, C, C);
  g.addColorStop(0, '#fffbea');
  g.addColorStop(0.12, '#fdeab4');
  g.addColorStop(0.3, '#e9cc8e');
  g.addColorStop(0.55, '#97b6cc');
  g.addColorStop(0.8, '#55739a');
  g.addColorStop(1, '#34476a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  ctx.lineCap = 'round';
  for (let k = 0; k < 3200; k++) {
    const f = Math.pow(r(), 0.8), rad = f * C * 1.02, ang = r() * Math.PI * 2, sweep = 0.15 + r() * 0.4;
    let h, s, l;
    if (f < 0.2) { h = 45 + r() * 10; s = 0.9; l = 0.86 + r() * 0.12; }
    else if (f < 0.45) { h = 35 + r() * 15; s = 0.7; l = 0.62 + r() * 0.2; }
    else if (f < 0.72) { h = r() < 0.85 ? 200 + r() * 20 : 30; s = 0.4; l = 0.55 + r() * 0.2; }
    else { h = r() < 0.85 ? 215 + r() * 15 : 340; s = 0.35; l = 0.28 + r() * 0.2; }
    ctx.strokeStyle = `hsla(${h},${s * 100}%,${l * 100}%,${0.45 + r() * 0.4})`;
    ctx.lineWidth = 3 + r() * 8 * (f + 0.3);
    ctx.beginPath();
    for (let st = 0; st <= 10; st++) { // a short stretch of an inward spiral
      const a = ang + (sweep * st) / 10, rr = rad * (1 - (0.12 * st) / 10);
      const px = C + Math.cos(a) * rr, py = C + Math.sin(a) * rr;
      if (st) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.stroke();
  }
  return canvasTexture(c);
}

function softDiscTexture() {
  const [c, ctx] = makeCanvas(256, 256);
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,240,200,0.9)');
  g.addColorStop(0.5, 'rgba(255,230,180,0.35)');
  g.addColorStop(1, 'rgba(255,220,170,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return canvasTexture(c);
}

// Builds a twisting tube that starts as the hall's rectangle at the top of the walls and
// narrows, sways and spirals up to a round opening onto the sky.
function buildTower(length, cz) {
  const segs = 120, rings = 70;
  const sw = STYLE.swirl_distortion;
  const a0 = ROOM_W / 2 - 0.35, b0 = length / 2 - 0.35;
  const lerp = (p, q, t) => p + (q - p) * t;
  const ringAt = (t) => {
    const e = 1 - Math.pow(1 - t, 1.8); // narrows quickly at first, then rises steadily
    const bulge = 1 + 0.12 * Math.sin(Math.PI * t);
    return {
      y: ROOM_H + t * TOWER_H,
      a: lerp(a0, TOWER_R, e) * bulge,
      b: lerp(b0, TOWER_R, e) * bulge,
      p: lerp(10, 2, Math.min(1, e * 1.3)),           // rectangle -> circle
      twist: Math.pow(e, 1.3) * 1.6 * Math.PI * sw,     // spiraling up
      cx: Math.sin(t * Math.PI * 1.4) * 2.2 * t * sw,   // sway
      cz: cz - Math.sin(t * Math.PI * 0.9 + 1) * 3 * t * sw, // sways away from the lobby at first
    };
  };
  const ringPoint = (g, t, i) => {
    const th = (i / segs) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
    let x = g.a * Math.sign(c) * Math.pow(Math.abs(c), 2 / g.p);
    let z = g.b * Math.sign(s) * Math.pow(Math.abs(s), 2 / g.p);
    const wob = 1 + 0.045 * sw * Math.sin(5 * th + t * 9) * Math.min(1, t * 6); // melting walls
    x *= wob; z *= wob;
    const ct = Math.cos(g.twist), st = Math.sin(g.twist);
    // never past the wall shared with the lobby (z = 0), or it shows through over there
    return [g.cx + x * ct - z * st, g.y, Math.min(-0.05, g.cz + x * st + z * ct)];
  };

  const pos = [], uv = [], col = [], idx = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings, g = ringAt(t);
    const shade = 0.6 + 0.4 * t * t; // dim in the middle, glowing near the sky
    for (let i = 0; i <= segs; i++) {
      pos.push(...ringPoint(g, t, i));
      // Shelves spiral: v climbs by two whole tiles around each loop, so the seam lines up.
      uv.push((i / segs) * 16, (g.y - ROOM_H) / 3 + (i / segs) * 2);
      col.push(shade, shade * 0.97, shade * 0.92);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * (segs + 1) + i, b = a + segs + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  stage.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    map: bookshelfTexture(), vertexColors: true, side: THREE.DoubleSide, roughness: 0.85,
  })));

  // Library ladders leaning on the stacks, twisting up with them.
  // u = where around the tower (0..1), t0..t1 = how far up it runs (0 = ledge, 1 = sky).
  const ladderMat = new THREE.MeshStandardMaterial({ color: 0xc8955a, roughness: 0.6 });
  const UP_AXIS = new THREE.Vector3(0, 1, 0);
  const addLadder = (u, t0, t1) => {
    const steps = Math.ceil(((t1 - t0) * TOWER_H) / 0.4); // a rung every ~40cm
    const left = [], right = [];
    for (let k = 0; k <= steps; k++) {
      const t = t0 + ((t1 - t0) * k) / steps, g = ringAt(t);
      const p = new THREE.Vector3(...ringPoint(g, t, u * segs));
      const tangent = new THREE.Vector3(...ringPoint(g, t, u * segs + 0.05)).sub(p).normalize();
      p.add(new THREE.Vector3(g.cx - p.x, 0, g.cz - p.z).normalize().multiplyScalar(0.4)); // stand off the shelves
      left.push(p.clone().addScaledVector(tangent, -0.4));
      right.push(p.clone().addScaledVector(tangent, 0.4));
    }
    for (const rail of [left, right]) {
      stage.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rail), steps * 2, 0.07, 8), ladderMat));
    }
    const rungs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.045, 0.045, 1, 6), ladderMat, steps + 1);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), dir = new THREE.Vector3(), mid = new THREE.Vector3();
    for (let k = 0; k <= steps; k++) {
      dir.subVectors(right[k], left[k]);
      const len = dir.length();
      q.setFromUnitVectors(UP_AXIS, dir.normalize());
      mid.addVectors(left[k], right[k]).multiplyScalar(0.5);
      m.compose(mid, q, new THREE.Vector3(1, len, 1));
      rungs.setMatrixAt(k, m);
    }
    stage.add(rungs);
  };
  addLadder(0.03, 0.0, 0.6);    // right side of the hall, from the ledge
  addLadder(0.5, 0.18, 0.97);   // left side, most of the way to the sky
  addLadder(0.77, 0.03, 0.35);  // far end, a short one

  // Ledge closing the gap between the rectangular walls and the base of the tower
  const outline = new THREE.Shape([
    new THREE.Vector2(-ROOM_W / 2, -(cz - length / 2)), new THREE.Vector2(ROOM_W / 2, -(cz - length / 2)),
    new THREE.Vector2(ROOM_W / 2, -(cz + length / 2)), new THREE.Vector2(-ROOM_W / 2, -(cz + length / 2)),
  ]);
  const base = ringAt(0);
  outline.holes.push(new THREE.Path(Array.from({ length: segs }, (_, i) => {
    const [x, , z] = ringPoint(base, 0, i);
    return new THREE.Vector2(x, -z);
  })));
  const ledge = new THREE.Mesh(new THREE.ShapeGeometry(outline), new THREE.MeshStandardMaterial({ color: 0x6b4526, roughness: 0.8, side: THREE.DoubleSide }));
  ledge.rotation.x = -Math.PI / 2;
  ledge.position.y = ROOM_H;
  stage.add(ledge);

  // The sky
  const top = ringAt(1);
  const sky = new THREE.Mesh(
    new THREE.CircleGeometry(TOWER_R * 1.7, 64),
    new THREE.MeshBasicMaterial({ map: vortexSkyTexture(), toneMapped: false, fog: false, side: THREE.DoubleSide })
  );
  sky.rotation.x = Math.PI / 2;
  sky.position.set(top.cx, top.y + 0.3, top.cz);
  stage.add(sky);

  // A beam of light falling from the sky into the hall, and the pool it makes on the floor
  const from = new THREE.Vector3(top.cx, top.y, top.cz), to = new THREE.Vector3(0, 0, cz);
  const beamLen = from.distanceTo(to);
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(TOWER_R * 0.7, TOWER_R * 0.85, beamLen, 48, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffe6b0, transparent: true, opacity: 0.045, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false })
  );
  beam.position.copy(from).add(to).multiplyScalar(0.5);
  beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), from.clone().sub(to).normalize());
  stage.add(hideable(beam));
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(TOWER_R * 1.1, 48),
    new THREE.MeshBasicMaterial({ map: softDiscTexture(), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, 0.006, cz);
  stage.add(pool);
}

function floorTexture() {
  const [c, ctx] = makeCanvas(1024, 1024);
  const r = rng(7);
  const rows = 8, h = c.height / rows;
  for (let y = 0; y < rows; y++) {
    let x = -r() * 400;
    while (x < c.width) {
      const len = 300 + r() * 400;
      ctx.fillStyle = `hsl(30, 32%, ${50 + r() * 9}%)`;
      ctx.fillRect(x, y * h, len, h);
      for (let g = 0; g < 18; g++) {
        ctx.strokeStyle = `rgba(70,45,20,${0.05 + r() * 0.08})`;
        ctx.beginPath();
        const gy = y * h + r() * h;
        ctx.moveTo(x, gy);
        ctx.bezierCurveTo(x + len * 0.3, gy + (r() - 0.5) * 6, x + len * 0.6, gy + (r() - 0.5) * 6, x + len, gy);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(60,40,20,0.45)';
      ctx.fillRect(x, y * h, 2, h);
      x += len;
    }
    ctx.fillStyle = 'rgba(60,40,20,0.45)';
    ctx.fillRect(0, y * h, c.width, 2);
  }
  const tex = canvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function tableGlassTexture(seed) {
  const r = rng(seed);
  const [c] = makeCanvas(512, 1024);
  paintLuminousGlass(c, 512, 1024, r, { cell: 46, palette: WIN_GLASS, clearShare: 0.25 });
  return canvasTexture(c);
}

function textTexture(lines, { width = 1024, height = 256, bg = null } = {}) {
  const [c, ctx] = makeCanvas(width, height);
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height); }
  for (const { text, font, color, x, y, align = 'left' } of lines) {
    ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'top';
    ctx.fillText(text, x, y);
  }
  return canvasTexture(c);
}

// Wall label: the title (prompt-style), the model line and the year.
function placardTexture(art, res = 1) {
  const [c, ctx] = makeCanvas(640 * res, 400 * res);
  ctx.scale(res, res);
  ctx.fillStyle = '#f6f1e6';
  ctx.fillRect(0, 0, 640, 400);
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#1b1916';
  let size = 40, lines;
  do { ctx.font = `600 ${size}px Georgia, serif`; lines = wrapText(ctx, art.title || 'Untitled', 572); size -= 2; } while (lines.length * size * 1.2 > 250 && size > 22);
  let y = 30;
  for (const line of lines) { ctx.fillText(line, 34, y); y += (size + 2) * 1.2; }
  ctx.fillStyle = '#7a6440';
  ctx.font = 'italic 24px Georgia, serif';
  y += 8;
  for (const line of wrapText(ctx, [art.medium, art.year].filter(Boolean).join(' · '), 572).slice(0, 2)) { ctx.fillText(line, 34, y); y += 30; }
  return canvasTexture(c);
}

// Held label: everything, including the analysis, sized to fit.
const HELD_W = 900, HELD_H = 1150;
function heldPlacardTexture(art, res = 2) {
  const [c, ctx] = makeCanvas(HELD_W * res, HELD_H * res);
  ctx.scale(res, res);
  const pad = 48, maxW = HELD_W - pad * 2;
  ctx.fillStyle = '#f6f1e6';
  ctx.fillRect(0, 0, HELD_W, HELD_H);
  ctx.strokeStyle = 'rgba(122,100,64,0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(14, 14, HELD_W - 28, HELD_H - 28);
  ctx.textBaseline = 'top';
  let y = pad;
  ctx.fillStyle = '#1b1916';
  ctx.font = '600 40px Georgia, serif';
  for (const line of wrapText(ctx, art.title || 'Untitled', maxW)) { ctx.fillText(line, pad, y); y += 48; }
  y += 6;
  ctx.fillStyle = '#7a6440';
  ctx.font = 'italic 26px Georgia, serif';
  for (const line of wrapText(ctx, [art.medium, art.year].filter(Boolean).join(' · '), maxW)) { ctx.fillText(line, pad, y); y += 32; }
  if (art.specs) {
    y += 4;
    ctx.fillStyle = '#8c826f';
    ctx.font = '19px ui-monospace, Menlo, monospace';
    for (const line of wrapText(ctx, art.specs, maxW)) { ctx.fillText(line, pad, y); y += 25; }
  }
  if (art.description) {
    y += 14;
    ctx.fillStyle = 'rgba(122,100,64,0.4)';
    ctx.fillRect(pad, y, 120, 2);
    y += 24;
    // largest text size at which the whole analysis fits
    const room = HELD_H - pad - y;
    let size = 30, lines;
    const layout = () => {
      ctx.font = `${size}px Georgia, serif`;
      const out = [];
      for (const para of String(art.description).split(/\n\s*\n/)) out.push(...wrapText(ctx, para.trim(), maxW), '');
      out.pop();
      return out;
    };
    for (; size > 14; size -= 1) { lines = layout(); if (lines.length * size * 1.42 <= room) break; }
    ctx.fillStyle = '#2f2a24';
    for (const line of lines) { if (line) ctx.fillText(line, pad, y); y += line ? size * 1.42 : size * 0.7; }
  }
  return canvasTexture(c);
}

// Placeholder art, used when gallery.json has no artworks yet.
function demoArt(i) {
  const shapes = [[1024, 1280], [1280, 1024], [1024, 1024], [900, 1350], [1400, 900]];
  const [w, h] = shapes[i % shapes.length];
  const [c, ctx] = makeCanvas(w, h);
  const r = rng(i * 9973 + 11);
  const hue = r() * 360;
  const g = ctx.createLinearGradient(0, 0, w * r(), h);
  g.addColorStop(0, `hsl(${hue}, 60%, 18%)`);
  g.addColorStop(1, `hsl(${(hue + 60 + r() * 120) % 360}, 70%, 45%)`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'screen';
  for (let k = 0; k < 28; k++) {
    const x = r() * w, y = r() * h, rad = 30 + r() * w * 0.35;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, rad);
    rg.addColorStop(0, `hsla(${(hue + r() * 180) % 360}, 90%, 60%, ${0.25 + r() * 0.4})`);
    rg.addColorStop(1, 'hsla(0,0%,0%,0)');
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = `hsla(${hue}, 30%, 95%, 0.5)`;
  ctx.lineWidth = 3;
  for (let k = 0; k < 6; k++) {
    ctx.beginPath(); ctx.moveTo(r() * w, r() * h);
    ctx.bezierCurveTo(r() * w, r() * h, r() * w, r() * h, r() * w, r() * h); ctx.stroke();
  }
  return { texture: canvasTexture(c), aspect: w / h };
}

// ---------- Loading ----------
const loader = new THREE.ImageLoader();

async function loadArt(file) {
  const img = await loader.loadAsync(encodeURI(file));
  let source = img;
  const big = Math.max(img.width, img.height);
  if (big > MAX_TEX) {
    const s = MAX_TEX / big;
    const [c, ctx] = makeCanvas(Math.round(img.width * s), Math.round(img.height * s));
    ctx.drawImage(img, 0, 0, c.width, c.height);
    source = c;
  }
  const texture = new THREE.Texture(source);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  texture.needsUpdate = true;
  return { texture, aspect: img.width / img.height };
}

async function loadManifest() {
  try {
    const res = await fetch('gallery.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.statusText);
    return await res.json();
  } catch (err) {
    console.warn('Could not load gallery.json, using demo art.', err);
    return {};
  }
}

// ---------- Shared materials ----------
const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a1f16, roughness: 0.45, metalness: 0.2 });
const iconFrameMat = new THREE.MeshStandardMaterial({ color: 0xd4a43c, roughness: 0.3, metalness: 0.75 }); // gold, for the Byzantine room
const matMat = new THREE.MeshStandardMaterial({ color: 0xfbf8f2, roughness: 0.9 });
const stoneMat = new THREE.MeshStandardMaterial({ color: 0xe6dcc9, roughness: 0.9 });
const woodMat = new THREE.MeshStandardMaterial({ color: 0x8a6542, roughness: 0.7 });
const shaftMat = new THREE.MeshBasicMaterial({
  vertexColors: true, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending,
  depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
});

// Window designs are generated once per size and reused.
const windowDesigns = new Map();
function windowDesign(spec, n) {
  if (!windowDesigns.has(spec)) {
    windowDesigns.set(spec, Array.from({ length: VARIANTS }, (_, i) => {
      const art = windowArt(spec, 1000 + i * 77 + spec.w * 13);
      art.material = new THREE.MeshBasicMaterial({
        map: art.full, transparent: true, alphaTest: 0.02, toneMapped: false,
        color: spec.soft ? 0xd6d0c6 : 0xffffff, // backlit: full brightness (a little calmer beside the art) // (the glass beside the artwork is dimmer still)
      });
      art.patchMats = new Map();
      return art;
    }));
  }
  const list = windowDesigns.get(spec);
  return list[n % list.length];
}

function patchGeometry(pts, uvs) {
  const idx = [0, 1, 2, 0, 2, 3];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(idx.flatMap((i) => [pts[i].x, pts[i].y, pts[i].z]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(idx.flatMap((i) => uvs[i]), 2));
  return g;
}

function shaftGeometry(top, bottom, color) {
  // 4 side faces joining the window rectangle to its footprint on the floor, fading toward the floor.
  const pos = [], col = [];
  const bright = color.clone(), dim = color.clone().multiplyScalar(0.15);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const quad = [[top[i], bright], [top[j], bright], [bottom[j], dim], [top[i], bright], [bottom[j], dim], [bottom[i], dim]];
    for (const [p, c] of quad) { pos.push(p.x, p.y, p.z); col.push(c.r, c.g, c.b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

let windowCount = 0;
// side: -1 left wall, 1 right wall, 0 end walls (no sunlight cast)
function addWindow(spec, base, rotationY, side) {
  const design = windowDesign(spec, windowCount++);
  const h = spec.y1 - spec.y0;
  const pad = 2 * design.margin; // the canvas extends past the window where the pattern escapes
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(spec.w + pad, h + pad), design.material);
  mesh.position.set(base.x, (spec.y0 + spec.y1) / 2, base.z);
  mesh.rotation.y = rotationY;
  mesh.translateZ(0.015);
  stage.add(hideable(mesh));
  if (!side) return;

  // Cast this window's glass onto the floor, once per sun shining through this wall.
  mesh.updateMatrix(); // (in the stage's own coordinates)
  const local = [[-spec.w / 2, -h / 2, 0, 0], [spec.w / 2, -h / 2, 1, 0], [spec.w / 2, h / 2, 1, 1], [-spec.w / 2, h / 2, 0, 1]];
  const corners = local.map(([x, y]) => new THREE.Vector3(x, y, 0).applyMatrix4(mesh.matrix));
  const uvs = local.map(([, , u, v]) => [u, v]);
  for (const sun of SUNS) {
    if (sun.side !== side) continue;
    const floorPts = corners.map((p) => p.clone().addScaledVector(sun.dir, -p.y / sun.dir.y).setY(0.004));
    const inside = floorPts.every((p) => Math.abs(p.x) < ROOM_W / 2 && p.z < room.zMax && p.z > room.zMin);
    if (!inside) continue;

    if (!design.patchMats.has(sun)) {
      design.patchMats.set(sun, new THREE.MeshBasicMaterial({
        map: design.light, color: new THREE.Color(0xffffff).lerp(new THREE.Color(sun.color), 0.2),
        transparent: true, opacity: 0.36, blending: THREE.AdditiveBlending, // light adds up where pools overlap
        depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      }));
    }
    stage.add(new THREE.Mesh(patchGeometry(floorPts, uvs), design.patchMats.get(sun)));
    stage.add(hideable(new THREE.Mesh(shaftGeometry(corners, floorPts, new THREE.Color(sun.color)), shaftMat)));
  }
}

let tableGlass = null; // generated on first use, after the room style is known
const jarMats = GLASS_COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.15, transparent: true, opacity: 0.75 }));

function addTable(x, z, i) {
  const r = rng(i * 31 + 5);
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 3.4), woodMat);
  top.position.y = 0.86;
  g.add(top);
  tableGlass ||= [0, 1, 2].map((k) => new THREE.MeshBasicMaterial({ map: tableGlassTexture(500 + k), color: 0xa8a092, toneMapped: false }));
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 3.2), tableGlass[i % tableGlass.length]);
  glass.rotation.x = -Math.PI / 2;
  glass.position.y = 0.91;
  g.add(glass);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.82, 0.08), woodMat);
    leg.position.set(sx * 0.68, 0.41, sz * 1.6);
    g.add(leg);
  }
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.04, 3.1), woodMat);
  shelf.position.y = 0.25;
  g.add(shelf);
  const clutter = 3 + Math.floor(r() * 5);
  for (let k = 0; k < clutter; k++) {
    let m;
    if (r() < 0.6) {
      const rad = 0.035 + r() * 0.035, hh = 0.1 + r() * 0.15;
      m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, hh, 12), pick(jarMats, r));
      m.position.y = 0.91 + hh / 2;
    } else {
      const bw = 0.1 + r() * 0.2, bh = 0.04 + r() * 0.06, bd = 0.1 + r() * 0.2;
      m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), r() < 0.5 ? woodMat : stoneMat);
      m.position.y = 0.91 + bh / 2;
      m.rotation.y = r() * Math.PI;
    }
    m.position.x = (r() - 0.5) * 1.2;
    m.position.z = (r() - 0.5) * 3.0;
    g.add(m);
  }
  stage.add(hideable(g));
  obstacles.push(worldRect({ minX: x - 0.75, maxX: x + 0.75, minZ: z - 1.7, maxZ: z + 1.7 }));
}

// ---------- Room ----------
function buildRoom(length, doorway = null) { // doorway: the connected room, if any
  const zMin = -length, zMax = 0;
  const cz = (zMin + zMax) / 2;
  room = { zMin, zMax };
  walkable.push(worldRect({ type: 'rect', minX: -ROOM_W / 2 + 0.5, maxX: ROOM_W / 2 - 0.5, minZ: zMin + 0.5, maxZ: zMax - 0.5 }));

  const floorTex = floorTexture();
  floorTex.repeat.set(ROOM_W / 4, length / 4);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM_W, length),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.5 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, cz);
  stage.add(floor);

  const wallTex = wallTexture();
  const wall = (w, x, z, ry) => {
    const t = wallTex.clone();
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(w / 6, 1);
    t.needsUpdate = true;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, ROOM_H), new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 }));
    m.position.set(x, ROOM_H / 2, z); m.rotation.y = ry; stage.add(m);
  };
  wall(length, -ROOM_W / 2, cz, Math.PI / 2);
  wall(length, ROOM_W / 2, cz, -Math.PI / 2);
  wall(ROOM_W, 0, zMin, 0);
  if (!doorway) wall(ROOM_W, 0, zMax, Math.PI);
  else {
    // Entrance wall with an arched doorway through to the next room
    const shape = new THREE.Shape([
      new THREE.Vector2(-ROOM_W / 2, 0), new THREE.Vector2(ROOM_W / 2, 0),
      new THREE.Vector2(ROOM_W / 2, ROOM_H), new THREE.Vector2(-ROOM_W / 2, ROOM_H),
    ]);
    shape.holes.push(doorwayPath(new THREE.Path()));
    const t = wallTex.clone();
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(1 / 6, 1 / ROOM_H); // shape UVs are in meters
    t.needsUpdate = true;
    const m = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24), new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, side: THREE.DoubleSide }));
    m.position.set(0, 0, zMax);
    m.rotation.y = Math.PI;
    stage.add(m);
    // Rough stone surround, and a plaque naming the room beyond
    const surround = doorwayPath(new THREE.Shape(), 0.28);
    surround.holes.push(doorwayPath(new THREE.Path()));
    const frame = new THREE.Mesh(new THREE.ShapeGeometry(surround, 24), stoneMat);
    frame.position.set(0, 0, zMax - 0.03);
    frame.rotation.y = Math.PI;
    stage.add(frame);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.32), new THREE.MeshBasicMaterial({
      map: textTexture([{ text: doorway.name || 'The next room', font: '500 64px Georgia, serif', color: '#efe2c6', x: 1024, y: 52, align: 'center' }],
        { width: 2048, height: 252, bg: '#2a211a' }),
    }));
    sign.position.set(0, 3.25, zMax - 0.035);
    sign.rotation.y = Math.PI;
    stage.add(hideable(sign));
  }

  // No ceiling: the walls give way to a library tower spiraling up into the sky
  buildTower(length, cz);

  // Stone ledges: baseboard, string course between the window tiers, and cornice
  for (const [y, hgt, d] of [[0.08, 0.16, 0.05], [TIER_Y, 0.2, 0.2], [ROOM_H - 0.1, 0.2, 0.25]]) {
    for (const sx of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(d, hgt, length), stoneMat);
      b.position.set(sx * (ROOM_W / 2 - d / 2), y, cz); stage.add(b);
    }
    for (const z of [zMin + d / 2, zMax - d / 2]) {
      if (doorway && z > cz && y < 1) { // the baseboard stops either side of the doorway
        const w = ROOM_W / 2 - CAVE.DOOR_HALF - 0.28;
        for (const sx of [-1, 1]) {
          const b = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), stoneMat);
          b.position.set(sx * (ROOM_W / 2 - w / 2), y, z); stage.add(b);
        }
        continue;
      }
      const b = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, hgt, d), stoneMat);
      b.position.set(0, y, z); stage.add(b);
    }
  }

  scene.add(new THREE.HemisphereLight(0xfff2dc, 0xcdb594, 1.1));
  for (const sun of SUNS) {
    const light = new THREE.DirectionalLight(sun.color, 0.22);
    light.position.copy(sun.dir).multiplyScalar(-20);
    scene.add(light);
  }

  // Long walls: a narrow window (both tiers) between every artwork slot,
  // and a wide two-light window in the upper tier above every artwork.
  const slots = Math.round((length - END_MARGIN * 2) / SLOT);
  for (const side of [-1, 1]) {
    const x = side * ROOM_W / 2;
    const ry = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    for (let k = 0; k <= slots; k++) {
      const z = -END_MARGIN - SLOT * k;
      addWindow(LOWER, new THREE.Vector3(x, 0, z), ry, side);
      addWindow(UPPER_NARROW, new THREE.Vector3(x, 0, z), ry, side);
    }
    for (let k = 0; k < slots; k++) {
      const zc = -END_MARGIN - SLOT * (k + 0.5);
      addWindow(UPPER_WIDE, new THREE.Vector3(x, 0, zc), ry, side);
      for (const dz of [-1.52, 1.52]) { // pilasters framing the wide window
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.14, ROOM_H - TIER_Y, 0.3), stoneMat);
        p.position.set(x - side * 0.07, (ROOM_H + TIER_Y) / 2, zc + dz);
        stage.add(hideable(p));
      }
    }
  }

  // Far wall: rose window above the featured piece, flanked by tall windows
  for (const x of [-4.4, 4.4]) addWindow(LOWER, new THREE.Vector3(x, 0, zMin), 0, 0);
  for (const x of [-3.2, 3.2]) addWindow(UPPER_WIDE, new THREE.Vector3(x, 0, zMin), 0, 0);
  const rose = new THREE.Mesh(
    new THREE.PlaneGeometry(2.3 * ROSE_SCALE, 2.3 * ROSE_SCALE),
    new THREE.MeshBasicMaterial({ map: roseWindowArt(31337), color: 0xffffff, transparent: true, alphaTest: 0.02, toneMapped: false })
  );
  rose.position.set(0, 5.95, zMin + 0.015);
  stage.add(hideable(rose));

  // Entrance wall
  for (const x of doorway ? [-4.4, -2.4, 2.4, 4.4] : [-4.4, -1.8, 1.8, 4.4]) addWindow(LOWER, new THREE.Vector3(x, 0, zMax), Math.PI, 0);
  for (const x of [-3.2, 0, 3.2]) addWindow(UPPER_WIDE, new THREE.Vector3(x, 0, zMax), Math.PI, 0);

  // Glass-cutters' work tables in two rows, leaving a center aisle
  let t = 0;
  for (let z = -6; z > zMin + 4; z -= 7.5) {
    addTable(-2.4, z, t++);
    addTable(2.4, z - 1.5, t++);
  }
  return { zMin, zMax };
}

function hangArtwork(art, { texture, aspect }, position, rotationY, { hero = false, parent = scene, frameMaterial = frameMat, artY = ART_Y, maxArtH = null, maxArtW = null } = {}) {
  const group = new THREE.Group();
  group.position.copy(position);
  group.rotation.y = rotationY;

  const maxH = maxArtH ?? (hero ? MAX_ART_H * 1.15 : MAX_ART_H);
  const maxW = maxArtW ?? (hero ? MAX_ART_W * 1.4 : MAX_ART_W);
  let h = maxH, w = h * aspect;
  if (w > maxW) { w = maxW; h = w / aspect; }

  // The piece (frame + mat + image) is its own group so it can float off the wall.
  const border = 0.08, matBorder = Math.min(w, h) * 0.06;
  const outerW = w + 2 * (matBorder + border), outerH = h + 2 * (matBorder + border);
  const piece = new THREE.Group();
  piece.position.set(0, artY, 0);
  group.add(piece);

  const frame = new THREE.Mesh(new THREE.BoxGeometry(outerW, outerH, 0.06), frameMaterial.clone());
  frame.position.z = 0.03;
  piece.add(frame);
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(w + 2 * matBorder, h + 2 * matBorder), matMat.clone());
  mat.position.z = 0.061;
  piece.add(mat);

  const canvasMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })
  );
  canvasMesh.position.z = 0.063;
  piece.add(canvasMesh);

  piece.userData = {
    art, image: texture.image, texture, state: 'wall', size: { w: outerW, h: outerH },
    homeParent: group, homePos: piece.position.clone(), homeQuat: piece.quaternion.clone(),
  };
  for (const m of [canvasMesh, frame]) {
    m.userData = { art, piece };
    paintings.push(m); // look-at info + click targets
  }

  const placard = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.25), new THREE.MeshBasicMaterial({ map: placardTexture(art) }));
  placard.position.set(w / 2 + matBorder + border + 0.32, 1.3, 0.01);
  group.add(placard);
  addHeldPlacard(piece, art, outerW, outerH, placard);

  parent.add(hideable(group));
  boundsOf(group); // measure it now, while the piece is still on the wall
  return piece;
}

// Enlarged copy of the label that travels with a piece when you pick it up, beside its top-right edge
function addHeldPlacard(piece, art, outerW, outerH, wallPlacard) {
  // As tall as most of the piece, so the analysis is readable beside it
  const ph = THREE.MathUtils.clamp(outerH * 0.86, 1.2, 2.4), pw = ph * (HELD_W / HELD_H), gap = 0.14;
  const heldPlacard = new THREE.Mesh(
    new THREE.PlaneGeometry(pw, ph),
    new THREE.MeshBasicMaterial({ map: heldPlacardTexture(art), transparent: true, opacity: 0, toneMapped: false })
  );
  heldPlacard.position.set(outerW / 2 + gap + pw / 2, outerH / 2 - ph / 2, 0.07);
  heldPlacard.visible = false;
  piece.add(heldPlacard);
  Object.assign(piece.userData, { wallPlacard, heldPlacard, extra: gap + pw });
}

// "Turn on the flashlight" button that floats under the label of a held cave painting.
function flashButtonTexture(on) {
  const [c, ctx] = makeCanvas(1024, 200);
  ctx.fillStyle = on ? '#f6e7c4' : '#2a211a';
  ctx.strokeStyle = '#c9a25a';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(6, 6, 1012, 188, 94);
  ctx.fill();
  ctx.stroke();
  // a little flashlight, with a beam when it's on
  ctx.save();
  ctx.translate(110, 100);
  ctx.rotate(-0.35);
  if (on) {
    const g = ctx.createLinearGradient(20, 0, 120, 0);
    g.addColorStop(0, 'rgba(255,214,110,0.9)');
    g.addColorStop(1, 'rgba(255,214,110,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(22, -14); ctx.lineTo(120, -52); ctx.lineTo(120, 52); ctx.lineTo(22, 14); ctx.fill();
  }
  ctx.fillStyle = on ? '#2a211a' : '#e8d8b8';
  ctx.fillRect(-60, -13, 62, 26);
  ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(24, -22); ctx.lineTo(24, 22); ctx.lineTo(0, 13); ctx.fill();
  ctx.restore();
  ctx.fillStyle = on ? '#2a211a' : '#f3e6cc';
  ctx.font = '600 64px system-ui, -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(on ? 'Turn off the flashlight' : 'Turn on the flashlight', 200, 102);
  return canvasTexture(c);
}
let flashTextures = null;
function addFlashlightButton(piece, outerW, outerH) {
  flashTextures ||= { off: flashButtonTexture(false), on: flashButtonTexture(true) };
  const { heldPlacard } = piece.userData;
  const pw = heldPlacard.geometry.parameters.width, ph = heldPlacard.geometry.parameters.height;
  const bh = pw * (200 / 1024);
  const button = new THREE.Mesh(
    new THREE.PlaneGeometry(pw, bh),
    new THREE.MeshBasicMaterial({ map: flashTextures.off, transparent: true, opacity: 0, toneMapped: false })
  );
  button.position.set(heldPlacard.position.x, outerH / 2 - ph - 0.1 - bh / 2, 0.07);
  button.visible = false;
  // A generous invisible target around it, so pointing near the button counts (it's small in VR)
  const hit = new THREE.Mesh(new THREE.PlaneGeometry(pw * 1.15, bh * 3), new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
  button.add(hit);
  piece.add(button);
  piece.userData.flashButton = button;
}

// A painting on the cave rock: no frame or label, dim in the torchlight until you pick it up,
// when it lifts off the rock at full brightness.
const CAVE_ART_H = 2.3, CAVE_ART_W = 3.6;
function hangCavePainting(art, { texture, aspect }, anchor, paintingMaterial) {
  const group = new THREE.Group();
  group.position.copy(anchor.pos);
  group.lookAt(anchor.pos.clone().add(anchor.normal)); // +z faces into the cave
  let h = CAVE_ART_H, w = h * aspect;
  if (w > CAVE_ART_W) { w = CAVE_ART_W; h = w / aspect; }
  const piece = new THREE.Group();
  group.add(piece);
  const torchlit = paintingMaterial(texture); // lit only by the cave's torches, wherever it is
  const flashlit = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  const canvasMesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), torchlit);
  piece.add(canvasMesh);
  piece.userData = {
    art, image: texture.image, texture, state: 'wall', size: { w, h },
    homeParent: group, homePos: piece.position.clone(), homeQuat: piece.quaternion.clone(),
    looks: { mesh: canvasMesh, dim: torchlit, bright: flashlit }, flashlight: false,
    drawOnTop: true, // the rock can't step aside like the gallery's tables, so draw over it when held
  };
  canvasMesh.userData = { art, piece };
  paintings.push(canvasMesh);
  addHeldPlacard(piece, art, w, h, new THREE.Object3D()); // no label on the rock
  addFlashlightButton(piece, w, h);
  scene.add(hideable(group));
  boundsOf(group);
  return piece;
}

// ---------- Build gallery ----------
async function buildGallery() {
  const manifest = await loadManifest();
  const title = manifest.title || 'The Gallery';
  document.title = title;
  document.getElementById('gallery-title').textContent = title;
  document.getElementById('gallery-artist').textContent = manifest.artist || '';

  galleryTitle = title;
  // Rooms: each folder in art/ (see scripts/build-manifest.mjs). The layout, front to back:
  //   Byzantine room (z < 0) ← lobby (0..14) → tunnel → cave → tunnel → stained-glass hall
  const rooms = Array.isArray(manifest.rooms) ? manifest.rooms
    : [{ style: 'melting-glass', artworks: manifest.artworks || [], roomStyle: manifest.roomStyle }];
  const hall = rooms.find((r) => r.style === 'melting-glass') || { artworks: [] };
  const caveRoom = rooms.find((r) => r.style === 'cave');
  const byzRoom = rooms.find((r) => r.style === 'byzantine') || { name: 'Part 3 · Byzantine Mosaics ↔ Early Diffusion', artworks: [] };
  const hallName = hall.name || 'The Hall', caveName = caveRoom ? caveRoom.name || 'The Cave' : null;
  const byzName = byzRoom.name || 'The Byzantine Room';
  let artworks = (hall.artworks || []).filter((a) => a && a.file);
  const demo = artworks.length === 0;
  if (demo) artworks = Array.from({ length: 9 }, (_, i) => ({ title: `Untitled No. ${i + 1}`, year: 'Demo', description: 'Placeholder piece. Add your own images to the art/ folder and run the manifest script.' }));
  const byzArt = (byzRoom.artworks || []).filter((a) => a && a.file);
  const t0 = performance.now();

  // The Byzantine room, behind the lobby
  const byz = buildByzantine(scene, { z0: 0, name: byzName, artCount: byzArt.length, hideable, lobbyName: 'Lobby' });
  walkable.push(...byz.walkable);
  obstacles.push(...byz.obstacles);
  addToMap(byz.map);
  byzUpdate = byz.update;
  for (const a of byzArt) artRoom.set(a.file, byzName);

  // The lobby, where you start
  const lobby = buildLobby(scene, {
    z0: 0, hallName: byzName, caveName: caveName || hallName,
    onTicket: () => dispenseMap(lobby.ticketSlot, lobby.ticketOut),
  });
  addToMap(lobby.map);
  walkable.push(...lobby.walkable);
  obstacles.push(...lobby.obstacles);
  clickables.push(...lobby.clickables);

  // The cave, off the lobby's far end, with a second tunnel out the far side
  let cavePlacements = [], hallDoor = null;
  if (caveRoom) {
    const caveArt = (caveRoom.artworks || []).filter((a) => a && a.file);
    const cave = buildCave(scene, { doorZ: LOBBY.D, exitLength: 6, paintingCount: caveArt.length, hideable, obstacles });
    walkable.push(...cave.walkable);
    caveUpdate = cave.update;
    cave.map.rooms[0].name = caveName;
    addToMap(cave.map);
    hallDoor = cave.exit;
    for (const a of caveArt) artRoom.set(a.file, caveName);
    cavePlacements = caveArt.map((art, i) => async () => {
      hangCavePainting(art, await loadArt(art.file), cave.anchors[i], cave.paintingMaterial).userData.order = 1000 + i;
    });
  }

  // The stained-glass hall, north of the cave. It's built in its own coordinates (entrance at z = 0,
  // extending toward -z), then turned and moved so its entrance meets the cave's exit tunnel
  // (which runs toward +x). Without a cave, it opens straight off the lobby's far end.
  const [hero, ...rest] = artworks;
  const perWall = Math.ceil(rest.length / 2);
  const length = Math.max(17.5, perWall * SLOT + END_MARGIN * 2);
  Object.assign(STYLE, hall.roomStyle || manifest.roomStyle || {}); // optional overrides of the melting-glass controls
  const hallGroup = new THREE.Group();
  if (hallDoor) { hallGroup.rotation.y = -Math.PI / 2; hallGroup.position.set(hallDoor.x, 0, hallDoor.z); }
  else { hallGroup.rotation.y = Math.PI; hallGroup.position.set(0, 0, LOBBY.D); }
  scene.add(hallGroup);
  hallGroup.updateMatrixWorld(true);
  stage = hallGroup;
  const tablesBefore = obstacles.length;
  const { zMin, zMax } = buildRoom(length, { name: caveName ? `← ${caveName}` : '← Lobby' });
  addToMap({
    rooms: [{ name: hallName, shape: { type: 'rect', ...worldRect({ minX: -ROOM_W / 2, maxX: ROOM_W / 2, minZ: zMin, maxZ: zMax }) }, fill: 'hall' }],
    features: [
      ...[-1, 1].map((sx) => {
        const r = worldRect({ minX: sx * ROOM_W / 2, maxX: sx * ROOM_W / 2, minZ: zMin, maxZ: zMax });
        return { kind: 'stained-glass', shape: { type: 'line', pts: [[r.minX, r.minZ], [r.minX, r.maxZ]] } };
      }),
      ...obstacles.slice(tablesBefore).map((o) => ({ kind: 'table', shape: { type: 'rect', ...o } })),
    ],
  });
  for (const a of hall.artworks || []) artRoom.set(a.file, hallName);

  // Gallery title on a stone plaque below the rose window
  const titleTex = textTexture([
    { text: title, font: '400 92px Georgia, serif', color: '#2a241e', x: 1024, y: 34, align: 'center' },
    { text: manifest.artist || '', font: '500 40px system-ui, sans-serif', color: '#8a6526', x: 1024, y: 152, align: 'center' },
  ], { width: 2048, height: 230, bg: '#efe6d4' });
  const titleMesh = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.47), new THREE.MeshBasicMaterial({ map: titleTex }));
  titleMesh.position.set(0, 4.3, zMin + 0.02);
  hallGroup.add(hideable(titleMesh));
  stage = scene;
  console.info(`Rooms generated in ${Math.round(performance.now() - t0)}ms`);

  const placements = [];
  placements.push({ art: hero, pos: new THREE.Vector3(0, 0, zMin + 0.01), rot: 0, hero: true });
  rest.forEach((art, i) => {
    const left = i % 2 === 0;
    const slot = Math.floor(i / 2);
    const z = -END_MARGIN - SLOT * (slot + 0.5);
    placements.push(left
      ? { art, pos: new THREE.Vector3(-ROOM_W / 2 + 0.01, 0, z), rot: Math.PI / 2 }
      : { art, pos: new THREE.Vector3(ROOM_W / 2 - 0.01, 0, z), rot: -Math.PI / 2 });
  });

  await Promise.all([
    ...placements.map(async (p, i) => {
      try {
        const img = demo ? demoArt(i) : await loadArt(p.art.file);
        hangArtwork(p.art, img, p.pos, p.rot, { hero: p.hero, parent: hallGroup }).userData.order = 2000 + i;
      } catch (err) {
        console.warn(`Failed to load ${p.art.file}`, err);
      }
    }),
    // Byzantine pieces hang in the middle of each bay, in gold frames like icons. The walls are tall,
    // so they hang large; pieces marked "featured" fill the space up to the windows.
    ...byzArt.map(async (art, i) => {
      try {
        const slot = byz.slots[i];
        const size = art.featured ? { artY: 2.7, maxArtH: 2.9, maxArtW: 3.8 } : { artY: 2.4, maxArtH: 2.3, maxArtW: 3.0 };
        hangArtwork(art, await loadArt(art.file), slot.pos, slot.rot, { frameMaterial: iconFrameMat, ...size }).userData.order = i;
      } catch (err) {
        console.warn(`Failed to load ${art.file}`, err);
      }
    }),
    ...cavePlacements.map((hang) => hang().catch((err) => console.warn('Failed to load a cave painting', err))),
  ]);
}

// Start in the lobby, facing the cave archway, with the kiosk ahead and the window to the right
rig.position.set(-1.5, 0, 2.5);
camera.rotation.set(0, Math.PI, 0);

// ---------- Collision ----------
function blocked(x, z, pad = 0.35) {
  return obstacles.some((o) => x > o.minX - pad && x < o.maxX + pad && z > o.minZ - pad && z < o.maxZ + pad);
}
function walkableAt(x, z) {
  return walkable.some((r) => (r.type === 'ellipse'
    ? ((x - r.cx) / r.a) ** 2 + ((z - r.cz) / r.b) ** 2 < 1
    : x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ));
}
function inBounds(p) { return walkableAt(p.x, p.z); }

// ---------- Desktop controls ----------
const controls = new PointerLockControls(camera, document.body);
const overlay = document.getElementById('overlay');
const isTouch = window.matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');

document.getElementById('enter').addEventListener('click', () => {
  if (isTouch) {
    overlay.classList.add('hidden');
    document.body.classList.add('exploring');
  } else {
    controls.lock();
  }
});
controls.addEventListener('lock', () => { overlay.classList.add('hidden'); document.body.classList.add('exploring'); });
controls.addEventListener('unlock', () => {
  if (!renderer.xr.isPresenting && !viewerOpen && !mapOpen) overlay.classList.remove('hidden');
  document.body.classList.remove('exploring');
});

const keys = {};
window.addEventListener('keydown', (e) => { keys[e.code] = true; });
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('keydown', (e) => { if (e.code === 'KeyF' && held && !viewerOpen) toggleFlashlight(); });

// ---------- Touch controls ----------
let touchWalk = 0;
const holdButton = (id, dir) => {
  const el = document.getElementById(id);
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); touchWalk = dir; });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, () => { touchWalk = 0; });
};
holdButton('walk-fwd', 1);
holdButton('walk-back', -1);

const lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
let lastTouch = null;
renderer.domElement.addEventListener('touchstart', (e) => { const t = e.touches[0]; lastTouch = { x: t.clientX, y: t.clientY }; }, { passive: true });
renderer.domElement.addEventListener('touchmove', (e) => {
  if (!lastTouch) return;
  const t = e.touches[0];
  lookEuler.setFromQuaternion(camera.quaternion);
  lookEuler.y += (t.clientX - lastTouch.x) * 0.005;
  lookEuler.x = THREE.MathUtils.clamp(lookEuler.x + (t.clientY - lastTouch.y) * 0.005, -1.4, 1.4);
  camera.quaternion.setFromEuler(lookEuler);
  lastTouch = { x: t.clientX, y: t.clientY };
}, { passive: true });
renderer.domElement.addEventListener('touchend', () => { lastTouch = null; });

// ---------- VR controllers: teleport + snap turn ----------
const marker = new THREE.Mesh(
  new THREE.RingGeometry(0.22, 0.28, 40).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xc9902c, transparent: true, opacity: 0.9 })
);
marker.visible = false;
scene.add(marker);

const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const controllerModels = new XRControllerModelFactory();
const controllers = [];
const tmpMatrix = new THREE.Matrix4();
const tmpRay = new THREE.Ray();
const tmpVec = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

for (let i = 0; i < 2; i++) {
  const controller = renderer.xr.getController(i);
  controller.userData.aiming = false;
  controller.userData.target = null;
  controller.addEventListener('connected', (e) => { controller.userData.source = e.data; });
  controller.addEventListener('disconnected', () => { controller.userData.source = null; });
  controller.addEventListener('selectstart', () => {
    // Pointing at a piece? Pull it into your hand. Otherwise aim a teleport.
    tmpMatrix.identity().extractRotation(controller.matrixWorld);
    grabRay.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    grabRay.ray.direction.set(0, 0, -1).applyMatrix4(tmpMatrix);
    if (vrDetail.open) { vrDetailSelect(controller, grabRay); return; } // detail view: back button / drag to pan
    if (hitsFlashButton(grabRay)) { toggleFlashlight(); return; } // the other hand works the flashlight
    if (!held && clickAt(grabRay)) return;
    const piece = pieceAt(grabRay);
    // Pointing the other hand at the piece you're holding opens the detail view
    if (piece && piece === held && held.userData.controller && held.userData.controller !== controller) { openVRDetail(held); return; }
    if (piece) { grab(piece, controller); return; }
    controller.userData.aiming = true;
  });
  controller.addEventListener('selectend', () => {
    if (vrDetail.drag?.controller === controller) { vrDetail.drag = null; return; }
    if (held && held.userData.controller === controller) { release(); return; }
    controller.userData.aiming = false;
    const target = controller.userData.target;
    if (target) {
      const head = camera.getWorldPosition(tmpVec);
      rig.position.x += target.x - head.x;
      rig.position.z += target.z - head.z;
    }
    controller.userData.target = null;
  });
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]),
    new THREE.LineBasicMaterial({ color: 0xc9902c, transparent: true, opacity: 0.7 })
  );
  line.scale.z = 6;
  controller.add(line);
  rig.add(controller);

  const grip = renderer.xr.getControllerGrip(i);
  grip.add(controllerModels.createControllerModel(grip));
  rig.add(grip);
  controller.userData.grip = grip;
  controllers.push(controller);
}

let snapLatched = false;
const WALK_VR = 2.0; // m/s with the left thumbstick
const stickMove = new THREE.Vector3(), headPos = new THREE.Vector3(), headFwd = new THREE.Vector3(), headRight = new THREE.Vector3();
// Edge-detect a gamepad button (xr-standard: 4 = A/X, 5 = B/Y)
function pressed(c, i) {
  const now = !!c.userData.source?.gamepad?.buttons?.[i]?.pressed;
  const key = `btn${i}`, was = c.userData[key];
  c.userData[key] = now;
  return now && !was;
}
function updateVR(dt) {
  updateWristMap();
  marker.visible = false;
  let turn = 0, walkX = 0, walkY = 0, zoomStick = 0;
  for (const c of controllers) {
    c.userData.target = null;
    const hand = c.userData.source?.handedness;
    const axes = c.userData.source?.gamepad?.axes || [];
    const sx = axes[2] || 0, sy = axes[3] || 0;
    if (vrDetail.open) {
      if (Math.abs(sy) > Math.abs(zoomStick)) zoomStick = sy;
      if (pressed(c, 5)) closeVRDetail(); // B / Y: back to the museum
      pressed(c, 4);
      continue;
    }
    // A / X on the hand holding a piece: open the detail view
    if (pressed(c, 4) && held && held.userData.controller === c) { openVRDetail(held); continue; }
    // B / Y on either hand while holding a cave painting: the flashlight
    if (pressed(c, 5) && held?.userData.flashButton) toggleFlashlight();
    if (c.userData.aiming) {
      tmpMatrix.identity().extractRotation(c.matrixWorld);
      tmpRay.origin.setFromMatrixPosition(c.matrixWorld);
      tmpRay.direction.set(0, 0, -1).applyMatrix4(tmpMatrix);
      const hit = tmpRay.intersectPlane(floorPlane, new THREE.Vector3());
      if (hit && inBounds(hit) && !blocked(hit.x, hit.z, 0.2) && hit.distanceTo(tmpRay.origin) < 15) {
        c.userData.target = hit;
        marker.position.copy(hit).setY(0.01);
        marker.visible = true;
      }
    }
    if (hand === 'left') { walkX = sx; walkY = sy; } // left stick walks
    else if (Math.abs(sx) > Math.abs(turn)) turn = sx; // right stick turns
  }

  if (vrDetail.open) { updateVRDetail(dt, zoomStick); return; }

  // Smooth walking, relative to where you're looking, with the same collision as on desktop
  const mag = Math.hypot(walkX, walkY);
  if (mag > 0.15) {
    camera.getWorldPosition(headPos);
    camera.getWorldDirection(headFwd).setY(0).normalize();
    headRight.crossVectors(headFwd, UP);
    stickMove.set(0, 0, 0).addScaledVector(headFwd, -walkY).addScaledVector(headRight, walkX);
    if (stickMove.lengthSq() > 1) stickMove.normalize();
    stickMove.multiplyScalar(WALK_VR * dt * Math.min(1, (mag - 0.15) / 0.6 + 0.3));
    if (walkableAt(headPos.x + stickMove.x, headPos.z) && !blocked(headPos.x + stickMove.x, headPos.z)) rig.position.x += stickMove.x;
    if (walkableAt(headPos.x, headPos.z + stickMove.z) && !blocked(headPos.x, headPos.z + stickMove.z)) rig.position.z += stickMove.z;
  }

  if (Math.abs(turn) > 0.7 && !snapLatched) {
    snapLatched = true;
    const angle = -Math.sign(turn) * (Math.PI / 6);
    const pivot = camera.getWorldPosition(new THREE.Vector3());
    rig.position.sub(pivot).applyAxisAngle(UP, angle).add(pivot);
    rig.rotation.y += angle;
  } else if (Math.abs(turn) < 0.3) {
    snapLatched = false;
  }
}

// ---------- VR detail view ----------
// Headsets can't show the web-page detail view, so this one lives in the scene: a large,
// full-resolution copy of the picture with its label, in a darkened room.
// Thumbstick up/down zooms, trigger-drag on the picture pans, Back (or B/Y) returns to the museum.
const vrDetail = { open: false, group: null, image: null, back: null, tex: null, zoom: 1, ox: 0, oy: 0, drag: null };

function pillTexture(text, { w = 1024, h = 180, bg = '#2a211a', fg = '#f3e6cc', size = 70 } = {}) {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = bg;
  ctx.strokeStyle = '#c9a25a';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(6, 6, w - 12, h - 12, (h - 12) / 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.font = `600 ${size}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 3);
  return canvasTexture(c);
}

function vrDetailMesh(geo, mat) {
  const m = new THREE.Mesh(geo, mat);
  mat.depthTest = false; // drawn over the (darkened) room
  mat.transparent = true;
  m.renderOrder = 1002;
  return m;
}

function openVRDetail(piece) {
  const { art, texture } = piece.userData;
  release(piece); // the piece goes home; this view takes over
  closeVRDetail();
  const g = new THREE.Group();
  const aspect = texture.image.width / texture.image.height;
  let h = 1.9, w = h * aspect;
  if (w > 2.9) { w = 2.9; h = w / aspect; }
  const tex = texture.clone();
  tex.needsUpdate = true;
  const image = vrDetailMesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  const border = vrDetailMesh(new THREE.PlaneGeometry(w + 0.12, h + 0.12), new THREE.MeshBasicMaterial({ color: 0x0d0c0b }));
  border.renderOrder = 1001;
  // the label, beside the picture
  const lh = Math.max(1.4, h), lw = lh * (HELD_W / HELD_H);
  const label = vrDetailMesh(new THREE.PlaneGeometry(lw, lh), new THREE.MeshBasicMaterial({ map: heldPlacardTexture(art), toneMapped: false }));
  label.position.set(w / 2 + 0.2 + lw / 2, (lh - h) / 2 > 0 ? 0 : 0, 0);
  const back = vrDetailMesh(new THREE.PlaneGeometry(0.9, 0.16), new THREE.MeshBasicMaterial({ map: pillTexture('← Back to museum'), toneMapped: false }));
  back.position.set(0, -h / 2 - 0.22, 0);
  const hint = vrDetailMesh(new THREE.PlaneGeometry(1.6, 0.09), new THREE.MeshBasicMaterial({
    map: pillTexture('Thumbstick: zoom  ·  trigger + drag: move  ·  B: back', { w: 1600, h: 90, bg: '#151210', fg: '#b8a98f', size: 40 }), toneMapped: false,
  }));
  hint.position.set(0, h / 2 + 0.14, 0);
  g.add(border, image, label, back, hint);
  g.position.x = -(lw + 0.2) / 2; // center picture + label as a pair
  const holder = new THREE.Group();
  holder.add(g);
  // In front of you, at eye height, facing you
  camera.getWorldPosition(headPos);
  camera.getWorldDirection(headFwd).setY(0).normalize();
  holder.position.copy(headPos).addScaledVector(headFwd, 2.6);
  holder.lookAt(headPos.x, holder.position.y, headPos.z);
  scene.add(holder);
  Object.assign(vrDetail, { open: true, group: holder, image, back, tex, zoom: 1, ox: 0, oy: 0, drag: null });
  applyVRZoom();
  // Swap in the original file at full resolution
  if (art.file) {
    loader.loadAsync(encodeURI(art.file)).then((img) => {
      if (vrDetail.tex !== tex) return; // closed or replaced meanwhile
      const full = new THREE.Texture(img); // a fresh texture (the wall's copy is left alone)
      full.colorSpace = THREE.SRGBColorSpace;
      full.anisotropy = renderer.capabilities.getMaxAnisotropy();
      full.needsUpdate = true;
      image.material.map = full;
      vrDetail.tex = full;
      applyVRZoom();
      tex.dispose();
    }).catch(() => {});
  }
}

function closeVRDetail() {
  if (!vrDetail.group) { vrDetail.open = false; return; }
  scene.remove(vrDetail.group);
  vrDetail.group.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); if (m.material.map && m.material.map !== vrDetail.tex) m.material.map.dispose(); m.material.dispose(); } });
  vrDetail.tex?.dispose();
  Object.assign(vrDetail, { open: false, group: null, image: null, back: null, tex: null, drag: null });
}

// Zoom = show a window into the texture (repeat/offset), clamped to the picture.
function applyVRZoom() {
  const t = vrDetail.tex, k = 1 / vrDetail.zoom;
  vrDetail.ox = THREE.MathUtils.clamp(vrDetail.ox, 0, 1 - k);
  vrDetail.oy = THREE.MathUtils.clamp(vrDetail.oy, 0, 1 - k);
  t.repeat.set(k, k);
  t.offset.set(vrDetail.ox, vrDetail.oy);
}

function vrDetailSelect(controller, ray) {
  if (ray.intersectObject(vrDetail.back, false).length) { closeVRDetail(); return; }
  const hit = ray.intersectObject(vrDetail.image, false)[0];
  if (hit) { // grab the texture point under the ray
    const k = 1 / vrDetail.zoom;
    vrDetail.drag = { controller, tu: vrDetail.ox + hit.uv.x * k, tv: vrDetail.oy + hit.uv.y * k };
  }
}

const detailRay = new THREE.Raycaster();
function updateVRDetail(dt, stick) {
  if (Math.abs(stick) > 0.15) { // zoom around the center of what you're seeing
    const k0 = 1 / vrDetail.zoom;
    const cu = vrDetail.ox + k0 / 2, cv = vrDetail.oy + k0 / 2;
    vrDetail.zoom = THREE.MathUtils.clamp(vrDetail.zoom * Math.exp(-stick * dt * 1.6), 1, 8);
    const k = 1 / vrDetail.zoom;
    vrDetail.ox = cu - k / 2;
    vrDetail.oy = cv - k / 2;
  }
  const d = vrDetail.drag;
  if (d) { // keep the grabbed point under the controller's ray
    tmpMatrix.identity().extractRotation(d.controller.matrixWorld);
    detailRay.ray.origin.setFromMatrixPosition(d.controller.matrixWorld);
    detailRay.ray.direction.set(0, 0, -1).applyMatrix4(tmpMatrix);
    const hit = detailRay.intersectObject(vrDetail.image, false)[0];
    if (hit) {
      const k = 1 / vrDetail.zoom;
      vrDetail.ox = d.tu - hit.uv.x * k;
      vrDetail.oy = d.tv - hit.uv.y * k;
    }
  }
  applyVRZoom();
}

renderer.xr.addEventListener('sessionstart', () => {
  release();
  rig.rotation.y = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ').y; // keep facing the same way
  overlay.classList.add('hidden');
  if (controls.isLocked) controls.unlock();
});
renderer.xr.addEventListener('sessionend', () => {
  closeVRDetail();
  release();
  camera.position.set(0, EYE, 0);
  rig.rotation.set(0, 0, 0);
  overlay.classList.remove('hidden');
});

// ---------- Holding artwork ----------
// Click/tap a piece (desktop, phone) and it floats off the wall to just in front of you,
// sized to fill your view; click again to send it back. In VR, point at a piece and hold
// the trigger: it floats into your hand until you let go.
const GRAB_RANGE = 9;

// Focus mode: while you hold a piece, the gallery dims around it. A dark shell around your
// head darkens everything, and the lifted piece is drawn after the shell so it stays bright.
const FOCUS_DIM = 0.55;      // how dark the room gets (0 = off, 1 = black)
const HELD_ON_TOP = false;   // true = the held piece also draws over anything in front of it (no clipping)
const focusShell = new THREE.Mesh(
  new THREE.SphereGeometry(0.2, 24, 16),
  new THREE.MeshBasicMaterial({ color: 0x0d0b09, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false })
);
focusShell.renderOrder = 998;
focusShell.visible = false;
focusShell.frustumCulled = false;
camera.add(focusShell);

function liftIntoFocus(piece, lifted) {
  const u = piece.userData, onTop = lifted && (HELD_ON_TOP || u.drawOnTop);
  piece.traverse((m) => {
    if (!m.isMesh) return;
    const mat = m.material;
    mat.userData.baseTransparent ??= mat.transparent;
    m.renderOrder = !lifted ? 0 : m === u.heldPlacard || m === u.flashButton ? 1000 : 999;
    mat.transparent = lifted || mat.userData.baseTransparent; // lifted: drawn after the dimming shell
    mat.depthTest = !onTop;
  });
}

// Cave paintings: torchlit (dim, flickering) unless the flashlight is on while you hold it.
function applyLook(piece) {
  const u = piece.userData;
  if (u.looks) {
    const bright = u.state === 'held' && u.flashlight;
    u.looks.mesh.material = bright ? u.looks.bright : u.looks.dim;
    u.heldPlacard.material.color.setHex(bright ? 0xffffff : 0x5a4838); // the label is in the dark too
    u.flashButton.material.map = u.flashlight ? flashTextures.on : flashTextures.off;
  }
  liftIntoFocus(piece, u.state !== 'wall');
}

function toggleFlashlight(piece = held) {
  if (!piece?.userData.looks) return;
  piece.userData.flashlight = !piece.userData.flashlight;
  applyLook(piece);
}
// Did this ray hit the held piece's flashlight button?
function hitsFlashButton(ray) {
  const b = held?.userData.flashButton;
  return !!b && b.visible && ray.intersectObject(b, true).length > 0; // includes its larger hit area
}
const floating = new Set(); // pieces off the wall (held or drifting home)
let held = null;            // the piece currently held
let holdZoom = 1;           // desktop/phone: scroll to bring it closer or push it away
const grabRay = new THREE.Raycaster();
grabRay.far = GRAB_RANGE;

function pieceAt(ray) {
  return ray.intersectObjects(paintings, false)[0]?.object.userData.piece || null;
}

function grab(piece, controller = null) {
  if (held && held !== piece) release(held);
  const u = piece.userData;
  if (u.state === 'wall') {
    scene.attach(piece); // keep its world pose, leave the wall
    u.wallPlacard.visible = false; // the label comes along, enlarged
    u.heldPlacard.visible = true;
    if (u.flashButton) u.flashButton.visible = true;
    u.flashlight = false; // cave paintings start out torchlit
  }
  u.state = 'held';
  applyLook(piece);
  u.controller = controller;
  // Desktop/phone: it floats to a fixed spot in front of where you were looking,
  // and stays there, so you can look away (and click elsewhere to put it back).
  u.anchorPos = camera.getWorldPosition(new THREE.Vector3());
  u.anchorQuat = camera.getWorldQuaternion(new THREE.Quaternion());
  held = piece;
  holdZoom = 1;
  u.maxDist = Infinity;
  floating.add(piece);
  document.body.classList.add('holding');
}

function release(piece = held) {
  if (!piece || piece.userData.state === 'wall') return; // already home
  piece.userData.state = 'returning';
  piece.userData.controller = null;
  if (held === piece) held = null;
  applyLook(piece); // back to torchlight on the way home
  document.body.classList.remove('holding');
}

// Stand at least this far from a piece's wall to pick it up (otherwise it'd float into the wall).
const MIN_GRAB_DIST = 2.0;
const TOO_CLOSE_MSG = "Hey! Dude! Back up! It's rude to block everyone else's view. Besides, I can just come to you.";

// Straight-out distance from a piece's wall to the camera.
function wallDistance(piece) {
  const u = piece.userData;
  u.homeParent.updateWorldMatrix(true, false);
  const home = u.homePos.clone().applyMatrix4(u.homeParent.matrixWorld);
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(u.homeParent.getWorldQuaternion(new THREE.Quaternion()));
  return camera.getWorldPosition(new THREE.Vector3()).sub(home).dot(normal);
}

// Click something that isn't artwork (e.g. the ticket machine), if it's nearer than any artwork.
function clickAt(ray) {
  const hit = ray.intersectObjects(clickables, true)[0];
  if (!hit) return false;
  const art = ray.intersectObjects(paintings, false)[0];
  if (art && art.distance < hit.distance) return false;
  hit.object.userData.onClick?.();
  return true;
}

// Desktop/phone pickup, with the personal-space check.
function tryGrab(piece) {
  const d = wallDistance(piece);
  if (d < MIN_GRAB_DIST) { showToast(TOO_CLOSE_MSG); return; }
  grab(piece);
  piece.userData.maxDist = d - 0.4; // never float back past its own wall
}

let toastTimer = 0;
function showToast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3800);
}

// How far away a piece should float so it fills most of the screen.
function viewDistance(size) {
  const v = THREE.MathUtils.degToRad(camera.fov) / 2;
  const h = Math.atan(Math.tan(v) * camera.aspect);
  return Math.max(0.6, (size.h / 2) / Math.tan(v) / 0.8, (size.w / 2) / Math.tan(h) / 0.8);
}

const VR_HOLD_REACH = 0.75; // how far past the controller a held piece floats (m)
const VR_HOLD_MIN = 1.2;    // and never nearer your eyes than this (m)
const tPos = new THREE.Vector3(), tQuat = new THREE.Quaternion(), tmpQ = new THREE.Quaternion();
const camPos = new THREE.Vector3(), center3 = new THREE.Vector3(), faceM = new THREE.Matrix4();
function updateFloating(dt, time) {
  const k = 1 - Math.exp(-dt * 7); // smooth, slightly floaty follow
  const fm = focusShell.material;
  fm.opacity = THREE.MathUtils.lerp(fm.opacity, vrDetail.open ? 0.94 : held ? FOCUS_DIM : 0, 1 - Math.exp(-dt * 4));
  focusShell.visible = fm.opacity > 0.005;
  for (const piece of floating) {
    const u = piece.userData;
    let scale = 1;
    if (u.state === 'held' && u.controller) {
      // VR: in your hand, a little in front of the controller, scaled down to holdable size
      const c = u.controller;
      c.getWorldPosition(tPos);
      c.getWorldQuaternion(tQuat);
      scale = Math.min(1, 1.1 / Math.max(u.size.w + u.extra, u.size.h));
      tPos.add(new THREE.Vector3((-u.extra / 2) * scale, 0.05, -VR_HOLD_REACH).applyQuaternion(tQuat));
      // Never closer than a comfortable viewing distance from your eyes
      camera.getWorldPosition(camPos);
      const away = tPos.clone().sub(camPos), dist = away.length();
      if (dist < VR_HOLD_MIN) tPos.copy(camPos).addScaledVector(away.normalize(), VR_HOLD_MIN);
    } else if (u.state === 'held') {
      // Desktop/phone: holding still where you first looked at it, squarely facing you.
      // The picture + label pair is centered on that spot; the pair turns to face you if you move.
      const span = { w: u.size.w + u.extra, h: u.size.h }; // piece + label side by side
      center3.set(0, 0, -Math.min(viewDistance(span) * holdZoom, u.maxDist)).applyQuaternion(u.anchorQuat).add(u.anchorPos);
      camera.getWorldPosition(camPos);
      tQuat.setFromRotationMatrix(faceM.lookAt(camPos, center3, UP)); // +z (the picture's front) toward you
      tPos.set(-u.extra / 2, 0, 0).applyQuaternion(tQuat).add(center3);
      // Walk away from where you picked it up and it goes home on its own
      if (camera.getWorldPosition(camPos).distanceTo(u.anchorPos) > 6) release(piece);
    } else {
      // Drifting back to its spot on the wall
      u.homeParent.updateWorldMatrix(true, false);
      tPos.copy(u.homePos).applyMatrix4(u.homeParent.matrixWorld);
      u.homeParent.getWorldQuaternion(tQuat).multiply(u.homeQuat);
    }
    piece.position.lerp(tPos, k);
    piece.quaternion.slerp(tQuat, k);
    piece.scale.setScalar(THREE.MathUtils.lerp(piece.scale.x, scale, k));
    const pm = u.heldPlacard.material;
    pm.opacity = THREE.MathUtils.lerp(pm.opacity, u.state === 'held' ? 1 : 0, Math.min(1, k * 1.5));
    if (u.flashButton) u.flashButton.material.opacity = pm.opacity;
    if (u.state === 'returning' && piece.position.distanceTo(tPos) < 0.004 && piece.quaternion.angleTo(tQuat) < 0.004) {
      u.homeParent.attach(piece); // back on the wall, exactly where it was
      piece.position.copy(u.homePos);
      piece.quaternion.copy(u.homeQuat);
      piece.scale.setScalar(1);
      u.heldPlacard.visible = false;
      u.heldPlacard.material.opacity = 0;
      if (u.flashButton) u.flashButton.visible = false;
      u.wallPlacard.visible = true;
      u.state = 'wall';
      applyLook(piece);
      floating.delete(piece);
    }
  }
}

// Desktop: click while exploring (the pointer is locked, so aim with the crosshair)
document.addEventListener('mousedown', (e) => {
  if (!controls.isLocked) return;
  if (e.button === 2) { release(); return; } // right-click: put it back
  if (e.button !== 0) return;
  grabRay.setFromCamera(new THREE.Vector2(0, 0), camera);
  const piece = pieceAt(grabRay);
  if (held) {
    if (hitsFlashButton(grabRay)) toggleFlashlight();
    else if (piece === held) openViewer(held);
    else release();
    return;
  }
  if (clickAt(grabRay)) return;
  if (piece) tryGrab(piece);
});
document.addEventListener('contextmenu', (e) => { if (controls.isLocked || held) e.preventDefault(); });
window.addEventListener('wheel', (e) => {
  if (held && !held.userData.controller) holdZoom = THREE.MathUtils.clamp(holdZoom * (1 + e.deltaY * 0.001), 0.45, 2);
}, { passive: true });

// Phone: a quick tap (not a drag) picks up or puts back
let tapStart = null;
renderer.domElement.addEventListener('touchstart', (e) => {
  const t = e.touches[0];
  tapStart = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, time: performance.now() } : null;
}, { passive: true });
renderer.domElement.addEventListener('touchend', (e) => {
  const t = e.changedTouches[0];
  if (!tapStart || !document.body.classList.contains('exploring')) return;
  const moved = Math.hypot(t.clientX - tapStart.x, t.clientY - tapStart.y);
  if (moved > 10 || performance.now() - tapStart.time > 350) return;
  const ndc = new THREE.Vector2((t.clientX / window.innerWidth) * 2 - 1, -(t.clientY / window.innerHeight) * 2 + 1);
  grabRay.setFromCamera(ndc, camera);
  const piece = pieceAt(grabRay);
  if (held) {
    if (hitsFlashButton(grabRay)) toggleFlashlight();
    else if (piece === held) openViewer(held);
    else release();
    return;
  }
  if (clickAt(grabRay)) return;
  if (piece) tryGrab(piece);
});

// ---------- Full-screen still view ----------
// From the held view, click/tap the picture to see it flat and full screen; Back returns.
const viewer = document.getElementById('viewer');
const viewerImg = document.getElementById('viewer-img');
const viewerCaption = document.getElementById('viewer-caption');
let viewerOpen = false;
document.getElementById('hint').textContent = isTouch
  ? 'Tap the picture for full screen · tap anywhere else to put it back'
  : 'Click the picture for full screen · look away and click, or right-click, to put it back · scroll to zoom';

function openViewer(piece) {
  const { art, image } = piece.userData;
  viewerImg.src = art.file ? encodeURI(art.file) : image.toDataURL(); // original file, full resolution
  viewerImg.alt = art.title || 'Artwork';
  viewerCaption.replaceChildren(Object.assign(document.createElement('span'), {
    textContent: [art.title, art.year].filter(Boolean).join(' · '),
  }));
  // About this piece: title, model, settings and the analysis
  const about = document.getElementById('viewer-about');
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text });
  about.replaceChildren(
    el('h3', '', art.title || 'Untitled'),
    ...(art.medium || art.year ? [el('p', 'medium', [art.medium, art.year].filter(Boolean).join(' · '))] : []),
    ...(art.specs ? [el('p', 'specs', art.specs)] : []),
    Object.assign(document.createElement('div'), { className: 'text' }),
  );
  about.lastChild.append(...String(art.description || '').split(/\n\s*\n/).filter(Boolean).map((t) => el('p', '', t.trim())));
  const hasAbout = !!(art.description || art.specs || art.medium);
  document.getElementById('viewer-about-toggle').hidden = !hasAbout;
  viewer.classList.toggle('show-about', hasAbout && window.innerWidth > 900);
  viewerOpen = true;
  viewer.hidden = false;
  resetZoom();
  if (controls.isLocked) controls.unlock(); // free the mouse so Back can be clicked
}

// Leaving the detail view goes all the way back to the museum: the piece returns to its wall.
function closeViewer() {
  if (!viewerOpen) return;
  viewerOpen = false;
  viewer.hidden = true;
  release();
  resumePointer();
}

// After an on-screen panel (full-screen view, map) closes: grab the mouse again. If the browser
// refuses (e.g. after Esc), fall back to the start screen, whose button resumes.
function resumePointer() {
  if (isTouch) return;
  try { document.body.requestPointerLock()?.catch?.(() => {}); } catch { /* ignore */ }
  setTimeout(() => {
    if (!controls.isLocked && !viewerOpen && !mapOpen && !renderer.xr.isPresenting) overlay.classList.remove('hidden');
  }, 500);
}
document.getElementById('viewer-back').addEventListener('click', closeViewer);
document.getElementById('viewer-about-toggle').addEventListener('click', () => {
  if (zs > 1.01) { resetZoom(); viewer.classList.add('show-about'); return; } // zoomed: bring the panel back
  viewer.classList.toggle('show-about');
  applyZoom();
});
document.getElementById('viewer-about').addEventListener('pointerdown', (e) => e.stopPropagation()); // scrolling it isn't panning
document.getElementById('viewer-about').addEventListener('wheel', (e) => e.stopPropagation());
window.addEventListener('keydown', (e) => {
  if (!viewerOpen) return;
  if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); closeViewer(); }
  else if (e.key === '+' || e.key === '=') zoomBy(1.5);
  else if (e.key === '-' || e.key === '_') zoomBy(1 / 1.5);
  else if (e.key === '0') resetZoom();
});

// Zoom & pan inside the full-screen view
const MAX_ZOOM = 8;
let zs = 1, ztx = 0, zty = 0; // scale and pan (screen px)
const zoomPointers = new Map();
let pinch = null, dragFrom = null, lastTap = 0;

function applyZoom() {
  // Panning limits come from where the image actually sits (it isn't always centered in the
  // window, e.g. beside the About panel), so every edge can be brought to the screen edge.
  // While zoomed, the whole stage is the viewing area (the About panel fades away).
  const stage = viewerImg.parentElement; // the inset frame; its edges are the black border
  const m = 0, W = stage.clientWidth, H = stage.clientHeight;
  const bw = viewerImg.offsetWidth, bh = viewerImg.offsetHeight;
  const cx = viewerImg.offsetLeft + bw / 2, cy = viewerImg.offsetTop + bh / 2; // unzoomed center
  const w = bw * zs, h = bh * zs;
  const span = (c, size, view) => { // allowed translations along one axis
    const a = m + size / 2 - c, b = view - m - size / 2 - c;
    return [Math.min(a, b), Math.max(a, b)];
  };
  if (zs > 1.001) {
    const [x0, x1] = span(cx, w, W), [y0, y1] = span(cy, h, H);
    ztx = THREE.MathUtils.clamp(ztx, x0, x1);
    zty = THREE.MathUtils.clamp(zty, y0, y1);
  } else { ztx = 0; zty = 0; }
  viewerImg.style.transform = `translate(${ztx}px, ${zty}px) scale(${zs})`;
  viewer.classList.toggle('zoomed', zs > 1.01); // fades the About panel while zoomed
}
function resetZoom() { zs = 1; ztx = 0; zty = 0; applyZoom(); }

// Zoom by `factor`, keeping the image point under (px, py) fixed on screen.
function zoomBy(factor, px = window.innerWidth / 2, py = window.innerHeight / 2) {
  const next = THREE.MathUtils.clamp(zs * factor, 1, MAX_ZOOM);
  const r = viewerImg.getBoundingClientRect();
  const cx = r.left + r.width / 2 - ztx, cy = r.top + r.height / 2 - zty; // unzoomed center
  const qx = (px - cx - ztx) / zs, qy = (py - cy - zty) / zs;            // image point under cursor
  zs = next;
  ztx = px - cx - qx * zs;
  zty = py - cy - qy * zs;
  if (zs <= 1.001) { ztx = 0; zty = 0; }
  applyZoom();
}

viewer.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
}, { passive: false });

viewer.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button, #viewer-about')) return;
  zoomPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  viewer.setPointerCapture(e.pointerId);
  if (zoomPointers.size === 2) {
    const [a, b] = [...zoomPointers.values()];
    pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) };
    dragFrom = null;
  } else {
    dragFrom = { x: e.clientX, y: e.clientY };
    // double-click / double-tap: zoom in on that spot, or back out
    const now = performance.now();
    if (now - lastTap < 300) { if (zs > 1.01) resetZoom(); else zoomBy(2.5, e.clientX, e.clientY); lastTap = 0; }
    else lastTap = now;
  }
});
viewer.addEventListener('pointermove', (e) => {
  if (!zoomPointers.has(e.pointerId)) return;
  zoomPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && zoomPointers.size === 2) {
    const [a, b] = [...zoomPointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    zoomBy(dist / pinch.dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
    pinch.dist = dist;
  } else if (dragFrom && zs > 1.01) {
    ztx += e.clientX - dragFrom.x;
    zty += e.clientY - dragFrom.y;
    dragFrom = { x: e.clientX, y: e.clientY };
    viewer.classList.add('dragging');
    applyZoom();
  }
});
const endPointer = (e) => {
  zoomPointers.delete(e.pointerId);
  if (zoomPointers.size < 2) pinch = null;
  if (!zoomPointers.size) { dragFrom = null; viewer.classList.remove('dragging'); }
};
viewer.addEventListener('pointerup', endPointer);
viewer.addEventListener('pointercancel', endPointer);
document.getElementById('zoom-in').addEventListener('click', () => zoomBy(1.5));
document.getElementById('zoom-out').addEventListener('click', () => zoomBy(1 / 1.5));
document.getElementById('zoom-fit').addEventListener('click', resetZoom);
window.addEventListener('resize', () => { if (viewerOpen) applyZoom(); });

// ---------- Info HUD ----------
const info = document.getElementById('info');
const infoTitle = document.getElementById('info-title');
const infoYear = document.getElementById('info-year');
const infoDesc = document.getElementById('info-desc');
const crosshair = document.getElementById('crosshair');
const raycaster = new THREE.Raycaster();
raycaster.far = GRAB_RANGE;
const center = new THREE.Vector2(0, 0);
let shownArt = null, frame = 0;

function updateHUD() {
  if (++frame % 6) return;
  raycaster.setFromCamera(center, camera);
  const hit = raycaster.intersectObjects(paintings, false)[0];
  const art = held ? null : hit?.object.userData.art || null; // while holding, the floating label shows it
  crosshair.classList.toggle('can-grab', held
    ? hit?.object.userData.piece === held || hitsFlashButton(raycaster)
    : !!hit || raycaster.intersectObjects(clickables, true).length > 0);
  if (art === shownArt) return;
  shownArt = art;
  if (art) {
    infoTitle.textContent = art.title || 'Untitled';
    infoYear.textContent = art.year || '';
    infoDesc.textContent = art.medium || ''; // the full analysis is on the label you see when you pick it up
  }
  info.classList.toggle('show', !!art);
}

// ---------- Get out of the way ----------
// Anything a floating piece (or its label) would clip through disappears until it's clear.
const hiddenNow = new Set();
const pieceBox = new OBB(), rotM4 = new THREE.Matrix4(), boxCenter = new THREE.Vector3();
let clipFrame = 0;

function boundsOf(obj) { // static objects: measured once
  if (!obj.userData.obb) {
    obj.updateMatrixWorld(true);
    obj.userData.obb = new OBB().fromBox3(new THREE.Box3().setFromObject(obj));
  }
  return obj.userData.obb;
}

function updateClipping() {
  if (++clipFrame % 3) return;
  const clipping = new Set();
  for (const piece of floating) {
    const u = piece.userData, sc = piece.scale.x;
    // A slab around the picture + label pair
    boxCenter.set(u.extra / 2, 0, 0.05).applyMatrix4(piece.matrixWorld);
    pieceBox.center.copy(boxCenter);
    pieceBox.halfSize.set(((u.size.w + u.extra) / 2) * sc + 0.05, (u.size.h / 2) * sc + 0.05, 0.15);
    pieceBox.rotation.setFromMatrix4(rotM4.makeRotationFromQuaternion(piece.quaternion));
    for (const o of hideables) if (pieceBox.intersectsOBB(boundsOf(o))) clipping.add(o);
  }
  for (const o of hiddenNow) if (!clipping.has(o)) { o.visible = true; hiddenNow.delete(o); }
  for (const o of clipping) { o.visible = false; hiddenNow.add(o); }
}

// ---------- Museum map ----------
// The ticket machine dispenses a paper map (drawn from the live layout, so it's always current).
// Once you have one: the Map button or M opens map mode; in VR it rides on your left controller.
let hasMap = false;
try { hasMap = localStorage.getItem('museum.hasMap') === '1'; } catch { /* private mode etc. */ }
document.body.classList.toggle('has-map', hasMap);
const mapPanel = document.getElementById('map-panel');
const mapCanvas = document.getElementById('map-canvas');
const mapList = document.getElementById('map-list');
const mapTip = document.getElementById('map-tip');
let mapOpen = false, mapView = null;

function artOnMap() {
  const pieces = [...new Set(paintings.map((m) => m.userData.piece))].sort((a, b) => (a.userData.order ?? 0) - (b.userData.order ?? 0));
  return pieces.map((piece, i) => {
    const u = piece.userData;
    u.homeParent.updateWorldMatrix(true, false);
    const p = u.homePos.clone().applyMatrix4(u.homeParent.matrixWorld);
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(u.homeParent.getWorldQuaternion(new THREE.Quaternion()));
    return { piece, x: p.x, z: p.z, nx: n.x, nz: n.z, n: i + 1, title: u.art.title || 'Untitled', room: artRoom.get(u.art.file) || '' };
  });
}

function playerOnMap() {
  const p = camera.getWorldPosition(new THREE.Vector3());
  const d = camera.getWorldDirection(new THREE.Vector3());
  return { x: p.x, z: p.z, dx: d.x, dz: d.z };
}

function drawMuseumMap() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const r = mapCanvas.getBoundingClientRect();
  mapCanvas.width = Math.round(r.width * dpr);
  mapCanvas.height = Math.round(r.height * dpr);
  mapView = drawMap(mapCanvas, { art: artOnMap(), player: playerOnMap(), title: 'Museum map', subtitle: galleryTitle, px: dpr });
}

function buildMapList() {
  const byRoom = new Map();
  for (const a of artOnMap()) {
    if (!byRoom.has(a.room)) byRoom.set(a.room, []);
    byRoom.get(a.room).push(a);
  }
  mapList.replaceChildren(...[...byRoom].flatMap(([room, items]) => {
    const h = Object.assign(document.createElement('h3'), { textContent: room || 'Artwork' });
    const ol = document.createElement('ol');
    for (const a of items) {
      const li = document.createElement('li');
      const b = Object.assign(document.createElement('button'), { textContent: `${a.n}. ${a.title}`, title: 'Go there' });
      b.addEventListener('click', () => travelToArt(a));
      li.append(b);
      ol.append(li);
    }
    return [h, ol];
  }));
}

function openMap() {
  if (!hasMap || mapOpen || viewerOpen || renderer.xr.isPresenting) return;
  mapOpen = true;
  mapPanel.hidden = false;
  buildMapList();
  drawMuseumMap();
  if (controls.isLocked) controls.unlock(); // free the mouse for the map
}
function closeMap() {
  if (!mapOpen) return;
  mapOpen = false;
  mapPanel.hidden = true;
  mapTip.hidden = true;
  resumePointer();
}

// Travel: stand a few steps in front of a piece, facing it
function travelToArt(a) {
  for (const d of [3.2, 2.6, 4, 5]) {
    const x = a.x + a.nx * d, z = a.z + a.nz * d;
    if (walkableAt(x, z) && !blocked(x, z)) {
      rig.position.set(x, 0, z);
      camera.rotation.set(0, Math.atan2(a.nx, a.nz), 0, 'YXZ');
      break;
    }
  }
  closeMap();
}
function dotAt(e) {
  if (!mapView) return null;
  const r = mapCanvas.getBoundingClientRect(), k = mapCanvas.width / r.width;
  const sx = (e.clientX - r.left) * k, sy = (e.clientY - r.top) * k;
  const dot = mapView.dots.find((d) => Math.hypot(d.sx - sx, d.sy - sy) < 13 * mapView.px);
  return { dot, world: mapView.unproject(sx, sy) };
}
mapCanvas.addEventListener('click', (e) => {
  const hit = dotAt(e);
  if (!hit) return;
  if (hit.dot) { travelToArt(hit.dot); return; }
  const { x, z } = hit.world;
  if (walkableAt(x, z) && !blocked(x, z)) { rig.position.set(x, 0, z); closeMap(); }
});
mapCanvas.addEventListener('mousemove', (e) => {
  const hit = dotAt(e);
  const walk = hit && !hit.dot && walkableAt(hit.world.x, hit.world.z) && !blocked(hit.world.x, hit.world.z);
  mapCanvas.style.cursor = hit?.dot || walk ? 'pointer' : 'default';
  mapTip.hidden = !hit?.dot;
  if (hit?.dot) {
    mapTip.textContent = `${hit.dot.n}. ${hit.dot.title}`;
    mapTip.style.left = `${e.clientX + 14}px`;
    mapTip.style.top = `${e.clientY + 10}px`;
  }
});
document.getElementById('map-close').addEventListener('click', closeMap);
document.getElementById('map-button').addEventListener('click', openMap);
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM' && !viewerOpen) { e.preventDefault(); if (mapOpen) closeMap(); else openMap(); }
  else if (e.key === 'Escape' && mapOpen) closeMap();
});
window.addEventListener('resize', () => { if (mapOpen) drawMuseumMap(); });

function giveMap() {
  const first = !hasMap;
  hasMap = true;
  try { localStorage.setItem('museum.hasMap', '1'); } catch { /* fine, it just won't be remembered */ }
  document.body.classList.add('has-map');
  const ticket = `Ticket #${Math.floor(Math.random() * 9000) + 1000}`;
  showToast(first
    ? `🗺️ Here’s your museum map! (${ticket}, admission free.) Press M or tap Map to open it.`
    : `🗺️ A fresh map, hot off the press. (${ticket}.) Press M or tap Map to open it.`);
}

// The paper map slides out of the slot, then floats up to you
const flyers = [];
function dispenseMap(slot, out) {
  const [c] = [document.createElement('canvas')];
  c.width = 420; c.height = 560;
  drawMap(c, { art: artOnMap(), title: 'Museum map', subtitle: galleryTitle, px: 0.75, plain: true });
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.28), new THREE.MeshBasicMaterial({ map: canvasTexture(c), side: THREE.DoubleSide, toneMapped: false }));
  const p0 = slot.getWorldPosition(new THREE.Vector3());
  paper.position.copy(p0);
  paper.lookAt(p0.clone().add(out));
  paper.rotateX(-0.4);
  paper.renderOrder = 1001;
  scene.add(paper);
  flyers.push({ mesh: paper, t: 0, p0, out: out.clone(), q0: paper.quaternion.clone() });
}
function updateFlyers(dt) {
  for (let i = flyers.length - 1; i >= 0; i--) {
    const f = flyers[i];
    f.t += dt;
    const slid = f.p0.clone().addScaledVector(f.out, 0.2);
    if (f.t < 0.45) {
      f.mesh.position.lerpVectors(f.p0, slid, f.t / 0.45);
    } else {
      const k = Math.min(1, (f.t - 0.45) / 0.8), e = k * k * (3 - 2 * k);
      const camPos = camera.getWorldPosition(new THREE.Vector3());
      const target = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(0.5).add(camPos).add(new THREE.Vector3(0, -0.12, 0));
      f.mesh.position.lerpVectors(slid, target, e);
      f.mesh.quaternion.slerpQuaternions(f.q0, camera.getWorldQuaternion(new THREE.Quaternion()), e);
      f.mesh.scale.setScalar(1 - 0.5 * e);
      if (k >= 1) {
        scene.remove(f.mesh);
        f.mesh.material.map.dispose();
        flyers.splice(i, 1);
        giveMap();
      }
    }
  }
}

// VR: a small live map on your left controller, like a wrist map
let wristMap = null, wristT = 0;
function updateWristMap() {
  if (!hasMap) return;
  if (!wristMap) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 512;
    wristMap = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), new THREE.MeshBasicMaterial({ map: canvasTexture(c), toneMapped: false, side: THREE.DoubleSide }));
    wristMap.userData.canvas = c;
    wristMap.position.set(0, 0.04, 0.06);
    wristMap.rotation.x = -Math.PI / 2.6;
  }
  const left = controllers.find((c) => c.userData.source?.handedness === 'left') || controllers[0];
  if (wristMap.parent !== left.userData.grip) left.userData.grip.add(wristMap);
  if ((wristT -= 1) > 0) return; // redraw every ~20 frames
  wristT = 20;
  drawMap(wristMap.userData.canvas, { art: artOnMap(), player: playerOnMap(), title: 'Map', px: 0.9 });
  wristMap.material.map.needsUpdate = true;
}

// ---------- Loop ----------
const clock = new THREE.Clock();
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();

function updateWalk(dt) {
  const active = controls.isLocked || document.body.classList.contains('exploring');
  if (!active) return;
  const f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) + touchWalk;
  const s = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  if (!f && !s) return;
  camera.getWorldDirection(fwd).setY(0).normalize();
  right.crossVectors(fwd, UP);
  move.set(0, 0, 0).addScaledVector(fwd, f).addScaledVector(right, s).normalize();
  const speed = keys.ShiftLeft || keys.ShiftRight ? RUN : WALK;
  move.multiplyScalar(speed * dt);
  // Move each axis separately so you slide along tables instead of sticking
  const nx = rig.position.x + move.x;
  if (walkableAt(nx, rig.position.z) && !blocked(nx, rig.position.z)) rig.position.x = nx;
  const nz = rig.position.z + move.z;
  if (walkableAt(rig.position.x, nz) && !blocked(rig.position.x, nz)) rig.position.z = nz;
}

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (renderer.xr.isPresenting) {
    updateVR(dt);
  } else {
    updateWalk(dt);
    updateHUD();
  }
  updateFloating(dt, clock.elapsedTime);
  caveUpdate?.(clock.elapsedTime);
  byzUpdate?.(clock.elapsedTime);
  updateFlyers(dt);
  updateClipping();
  renderer.render(scene, camera);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

buildGallery();
