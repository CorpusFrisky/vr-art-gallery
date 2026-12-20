// The museum map. Every room registers its own footprint and features with addToMap() as it's
// built, and artwork positions come from the live scene, so the map always matches the museum:
// add a room (have its builder call addToMap) or a painting and it shows up here.
//
// World coordinates are meters on the floor plane (x, z). Shapes:
//   { type: 'rect', minX, maxX, minZ, maxZ }   { type: 'ellipse', cx, cz, a, b }   { type: 'line', pts: [[x, z], ...] }

export const museumMap = {
  rooms: [],     // { name, shape, fill }            fill: a key of FILL
  passages: [],  // { shape, fill }                  corridors/tunnels between rooms
  openings: [],  // { shape, fill }                  doorways (painted over the walls to open them)
  features: [],  // { kind, shape, label? }          kiosk, stairs, mezzanine, table, bench, torch, rock, window, stained-glass, outside
  labels: [],    // { text, x, z }
};
export function addToMap(part) {
  for (const [k, v] of Object.entries(part)) museumMap[k].push(...v);
}

const FILL = { hall: '#dbe7ef', lobby: '#eee6d8', cave: '#cba57b', outside: '#d6e6bf', byzantine: '#ecdcaa' };
const INK = '#4a3f33';
const GLASS = ['#e2372b', '#f0802a', '#f7c543', '#2a64d6', '#17a2b8', '#38ad5a', '#8a3fb0', '#d5468a'];

function bounds(shape) {
  if (shape.type === 'rect') return [shape.minX, shape.maxX, shape.minZ, shape.maxZ];
  if (shape.type === 'ellipse') return [shape.cx - shape.a, shape.cx + shape.a, shape.cz - shape.b, shape.cz + shape.b];
  const xs = shape.pts.map((p) => p[0]), zs = shape.pts.map((p) => p[1]);
  return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
}

function wrap(ctx, text, maxW) {
  const words = String(text).split(' '), lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  lines.push(line);
  return lines;
}

// Draws the map to fill `canvas`. Returns { project, unproject, dots } for hit-testing.
//   art:    [{ x, z, n, title }]   numbered artwork dots
//   player: { x, z, dx, dz } or null
//   px:     device pixel ratio (scales line widths and text)
//   plain:  true for the paper handout (no "you are here")
export function drawMap(canvas, { art = [], player = null, title = 'Museum map', subtitle = '', px = 1, plain = false } = {}) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const all = [...museumMap.rooms, ...museumMap.passages, ...museumMap.features.filter((f) => f.kind === 'outside')].map((r) => bounds(r.shape));
  if (!all.length) return null;
  const minX = Math.min(...all.map((b) => b[0])) - 1.5, maxX = Math.max(...all.map((b) => b[1])) + 1.5;
  const minZ = Math.min(...all.map((b) => b[2])) - 1.5, maxZ = Math.max(...all.map((b) => b[3])) + 1.5;
  const landscape = W >= H; // lay the long axis of the museum along the long side of the screen
  const bw = landscape ? maxZ - minZ : maxX - minX, bh = landscape ? maxX - minX : maxZ - minZ;
  const head = 56 * px, m = 16 * px;
  const s = Math.min((W - 2 * m) / bw, (H - head - 2 * m) / bh);
  const ox = (W - bw * s) / 2, oy = head + (H - head - bh * s) / 2;
  const project = (x, z) => (landscape ? [ox + (z - minZ) * s, oy + (maxX - x) * s] : [ox + (x - minX) * s, oy + (z - minZ) * s]);
  const unproject = (sx, sy) => (landscape
    ? { x: maxX - (sy - oy) / s, z: minZ + (sx - ox) / s }
    : { x: minX + (sx - ox) / s, z: minZ + (sy - oy) / s });
  const dir = (dx, dz) => (landscape ? [dz, -dx] : [dx, dz]);

  const path = (shape) => {
    ctx.beginPath();
    if (shape.type === 'ellipse') {
      const [cx, cy] = project(shape.cx, shape.cz);
      ctx.ellipse(cx, cy, (landscape ? shape.b : shape.a) * s, (landscape ? shape.a : shape.b) * s, 0, 0, Math.PI * 2);
    } else if (shape.type === 'rect') {
      const pts = [[shape.minX, shape.minZ], [shape.maxX, shape.minZ], [shape.maxX, shape.maxZ], [shape.minX, shape.maxZ]].map(([x, z]) => project(x, z));
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
    } else {
      shape.pts.map(([x, z]) => project(x, z)).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    }
  };
  const center = (shape) => { const [a, b, c, d] = bounds(shape); return project((a + b) / 2, (c + d) / 2); };
  const span = (shape) => { const [a, b, c, d] = bounds(shape); return (landscape ? d - c : b - a) * s; };
  const text = (t, x, y, { size = 13, weight = 500, color = INK, font = 'Georgia, serif', italic = false, maxW = 0, align = 'center' } = {}) => {
    ctx.font = `${italic ? 'italic ' : ''}${weight} ${size * px}px ${font}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    const lines = maxW ? wrap(ctx, t, maxW) : [t];
    const lh = size * px * 1.2;
    lines.forEach((l, i) => ctx.fillText(l, x, y + (i - (lines.length - 1) / 2) * lh));
  };

  // Parchment
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#f4ead6';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(120,90,50,0.35)';
  ctx.lineWidth = 2 * px;
  ctx.strokeRect(6 * px, 6 * px, W - 12 * px, H - 12 * px);
  text(title, m + 4 * px, 22 * px, { size: 20, weight: 600, align: 'left' });
  if (subtitle) text(subtitle, m + 4 * px, 42 * px, { size: 12, color: '#8a6a3a', align: 'left', font: 'system-ui, sans-serif' });

  // Outside (no entry)
  for (const f of museumMap.features.filter((f) => f.kind === 'outside')) {
    path(f.shape); ctx.fillStyle = FILL.outside; ctx.fill();
    const [cx, cy] = center(f.shape);
    text(f.label || 'Outside', cx, cy, { size: 12, italic: true, color: '#5d7442' });
  }
  // Passages, then rooms, then doorways cut through the walls
  ctx.lineJoin = 'round';
  for (const p of museumMap.passages) {
    path(p.shape); ctx.fillStyle = FILL[p.fill] || FILL.lobby; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 2 * px; ctx.stroke();
  }
  for (const r of museumMap.rooms) {
    path(r.shape); ctx.fillStyle = FILL[r.fill] || FILL.lobby; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.5 * px; ctx.stroke();
  }
  for (const o of museumMap.openings) {
    path(o.shape); ctx.fillStyle = FILL[o.fill] || FILL.lobby; ctx.fill();
  }

  // Features
  for (const f of museumMap.features) {
    const [cx, cy] = f.shape.type === 'line' ? [0, 0] : center(f.shape);
    switch (f.kind) {
      case 'window':
        path(f.shape); ctx.strokeStyle = '#7fb3d9'; ctx.lineWidth = 5 * px; ctx.stroke();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5 * px; ctx.stroke();
        break;
      case 'stained-glass': { // multicolored dashes along the hall's walls
        const pts = f.shape.pts.map(([x, z]) => project(x, z));
        const [a, b] = pts, len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.floor(len / (7 * px)));
        ctx.lineWidth = 4 * px;
        for (let i = 0; i < n; i += 2) {
          ctx.strokeStyle = GLASS[(i / 2) % GLASS.length];
          ctx.beginPath();
          ctx.moveTo(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n);
          ctx.lineTo(a[0] + ((b[0] - a[0]) * (i + 1)) / n, a[1] + ((b[1] - a[1]) * (i + 1)) / n);
          ctx.stroke();
        }
        break;
      }
      case 'table': path(f.shape); ctx.fillStyle = 'rgba(140,100,62,0.55)'; ctx.fill(); break;
      case 'bench': path(f.shape); ctx.fillStyle = 'rgba(120,86,54,0.6)'; ctx.fill(); break;
      case 'kiosk':
        path(f.shape); ctx.fillStyle = '#8c5f3a'; ctx.fill();
        break;
      case 'stairs': {
        path(f.shape); ctx.fillStyle = '#e0d8ca'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1 * px; ctx.stroke();
        ctx.save(); path(f.shape); ctx.clip();
        const { minX: x0, maxX: x1, minZ: z0, maxZ: z1 } = f.shape;
        for (let z = z0; z <= z1; z += 0.5) { // treads
          const [ax, ay] = project(x0, z), [bx, by] = project(x1, z);
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
        }
        ctx.restore();
        break;
      }
      case 'mezzanine':
        ctx.setLineDash([5 * px, 4 * px]); path(f.shape); ctx.strokeStyle = 'rgba(74,63,51,0.6)'; ctx.lineWidth = 1.2 * px; ctx.stroke(); ctx.setLineDash([]);
        break;
      case 'torch': {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 9 * px);
        g.addColorStop(0, 'rgba(255,170,60,0.95)'); g.addColorStop(1, 'rgba(255,120,30,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 9 * px, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'rock': path(f.shape); ctx.fillStyle = 'rgba(90,70,52,0.55)'; ctx.fill(); break;
      case 'dome': { // a starry dome overhead
        path(f.shape); ctx.fillStyle = 'rgba(52,78,190,0.6)'; ctx.fill();
        ctx.strokeStyle = 'rgba(201,154,62,0.9)'; ctx.lineWidth = 1.5 * px; ctx.stroke();
        ctx.fillStyle = '#d9a63a'; ctx.beginPath(); ctx.arc(cx, cy, 3.5 * px, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'pier': path(f.shape); ctx.fillStyle = 'rgba(74,63,51,0.75)'; ctx.fill(); break;
      default: break;
    }
    if (f.label && f.kind !== 'outside') {
      const below = f.kind === 'stairs' || f.kind === 'kiosk';
      text(f.label, cx, cy + (below ? span(f.shape) * 0 : 0), { size: 10.5, font: 'system-ui, sans-serif', weight: 600, color: f.kind === 'kiosk' ? '#fff6e6' : INK, maxW: 90 * px });
    }
  }

  // Room names
  for (const r of museumMap.rooms) {
    const [cx, cy] = center(r.shape);
    text(r.name, cx, cy, { size: 14, weight: 600, maxW: Math.max(80 * px, span(r.shape) * 0.8), color: r.fill === 'cave' ? '#3a2614' : INK });
  }
  for (const l of museumMap.labels) {
    const [x, y] = project(l.x, l.z);
    text(l.text, x, y, { size: 11, italic: true, color: '#6b5a44' });
  }

  // Artwork
  const dots = art.map((a) => {
    const [x, y] = project(a.x, a.z);
    ctx.fillStyle = '#c99a2e'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5 * px;
    ctx.beginPath(); ctx.arc(x, y, 8 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    text(String(a.n), x, y + 0.5 * px, { size: 9.5, weight: 700, color: '#ffffff', font: 'system-ui, sans-serif' });
    return { ...a, sx: x, sy: y };
  });

  // You are here
  if (player && !plain) {
    const [x, y] = project(player.x, player.z);
    const [hx, hy] = dir(player.dx, player.dz);
    const ang = Math.atan2(hy, hx);
    ctx.fillStyle = 'rgba(214,52,52,0.22)';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, 34 * px, ang - 0.5, ang + 0.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d63434'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2 * px;
    ctx.beginPath(); ctx.arc(x, y, 6.5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    text('You are here', x, y - 16 * px, { size: 11, weight: 700, color: '#b02424', font: 'system-ui, sans-serif' });
  }
  return { project, unproject, dots, px };
}
