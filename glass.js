// "Melting Zone" stained glass, after Hyperspeed Nostalgia Part 9 (Post-Impressionism).
// Everything is painted procedurally onto 2D canvases. The controls use the same names
// as the hyperspeed generator, and the defaults are the values from the reference image
// (postimpressionism_stained_glass_tall, seed 1887). Each control runs from 0 (strict) to 1 (melting).

export const STYLE = {
  passage_dissolution: 0.85, // shards bleed into neighbors; pattern escapes the frames
  swirl_distortion: 0.8,     // swirling flow: wobbly leads, swirling brushwork
  pointillist_breakup: 0.9,  // divided-color dots of neighboring and complementary color
  geometric_faceting: 0.9,   // shard count, facet sheen, multiplying leads, sacred geometry
  color_intensity: 0.95,     // saturation
  edge_ambiguity: 0.85,      // broken lead lines that don't meet
};

export function scaleStyle(style, k) {
  return Object.fromEntries(Object.entries(style).map(([key, v]) => [key, key === 'color_intensity' ? v : v * k]));
}

export function rng(seed) { // mulberry32
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const pick = (arr, r) => arr[Math.floor(r() * arr.length)];

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return [c, c.getContext('2d')];
}

function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
const hsl = (h, s, l, a = 1) => `hsla(${h.toFixed(1)},${(s * 100).toFixed(1)}%,${(l * 100).toFixed(1)}%,${a})`;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// ---------- Geometry ----------
export function splitPoly(poly, depth, r, out) {
  if (depth <= 0) { out.push(poly); return; }
  const n = poly.length;
  const i = Math.floor(r() * n);
  const j = (i + 1 + Math.floor(r() * (n - 1))) % n;
  const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const a = lerp(poly[i], poly[(i + 1) % n], 0.2 + r() * 0.6);
  const b = lerp(poly[j], poly[(j + 1) % n], 0.2 + r() * 0.6);
  const p1 = [a], p2 = [b];
  for (let k = (i + 1) % n; ; k = (k + 1) % n) { p1.push(poly[k]); if (k === j) break; }
  p1.push(b);
  for (let k = (j + 1) % n; ; k = (k + 1) % n) { p2.push(poly[k]); if (k === i) break; }
  p2.push(a);
  const d = depth - 1 - (r() < 0.2 ? 1 : 0);
  splitPoly(p1, d, r, out);
  splitPoly(p2, d, r, out);
}

const polyArea = (p) => {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length]; a += x0 * y1 - x1 * y0; }
  return Math.abs(a / 2);
};

// Cut a convex polygon in two along a line through (cx, cy) with normal (nx, ny).
function cutPoly(p, cx, cy, nx, ny) {
  const a = [], b = [];
  for (let i = 0; i < p.length; i++) {
    const P = p[i], Q = p[(i + 1) % p.length];
    const sp = (P[0] - cx) * nx + (P[1] - cy) * ny, sq = (Q[0] - cx) * nx + (Q[1] - cy) * ny;
    (sp >= 0 ? a : b).push(P);
    if ((sp >= 0) !== (sq >= 0)) {
      const t = sp / (sp - sq);
      const X = [P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t];
      a.push(X); b.push(X);
    }
  }
  return [a, b];
}

// Shatter a rectangle into convex shards of roughly `target` area each. Every cut goes
// near the shard's middle, across its long axis, so shards stay chunky rather than slivers.
// `faceting` (0..1) loosens the cut angle for a more fractured look.
export function shatter(x0, y0, x1, y1, target, r, faceting = 0.9) {
  const out = [], stack = [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]];
  while (stack.length) {
    const p = stack.pop();
    if (polyArea(p) < target * (0.5 + r()) || out.length + stack.length > 8000) { out.push(p); continue; }
    let cx = 0, cy = 0, bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const [x, y] of p) { cx += x; cy += y; bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
    cx /= p.length; cy /= p.length;
    cx += (r() - 0.5) * (bx1 - bx0) * 0.3; cy += (r() - 0.5) * (by1 - by0) * 0.3;
    const base = bx1 - bx0 > by1 - by0 ? 0 : Math.PI / 2; // normal along the long axis
    const ang = base + (r() - 0.5) * (0.6 + 1.6 * faceting);
    const [a, b] = cutPoly(p, cx, cy, Math.cos(ang), Math.sin(ang));
    if (a.length < 3 || b.length < 3) { out.push(p); continue; }
    stack.push(a, b);
  }
  return out;
}

export function densify(pts, step, closed = true) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n];
    const segs = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let k = 0; k < segs; k++) out.push([x0 + ((x1 - x0) * k) / segs, y0 + ((y1 - y0) * k) / segs]);
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

function bbox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
}

export function polyPath(ctx, pts, closed = true) {
  ctx.beginPath();
  pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (closed) ctx.closePath();
}

// Gothic pointed arch outline (equilateral), from bottom-left going clockwise.
export function archPoints(x0, y0, w, h, n = 40) {
  const springY = y0 + w * 0.866;
  const pts = [[x0, y0 + h]];
  for (let i = 0; i <= n; i++) {
    const a = Math.PI + (Math.PI / 3) * (i / n);
    pts.push([x0 + w + Math.cos(a) * w, springY + Math.sin(a) * w]);
  }
  for (let i = 1; i <= n; i++) {
    const a = -Math.PI / 3 + (Math.PI / 3) * (i / n);
    pts.push([x0 + Math.cos(a) * w, springY + Math.sin(a) * w]);
  }
  pts.push([x0 + w, y0 + h]);
  return pts;
}

export function circlePoints(cx, cy, rad, n = 64) {
  return Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2) * rad, cy + Math.sin((i / n) * Math.PI * 2) * rad]);
}

// Swirl field: a few vortices plus layered waves. `tile` fades the warp to zero at
// the canvas edges so repeating textures still line up at the seams.
export function makeWarp(W, H, r, amount, { tile = false } = {}) {
  const S = Math.min(W, H);
  const swirls = Array.from({ length: 2 + Math.floor(r() * 3) }, () => ({
    x: r() * W, y: r() * H, R: S * (0.3 + r() * 0.4),
    a: (r() < 0.5 ? -1 : 1) * (0.2 + r() * 0.45) * amount,
  }));
  const waves = Array.from({ length: 4 }, (_, i) => ({
    fx: ((r() - 0.5) * 14 * (i + 1)) / S, fy: ((r() - 0.5) * 14 * (i + 1)) / S,
    p: r() * 6.283, q: r() * 6.283, amp: (S * 0.03 * amount) / (i + 1),
  }));
  const warp = (x, y) => {
    let px = x, py = y;
    for (const s of swirls) {
      const dx = px - s.x, dy = py - s.y;
      const ang = s.a * Math.exp(-(dx * dx + dy * dy) / (s.R * s.R));
      const c = Math.cos(ang), sn = Math.sin(ang);
      px = s.x + dx * c - dy * sn; py = s.y + dx * sn + dy * c;
    }
    for (const w of waves) {
      px += Math.sin(x * w.fx + y * w.fy + w.p) * w.amp;
      py += Math.cos(x * w.fy - y * w.fx + w.q) * w.amp;
    }
    if (tile) {
      const k = clamp01(Math.min(x, W - x, y, H - y) / (S * 0.12));
      const t = k * k * (3 - 2 * k);
      px = x + (px - x) * t; py = y + (py - y) * t;
    }
    return [px, py];
  };
  // Brushwork direction: tangent to the vortices, plus a wave-driven drift.
  warp.flow = (x, y) => {
    let vx = Math.sin(y * waves[0].fy * 3 + waves[0].p), vy = Math.cos(x * waves[1].fx * 3 + waves[1].q);
    for (const s of swirls) {
      const dx = x - s.x, dy = y - s.y;
      const f = (Math.exp(-(dx * dx + dy * dy) / (s.R * s.R)) * Math.sign(s.a) * 3) / (Math.hypot(dx, dy) + 1);
      vx += -dy * f; vy += dx * f;
    }
    return Math.atan2(vy, vx);
  };
  return warp;
}

// ---------- The painter ----------
// Paints a full field of melting stained glass over a W x H canvas.
export function paintGlass(ctx, W, H, { r, palette, cell, lead, style = STYLE, warp, bleed = 1 }) {
  const s = style;
  const pad = Math.min(W, H) * 0.12;
  const target = cell * cell * (1.4 - 0.6 * s.geometric_faceting); // more faceting -> smaller shards
  const raw = shatter(-pad, -pad, W + pad, H + pad, target, r, s.geometric_faceting);
  const step = Math.max(3, cell / 5);
  const shards = raw.map((poly) => {
    const pts = densify(poly, step).map(([x, y]) => warp(x, y));
    const [h, sat, l] = hexToHsl(pick(palette, r));
    return {
      pts, box: bbox(pts),
      h: h + (r() - 0.5) * 36 * s.swirl_distortion,
      s: clamp01(sat * (0.45 + 0.6 * s.color_intensity)),
      l: clamp01(l + (r() - 0.5) * 0.12),
    };
  });

  // 1. Fills. Some dissolve softly into their neighbors (passage): those are painted
  // on a separate layer that's blurred once and laid back over the glass.
  const [softLayer, sl] = makeCanvas(W, H);
  let anySoft = false;
  for (const d of shards) {
    polyPath(ctx, d.pts);
    ctx.fillStyle = hsl(d.h, d.s, d.l);
    ctx.fill();
    if (r() < s.passage_dissolution * 0.4 * bleed) {
      anySoft = true;
      polyPath(sl, d.pts);
      sl.fillStyle = ctx.fillStyle;
      sl.fill();
    }
  }
  if (anySoft) {
    ctx.filter = `blur(${(1 + s.passage_dissolution * cell * 0.12).toFixed(1)}px)`;
    ctx.drawImage(softLayer, 0, 0);
    ctx.filter = 'none';
  }
  for (const d of shards) {
    polyPath(ctx, d.pts);
    const [x0, y0, x1, y1] = d.box;
    const g = ctx.createLinearGradient(x0, y0, x1, y1); // facet sheen
    g.addColorStop(0, `rgba(255,255,255,${0.08 + 0.3 * s.geometric_faceting * r()})`);
    g.addColorStop(0.5, 'rgba(255,255,255,0)');
    g.addColorStop(1, `rgba(0,0,0,${0.04 + 0.12 * s.geometric_faceting * r()})`);
    ctx.fillStyle = g;
    ctx.fill();
  }

  // 2. Impasto brushwork following the swirl. Unclipped strokes cross the lead (passage).
  ctx.lineCap = 'round';
  for (const d of shards) {
    const [x0, y0, x1, y1] = d.box;
    const n = Math.min(14, Math.round((((x1 - x0) * (y1 - y0)) / (cell * cell)) * 4 * (0.3 + s.swirl_distortion)));
    if (!n) continue;
    const clip = r() > s.passage_dissolution * 0.45 * bleed;
    ctx.save();
    if (clip) { polyPath(ctx, d.pts); ctx.clip(); }
    for (let k = 0; k < n; k++) {
      const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0);
      const a = warp.flow(x, y);
      const len = cell * (0.15 + r() * 0.4);
      ctx.strokeStyle = hsl(d.h + (r() - 0.5) * 24, d.s, clamp01(d.l + (r() - 0.45) * 0.35), 0.3 + 0.45 * r());
      ctx.lineWidth = Math.max(1.2, cell * (0.03 + r() * 0.06));
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.cos(a) * len * 0.5, y + Math.sin(a) * len * 0.5,
        x + Math.cos(a + 0.4 * s.swirl_distortion) * len, y + Math.sin(a + 0.4 * s.swirl_distortion) * len);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 3. Pointillist breakup: dots sampled from the glass and shifted, some complementary.
  const dots = Math.round(((W * H) / (cell * cell)) * 45 * s.pointillist_breakup);
  if (dots) {
    const img = ctx.getImageData(0, 0, W, H).data;
    for (let k = 0; k < dots; k++) {
      const x = r() * W, y = r() * H;
      const i = (Math.floor(y) * W + Math.floor(x)) * 4;
      let R = img[i], G = img[i + 1], B = img[i + 2];
      if (r() < 0.25) { R = 255 - R; G = 255 - G; B = 255 - B; }
      else { const j = (r() - 0.5) * 90; R += j; G += j * 0.8; B += j * 0.6; }
      ctx.fillStyle = `rgba(${R | 0},${G | 0},${B | 0},${0.35 + 0.4 * r()})`;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.8, cell * (0.015 + r() * 0.035)), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 4. Lead lines: broken where edges are ambiguous, doubled where they multiply.
  ctx.lineJoin = 'round';
  for (const d of shards) {
    ctx.strokeStyle = `rgba(36,28,22,${0.7 + 0.25 * r()})`;
    ctx.lineWidth = lead * (0.5 + r() * 0.8);
    if (r() < s.edge_ambiguity * 0.65) {
      const dash = cell * (0.25 + r() * 1.2);
      ctx.setLineDash([dash, dash * (0.1 + 0.6 * s.edge_ambiguity * r())]);
      ctx.lineDashOffset = r() * dash;
    }
    polyPath(ctx, d.pts);
    ctx.stroke();
    ctx.setLineDash([]);
    if (r() < s.geometric_faceting * 0.3) {
      ctx.save();
      ctx.translate((r() - 0.5) * lead * 4, (r() - 0.5) * lead * 4);
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = lead * 0.45;
      polyPath(ctx, d.pts);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 5. Sacred geometry escaping: wandering leads riding the swirl, and stray circles.
  const area = (W * H) / (cell * cell);
  const wanderers = Math.round(area * 0.04 * s.geometric_faceting);
  ctx.strokeStyle = 'rgba(36,28,22,0.65)';
  for (let k = 0; k < wanderers; k++) {
    let x = r() * W, y = r() * H;
    ctx.lineWidth = lead * (0.4 + r() * 0.5);
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let t = 0; t < 24; t++) {
      const a = warp.flow(x, y);
      x += Math.cos(a) * cell * 0.35; y += Math.sin(a) * cell * 0.35;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const rings = Math.round(area * 0.012 * s.geometric_faceting);
  for (let k = 0; k < rings; k++) {
    const cx = r() * W, cy = r() * H, rad = cell * (0.6 + r() * 2.2);
    ctx.lineWidth = lead * 0.5;
    ctx.globalAlpha = 0.5;
    polyPath(ctx, circlePoints(cx, cy, rad, 48).map(([x, y]) => warp(x, y)));
    ctx.stroke();
    if (r() < 0.5) { polyPath(ctx, circlePoints(cx + rad * 0.5, cy, rad, 48).map(([x, y]) => warp(x, y))); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
}

// Mask for pattern bleeding out of a shape: a blurred copy of the shape, eaten away by dots.
export function bleedMask(W, H, shape, blurPx, r, style = STYLE) {
  const [c, ctx] = makeCanvas(W, H);
  ctx.filter = `blur(${Math.max(1, Math.round(blurPx))}px)`;
  ctx.fillStyle = '#fff';
  polyPath(ctx, shape);
  ctx.fill();
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'destination-out';
  const n = Math.round(((W * H) / 60) * style.pointillist_breakup);
  for (let k = 0; k < n; k++) {
    ctx.fillStyle = `rgba(0,0,0,${0.3 + 0.7 * r()})`;
    ctx.beginPath();
    ctx.arc(r() * W, r() * H, 0.8 + r() * 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}
