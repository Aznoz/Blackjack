// ÚZEMNÍ VÁLKA – umělá inteligence botů (3 úrovně: Nováček, Lovec, Stín). Volá se jednou za krok světa, bot si nastaví cílový úhel jízdy.
//  Nováček dělá malé smyčky a nehlídá se. Lovec dělá střední smyčky, hlídá, jestli ho někdo nepřetne, a loví cizí stopy. Stín je k tomu opatrnější a hrabivější.
import * as K from './shared.js?v=2';
import { rnd, exposed } from './sim.js?v=2';
const { N, CELLS } = K;
const KB = 2, BW = Math.ceil(N / KB);
const CAPLEN = [0, 26, 44, 66];          // nejdelší stopa v buňkách podle úrovně
const HUNT_R = [0, 0, 16, 26];           // dosah lovu cizích stop
const LEG_A = [[0, 0], [7, 8], [12, 12], [16, 16]];   // [nejmenší, rozptyl] první strany smyčky
const LEG_B = [[0, 0], [5, 7], [9, 10], [12, 13]];    // druhé strany
const PI2 = Math.PI * 2;
const cellOf = (x, y) => (y | 0) * N + (x | 0);
const inMap = (x, y, m) => x >= m && y >= m && x < N - m && y < N - m;
const ang2 = (ax, ay, bx, by) => Math.atan2(by - ay, bx - ax);

/** Je v bodě (x, y) vlastní stopa (kromě poslední části hned za hlavou)? */
function ownTrailNear(W, p, x, y, r) {
  const b0 = Math.max(0, ((x - r) / KB) | 0), b1 = Math.min(BW - 1, ((x + r) / KB) | 0), c0 = Math.max(0, ((y - r) / KB) | 0), c1 = Math.min(BW - 1, ((y + r) / KB) | 0), lim = p.pts.length / 2 - K.SELF_SKIP - 3, r2 = r * r;
  for (let cy = c0; cy <= c1; cy++) for (let cx = b0; cx <= b1; cx++) {
    const b = W.bk[cy * BW + cx]; if (!b) continue;
    for (let i = 0; i < b.length; i += 4) if (b[i] === p.id && b[i + 1] < lim) { const dx = b[i + 2] - x, dy = b[i + 3] - y; if (dx * dx + dy * dy < r2) return true; }
  }
  return false;
}
/** Nebezpečný směr? Zeď, vlastní stopa nebo (od úrovně 2) větší soupeř venku, kam by se hlava dostala v příštích pár buňkách. */
function danger(W, p, a, lv, out) {
  const c = Math.cos(a), s = Math.sin(a);
  for (let d = 1.8; d < 6; d += 1.8) {
    const x = p.x + c * d, y = p.y + s * d;
    if (!inMap(x, y, 1.6)) return true;
    if (p.pts.length > 14 && ownTrailNear(W, p, x, y, 1.3)) return true;
    if (lv >= 2 && out && p.sp <= 0) for (const q of W.players) {
      if (q === p || !q.alive || q.sp > 0 || q.terr < p.terr || !exposed(W, q)) continue;
      const dx = q.x - x, dy = q.y - y; if (dx * dx + dy * dy < 9) return true;
    }
  }
  return false;
}
const OFFS = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6, 2.3, -2.3];
function aim(W, p, want, lv, s, out) {
  const flip = s.off < 0 ? -1 : 1;
  for (const o of OFFS) { const a = K.normAng(want + o * flip); if (!danger(W, p, a, lv, out)) { s.off = o * flip; return a; } }
  s.off = 0; return want;
}
/** Nejbližší buňka vlastního území (prohledává čtvercové obálky kolem hlavy). */
function nearOwn(W, p) {
  const cx = p.x | 0, cy = p.y | 0, own = W.own, id = p.id; let best = -1, bd = 1e9;
  const chk = (x, y) => { if (x < 0 || y < 0 || x >= N || y >= N || own[y * N + x] !== id) return; const d = (x + 0.5 - p.x) ** 2 + (y + 0.5 - p.y) ** 2; if (d < bd) { bd = d; best = y * N + x; } };
  for (let r = 1; r < N; r++) {
    for (let x = cx - r; x <= cx + r; x++) { chk(x, cy - r); chk(x, cy + r); }
    for (let y = cy - r + 1; y <= cy + r - 1; y++) { chk(cx - r, y); chk(cx + r, y); }
    if (best >= 0) return { x: (best % N) + 0.5, y: ((best / N) | 0) + 0.5, d: Math.sqrt(bd) };
  }
  return null;
}
function makePlan(W, p, s, lv) {
  const id = p.id; let best = -1e9, ba = ang2(p.x, p.y, N / 2, N / 2), bk = 0, broom = 12; const base = rnd(W) * PI2;
  for (let i = 0; i < 14; i++) {
    const a = base + i * PI2 / 14, cx = Math.cos(a), cy = Math.sin(a); let x = p.x, y = p.y, k = 0, room = 0;
    while (k < 120) { x += cx; y += cy; if (!inMap(x, y, 2)) break; if (W.own[cellOf(x, y)] !== id) break; k++; }
    if (!inMap(x, y, 2)) continue;
    const ex = x, ey = y;
    while (room < 50) { x += cx; y += cy; if (!inMap(x, y, 4)) break; room++; }
    if (room < 9) continue;
    const sc = Math.min(room, 20) * (0.6 + rnd(W)) - k * 0.7 - Math.hypot(ex - N / 2, ey - N / 2) * 0.03;
    if (sc > best) { best = sc; ba = a; bk = k; broom = room; }
  }
  s.ang = ba; s.k = bk;
  s.a = Math.max(5, Math.min(LEG_A[lv][0] + rnd(W) * LEG_A[lv][1], broom - 3));
  s.b = LEG_B[lv][0] + rnd(W) * LEG_B[lv][1]; s.side = rnd(W) < 0.5 ? 1 : -1; s.plan = true; s.n = 0;
}
/** Hráč s nejbližším bodem stopy (kvůli lovu). */
function nearestEnemyTrail(W, p, maxD) {
  let bd = maxD * maxD, bx = 0, by = 0, found = false;
  for (const q of W.players) {
    if (q === p || !q.alive || q.sp > 0 || !q.pts.length) continue;
    for (let i = 0; i < q.pts.length; i += 4) { const dx = q.pts[i] - p.x, dy = q.pts[i + 1] - p.y, d = dx * dx + dy * dy; if (d < bd) { bd = d; bx = q.pts[i]; by = q.pts[i + 1]; found = true; } }
  }
  return found ? { x: bx, y: by } : null;
}
/** Stihne mě někdo přetnout stopu dřív, než se vrátím domů? */
function threatened(W, p, lv, homeD) {
  const lim = homeD * 1.3 + 2 + (lv === 3 ? 5 : 0), lim2 = lim * lim, pts = p.pts;
  for (const q of W.players) {
    if (q === p || !q.alive) continue;
    for (let i = 0; i < pts.length; i += 12) { const dx = q.x - pts[i], dy = q.y - pts[i + 1]; if (dx * dx + dy * dy < lim2) return true; }
  }
  return false;
}

export function botThink(W, p) {
  const lv = p.level || 1;
  let s = p.bs; if (!s) s = p.bs = { mode: 'home', n: 0, plan: false, off: 0, ht: 0, ang: p.ang, a: 8, b: 6, side: 1, k: 0, w1: null, w2: null };
  const out = p.out || exposed(W, p), trailLen = p.pts.length / 2 * 0.25;
  if (!out && s.mode !== 'hunt') { if (s.mode !== 'home') { s.mode = 'home'; s.plan = false; } }
  else if (out && s.mode === 'home') {   // vyjel jsem ven po plánu: spočítám vrcholy smyčky
    const c = Math.cos(s.ang), sn = Math.sin(s.ang), px = -sn * s.side, py = c * s.side;
    s.w1 = { x: K.clamp(p.x + c * s.a, 4, N - 4), y: K.clamp(p.y + sn * s.a, 4, N - 4) };
    s.w2 = { x: K.clamp(s.w1.x + px * s.b, 4, N - 4), y: K.clamp(s.w1.y + py * s.b, 4, N - 4) };
    s.mode = 'out1'; s.n = 0; s.plan = false;
  }
  s.n++;
  let home = null;
  if (out) {
    home = nearOwn(W, p);
    if (s.mode !== 'ret') {
      if (trailLen > CAPLEN[lv] || s.n > 20 * 16) s.mode = 'ret';
      else if (lv >= 2 && home && threatened(W, p, lv, home.d)) s.mode = 'ret';
    }
  }
  // lov cizích stop (Lovec a Stín)
  if (lv >= 2 && s.mode !== 'ret' && s.mode !== 'hunt' && trailLen < CAPLEN[lv] - 10 && (out || (lv === 3 && s.n > 20 * 2))) {
    const t = nearestEnemyTrail(W, p, HUNT_R[lv] - (out ? 0 : 5)); if (t) { s.mode = 'hunt'; s.ht = 0; }
  }
  let want = p.ang, tx, ty;
  if (s.mode === 'hunt') {
    const t = nearestEnemyTrail(W, p, HUNT_R[lv] + 4);
    if (!t || ++s.ht > 20 * 7 || trailLen > CAPLEN[lv]) { s.mode = out ? 'ret' : 'home'; s.plan = false; s.n = 0; }
    else { tx = t.x; ty = t.y; }
  }
  if (s.mode === 'home') {
    if (!s.plan) makePlan(W, p, s, lv);
    want = s.ang;
  } else if (s.mode === 'out1') {
    if (Math.hypot(s.w1.x - p.x, s.w1.y - p.y) < 2.8) { s.mode = 'out2'; s.n = 0; }
    want = ang2(p.x, p.y, s.w1.x, s.w1.y);
  }
  if (s.mode === 'out2') {
    if (Math.hypot(s.w2.x - p.x, s.w2.y - p.y) < 2.8) s.mode = 'ret';
    else want = ang2(p.x, p.y, s.w2.x, s.w2.y);
  }
  if (s.mode === 'ret') { if (home) want = ang2(p.x, p.y, home.x, home.y); }
  if (s.mode === 'hunt' && tx !== undefined) want = ang2(p.x, p.y, tx, ty);
  p.tgt = aim(W, p, want, lv, s, out);
}
