// ÚZEMNÍ VÁLKA – simulace světa (jako Paper.io). Běží na serveru i v prohlížeči (sólo hra).
// Mapa je mřížka N × N. Každá buňka má vlastníka (own) a případně stopu někoho z hráčů (tr).
// Hráč jede po buňkách. Venku ze svého území za sebou kreslí stopu, kterou může kdokoli přeťat.
// Když se vrátí na své území, všechno, co stopa uzavřela, se mu stane územím.
import * as K from './shared.js?v=1';
const { N, CELLS, DX, DY, TPS } = K;

export function rnd(W) { W.seed = (W.seed + 0x6D2B79F5) | 0; let t = Math.imul(W.seed ^ (W.seed >>> 15), 1 | W.seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }

export function createWorld(opt = {}) {
  return {
    seed: opt.seed ?? ((Math.random() * 2147483647) | 0), tk: 0, own: new Uint8Array(CELLS), tr: new Uint8Array(CELLS),
    mark: new Uint32Array(CELLS), stamp: 0, players: [], byId: new Map(), botFn: opt.botFn || null,
    target: opt.target || K.TARGET_POP, level: opt.level || 0, ops: [], ev: [], botN: 0, rosterDirty: true, lost: new Set(),
  };
}

// ops (přírůstky pro klienty): 0 c id = buňka c patří id (0 = nikomu), 1 id c = stopa hráče id přibyla na c, 2 id = stopa hráče id zmizela, 3 id = celé území hráče id zmizelo, 4 id c = buňka, ze které hráč vyjel ven (začátek stopy).
function freeId(W) { for (let i = 1; i <= 250; i++) if (!W.byId.has(i)) return i; return 0; }

export function addPlayer(W, o) {
  const id = freeId(W); if (!id) return null;
  const p = {
    id, name: o.name, skin: 0, bot: o.bot ? 1 : 0, level: o.level || 1, alive: false, x: 0, y: 0, px: 0, py: 0, dir: 0, q: [], prog: 0, sp: 0,
    trail: [], ex: -1, terr: 0, kills: 0, peak: 0, born: 0, deadAt: 0, respawnAt: 0, lastStep: -1, bb: [N, N, -1, -1], bs: null,
  };
  W.players.push(p); W.byId.set(id, p); W.rosterDirty = true; spawn(W, p, o.skin); return p;
}
export function removePlayer(W, id) {
  const p = W.byId.get(id); if (!p) return;
  if (p.trail.length) { for (const c of p.trail) W.tr[c] = 0; p.trail.length = 0; W.ops.push(2, p.id); }
  if (p.terr > 0) { const own = W.own; for (let c = 0; c < CELLS; c++) if (own[c] === id) own[c] = 0; p.terr = 0; W.ops.push(3, id); }
  p.alive = false; W.players.splice(W.players.indexOf(p), 1); W.byId.delete(id); W.rosterDirty = true;
}
function pickSkin(W, p, want) {
  const used = new Set(); for (const q of W.players) if (q !== p) used.add(q.skin);
  const n = K.COLORS.length, s = Number.isFinite(want) ? ((Math.floor(want) % n) + n) % n : Math.floor(rnd(W) * n);
  for (let i = 0; i < n; i++) { const c = (s + i) % n; if (!used.has(c)) return c; }
  return s;
}
function areaFree(W, x, y, r) {
  for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) { const c = yy * N + xx; if (W.own[c] || W.tr[c]) return false; }
  return true;
}
function claim(W, c, p) {
  const prev = W.own[c]; if (prev === p.id) return;
  if (prev) { const o = W.byId.get(prev); if (o) { o.terr--; W.lost.add(prev); } }
  W.own[c] = p.id; p.terr++; if (p.terr > p.peak) p.peak = p.terr; W.ops.push(0, c, p.id);
  const x = c % N, y = (c / N) | 0, bb = p.bb; if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y;
}
/** Hráči, kterým někdo zabral úplně všechno území, odpadají. */
function settleLost(W, by) {
  if (!W.lost.size) return; const ids = [...W.lost]; W.lost.clear();
  for (const id of ids) { const o = W.byId.get(id); if (o && o.alive && o.terr <= 0) die(W, o, by, 'terr'); }
}

export function spawn(W, p, skin) {
  p.skin = pickSkin(W, p, skin);
  const R = K.SPAWN_R, M = R + 3; let cx = -1, cy = -1;
  for (let t = 0; t < 500 && cx < 0; t++) {
    const x = M + Math.floor(rnd(W) * (N - 2 * M)), y = M + Math.floor(rnd(W) * (N - 2 * M)), rr = t < 300 ? R + 3 : R + 1;
    if (!areaFree(W, x, y, rr)) continue;
    let ok = true; for (const q of W.players) if (q !== p && q.alive && Math.abs(q.x - x) + Math.abs(q.y - y) < (t < 300 ? 16 : 8)) { ok = false; break; }
    if (ok) { cx = x; cy = y; }
  }
  if (cx < 0) { cx = M + Math.floor(rnd(W) * (N - 2 * M)); cy = M + Math.floor(rnd(W) * (N - 2 * M)); }   // plná mapa: vezmeme kus cizího území
  p.alive = true; p.x = p.px = cx; p.y = p.py = cy; p.q = []; p.prog = 0; p.trail = []; p.kills = 0; p.peak = 0; p.born = W.tk; p.bs = null; p.terr = 0;
  p.sp = Math.round(K.SPAWN_PROT * TPS); p.bb = [cx - R, cy - R, cx + R, cy + R];
  const tx = N / 2 - cx, ty = N / 2 - cy; p.dir = Math.abs(tx) > Math.abs(ty) ? (tx > 0 ? 1 : 3) : (ty > 0 ? 2 : 0);
  for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) { const c = y * N + x; if (W.tr[c]) { const o = W.byId.get(W.tr[c]); if (o && o.alive) die(W, o, p.id, 'trail'); } claim(W, c, p); }
  settleLost(W, p.id);
  W.ev.push({ k: 's', id: p.id }); W.rosterDirty = true;
}

export function die(W, p, by, why) {
  if (!p.alive) return false;
  if (p.sp > 0 && (why === 'trail' || why === 'head')) return false;   // po zrození je chvíli ochrana
  p.alive = false; p.deadAt = W.tk; p.q.length = 0;
  if (p.trail.length) { for (const c of p.trail) W.tr[c] = 0; p.trail.length = 0; W.ops.push(2, p.id); }
  if (p.terr > 0) { const own = W.own, id = p.id; for (let c = 0; c < CELLS; c++) if (own[c] === id) own[c] = 0; p.terr = 0; W.ops.push(3, id); }
  if (by && by !== p.id) { const b = W.byId.get(by); if (b) b.kills++; }
  W.ev.push({ k: 'd', id: p.id, by: by || 0, why, pk: p.peak, ks: p.kills, dur: W.tk - p.born });
  if (p.bot) p.respawnAt = W.tk + Math.round(TPS * (1.5 + rnd(W) * 3));
  return true;
}

export function setInput(p, d) {
  if (!p.alive) return; d = Math.floor(Number(d)); if (!(d >= 0 && d <= 3)) return;
  const last = p.q.length ? p.q[p.q.length - 1] : p.dir;
  if (d === last || d === ((last + 2) & 3) || p.q.length >= 2) return;
  p.q.push(d);
}

/** Uzavření smyčky: stopa se stane územím a všechno uvnitř také. */
function capture(W, p) {
  const bb = p.bb; let n0 = p.terr;
  for (const c of p.trail) { W.tr[c] = 0; claim(W, c, p); }
  W.ops.push(2, p.id); p.trail.length = 0;
  const x0 = Math.max(0, bb[0] - 1), y0 = Math.max(0, bb[1] - 1), x1 = Math.min(N - 1, bb[2] + 1), y1 = Math.min(N - 1, bb[3] + 1);
  const st = ++W.stamp, mark = W.mark, own = W.own, id = p.id, stack = W._st || (W._st = new Int32Array(CELLS)); let sp = 0;
  const seed = (c) => { if (own[c] !== id && mark[c] !== st) { mark[c] = st; stack[sp++] = c; } };
  for (let x = x0; x <= x1; x++) { seed(y0 * N + x); seed(y1 * N + x); }
  for (let y = y0; y <= y1; y++) { seed(y * N + x0); seed(y * N + x1); }
  while (sp) {
    const c = stack[--sp], x = c % N, y = (c / N) | 0;
    if (x > x0) seed(c - 1); if (x < x1) seed(c + 1); if (y > y0) seed(c - N); if (y < y1) seed(c + N);
  }
  for (let y = bb[1]; y <= bb[3]; y++) for (let x = bb[0]; x <= bb[2]; x++) { const c = y * N + x; if (own[c] !== id && mark[c] !== st) claim(W, c, p); }
  W.ev.push({ k: 'c', id: p.id, n: p.terr - n0 });
  settleLost(W, p.id);
}

function stepCell(W, p) {
  if (p.bot && W.botFn) W.botFn(W, p);
  while (p.q.length) { const d = p.q.shift(); if (d !== p.dir && d !== ((p.dir + 2) & 3)) { p.dir = d; break; } }
  const ox = p.x, oy = p.y, nx = ox + DX[p.dir], ny = oy + DY[p.dir], own = W.own;
  const exposed0 = p.trail.length > 0 || own[oy * N + ox] !== p.id;
  if (nx < 0 || ny < 0 || nx >= N || ny >= N) { if (exposed0) die(W, p, 0, 'wall'); else p.prog = 0; return; }
  p.px = ox; p.py = oy; p.x = nx; p.y = ny; p.lastStep = W.tk;
  const c = ny * N + nx, to = W.tr[c], pOut = own[c] !== p.id;
  if (to) {   // stopa: vlastní zabije mě, cizí zabije jejího majitele (hlava venku je čelní srážka, ta se řeší níž)
    if (to === p.id) { die(W, p, p.id, 'self'); return; }
    const o = W.byId.get(to); if (o && o.alive && !(pOut && o.x === nx && o.y === ny)) die(W, o, p.id, 'trail');
  }
  for (const q of W.players) {   // čelní srážka: když jsou oba venku, přežije ten s větším územím
    if (q === p || !q.alive) continue;
    const same = q.x === nx && q.y === ny, swap = q.lastStep === W.tk && q.px === nx && q.py === ny && q.x === ox && q.y === oy;
    if (!same && !swap) continue;
    if (!pOut || own[q.y * N + q.x] === q.id) continue;
    if (p.terr > q.terr) die(W, q, p.id, 'head'); else if (p.terr < q.terr) die(W, p, q.id, 'head'); else { die(W, q, p.id, 'head'); die(W, p, q.id, 'head'); }
    if (!p.alive) return;
  }
  if (!pOut) { if (p.trail.length) capture(W, p); }
  else { if (!p.trail.length) { p.ex = oy * N + ox; W.ops.push(4, p.id, p.ex); } W.tr[c] = p.id; p.trail.push(c); W.ops.push(1, p.id, c); }
}

export function step(W) {
  W.tk++; const add = K.SPEED / TPS;
  for (const p of W.players) {
    if (!p.alive) { if (p.bot && W.tk >= p.respawnAt && W.tk > p.deadAt) spawn(W, p, p.skin); continue; }
    if (p.sp > 0) p.sp--;
    p.prog += add;
    while (p.alive && p.prog >= 1) { p.prog -= 1; stepCell(W, p); }
  }
}

const BOT_MIX = [1, 2, 2, 3];
function addBot(W) {
  const used = new Set(W.players.map((p) => p.name)); let name = '';
  for (let i = 0; i < 40; i++) { const n = K.BOT_NAMES[Math.floor(rnd(W) * K.BOT_NAMES.length)]; if (!used.has(n)) { name = n; break; } }
  if (!name) name = 'Bot ' + (100 + Math.floor(rnd(W) * 900));
  const level = W.level || BOT_MIX[W.botN++ % BOT_MIX.length];
  return addPlayer(W, { name, bot: 1, level, skin: undefined });
}
/** Doplní boty do cílového počtu a přebytečné odebere. */
export function fillBots(W) {
  const humans = W.players.filter((p) => !p.bot).length; let bots = W.players.length - humans;
  while (humans + bots < W.target) { if (!addBot(W)) break; bots++; }
  while (humans + bots > W.target && bots > 0) {
    let w = null; for (const p of W.players) if (p.bot && (!w || (!p.alive && w.alive) || (p.alive === w.alive && p.terr < w.terr))) w = p;
    if (!w) break; removePlayer(W, w.id); bots--;
  }
}

const pinfo = (p) => [p.id, p.x, p.y, p.dir, Math.round(p.prog * 100), p.sp > 0 ? 1 : 0, p.alive ? 1 : 0, p.terr, p.kills];
export const snapshot = (W) => ({ t: 's', k: W.tk, p: W.players.map(pinfo), o: W.ops, e: W.ev });
export const roster = (W) => ({ t: 'ro', l: W.players.map((p) => [p.id, p.name, p.skin, p.bot]) });
export const fullState = (W) => ({ t: 'full', k: W.tk, own: K.rle(W.own), tr: W.players.filter((p) => p.trail.length).map((p) => [p.id, p.trail, p.ex]), p: W.players.map(pinfo), l: W.players.map((p) => [p.id, p.name, p.skin, p.bot]) });
export function clearEvents(W) { W.ops.length = 0; W.ev.length = 0; W.rosterDirty = false; }
