// ŽRAVÉ KOULE – simulace světa (server ji řídí 30× za sekundu; v sólo hře běží stejný kód v prohlížeči).
import * as K from './shared.js?v=1';
import { TPS, WORLD, MAXC, TR, radius, speedOf, clamp } from './shared.js?v=1';

const GRID = 160, GW = Math.ceil(WORLD / GRID) + 1;
const gkey = (x, y) => Math.floor(clamp(x, 0, WORLD) / GRID) + Math.floor(clamp(y, 0, WORLD) / GRID) * GW;

export function rnd(W) { let t = (W.rs += 0x6d2b79f5) >>> 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const rr = (W, a, b) => a + (b - a) * rnd(W);

export function createWorld(o = {}) {
  const W = { tk: 0, rs: ((o.seed ?? Math.random() * 2 ** 31) >>> 0) || 1, nid: 1, players: [], byId: new Map(), cells: [], pel: [], vir: [], ej: [], ev: [], grid: new Map(), bots: o.bots !== false, target: o.target || K.TARGET_POP, level: o.level || 0, botFn: o.botFn || null, lb: [], nameN: 0 };
  while (W.pel.length < K.PEL_N) addPellet(W);
  for (let i = 0; i < K.VIR_N; i++) addVirus(W);
  return W;
}
function addPellet(W) { W.pel.push({ x: rr(W, 20, WORLD - 20), y: rr(W, 20, WORLD - 20), c: Math.floor(rnd(W) * 12) }); }
function addVirus(W, x, y, vx = 0, vy = 0) {
  if (x === undefined) { for (let t = 0; t < 12; t++) { x = rr(W, 200, WORLD - 200); y = rr(W, 200, WORLD - 200); if (!W.cells.some((c) => Math.hypot(c.x - x, c.y - y) < 400)) break; } }
  W.vir.push({ id: W.nid++, x, y, m: K.VIR_M, feed: 0, vx, vy, dead: 0 });
}

export const totalMass = (p) => { let s = 0; for (const c of p.cells) s += c.m; return s; };
export function center(p) { let sx = 0, sy = 0, sm = 0; for (const c of p.cells) { sx += c.x * c.m; sy += c.y * c.m; sm += c.m; } return sm ? [sx / sm, sy / sm] : null; }

export function addPlayer(W, { name, trait, bot = 0, hue, level = 0 }) {
  const p = { id: W.nid++, name: String(name || 'Hráč').slice(0, 16), trait: clamp(trait | 0, 0, K.TRAITS.length - 1), hue: hue ?? Math.floor(rnd(W) * 12), bot, level, alive: false, cells: [], ang: 0, pow: 0, cd: 0, dash: 0, shield: 0, ghost: 0, mag: 0, slow: 0, aura: 0, sp: 0, peak: 0, kills: 0, deadAt: 0, born: 0, joined: W.tk, view: [900, 560], known: null, bt: null, cam: null, mass: 0 };
  W.players.push(p); W.byId.set(p.id, p); spawn(W, p); return p;
}
export function removePlayer(W, id) {
  const p = W.byId.get(id); if (!p) return;
  for (const c of p.cells) c.dead = 1; p.cells = []; W.cells = W.cells.filter((c) => !c.dead);
  W.players = W.players.filter((q) => q !== p); W.byId.delete(id);
}
export function spawn(W, p, trait) {
  if (trait !== undefined) p.trait = clamp(trait | 0, 0, K.TRAITS.length - 1);
  let bx = 0, by = 0, bd = -1;
  for (let t = 0; t < 16; t++) { const x = rr(W, 250, WORLD - 250), y = rr(W, 250, WORLD - 250); let d = 1e9; for (const c of W.cells) { const dd = Math.hypot(c.x - x, c.y - y) - radius(c.m); if (dd < d) d = dd; } if (d > bd) { bd = d; bx = x; by = y; } }
  const m = K.START_M * (p.trait === TR.tank ? 1.35 : 1);
  const c = { id: W.nid++, o: p.id, x: bx, y: by, m, vx: 0, vy: 0, mt: 0, dead: 0 };
  p.cells = [c]; W.cells.push(c); p.alive = true; p.cd = Math.round(TPS * 3); p.dash = p.shield = p.ghost = p.mag = p.slow = 0; p.sp = TPS * 2.5; p.born = W.tk; p.peak = m; p.mass = m; p.kills = 0; p.known = null;
}

// ---------------------------------------------------------------- akce hráče
export function setInput(p, ang, pow) { if (Number.isFinite(ang)) p.ang = ang; if (Number.isFinite(pow)) p.pow = clamp(pow, 0, 1); }
export function split(W, p, ang) {
  if (!p.alive) return; const a = ang ?? p.ang; const list = [...p.cells].sort((x, y) => y.m - x.m);
  for (const c of list) {
    if (p.cells.length >= MAXC) break; if (c.m < K.SPLIT_MIN) continue;
    c.m /= 2; const n = { id: W.nid++, o: p.id, x: c.x + Math.cos(a) * 4, y: c.y + Math.sin(a) * 4, m: c.m, vx: Math.cos(a) * 900, vy: Math.sin(a) * 900, mt: 0, dead: 0 };
    c.mt = n.mt = K.mergeTicks(c.m * 2, p.trait === TR.burst); p.cells.push(n); W.cells.push(n);
  }
}
export function eject(W, p, ang) {
  if (!p.alive || W.ej.length > 500) return; const a0 = ang ?? p.ang;
  for (const c of p.cells) {
    if (c.m < K.EJECT_MIN) continue; const a = a0 + (rnd(W) - 0.5) * 0.1; c.m -= K.EJECT_COST; const r = radius(c.m);
    W.ej.push({ id: W.nid++, o: p.id, x: c.x + Math.cos(a) * (r + 6), y: c.y + Math.sin(a) * (r + 6), vx: Math.cos(a) * 900, vy: Math.sin(a) * 900, k: 0, age: 0, dead: 0 });
  }
}
function fx(W, kind, x, y, pid, extra) { W.ev.push(['fx', kind, Math.round(x), Math.round(y), pid, extra || 0]); }
/** Schopnost podle traitu. Vrací true, když se použila. */
export function ability(W, p) {
  if (!p.alive || p.cd > 0 || !p.cells.length) return false; const T = K.TRAITS[p.trait]; const big = p.cells.reduce((a, c) => (c.m > a.m ? c : a), p.cells[0]);
  const near = (c, R) => { const out = []; for (const o of W.cells) if (o.o !== p.id && !o.dead && Math.hypot(o.x - c.x, o.y - c.y) < R + radius(o.m)) out.push(o); return out; };
  switch (T.id) {
    case 'dash': p.dash = Math.round(TPS * 0.7); for (const c of p.cells) c.m = Math.max(10, c.m * 0.96); fx(W, 'dash', big.x, big.y, p.id); break;
    case 'tank': p.shield = Math.round(TPS * 3.5); fx(W, 'shield', big.x, big.y, p.id); break;
    case 'toxic': { if (big.m < 24) return false; big.m *= 0.92; for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + rnd(W) * 0.5, r = radius(big.m); W.ej.push({ id: W.nid++, o: p.id, x: big.x + Math.cos(a) * (r + 6), y: big.y + Math.sin(a) * (r + 6), vx: Math.cos(a) * 760, vy: Math.sin(a) * 760, k: 1, age: 0, dead: 0 }); } fx(W, 'toxic', big.x, big.y, p.id); break; }
    case 'magnet': p.mag = Math.round(TPS * 1.5); fx(W, 'magnet', big.x, big.y, p.id); break;
    case 'ghost': p.ghost = Math.round(TPS * 4); fx(W, 'ghost', big.x, big.y, p.id); break;
    case 'frost': { const hit = new Set(); for (const c of p.cells) for (const o of near(c, 380)) hit.add(o.o); for (const id of hit) { const q = W.byId.get(id); if (q) q.slow = Math.round(TPS * 2.5); } fx(W, 'frost', big.x, big.y, p.id, 380); break; }
    case 'vamp': { let got = 0; const seen = new Set(); for (const c of p.cells) for (const o of near(c, 300)) { if (seen.has(o.id)) continue; seen.add(o.id); const q = W.byId.get(o.o); if (q && (q.sp > 0 || q.shield > 0)) continue; const t = Math.max(0, Math.min(o.m * 0.08, o.m - 10)); o.m -= t; got += t; } big.m += got / 2; fx(W, 'vamp', big.x, big.y, p.id, 300); break; }
    case 'burst': {
      for (const c of [...p.cells]) { if (c.m < K.SPLIT_MIN || p.cells.length >= MAXC) continue; const n = Math.min(3, MAXC - p.cells.length), piece = c.m / (n + 1), a0 = rnd(W) * 6.28; c.m = piece; c.mt = K.mergeTicks(piece * 4, 1);
        for (let k = 0; k < n; k++) { const a = a0 + (k / n) * Math.PI * 2; const nc = { id: W.nid++, o: p.id, x: c.x, y: c.y, m: piece, vx: Math.cos(a) * 780, vy: Math.sin(a) * 780, mt: c.mt, dead: 0 }; p.cells.push(nc); W.cells.push(nc); } }
      fx(W, 'burst', big.x, big.y, p.id); break; }
  }
  p.cd = Math.round(TPS * T.cd); return true;
}

// ---------------------------------------------------------------- krok světa
const ratioOf = (p) => (p.trait === TR.tank ? 1.45 : K.EAT_RATIO);
function pulls(W, p, c, r) {   // magnet: tahá jídlo ke středu buňky
  const act = p.mag > 0, range = act ? 520 : r + 110, v = (act ? 900 : 150) / TPS; if (!act && p.trait !== TR.magnet) return;
  for (const q of W.pel) { const dx = c.x - q.x, dy = c.y - q.y, d = Math.hypot(dx, dy); if (d < range && d > 1) { const s = Math.min(v, d); q.x += (dx / d) * s; q.y += (dy / d) * s; } }
  if (act) for (const e of W.ej) { if (e.k) continue; const dx = c.x - e.x, dy = c.y - e.y, d = Math.hypot(dx, dy); if (d < range && d > 1) { const s = Math.min(v, d); e.x += (dx / d) * s; e.y += (dy / d) * s; } }
}
function popVirus(W, p, c, v) {
  const total = c.m + v.m, room = MAXC - p.cells.length, n = Math.min(room, 8, Math.floor(total / 20) - 1); v.dead = 1;
  if (n < 1) { c.m = total; return; }
  const piece = total / (n + 1); c.m = piece; const a0 = rnd(W) * 6.28; c.mt = K.mergeTicks(piece * 3, p.trait === TR.burst);
  for (let k = 0; k < n; k++) { const a = a0 + (k / n) * Math.PI * 2; const nc = { id: W.nid++, o: p.id, x: c.x, y: c.y, m: piece, vx: Math.cos(a) * 700, vy: Math.sin(a) * 700, mt: c.mt, dead: 0 }; p.cells.push(nc); W.cells.push(nc); }
  W.ev.push(['pop', Math.round(c.x), Math.round(c.y)]);
}

export function step(W) {
  W.tk++; const dt = 1 / TPS, P = W.players;
  // boti přemýšlejí, doplňují se a oživují
  if (W.bots && W.botFn) { for (const p of P) if (p.bot) { if (!p.alive) { if (W.tk - p.deadAt > 75) spawn(W, p, Math.floor(rnd(W) * K.TRAITS.length)); } else if ((W.tk + p.id) % 3 === 0) W.botFn(W, p); } if (W.tk % 45 === 0) fillBots(W); }
  for (const p of P) { if (p.cd > 0) p.cd--; if (p.dash > 0) p.dash--; if (p.shield > 0) p.shield--; if (p.ghost > 0) p.ghost--; if (p.mag > 0) p.mag--; if (p.slow > 0) p.slow--; if (p.sp > 0) p.sp--; p.aura = 0; }
  // mrazivá aura Mrazu
  for (const p of P) if (p.alive && p.trait === TR.frost) for (const c of p.cells) { const R = radius(c.m) + 220; for (const o of W.cells) if (o.o !== p.id && Math.hypot(o.x - c.x, o.y - c.y) < R + radius(o.m)) { const q = W.byId.get(o.o); if (q) q.aura = 1; } }
  // pohyb buněk
  for (const p of P) {
    if (!p.alive) continue; const mul = (p.trait === TR.dash ? 1.08 : p.trait === TR.tank ? 0.92 : 1) * (p.shield > 0 ? 0.7 : 1) * (p.slow > 0 ? 0.45 : p.aura ? 0.9 : 1);
    const ctr = p.cells.length > 1 ? center(p) : null, tgx = (ctr ? ctr[0] : 0) + Math.cos(p.ang) * 700, tgy = (ctr ? ctr[1] : 0) + Math.sin(p.ang) * 700;
    for (const c of p.cells) {
      const r = radius(c.m), sp = speedOf(c.m) * mul * (p.dash > 0 ? 3.4 : 1), pw = p.dash > 0 ? 1 : p.pow;
      let dx = Math.cos(p.ang), dy = Math.sin(p.ang);
      if (ctr) { const ex = tgx - c.x, ey = tgy - c.y, el = Math.hypot(ex, ey) || 1; dx = ex / el; dy = ey / el; }   // víc buněk: každá míří na společný cíl, takže se k sobě přibližují
      let mx = dx * pw, my = dy * pw;
      if (ctr && c.mt <= 0) { const gx = ctr[0] - c.x, gy = ctr[1] - c.y, gl = Math.hypot(gx, gy); if (gl > 4) { mx += (gx / gl) * 0.5; my += (gy / gl) * 0.5; } }   // po uplynutí času se sbíhají
      c.x += mx * sp * dt + c.vx * dt; c.y += my * sp * dt + c.vy * dt; c.vx *= 0.9; c.vy *= 0.9; if (c.mt > 0) c.mt--;
      c.x = clamp(c.x, r * 0.5, WORLD - r * 0.5); c.y = clamp(c.y, r * 0.5, WORLD - r * 0.5);
      if (c.m > 40) c.m -= c.m * 0.0035 * (p.trait === TR.ghost ? 0.6 : p.trait === TR.vamp ? 1.25 : 1) * dt;
    }
    // vlastní buňky se odtlačují, a když doběhne čas, slijí se
    const cs = p.cells;
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i], b = cs[j]; if (a.dead || b.dead) continue; const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, ra = radius(a.m), rb = radius(b.m);
      if (a.mt <= 0 && b.mt <= 0) { if (d < Math.max(ra, rb) * 0.85) { const big = a.m >= b.m ? a : b, sm = big === a ? b : a; big.m += sm.m; sm.dead = 1; } }
      else if (d < ra + rb) { const push = (ra + rb - d) * 0.5, tot = a.m + b.m; a.x -= (dx / d) * push * (b.m / tot) * 1.6; a.y -= (dy / d) * push * (b.m / tot) * 1.6; b.x += (dx / d) * push * (a.m / tot) * 1.6; b.y += (dy / d) * push * (a.m / tot) * 1.6; }
    }
    p.cells = cs.filter((c) => !c.dead);
  }
  W.cells = W.cells.filter((c) => !c.dead);
  // vystřelená hmota a viry se pohybují
  for (const e of W.ej) { e.x = clamp(e.x + e.vx * dt, 5, WORLD - 5); e.y = clamp(e.y + e.vy * dt, 5, WORLD - 5); e.vx *= 0.9; e.vy *= 0.9; e.age++; if (e.k && e.age > TPS * 20) e.dead = 1; }
  for (const v of W.vir) { if (v.vx || v.vy) { v.x = clamp(v.x + v.vx * dt, 60, WORLD - 60); v.y = clamp(v.y + v.vy * dt, 60, WORLD - 60); v.vx *= 0.9; v.vy *= 0.9; if (Math.abs(v.vx) < 3) v.vx = v.vy = 0; } }
  for (const e of W.ej) { if (e.k || e.dead) continue; for (const v of W.vir) { if (v.dead) continue; if (Math.hypot(e.x - v.x, e.y - v.y) < radius(v.m) + 8) { e.dead = 1; v.feed++; if (v.feed >= 7) { v.feed = 0; if (W.vir.length < K.VIR_MAX) { const l = Math.hypot(e.vx, e.vy) || 1; addVirus(W, v.x, v.y, (e.vx / l) * 800 || 0, (e.vy / l) * 800 || 0); } } break; } } }
  // jídlo: mřížka a pohlcování
  for (const p of P) if (p.alive) for (const c of p.cells) pulls(W, p, c, radius(c.m));
  W.grid.clear(); for (let i = 0; i < W.pel.length; i++) { const k = gkey(W.pel[i].x, W.pel[i].y); let a = W.grid.get(k); if (!a) W.grid.set(k, (a = [])); a.push(i); }
  const eaten = new Set();
  for (const c of W.cells) {
    const r = radius(c.m); const g0 = Math.floor(clamp(c.x - r, 0, WORLD) / GRID), g1 = Math.floor(clamp(c.x + r, 0, WORLD) / GRID), h0 = Math.floor(clamp(c.y - r, 0, WORLD) / GRID), h1 = Math.floor(clamp(c.y + r, 0, WORLD) / GRID);
    for (let gx = g0; gx <= g1; gx++) for (let gy = h0; gy <= h1; gy++) { const a = W.grid.get(gx + gy * GW); if (!a) continue; for (const i of a) { if (eaten.has(i)) continue; const q = W.pel[i]; if (Math.hypot(q.x - c.x, q.y - c.y) < r + 2) { eaten.add(i); c.m += 1; } } }
  }
  if (eaten.size) { W.pel = W.pel.filter((_, i) => !eaten.has(i)); }
  for (let n = 0; n < 12 && W.pel.length < K.PEL_N; n++) addPellet(W);
  for (const c of W.cells) {
    const p = W.byId.get(c.o), r = radius(c.m);
    for (const e of W.ej) { if (e.dead) continue; const d = Math.hypot(e.x - c.x, e.y - c.y); if (d > r) continue;
      if (e.k) { if (e.o === c.o || e.age < 6) continue; e.dead = 1; c.m = Math.max(10, c.m * 0.88); W.ev.push(['poison', Math.round(c.x), Math.round(c.y)]); }
      else { if (e.o === c.o && e.age < 14) continue; e.dead = 1; c.m += K.EJECT_GAIN; } }
    if (!p) continue;
    for (const v of W.vir) { if (v.dead || c.dead) continue; const R = radius(v.m); if (c.m > v.m * 1.33 && Math.hypot(v.x - c.x, v.y - c.y) < r - R * 0.4) popVirus(W, p, c, v); }
  }
  // buňky žerou jiné buňky
  const cs = W.cells;
  for (let i = 0; i < cs.length; i++) {
    const a = cs[i]; if (a.dead) continue;
    for (let j = i + 1; j < cs.length; j++) {
      const b = cs[j]; if (b.dead || a.dead || a.o === b.o) continue; const big = a.m >= b.m ? a : b, sm = big === a ? b : a, rb = radius(big.m), rs = radius(sm.m);
      const d = Math.hypot(big.x - sm.x, big.y - sm.y); if (d > rb - rs * 0.4) continue;
      const pb = W.byId.get(big.o), ps = W.byId.get(sm.o); if (!pb || !ps) continue;
      if (big.m < sm.m * ratioOf(ps) || ps.shield > 0 || ps.sp > 0 || pb.ghost > 0) continue;
      let gain = sm.m * (pb.trait === TR.vamp ? 1.25 : 1); if (ps.trait === TR.toxic) gain *= 0.7;
      big.m += gain; sm.dead = 1; W.ev.push(['eat', sm.id, big.id, Math.round(sm.x), Math.round(sm.y), ps.id, pb.id]);
    }
  }
  W.cells = W.cells.filter((c) => !c.dead); W.ej = W.ej.filter((e) => !e.dead); W.vir = W.vir.filter((v) => !v.dead);
  for (const p of P) {
    if (!p.alive) continue; const before = p.cells.length; p.cells = p.cells.filter((c) => !c.dead);
    if (!p.cells.length && before) { p.alive = false; p.deadAt = W.tk; p.mass = 0; const killer = W.ev.slice().reverse().find((e) => e[0] === 'eat' && e[5] === p.id); const kp = killer ? W.byId.get(killer[6]) : null; if (kp) kp.kills++; W.ev.push(['kill', kp ? kp.id : 0, p.id, Math.round(p.peak)]); }
    else { p.mass = totalMass(p); if (p.mass > p.peak) p.peak = p.mass; }
  }
  while (W.vir.length < K.VIR_N && W.tk % 30 === 0) addVirus(W);
  if (W.tk % 15 === 0) { W.lb = P.filter((p) => p.alive).map((p) => [p.id, p.name, Math.round(p.mass)]).sort((a, b) => b[2] - a[2]).slice(0, 10); }
}

/** Boti doplňují počet na cílovou hodnotu: víc lidí = míň botů. */
export function fillBots(W) {
  if (!W.bots) return; const humans = W.players.filter((p) => !p.bot).length, bots = W.players.filter((p) => p.bot); const want = Math.max(0, W.target - humans);
  while (bots.length < want) { const used = new Set(W.players.map((p) => p.name)); let nm; for (let i = 0; i < 30; i++) { nm = K.BOT_NAMES[Math.floor(rnd(W) * K.BOT_NAMES.length)]; if (!used.has(nm)) break; } if (used.has(nm)) nm += ++W.nameN; const lv = W.level || 1 + Math.floor(rnd(W) * 3); bots.push(addPlayer(W, { name: nm, trait: Math.floor(rnd(W) * K.TRAITS.length), bot: lv, level: lv })); }
  while (bots.length > want) { bots.sort((a, b) => (a.alive ? a.mass : 0) - (b.alive ? b.mass : 0)); removePlayer(W, bots.shift().id); }
}

// ---------------------------------------------------------------- snímek pro jednoho hráče (jen to, co vidí)
const r1 = (v) => Math.round(v * 10) / 10;
export function viewFor(W, p, evAll = true) {
  const ct = p.alive ? center(p) : null; let cx, cy;
  if (ct) { [cx, cy] = ct; p.cam = [cx, cy]; } else { const lead = W.players.filter((q) => q.alive).sort((a, b) => b.mass - a.mass)[0]; const lc = lead ? center(lead) : null; [cx, cy] = lc || p.cam || [WORLD / 2, WORLD / 2]; p.cam = [cx, cy]; }
  const hw = clamp(p.view[0], 300, 2600) + 120, hh = clamp(p.view[1], 200, 1800) + 120;
  const inView = (x, y, r = 0) => Math.abs(x - cx) < hw + r && Math.abs(y - cy) < hh + r;
  const mine = p.cells; const cells = [], owners = new Map();
  for (const c of W.cells) {
    const r = radius(c.m); if (!inView(c.x, c.y, r)) continue; const q = W.byId.get(c.o); if (!q) continue;
    if (q !== p && q.ghost > 0) { let close = false; for (const m of mine) if (Math.hypot(m.x - c.x, m.y - c.y) < radius(m.m) + r + 150) { close = true; break; } if (!close) continue; }
    const fl = (q.shield > 0 ? 1 : 0) | (q.ghost > 0 ? 2 : 0) | (q.slow > 0 ? 4 : 0) | (q.sp > 0 ? 8 : 0) | (q.dash > 0 ? 16 : 0) | (q.mag > 0 ? 32 : 0);
    cells.push([c.id, c.o, Math.round(c.x), Math.round(c.y), r1(c.m), fl]); owners.set(q.id, q);
  }
  const pel = []; const g0 = Math.floor(clamp(cx - hw, 0, WORLD) / GRID), g1 = Math.floor(clamp(cx + hw, 0, WORLD) / GRID), h0 = Math.floor(clamp(cy - hh, 0, WORLD) / GRID), h1 = Math.floor(clamp(cy + hh, 0, WORLD) / GRID);
  for (let gx = g0; gx <= g1; gx++) for (let gy = h0; gy <= h1; gy++) { const a = W.grid.get(gx + gy * GW); if (a) for (const i of a) { const q = W.pel[i]; if (q && inView(q.x, q.y)) pel.push(Math.round(q.x), Math.round(q.y), q.c); } }
  const vir = []; for (const v of W.vir) if (inView(v.x, v.y, 80)) vir.push([v.id, Math.round(v.x), Math.round(v.y), v.m, v.feed]);
  const ej = []; for (const e of W.ej) if (inView(e.x, e.y, 20)) ej.push([e.id, Math.round(e.x), Math.round(e.y), e.k, e.o]);
  const pl = []; if (!p.known) p.known = new Set(); for (const [id, q] of owners) if (!p.known.has(id)) { p.known.add(id); pl.push([id, q.name, q.trait, q.hue, q.bot ? 1 : 0]); }
  const ev = W.ev.filter((e) => e[0] === 'kill' || (e[0] === 'eat' ? inView(e[3], e[4]) : e[0] === 'fx' ? inView(e[2], e[3], 400) : inView(e[1], e[2])));
  const T = K.TRAITS[p.trait];
  return { t: 's', tk: W.tk, you: p.id, cam: [Math.round(cx), Math.round(cy)], tm: Math.round(totalMass(p)), alive: p.alive ? 1 : 0, cd: p.cd, cdMax: Math.round(T.cd * TPS), act: Math.max(p.dash, p.shield, p.ghost, p.mag), peak: Math.round(p.peak), kills: p.kills, cells, pel, vir, ej, pl, ev, lb: W.lb, n: W.players.length };
}
export const clearEvents = (W) => { W.ev.length = 0; };
