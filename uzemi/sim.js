// ÚZEMNÍ VÁLKA – simulace světa (jako Paper.io). Běží na serveru i v prohlížeči (sólo hra).
// Hráči jezdí plynule do všech směrů, zatáčet mohou jen určitou rychlostí. Území je mřížka N × N buněk (own).
// Venku ze svého území za sebou hráč kreslí stopu (řada bodů), kterou může kdokoli přetnout dotykem hlavy.
// Když se vrátí na své území, všechno, co stopa uzavřela, se mu stane územím.
import * as K from './shared.js?v=2';
const { N, CELLS, TPS, SUB } = K;
const KB = 2, BW = Math.ceil(N / KB), KILL2 = K.KILL_R * K.KILL_R;

export function rnd(W) { W.seed = (W.seed + 0x6D2B79F5) | 0; let t = Math.imul(W.seed ^ (W.seed >>> 15), 1 | W.seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }

export function createWorld(opt = {}) {
  return {
    seed: opt.seed ?? ((Math.random() * 2147483647) | 0), tk: 0, own: new Uint8Array(CELLS), tr: new Uint8Array(CELLS),
    mark: new Uint32Array(CELLS), stamp: 0, players: [], byId: new Map(), botFn: opt.botFn || null, bk: new Array(BW * BW),
    target: opt.target || K.TARGET_POP, level: opt.level || 0, ops: [], ev: [], botN: 0, rosterDirty: true, lost: new Set(), cb: [], vic: [],
  };
}
const bKey = (x, y) => ((y / KB) | 0) * BW + ((x / KB) | 0);
const cellOf = (x, y) => (y | 0) * N + (x | 0);
/** Je hráč právě venku ze svého území? */
export const exposed = (W, p) => W.own[cellOf(p.x, p.y)] !== p.id;

function freeId(W) { for (let i = 1; i <= 250; i++) if (!W.byId.has(i)) return i; return 0; }

export function addPlayer(W, o) {
  const id = freeId(W); if (!id) return null;
  const p = {
    id, name: o.name, skin: 0, bot: o.bot ? 1 : 0, level: o.level || 1, alive: false, x: 0, y: 0, ang: 0, tgt: null, sp: 0,
    trail: [], pts: [], out: false, terr: 0, kills: 0, peak: 0, born: 0, deadAt: 0, respawnAt: 0, bb: [N, N, -1, -1], bs: null,
  };
  W.players.push(p); W.byId.set(id, p); W.rosterDirty = true; spawn(W, p, o.skin); return p;
}
export function removePlayer(W, id) {
  const p = W.byId.get(id); if (!p) return;
  clearTrail(W, p); clearTerr(W, p);
  p.alive = false; W.players.splice(W.players.indexOf(p), 1); W.byId.delete(id); W.rosterDirty = true;
}
function pickSkin(W, p, want) {
  const used = new Set(); for (const q of W.players) if (q !== p) used.add(q.skin);
  const n = K.COLORS.length, s = Number.isFinite(want) ? ((Math.floor(want) % n) + n) % n : Math.floor(rnd(W) * n);
  for (let i = 0; i < n; i++) { const c = (s + i) % n; if (!used.has(c)) return c; }
  return s;
}

// ---------------------------------------------------------------- stopa
function addPoint(W, p, x, y, hit) {
  p.pts.push(x, y); W.ops.push(1, p.id, Math.round(x * K.Q), Math.round(y * K.Q));
  if (hit) { const k = bKey(x, y); (W.bk[k] || (W.bk[k] = [])).push(p.id, p.pts.length / 2 - 1, x, y); }
}
/** Odstraní stopu hráče (body, buňky) a řekne to klientům. */
function clearTrail(W, p) {
  if (p.pts.length) {
    const seen = new Set(), pts = p.pts;
    for (let i = 0; i < pts.length; i += 2) {
      const k = bKey(pts[i], pts[i + 1]); if (seen.has(k)) continue; seen.add(k);
      const b = W.bk[k]; if (!b) continue; let j = 0;
      for (let u = 0; u < b.length; u += 4) if (b[u] !== p.id) { if (j !== u) { b[j] = b[u]; b[j + 1] = b[u + 1]; b[j + 2] = b[u + 2]; b[j + 3] = b[u + 3]; } j += 4; }
      b.length = j;
    }
    W.ops.push(2, p.id);
  }
  for (const c of p.trail) if (W.tr[c] === p.id) W.tr[c] = 0;
  p.trail = []; p.pts = []; p.out = false;
}
function clearTerr(W, p) {
  if (p.terr > 0) { const own = W.own, id = p.id; for (let c = 0; c < CELLS; c++) if (own[c] === id) own[c] = 0; p.terr = 0; W.ops.push(3, id); }
}

// ---------------------------------------------------------------- území
function claim(W, c, p) {
  const prev = W.own[c]; if (prev === p.id) return;
  if (prev) { const o = W.byId.get(prev); if (o) { o.terr--; W.lost.add(prev); } }
  W.own[c] = p.id; p.terr++; if (p.terr > p.peak) p.peak = p.terr; W.cb.push(c);
  const x = c % N, y = (c / N) | 0, bb = p.bb; if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y;
}
/** Zabrané buňky přepíše do kompaktních běhů pro klienty. */
function flushClaims(W, id) {
  const a = W.cb; if (!a.length) return; a.sort((x, y) => x - y);
  let s = a[0], l = 1; for (let i = 1; i < a.length; i++) { if (a[i] === s + l) l++; else { W.ops.push(5, id, s, l); s = a[i]; l = 1; } }
  W.ops.push(5, id, s, l); a.length = 0;
}
/** Hráči, kterým někdo zabral úplně všechno území, odpadají. */
function settleLost(W, by) {
  if (!W.lost.size) return; const ids = [...W.lost]; W.lost.clear();
  for (const id of ids) { const o = W.byId.get(id); if (o && o.alive && o.terr <= 0) die(W, o, by, 'terr'); }
}
function areaFree(W, x, y, r) {
  for (let yy = Math.max(0, y - r); yy <= Math.min(N - 1, y + r); yy++) for (let xx = Math.max(0, x - r); xx <= Math.min(N - 1, x + r); xx++) { const c = yy * N + xx; if (W.own[c] || W.tr[c]) return false; }
  return true;
}

export function spawn(W, p, skin) {
  p.skin = pickSkin(W, p, skin);
  const R = K.SPAWN_R, M = R + 4; let cx = -1, cy = -1;
  for (let t = 0; t < 500 && cx < 0; t++) {
    const x = M + Math.floor(rnd(W) * (N - 2 * M)), y = M + Math.floor(rnd(W) * (N - 2 * M)), rr = t < 300 ? R + 4 : R + 1;
    if (!areaFree(W, x, y, rr)) continue;
    let ok = true; for (const q of W.players) if (q !== p && q.alive && Math.hypot(q.x - x, q.y - y) < (t < 300 ? 26 : 12)) { ok = false; break; }
    if (ok) { cx = x; cy = y; }
  }
  if (cx < 0) { cx = M + Math.floor(rnd(W) * (N - 2 * M)); cy = M + Math.floor(rnd(W) * (N - 2 * M)); }   // plná mapa: vezmeme kus cizího území
  clearTrail(W, p);
  p.alive = true; p.x = cx + 0.5; p.y = cy + 0.5; p.tgt = null; p.kills = 0; p.peak = 0; p.born = W.tk; p.bs = null; p.terr = 0; p.out = false;
  p.ang = K.normAng(Math.atan2(N / 2 - p.y, N / 2 - p.x) + (rnd(W) - 0.5) * 0.8);
  p.sp = Math.round(K.SPAWN_PROT * TPS); p.bb = [cx - R, cy - R, cx + R, cy + R];
  for (let y = Math.max(0, cy - R); y <= Math.min(N - 1, cy + R); y++) for (let x = Math.max(0, cx - R); x <= Math.min(N - 1, cx + R); x++) {
    const dx = x + 0.5 - p.x, dy = y + 0.5 - p.y; if (dx * dx + dy * dy > (R + 0.25) * (R + 0.25)) continue;
    const c = y * N + x; if (W.tr[c] && W.tr[c] !== p.id) { const o = W.byId.get(W.tr[c]); if (o && o.alive) die(W, o, p.id, 'trail'); }
    claim(W, c, p);
  }
  flushClaims(W, p.id); settleLost(W, p.id);
  W.ev.push({ k: 's', id: p.id }); W.rosterDirty = true;
}

export function die(W, p, by, why) {
  if (!p.alive) return false;
  if (p.sp > 0 && (why === 'trail' || why === 'head')) return false;   // po zrození je chvíli ochrana
  p.alive = false; p.deadAt = W.tk; p.tgt = null;
  clearTrail(W, p); clearTerr(W, p);
  if (by && by !== p.id) { const b = W.byId.get(by); if (b) b.kills++; }
  W.ev.push({ k: 'd', id: p.id, by: by || 0, why, pk: p.peak, ks: p.kills, dur: W.tk - p.born });
  if (p.bot) p.respawnAt = W.tk + Math.round(TPS * (1.5 + rnd(W) * 3));
  return true;
}

/** Hráč nebo bot řekne, kam chce jet (úhel v radiánech, 0 = doprava, kladný směr = dolů). Natočí se tam nejvýš rychlostí TURN. */
export function setInput(p, a) {
  if (!p.alive) return; a = Number(a); if (!Number.isFinite(a)) return; p.tgt = K.normAng(a);
}

/** Uzavření smyčky: stopa se stane územím a všechno uvnitř také. */
function capture(W, p) {
  const bb = p.bb, n0 = p.terr;
  for (const c of p.trail) claim(W, c, p);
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
  flushClaims(W, id); clearTrail(W, p);
  W.ev.push({ k: 'c', id, n: p.terr - n0 });
  settleLost(W, id);
}

/** Zásahy hlavy po pohybu: čelní srážka, přetnutí cizí stopy, náraz do vlastní stopy. */
function checkHit(W, p) {
  const x = p.x, y = p.y, id = p.id, expP = exposed(W, p);
  if (expP) for (const q of W.players) {   // čelní srážka: když jsou oba venku, přežije ten s větším územím
    if (q === p || !q.alive || !exposed(W, q)) continue;
    const dx = q.x - x, dy = q.y - y; if (dx * dx + dy * dy >= K.HEAD_R * K.HEAD_R) continue;
    if (p.terr > q.terr) die(W, q, id, 'head'); else if (p.terr < q.terr) die(W, p, q.id, 'head'); else { die(W, q, id, 'head'); die(W, p, q.id, 'head'); }
    if (!p.alive) return;
  }
  const bx0 = Math.max(0, ((x - K.KILL_R) / KB) | 0), bx1 = Math.min(BW - 1, ((x + K.KILL_R) / KB) | 0), by0 = Math.max(0, ((y - K.KILL_R) / KB) | 0), by1 = Math.min(BW - 1, ((y + K.KILL_R) / KB) | 0);
  const vic = W.vic; vic.length = 0; let self = false; const tn = p.pts.length / 2;
  for (let by = by0; by <= by1; by++) for (let bx = bx0; bx <= bx1; bx++) {
    const b = W.bk[by * BW + bx]; if (!b) continue;
    for (let i = 0; i < b.length; i += 4) {
      const dx = b[i + 2] - x, dy = b[i + 3] - y; if (dx * dx + dy * dy >= KILL2) continue;
      const oid = b[i];
      if (oid === id) { if (b[i + 1] < tn - K.SELF_SKIP) self = true; continue; }
      const o = W.byId.get(oid); if (!o || !o.alive || vic.includes(o)) continue;
      if (expP && exposed(W, o)) { const hx = o.x - x, hy = o.y - y; if (hx * hx + hy * hy < (K.HEAD_R + 0.7) * (K.HEAD_R + 0.7)) continue; }   // u hlavy rozhoduje čelní srážka
      vic.push(o);
    }
  }
  const list = vic.slice(); vic.length = 0;
  for (const o of list) die(W, o, id, 'trail');
  if (self) die(W, p, id, 'self');
}

function moveSub(W, p, dt) {
  if (p.tgt !== null) { const d = K.angDiff(p.tgt, p.ang), m = K.TURN * dt; p.ang = Math.abs(d) <= m ? p.tgt : K.normAng(p.ang + (d > 0 ? m : -m)); }
  const ox = p.x, oy = p.y, v = K.SPEED * dt; let nx = ox + Math.cos(p.ang) * v, ny = oy + Math.sin(p.ang) * v;
  if (nx < 0 || ny < 0 || nx >= N || ny >= N) {
    if (p.out || p.trail.length) { die(W, p, 0, 'wall'); return; }
    nx = K.clamp(nx, 0.01, N - 0.01); ny = K.clamp(ny, 0.01, N - 0.01);   // na vlastním území se jen sklouzne podél zdi
  }
  p.x = nx; p.y = ny;
  checkHit(W, p); if (!p.alive) return;
  const c = cellOf(nx, ny), inOwn = W.own[c] === p.id;
  if (!p.out) {
    if (inOwn) return;
    p.out = true; p.trail = []; p.pts = []; addPoint(W, p, ox, oy, false);   // vyjel ven: stopa začíná na hranici
  } else if (inOwn) { capture(W, p); return; }
  const last = p.trail.length ? p.trail[p.trail.length - 1] : -1;
  if (c !== last) { p.trail.push(c); W.tr[c] = p.id; }
  addPoint(W, p, nx, ny, true);
}

export function step(W) {
  W.tk++; const dt = 1 / TPS / SUB;
  for (const p of W.players) {
    if (!p.alive) { if (p.bot && W.tk >= p.respawnAt && W.tk > p.deadAt) spawn(W, p, p.skin); continue; }
    if (p.sp > 0) p.sp--;
    if (p.bot && W.botFn) W.botFn(W, p);
  }
  for (let s = 0; s < SUB; s++) for (const p of W.players) if (p.alive) moveSub(W, p, dt);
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

const pinfo = (p) => [p.id, Math.round(p.x * 100), Math.round(p.y * 100), Math.round(p.ang * 1000), (p.sp > 0 ? 1 : 0) | (p.alive ? 2 : 0), p.terr, p.kills];
const qpts = (p) => p.pts.map((v) => Math.round(v * K.Q));
export const snapshot = (W) => ({ t: 's', k: W.tk, p: W.players.map(pinfo), o: W.ops, e: W.ev });
export const roster = (W) => ({ t: 'ro', l: W.players.map((p) => [p.id, p.name, p.skin, p.bot]) });
export const fullState = (W) => ({ t: 'full', k: W.tk, own: K.rle(W.own), tr: W.players.filter((p) => p.pts.length).map((p) => [p.id, qpts(p)]), p: W.players.map(pinfo), l: W.players.map((p) => [p.id, p.name, p.skin, p.bot]) });
export function clearEvents(W) { W.ops.length = 0; W.ev.length = 0; W.rosterDirty = false; }
