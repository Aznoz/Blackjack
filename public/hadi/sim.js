// HADÍ ARÉNA – simulace světa (server ji řídí 30× za sekundu; v sólo hře běží stejný kód v prohlížeči).
// Had = hlava + stopa bodů (jeden bod za tik). Tělo je stopa do délky podle hmoty. Klient si stopu skládá ze snímků stejně.
import * as K from './shared.js?v=1';
import { TPS, R, WORLD, SPEED, BOOST_MUL, clamp, lengthOf, radiusOf, turnRate, boostCost, angDiff, sizeOf } from './shared.js?v=1';

export const PG = 100, PW = Math.ceil(WORLD / PG) + 1;   // mřížka jídla
const BG = 64, BW = Math.ceil(WORLD / BG) + 1;         // mřížka těl (pro kolize)
const pk = (x, y) => Math.floor(x / PG) + Math.floor(y / PG) * PW;
const bgi = (x, y) => Math.floor(clamp(x, 0, WORLD - 1) / BG) + Math.floor(clamp(y, 0, WORLD - 1) / BG) * BW;
const TRAIL_MARGIN = 30;

export function rnd(W) { let t = (W.rs += 0x6d2b79f5) >>> 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const rr = (W, a, b) => a + (b - a) * rnd(W);

export function createWorld(o = {}) {
  const W = {
    tk: 0, rs: ((o.seed ?? Math.random() * 2 ** 31) >>> 0) || 1, nid: 1, players: [], byId: new Map(), pg: new Map(), pn: 0, ev: [], lb: [], mm: null,
    bots: o.bots !== false, target: o.target || K.TARGET_POP, level: o.level || 0, botFn: o.botFn || null, nameN: 0,
    bhead: new Int32Array(BW * BW).fill(-1), bc: 0, bnext: new Int32Array(8192), bx: new Float32Array(8192), by: new Float32Array(8192), bo: new Int32Array(8192), br: new Float32Array(8192),
  };
  if (o.pellets !== false) while (W.pn < K.PEL_N) randPellet(W);
  return W;
}
export function putPellet(W, x, y, c, v) {
  const k = pk(x, y); let a = W.pg.get(k); if (!a) { a = []; W.pg.set(k, a); }
  a.push({ x, y, c, v, s: sizeOf(v) }); W.pn++;
}
function randPellet(W) {
  const a = rnd(W) * Math.PI * 2, d = (R - 60) * Math.sqrt(rnd(W)), u = rnd(W);
  putPellet(W, R + Math.cos(a) * d, R + Math.sin(a) * d, Math.floor(rnd(W) * 12), u < 0.66 ? 1 : u < 0.93 ? 2 : 3.5);
}
function growBodies(W) {
  const n = W.bx.length * 2, cp = (A, T) => { const B = new T(n); B.set(A); return B; };
  W.bx = cp(W.bx, Float32Array); W.by = cp(W.by, Float32Array); W.br = cp(W.br, Float32Array); W.bo = cp(W.bo, Int32Array); W.bnext = cp(W.bnext, Int32Array);
}

export function addPlayer(W, { name, skin, bot = 0, level = 0 }) {
  const p = {
    id: W.nid++, name: String(name || 'Hráč').slice(0, 16), skin: clamp(skin | 0, 0, K.SKINS.length - 1), bot, level, alive: false,
    ang: 0, boost: 0, boosting: 0, m: 0, hx: 0, hy: 0, ha: 0, tx: [], ty: [], t0: 0, tl: 0, lf: 0, kills: 0, peak: 0, deadAt: 0, sp: 0, bacc: 0, rank: 0,
    view: [900, 560], vis: null, known: null, bb: [0, 0, 0, 0], cam: null, joined: W.tk,
  };
  W.players.push(p); W.byId.set(p.id, p); spawn(W, p); return p;
}
export function removePlayer(W, id) {
  const p = W.byId.get(id); if (!p) return;
  W.players = W.players.filter((q) => q !== p); W.byId.delete(id);
}
export function spawn(W, p, skin) {
  if (skin !== undefined) p.skin = clamp(skin | 0, 0, K.SKINS.length - 1);
  let bx = R, by = R, bd = -1;
  for (let t = 0; t < 14; t++) {
    const a = rnd(W) * Math.PI * 2, d = R * 0.78 * Math.sqrt(rnd(W)), x = R + Math.cos(a) * d, y = R + Math.sin(a) * d; let dm = 1e9;
    for (const q of W.players) if (q.alive && q !== p) { const dd = Math.hypot(q.hx - x, q.hy - y); if (dd < dm) dm = dd; for (let i = q.tx.length - 1; i >= q.t0; i -= 12) { const d2 = Math.hypot(q.tx[i] - x, q.ty[i] - y); if (d2 < dm) dm = d2; } }
    if (dm > bd) { bd = dm; bx = x; by = y; }
  }
  p.m = K.START_M; p.hx = bx; p.hy = by; p.ha = Math.atan2(R - by, R - bx) + (rnd(W) - 0.5) * 1.2; p.ang = p.ha; p.boost = 0; p.boosting = 0; p.bacc = 0;
  p.tx = []; p.ty = []; p.t0 = 0; const L = lengthOf(p.m) + TRAIL_MARGIN + 20, n = Math.ceil(L / 6);
  for (let i = n; i >= 0; i--) { p.tx.push(bx - Math.cos(p.ha) * 6 * i); p.ty.push(by - Math.sin(p.ha) * 6 * i); }
  p.tl = n * 6; p.alive = true; p.lf++; p.sp = Math.round(TPS * 2); p.kills = 0; p.peak = p.m; p.vis = null; p.known = null; p.born = W.tk;
}

export function setInput(p, ang, boost) { if (Number.isFinite(ang)) p.ang = ang; p.boost = boost ? 1 : 0; }

// ---------------------------------------------------------------- krok světa
export function step(W) {
  W.tk++; const dt = 1 / TPS, P = W.players;
  if (W.bots && W.botFn) {
    for (const p of P) if (p.bot) {
      if (!p.alive) { if (W.tk - p.deadAt > 75) spawn(W, p, Math.floor(rnd(W) * K.SKINS.length)); } else if ((W.tk + p.id) % (p.level === 3 ? 2 : 3) === 0) W.botFn(W, p);
    }
    if (W.tk % 45 === 0) fillBots(W);
  }
  for (const p of P) if (p.alive) move(W, p, dt);
  buildGrid(W);
  for (const p of P) if (p.alive) eat(W, p);
  // kolize: nejdřív sesbírat, potom zabít (hlava proti hlavě umírají oba)
  const hits = [];
  for (const p of P) {
    if (!p.alive || p.sp > 0) continue; const rh = radiusOf(p.m); let by = null, dead = false;
    if (Math.hypot(p.hx - R, p.hy - R) > R - rh * 0.6) dead = true;
    else {
      const sr = rh + 110, cx0 = Math.floor(clamp(p.hx - sr, 0, WORLD - 1) / BG), cx1 = Math.floor(clamp(p.hx + sr, 0, WORLD - 1) / BG), cy0 = Math.floor(clamp(p.hy - sr, 0, WORLD - 1) / BG), cy1 = Math.floor(clamp(p.hy + sr, 0, WORLD - 1) / BG);
      scan: for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
        for (let j = W.bhead[cx + cy * BW]; j >= 0; j = W.bnext[j]) {
          if (W.bo[j] === p.id) continue; const dx = W.bx[j] - p.hx, dy = W.by[j] - p.hy, lim = (rh + W.br[j]) * 0.72;
          if (dx * dx + dy * dy < lim * lim) { dead = true; by = W.byId.get(W.bo[j]) || null; break scan; }
        }
      }
    }
    if (dead) hits.push([p, by]);
  }
  for (const [p, by] of hits) kill(W, p, by);
  // doplnění jídla
  for (let i = 0, add = Math.min(10, K.PEL_N - W.pn); i < add; i++) randPellet(W);
  if (W.tk % 15 === 0) {
    const al = P.filter((p) => p.alive).sort((a, b) => b.m - a.m); al.forEach((p, i) => { p.rank = i + 1; }); for (const p of P) if (!p.alive) p.rank = 0;
    W.lb = al.slice(0, 10).map((p) => [p.id, p.name, Math.round(p.m)]);
  }
  if (W.tk % 10 === 0) { const mm = []; for (const p of P) if (p.alive) mm.push(p.id, Math.round(p.hx / 16), Math.round(p.hy / 16)); W.mm = mm; } else W.mm = null;
}

function move(W, p, dt) {
  if (p.sp > 0) p.sp--;
  const w = turnRate(p.m) * dt; p.ha += clamp(angDiff(p.ha, p.ang), -w, w);
  if (p.ha > Math.PI) p.ha -= Math.PI * 2; else if (p.ha < -Math.PI) p.ha += Math.PI * 2;
  const boosting = p.boost && p.m > K.BOOST_MIN; p.boosting = boosting ? 1 : 0;
  const v = SPEED * (boosting ? BOOST_MUL : 1) * dt;
  p.hx += Math.cos(p.ha) * v; p.hy += Math.sin(p.ha) * v; p.tx.push(p.hx); p.ty.push(p.hy); p.tl += v;
  if (boosting) {
    const c = boostCost(p.m) * dt; p.m -= c; p.bacc += c;
    if (p.bacc >= 0.9) { const t = p.t0; putPellet(W, clamp(p.tx[t] + rr(W, -7, 7), 5, WORLD - 5), clamp(p.ty[t] + rr(W, -7, 7), 5, WORLD - 5), K.SKINS[p.skin].pc, Math.max(0.5, p.bacc * 0.62)); p.bacc = 0; }
  }
  const target = lengthOf(p.m) + TRAIL_MARGIN;
  while (p.tx.length - p.t0 > 3) { const s = Math.hypot(p.tx[p.t0 + 1] - p.tx[p.t0], p.ty[p.t0 + 1] - p.ty[p.t0]); if (p.tl - s < target) break; p.tl -= s; p.t0++; }
  if (p.t0 > 600) { p.tx.splice(0, p.t0); p.ty.splice(0, p.t0); p.t0 = 0; }
}

function buildGrid(W) {
  W.bhead.fill(-1); W.bc = 0;
  for (const p of W.players) {
    if (!p.alive) continue; const target = lengthOf(p.m), r = radiusOf(p.m); let acc = 0; const bb = p.bb; bb[0] = bb[1] = 1e9; bb[2] = bb[3] = -1e9; const ins = p.sp <= 0;
    for (let i = p.tx.length - 1; i >= p.t0; i--) {
      const x = p.tx[i], y = p.ty[i];
      if (x < bb[0]) bb[0] = x; if (x > bb[2]) bb[2] = x; if (y < bb[1]) bb[1] = y; if (y > bb[3]) bb[3] = y;
      if (ins) { if (W.bc >= W.bx.length) growBodies(W); const j = W.bc++; W.bx[j] = x; W.by[j] = y; W.bo[j] = p.id; W.br[j] = r; const g = bgi(x, y); W.bnext[j] = W.bhead[g]; W.bhead[g] = j; }
      if (i > p.t0) { acc += Math.hypot(x - p.tx[i - 1], y - p.ty[i - 1]); if (acc > target) break; }
    }
    bb[0] -= r + 4; bb[1] -= r + 4; bb[2] += r + 4; bb[3] += r + 4;
  }
}

function eat(W, p) {
  const er = radiusOf(p.m) + 20, x0 = Math.floor(clamp(p.hx - er, 0, WORLD - 1) / PG), x1 = Math.floor(clamp(p.hx + er, 0, WORLD - 1) / PG), y0 = Math.floor(clamp(p.hy - er, 0, WORLD - 1) / PG), y1 = Math.floor(clamp(p.hy + er, 0, WORLD - 1) / PG);
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
    const k = cx + cy * PW, a = W.pg.get(k); if (!a) continue;
    for (let i = a.length - 1; i >= 0; i--) { const q = a[i], dx = q.x - p.hx, dy = q.y - p.hy; if (dx * dx + dy * dy < er * er) { p.m += q.v; a[i] = a[a.length - 1]; a.pop(); W.pn--; } }
    if (!a.length) W.pg.delete(k);
  }
  if (p.m > p.peak) p.peak = p.m; if (p.m > 6000) p.m = 6000;
}

/** Zabije hada: rozsype se na jídlo podél těla. by = komu patřilo tělo, do kterého narazil (nebo null: zeď). */
export function kill(W, p, by) {
  if (!p.alive) return; p.alive = false; p.deadAt = W.tk; p.boosting = 0;
  const total = p.m * 0.82, n = clamp(Math.round(Math.sqrt(p.m) * 3.2), 8, 70), per = total / n, target = lengthOf(p.m), gap = target / n, rh = radiusOf(p.m), sk = K.SKINS[p.skin];
  let acc = 0, next = 0;
  for (let i = p.tx.length - 1; i >= p.t0 && next < n; i--) {
    if (acc >= next * gap) { next++; putPellet(W, clamp(p.tx[i] + rr(W, -rh, rh) * 0.5, 5, WORLD - 5), clamp(p.ty[i] + rr(W, -rh, rh) * 0.5, 5, WORLD - 5), rnd(W) < 0.7 ? sk.pc : Math.floor(rnd(W) * 12), per); }
    if (i > p.t0) acc += Math.hypot(p.tx[i] - p.tx[i - 1], p.ty[i] - p.ty[i - 1]);
  }
  if (by && by !== p) by.kills++;
  W.ev.push(['die', p.id, Math.round(p.hx), Math.round(p.hy), p.skin, Math.round(rh)]);
  W.ev.push(['kill', by && by !== p ? by.name : '', p.name, p.id, by && by !== p ? by.id : 0]);
}

export function fillBots(W) {
  if (!W.bots) return; const humans = W.players.filter((p) => !p.bot).length, bots = W.players.filter((p) => p.bot); const want = Math.max(0, W.target - humans);
  while (bots.length < want) {
    const used = new Set(W.players.map((p) => p.name)); let nm; for (let i = 0; i < 30; i++) { nm = K.BOT_NAMES[Math.floor(rnd(W) * K.BOT_NAMES.length)]; if (!used.has(nm)) break; } if (used.has(nm)) nm += ++W.nameN;
    const lv = W.level || 1 + Math.floor(rnd(W) * 3); bots.push(addPlayer(W, { name: nm, skin: Math.floor(rnd(W) * K.SKINS.length), bot: lv, level: lv }));
  }
  while (bots.length > want) { bots.sort((a, b) => (a.alive ? a.m : 0) - (b.alive ? b.m : 0)); removePlayer(W, bots.shift().id); }
}

/** Nejbližší hrozba v okolí bodu pro boty: 0 = čisto, až 1 = uvnitř cizího těla. Zeď se počítá taky. */
export function danger(W, x, y, rh, selfId) {
  let d = 0; const dc = Math.hypot(x - R, y - R); if (dc > R - rh * 1.2) d = Math.max(d, clamp((dc - (R - rh * 1.2)) / (rh * 2) + 0.55, 0, 1));
  const sr = rh + 70, cx0 = Math.floor(clamp(x - sr, 0, WORLD - 1) / BG), cx1 = Math.floor(clamp(x + sr, 0, WORLD - 1) / BG), cy0 = Math.floor(clamp(y - sr, 0, WORLD - 1) / BG), cy1 = Math.floor(clamp(y + sr, 0, WORLD - 1) / BG);
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) for (let j = W.bhead[cx + cy * BW]; j >= 0; j = W.bnext[j]) {
    if (W.bo[j] === selfId) continue; const lim = (rh + W.br[j]) * 0.72 + 26, dx = W.bx[j] - x, dy = W.by[j] - y, dd = dx * dx + dy * dy;
    if (dd < lim * lim) { const v = 1 - Math.sqrt(dd) / lim; if (v > d) d = v; if (d >= 1) return 1; }
  }
  return d;
}

// ---------------------------------------------------------------- snímek pro jednoho hráče (jen to, co vidí)
const r3 = (v) => Math.round(v * 1000) / 1000, r1 = (v) => Math.round(v * 10) / 10;
function encBody(p) {
  const target = lengthOf(p.m) + 24, out = []; let px = 0, py = 0, acc = 0, first = true;
  for (let i = p.tx.length - 1; i >= p.t0; i--) {
    const x = Math.round(p.tx[i]), y = Math.round(p.ty[i]); if (first) { out.push(x, y); first = false; } else out.push(x - px, y - py); px = x; py = y;
    if (i > p.t0) { acc += Math.hypot(p.tx[i] - p.tx[i - 1], p.ty[i] - p.ty[i - 1]); if (acc > target) break; }
  }
  return out;
}
export function viewFor(W, p, full = true) {
  let cx, cy;
  if (p.alive) { cx = p.hx; cy = p.hy; } else { let lead = null; for (const q of W.players) if (q.alive && (!lead || q.m > lead.m)) lead = q; if (lead) { cx = lead.hx; cy = lead.hy; } else if (p.cam) { cx = p.cam[0]; cy = p.cam[1]; } else { cx = R; cy = R; } }
  p.cam = [cx, cy];
  const hw = clamp(p.view[0], 300, 2600) + 160, hh = clamp(p.view[1], 200, 1800) + 160, x0 = cx - hw, x1 = cx + hw, y0 = cy - hh, y1 = cy + hh;
  const sn = [], pl = [], seen = new Map(); if (!p.known) p.known = new Set();
  for (const q of W.players) {
    if (!q.alive) continue; const bb = q.bb; if (bb[2] < x0 || bb[0] > x1 || bb[3] < y0 || bb[1] > y1) continue;
    const fl = (q.boosting ? 1 : 0) | (q.sp > 0 ? 2 : 0), lastLf = p.vis ? p.vis.get(q.id) : undefined, needBody = lastLf !== q.lf || (W.tk + q.id) % 90 === 0;
    sn.push([q.id, Math.round(q.hx), Math.round(q.hy), r3(q.ha), fl, r1(q.m), q.lf, needBody ? encBody(q) : null, q.skin]); seen.set(q.id, q.lf);
    if (!p.known.has(q.id)) { p.known.add(q.id); pl.push([q.id, q.name, q.skin, q.bot ? 1 : 0]); }
  }
  p.vis = seen;
  let pel = null;
  if (full) {
    pel = []; const gx0 = Math.floor(clamp(x0, 0, WORLD - 1) / PG), gx1 = Math.floor(clamp(x1, 0, WORLD - 1) / PG), gy0 = Math.floor(clamp(y0, 0, WORLD - 1) / PG), gy1 = Math.floor(clamp(y1, 0, WORLD - 1) / PG);
    for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) { const a = W.pg.get(gx + gy * PW); if (a) for (const q of a) if (q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1) pel.push(Math.round(q.x), Math.round(q.y), q.c * 4 + q.s); }
  }
  const inV = (x, y) => x > x0 - 300 && x < x1 + 300 && y > y0 - 300 && y < y1 + 300;
  const ev = W.ev.filter((e) => e[0] === 'kill' || (e[0] === 'die' && inV(e[2], e[3])));
  let alive = 0; for (const q of W.players) if (q.alive) alive++;
  return { t: 's', tk: W.tk, you: p.id, cam: [Math.round(cx), Math.round(cy)], alive: p.alive ? 1 : 0, m: r1(p.m), rank: p.rank, n: alive, kills: p.kills, peak: Math.round(p.peak), sn, pel, ev, pl, lb: W.lb, mm: W.mm };
}
export const clearEvents = (W) => { W.ev.length = 0; };
