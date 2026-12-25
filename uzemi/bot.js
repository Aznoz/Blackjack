// ÚZEMNÍ VÁLKA – umělá inteligence botů (3 úrovně: Nováček, Lovec, Stín). Volá se před každým krokem bota o jednu buňku.
//  Nováček dělá malé smyčky a nehlídá se. Lovec dělá střední smyčky, hlídá, jestli ho někdo nepřetne, a loví cizí stopy. Stín je k tomu opatrnější a hrabivější.
import * as K from './shared.js?v=1';
import { rnd } from './sim.js?v=1';
const { N, CELLS, DX, DY } = K;
const CAP = [0, 14, 24, 36];          // nejdelší stopa podle úrovně
const HUNT_R = [0, 0, 7, 12];         // dosah lovu cizích stop

const inb = (x, y) => x >= 0 && y >= 0 && x < N && y < N;
const man = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);

function okDir(W, p, d, strict) {
  if (d === ((p.dir + 2) & 3)) return false;
  const nx = p.x + DX[d], ny = p.y + DY[d]; if (!inb(nx, ny)) return false;
  const c = ny * N + nx; if (W.tr[c] === p.id) return false;
  if (strict && W.own[c] !== p.id) for (const q of W.players) {
    if (q === p || !q.alive || q.sp > 0 || W.own[q.y * N + q.x] === q.id) continue;
    if (man(q.x, q.y, nx, ny) <= 1 && q.terr >= p.terr) return false;   // čelní srážka s větším
  }
  return true;
}
/** Nejkratší cesta zpátky na vlastní území (bez vlastní stopy). */
function pathHome(W, p) {
  const st = ++W.stamp, mark = W.mark, bd = W._bd || (W._bd = new Uint8Array(CELLS)), dist = W._bdist || (W._bdist = new Uint16Array(CELLS)), q = W._bq || (W._bq = new Int32Array(CELLS));
  const s0 = p.y * N + p.x, rev = (p.dir + 2) & 3; let h = 0, t = 0; mark[s0] = st; dist[s0] = 0; q[t++] = s0;
  while (h < t && t < 3200) {
    const c = q[h++], x = c % N, y = (c / N) | 0;
    for (let d = 0; d < 4; d++) {
      if (c === s0 && d === rev) continue;
      const nx = x + DX[d], ny = y + DY[d]; if (!inb(nx, ny)) continue;
      const nc = ny * N + nx; if (mark[nc] === st || W.tr[nc] === p.id) continue;
      mark[nc] = st; bd[nc] = c === s0 ? d : bd[c]; dist[nc] = dist[c] + 1;
      if (W.own[nc] === p.id) return { dir: bd[nc], len: dist[nc] };
      q[t++] = nc;
    }
  }
  return null;
}
/** Vybere nejlepší bezpečný směr: přednostně want, potom boční, potom cokoli. */
function pick(W, p, want, lv, tx, ty) {
  const cand = [want];
  const a = (want + 1) & 3, b = (want + 3) & 3;
  if (tx !== undefined) { const da = man(p.x + DX[a], p.y + DY[a], tx, ty), db = man(p.x + DX[b], p.y + DY[b], tx, ty); cand.push(da <= db ? a : b, da <= db ? b : a); }
  else if (rnd(W) < 0.5) cand.push(a, b); else cand.push(b, a);
  for (const strict of lv >= 2 ? [true, false] : [false]) for (const d of cand) if (okDir(W, p, d, strict)) return d;
  for (let d = 0; d < 4; d++) if (okDir(W, p, d, false)) return d;
  return p.dir;
}
function makePlan(W, p, s, lv) {
  const own = W.own; let best = -1e9, bd = -1, bk = 0, bRoom = 0;
  for (let d = 0; d < 4; d++) {
    if (d === ((p.dir + 2) & 3)) continue;
    let x = p.x, y = p.y, k = 0;
    while (inb(x + DX[d], y + DY[d]) && own[(y + DY[d]) * N + x + DX[d]] === p.id && k < 70) { x += DX[d]; y += DY[d]; k++; }
    let room = 0; { let xx = x, yy = y; while (inb(xx + DX[d], yy + DY[d]) && room < 40) { xx += DX[d]; yy += DY[d]; room++; } }
    if (room < 3) continue;
    const cx = x + DX[d] * Math.min(room, 6), cy = y + DY[d] * Math.min(room, 6);
    const sc = Math.min(room, 14) * (0.5 + rnd(W)) - k * 0.9 - man(cx, cy, N / 2, N / 2) * 0.05;
    if (sc > best) { best = sc; bd = d; bk = k; bRoom = room; }
  }
  if (bd < 0) bd = pick(W, p, p.dir, lv);
  const lo = [0, 2, 3, 4][lv], span = [0, 3, 5, 7][lv];
  s.d = bd; s.a = Math.max(2, Math.min(lo + Math.floor(rnd(W) * span), bRoom - 1 || 2)); s.b = lo + Math.floor(rnd(W) * (span + 1)); s.side = rnd(W) < 0.5 ? 1 : -1; s.plan = true; s.n = 0; s.k = bk;
  // boční směr vybereme podle místa po stranách
  const sd = (s.d + (s.side > 0 ? 1 : 3)) & 3, sd2 = (s.d + (s.side > 0 ? 3 : 1)) & 3;
  const roomOf = (dd) => { let xx = p.x + DX[s.d] * (bk + 1), yy = p.y + DY[s.d] * (bk + 1), r = 0; while (inb(xx + DX[dd], yy + DY[dd]) && r < 20) { xx += DX[dd]; yy += DY[dd]; r++; } return r; };
  if (roomOf(sd) < s.b && roomOf(sd2) > roomOf(sd)) s.side = -s.side;
}

export function botThink(W, p) {
  const lv = p.level || 1, id = p.id; let s = p.bs; if (!s) s = p.bs = { mode: 'home', d: p.dir, a: 3, b: 3, side: 1, n: 0, plan: false, ht: 0 };
  const exposed = p.trail.length > 0 || W.own[p.y * N + p.x] !== id;
  let want = p.dir, tx, ty;
  if (!exposed) { s.mode = 'home'; } else if (s.mode === 'home') { if (s.plan) { s.mode = 'out1'; s.n = 1; } else s.mode = 'ret'; s.plan = false; }

  let home = null;
  if (exposed) {
    home = pathHome(W, p);
    if (lv >= 2 && s.mode !== 'ret') {   // hlídání: stihne mě někdo přetnout stopu dřív, než se vrátím?
      let md = 1e9; for (const q of W.players) { if (q === p || !q.alive) continue; for (const c of p.trail) { const d = man(q.x, q.y, c % N, (c / N) | 0); if (d < md) md = d; } }
      if (home && md <= home.len + (lv === 3 ? 3 : 1)) s.mode = 'ret';
    }
    if (p.trail.length > CAP[lv]) s.mode = 'ret';
  }
  // lov cizích stop (Lovec a Stín)
  if (lv >= 2 && (s.mode === 'out1' || s.mode === 'out2' || s.mode === 'hunt' || (s.mode === 'home' && lv === 3)) && p.trail.length < CAP[lv] - 4) {
    let bt = -1, bdst = HUNT_R[lv] + (s.mode === 'home' ? -4 : 0);
    for (const q of W.players) { if (q === p || !q.alive || q.sp > 0 || !q.trail.length) continue; for (const c of q.trail) { const d = man(p.x, p.y, c % N, (c / N) | 0); if (d < bdst) { bdst = d; bt = c; } } }
    if (bt >= 0 && (s.mode !== 'hunt' || s.ht < 30)) { if (s.mode !== 'hunt') { s.mode = 'hunt'; s.ht = 0; } s.ht++; tx = bt % N; ty = (bt / N) | 0; }
    else if (s.mode === 'hunt') { s.mode = exposed ? 'ret' : 'home'; }
  }

  if (s.mode === 'hunt' && tx === undefined) s.mode = exposed ? 'ret' : 'home';
  if (s.mode === 'home') {
    if (!s.plan) makePlan(W, p, s, lv);
    want = s.d;
  } else if (s.mode === 'out1') {
    if (s.n >= s.a) { s.mode = 'out2'; s.n = 0; want = (s.d + (s.side > 0 ? 1 : 3)) & 3; } else want = s.d;
    s.n++;
  } else if (s.mode === 'out2') {
    if (s.n >= s.b) { s.mode = 'ret'; } else { want = (s.d + (s.side > 0 ? 1 : 3)) & 3; s.n++; }
  }
  if (s.mode === 'hunt' && tx !== undefined) {
    const dx = tx - p.x, dy = ty - p.y;
    want = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
    if (dx === 0) want = dy > 0 ? 2 : 0; else if (dy === 0) want = dx > 0 ? 1 : 3;
  }
  if (s.mode === 'ret') { if (home) want = home.dir; else if (exposed) want = p.dir; }
  const d = pick(W, p, want, lv, tx, ty);
  p.q.length = 0; if (d !== p.dir) p.q.push(d);
}
