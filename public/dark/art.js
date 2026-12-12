// TMA – kreslení: mapa (předrenderovaná), postavy shora, předměty, světla a tma. Vše vlastní grafika kreslená kódem.
import * as K from './shared.js?v=2';
const { TILE, MW, MH, WW, WH } = K;
const THEMES = [
  { floor: ['#1b2127', '#1e252c'], line: '#10151a', wall: '#3b4650', top: '#56636f', edge: '#0b0e11', accent: '#7ee0ff' },
  { floor: ['#241c18', '#291f1a'], line: '#140f0c', wall: '#4a3a30', top: '#6b5444', edge: '#0d0806', accent: '#ffb26b' },
  { floor: ['#17221a', '#1b271e'], line: '#0c130e', wall: '#33463a', top: '#4d6755', edge: '#070b08', accent: '#9dff8a' },
];
function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function buildMapCanvas(map, seed) {
  const c = document.createElement('canvas'); c.width = WW; c.height = WH; const g = c.getContext('2d'); const T = THEMES[map.theme % 3]; const r = mulberry(seed ^ 0xabc);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const px = x * TILE, py = y * TILE;
    g.fillStyle = T.floor[(x + y) & 1]; g.fillRect(px, py, TILE, TILE);
    g.strokeStyle = T.line; g.lineWidth = 1; g.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
    if (r() < 0.12) { g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(px + 4 + r() * 20, py + 4 + r() * 20, 6 + r() * 10, 3 + r() * 6); }
    if (r() < 0.05) { g.fillStyle = 'rgba(255,255,255,.04)'; g.beginPath(); g.arc(px + 20, py + 20, 8 + r() * 8, 0, 6.3); g.fill(); }
  }
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (!map.g[y * MW + x]) continue; const px = x * TILE, py = y * TILE;
    const below = K.solid(map, x, y + 1), side = K.solid(map, x + 1, y);
    g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(px + 5, py + 6, TILE, TILE);   // stín na podlahu
    g.fillStyle = T.wall; g.fillRect(px, py, TILE, TILE);
    g.fillStyle = T.top; g.fillRect(px, py, TILE, below ? TILE : TILE - 7);
    g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(px + 2, py + 2, TILE - 4, 3);
    if (!below) { g.fillStyle = T.edge; g.fillRect(px, py + TILE - 7, TILE, 7); g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(px, py + TILE - 10, TILE, 3); }
    if (!side) { g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(px + TILE - 3, py, 3, TILE); }
    if (!K.solid(map, x - 1, y)) { g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(px, py, 2, TILE - 7); }
    if (r() < 0.25) { g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(px + 6 + r() * 16, py + 6 + r() * 10, 8, 2); }
    if (r() < 0.1) { g.fillStyle = T.accent; g.globalAlpha = 0.5; g.fillRect(px + 8, py + 6, 3, 3); g.globalAlpha = 1; }
  }
  return c;
}
// ---------------------------------------------------------------- viditelnost (polygon světla)
export function visPoly(map, x, y, a0, a1, range, n) {
  const pts = [[x, y]];
  for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; const dx = Math.cos(a), dy = Math.sin(a); const d = K.rayWall(map, x, y, dx, dy, range); pts.push([x + dx * (d + 3), y + dy * (d + 3)]); }
  return pts;
}
function fillPoly(g, pts) { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.closePath(); g.fill(); }
/** Vyřízne do černé vrstvy světla. g má stejnou transformaci jako svět. lights: {x,y,aim,cone,amb,tint} */
export function cutLights(g, map, lights) {
  g.globalCompositeOperation = 'destination-out';
  for (const L of lights) {
    if (L.amb > 0) { const poly = visPoly(map, L.x, L.y, 0, Math.PI * 2, L.amb, 40); const gr = g.createRadialGradient(L.x, L.y, 4, L.x, L.y, L.amb); gr.addColorStop(0, `rgba(0,0,0,${L.ambA ?? 1})`); gr.addColorStop(0.6, `rgba(0,0,0,${(L.ambA ?? 1) * 0.65})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; fillPoly(g, poly); }
    if (L.cone) {
      for (const [k, al] of [[1.18, 0.55], [1, 1], [0.8, 1]]) {
        const CH = L.half || K.CONE_HALF, CR = L.range || K.CONE_RANGE;
        const poly = visPoly(map, L.x, L.y, L.aim - CH * k, L.aim + CH * k, CR * (k === 1.18 ? 1.05 : 1), 42);
        const gr = g.createRadialGradient(L.x, L.y, 10, L.x, L.y, CR); gr.addColorStop(0, `rgba(0,0,0,${al})`); gr.addColorStop(0.55, `rgba(0,0,0,${al * 0.9})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; fillPoly(g, poly);
      }
    }
  }
  g.globalCompositeOperation = 'source-over';
}
/** Barevný nádech světla (přidává se nad tmu). */
export function tintLights(g, map, lights) {
  g.globalCompositeOperation = 'lighter';
  for (const L of lights) {
    if (!L.cone || !L.tint) continue;
    const CH = L.half || K.CONE_HALF, CR = L.range || K.CONE_RANGE;
    const poly = visPoly(map, L.x, L.y, L.aim - CH, L.aim + CH, CR, 36);
    const gr = g.createRadialGradient(L.x, L.y, 10, L.x, L.y, CR); gr.addColorStop(0, hexA(L.tint, 0.16)); gr.addColorStop(1, hexA(L.tint, 0)); g.fillStyle = gr; fillPoly(g, poly);
  }
  g.globalCompositeOperation = 'source-over';
}
export function hexA(h, a) { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
// ---------------------------------------------------------------- postava
export const GUN = [[12, 4, '#3a3f46'], [20, 5, '#2a2f36'], [27, 6, '#4a3a2c'], [33, 4, '#2f3a30'],
  [15, 5, '#5a5f66'], [28, 5, '#2e3a2a'], [26, 7, '#5a4630'], [42, 4, '#262c33'], [30, 9, '#3a3436'], [26, 8, '#6a3a22']];
export function drawPlayer(g, P) {
  const [body, trim] = P.c; const a = P.aim;
  g.save(); g.translate(P.x, P.y);
  g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.ellipse(2, 4, 16, 13, 0, 0, 6.3); g.fill();
  g.rotate(a);
  const ph = P.walk || 0, sw = Math.sin(ph) * 7;
  g.fillStyle = '#16181b'; g.beginPath(); g.ellipse(sw, -6, 6.5, 4, 0, 0, 6.3); g.fill(); g.beginPath(); g.ellipse(-sw, 6, 6.5, 4, 0, 0, 6.3); g.fill();
  g.fillStyle = body; g.beginPath(); g.ellipse(-1, 0, 10.5, 15, 0, 0, 6.3); g.fill();
  g.fillStyle = trim; g.fillRect(-6, -14.5, 4, 29); g.globalAlpha = 0.5; g.fillRect(-1, -14, 2, 28); g.globalAlpha = 1;
  const [gl, gt, gc] = GUN[P.w || 0];
  g.strokeStyle = body; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, -11); g.lineTo(11, -3); g.moveTo(0, 11); g.lineTo(11, 3); g.stroke();
  g.fillStyle = gc; g.fillRect(8, -gt / 2, gl, gt); g.fillStyle = '#0c0d0f'; g.fillRect(8 + gl - 4, -gt / 2 - 0.5, 4, gt + 1);
  if (P.w === 3 || P.w === 7) { g.fillStyle = '#111'; g.fillRect(16, -gt / 2 - 3, 8, 3); }
  if (P.w === 8) { g.fillStyle = '#15181b'; g.fillRect(12, -gt / 2 - 2, gl - 6, 2); g.fillRect(12, gt / 2, gl - 6, 2); }
  if (P.w === 9) { g.fillStyle = '#ff9a3a'; g.beginPath(); g.arc(8 + gl, 0, 2.4, 0, 6.3); g.fill(); }
  g.fillStyle = '#d9b08c'; g.beginPath(); g.arc(11, -3, 3, 0, 6.3); g.arc(11, 3, 3, 0, 6.3); g.fill();
  g.fillStyle = trim; g.beginPath(); g.arc(0, 0, 8.5, 0, 6.3); g.fill();
  g.fillStyle = body; g.beginPath(); g.arc(-1, 0, 7, 0, 6.3); g.fill();
  g.fillStyle = 'rgba(10,12,14,.9)'; g.beginPath(); g.ellipse(4.5, 0, 3, 6, 0, 0, 6.3); g.fill();
  if (P.light) { g.fillStyle = P.c[2]; g.beginPath(); g.arc(8 + gl * 0.55, 0, 2.2, 0, 6.3); g.fill(); }
  g.restore();
  if (P.inv) { g.save(); g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 2; g.setLineDash([5, 5]); g.beginPath(); g.arc(P.x, P.y, 21, (P.t || 0) * 2, (P.t || 0) * 2 + 6.3); g.stroke(); g.restore(); }
}
export function drawCorpse(g, x, y, c, age) { g.save(); g.globalAlpha = Math.max(0, 1 - age / 9000); g.fillStyle = 'rgba(110,10,10,.7)'; g.beginPath(); g.ellipse(x, y, 20, 15, age % 3, 0, 6.3); g.fill(); g.fillStyle = c[0]; g.beginPath(); g.ellipse(x, y, 11, 8, 0.6, 0, 6.3); g.fill(); g.fillStyle = c[1]; g.beginPath(); g.arc(x + 5, y - 2, 5, 0, 6.3); g.fill(); g.restore(); }
// ---------------------------------------------------------------- předměty, efekty
export function drawPickup(g, kind, t, on, glow) {
  g.save(); const bob = Math.sin(t * 0.004) * 2;
  if (!on) { g.globalAlpha = 0.25; }
  g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.ellipse(2, 8, 13, 6, 0, 0, 6.3); g.fill(); g.translate(0, bob);
  if (kind === 0) { g.fillStyle = '#e8e8e8'; g.fillRect(-11, -11, 22, 22); g.fillStyle = '#d11f2d'; g.fillRect(-3.5, -8, 7, 16); g.fillRect(-8, -3.5, 16, 7); }
  else { const [gl, gt, gc] = GUN[kind]; g.rotate(-0.4); g.fillStyle = '#1c1f23'; g.fillRect(-gl / 2 - 3, -gt / 2 - 3, gl + 6, gt + 6); g.fillStyle = gc; g.fillRect(-gl / 2, -gt / 2, gl, gt); g.fillStyle = '#c9ced4'; g.fillRect(-gl / 2, -1, gl, 2); g.fillStyle = '#8a929c'; g.fillRect(-gl / 2 + 3, gt / 2, 6, 7); }
  g.restore();
  if (glow && on) { g.save(); g.globalCompositeOperation = 'lighter'; const gr = g.createRadialGradient(0, 0, 2, 0, 0, 34); const col = kind === 0 ? '#ff4a5a' : '#ffd24a'; gr.addColorStop(0, hexA(col, 0.35 + Math.sin(t * 0.005) * 0.1)); gr.addColorStop(1, hexA(col, 0)); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 34, 0, 6.3); g.fill(); g.restore(); }
}
export function drawTracer(g, e, k, color) {
  g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
  const [x0, y0, x1, y1] = e; const a = 1 - k; const hx = x0 + (x1 - x0) * Math.min(1, k * 2.2 + 0.25), hy = y0 + (y1 - y0) * Math.min(1, k * 2.2 + 0.25), tx = x0 + (x1 - x0) * Math.max(0, k * 2.2 - 0.35), ty = y0 + (y1 - y0) * Math.max(0, k * 2.2 - 0.35);
  g.strokeStyle = hexA(color, 0.9 * a); g.lineWidth = 2.2; g.beginPath(); g.moveTo(tx, ty); g.lineTo(hx, hy); g.stroke();
  g.strokeStyle = `rgba(255,255,255,${a})`; g.lineWidth = 1; g.beginPath(); g.moveTo(tx, ty); g.lineTo(hx, hy); g.stroke(); g.restore();
}
export function drawSpark(g, x, y, k, blood) {
  g.save(); g.globalCompositeOperation = blood ? 'source-over' : 'lighter'; const n = 7;
  for (let i = 0; i < n; i++) { const a = i * 0.9 + x, d = 4 + k * (blood ? 22 : 16) * (0.6 + (i % 3) * 0.25); g.fillStyle = blood ? `rgba(170,15,20,${1 - k})` : `rgba(255,220,140,${1 - k})`; g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, blood ? 2.8 * (1 - k) + 0.6 : 1.6 * (1 - k) + 0.4, 0, 6.3); g.fill(); }
  g.restore();
}
export const SKIN_COLORS = (id) => (K.skinOf(id) || K.SKINS[0]).c;
