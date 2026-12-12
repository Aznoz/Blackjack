// TMA – deterministická simulace (30 tiků/s). Server ji řídí, trénink v prohlížeči běží stejný kód. Střelba je hitscan, vidění ve tmě počítá taky simulace:
// hráč dostane jen ty protivníky, které opravdu vidí (kužel svítilny, okolí kolem sebe, světlo cizí svítilny a záblesk výstřelu, vždy se zdmi v cestě).
import * as K from './shared.js?v=2';
const { WEAPONS } = K;
const NO_CMD = { mx: 0, my: 0, a: 0, f: 0, l: 1, r: 0, w: -1 };

export function newSim({ seed, n, goal, ups }) {
  const map = K.genMap(seed); n = K.clamp(n | 0, 2, 4);
  const up = Array.from({ length: n }, (_, i) => K.cleanUp(ups && ups[i]));   // [rychlost, světlo, životy, zbraně] po hráčích
  const items = K.buildItems(map, up.map((u) => u[3]));
  const s = { map, seed: seed >>> 0, n, goal: goal || 15, tick: 0, t0: 0, ph: 0, rs: (seed ^ 0x9e3779b9) >>> 0, p: [], items, pick: items.map(() => ({ on: 1, t: 0 })), ev: [], evNow: [], over: null };
  const order = map.spawns.map((_, i) => i); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd(s) * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  for (let i = 0; i < n; i++) {
    const [x, y] = map.spawns[order[i]];
    const u = up[i], c = K.coneOf(u[1]), hpMax = K.hpOf(u[2]);
    s.p.push({ x, y, aim: Math.atan2(K.WH / 2 - y, K.WW / 2 - x), hp: hpMax, hpMax, spd: K.speedOf(u[0]), ch: c.half, cr: c.range, amb: c.amb, up: u, alive: 1, rt: 0, inv: K.INV_T, w: 0, have: 1, mag: freshMag(), res: freshRes(), cd: 0, rl: 0, light: 1, kills: 0, deaths: 0, flash: 0, shots: 0, fh: 0, moved: 0 });
  }
  return s;
}
const freshMag = () => { const a = new Array(K.NW).fill(0); a[0] = K.WEAPONS[0].mag; return a; };
const freshRes = () => { const a = new Array(K.NW).fill(0); a[0] = -1; return a; };
function rnd(s) { s.rs = (s.rs + 0x6D2B79F5) >>> 0; let t = s.rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const emit = (s, e) => { s.ev.push(e); s.evNow.push(e); };
const rd = Math.round;

export function clean(c) {
  if (!c || typeof c !== 'object') return NO_CMD;
  const i = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
  const a = Number(c.a); const w = Number(c.w);
  return { mx: i(Number(c.mx)), my: i(Number(c.my)), a: Number.isFinite(a) ? ((a + Math.PI * 3) % (Math.PI * 2)) - Math.PI : 0, f: c.f ? 1 : 0, l: c.l === 0 || c.l === false ? 0 : 1, r: c.r ? 1 : 0, w: Number.isInteger(w) && w >= 0 && w < K.NW ? w : -1 };
}
function rayCircle(ox, oy, dx, dy, cx, cy, r) {
  const fx = ox - cx, fy = oy - cy; const b = fx * dx + fy * dy, c = fx * fx + fy * fy - r * r; const disc = b * b - c; if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc); return t >= 0 ? t : c <= 0 ? 0 : -1;
}
function respawn(s, i) {
  const p = s.p[i]; const others = s.p.filter((q, j) => j !== i && q.alive);
  const scored = s.map.spawns.map((sp) => ({ sp, d: others.length ? Math.min(...others.map((q) => Math.hypot(q.x - sp[0], q.y - sp[1]))) : 1000 + rnd(s) * 100 })).sort((a, b) => b.d - a.d);
  const pick = scored[Math.floor(rnd(s) * Math.min(3, scored.length))].sp;
  Object.assign(p, { x: pick[0], y: pick[1], hp: p.hpMax, alive: 1, rt: 0, inv: K.INV_T, w: 0, have: 1, mag: freshMag(), res: freshRes(), cd: 0, rl: 0, fh: 0, aim: Math.atan2(K.WH / 2 - pick[1], K.WW / 2 - pick[0]) });
}
function finish(s, reason) {
  if (s.over) return;
  const order = s.p.map((p, i) => i).sort((a, b) => s.p[b].kills - s.p[a].kills || s.p[a].deaths - s.p[b].deaths);
  const a = s.p[order[0]], b = s.p[order[1]];
  const draw = reason === 'time' && a.kills === b.kills && a.deaths === b.deaths;
  s.over = { winner: draw ? -1 : order[0], rank: order, reason }; s.ph = 2; emit(s, ['end']);
}
function damage(s, v, d, by, x, y, w) {
  const q = s.p[v]; q.hp -= d; emit(s, ['ht', v, rd(x), rd(y), d, by]);
  if (q.hp > 0) return;
  q.hp = 0; q.alive = 0; q.rt = K.RESPAWN_T; q.deaths++; q.flash = 0; q.rl = 0;
  if (by !== v) s.p[by].kills++;
  emit(s, ['kl', v, by, w, rd(q.x), rd(q.y)]);
  if (by !== v && s.p[by].kills >= s.goal) finish(s, 'goal');
}
function shoot(s, i) {
  const p = s.p[i], W = WEAPONS[p.w];
  p.mag[p.w]--; p.cd = W.rof; p.flash = K.FLASH_T; p.shots++;
  for (let k = 0; k < W.pel; k++) {
    const a = p.aim + (rnd(s) - 0.5) * 2 * W.spread, dx = Math.cos(a), dy = Math.sin(a), ox = p.x + dx * 16, oy = p.y + dy * 16;
    let best = K.rayWall(s.map, ox, oy, dx, dy, W.range), hit = -1;
    for (let j = 0; j < s.n; j++) { const q = s.p[j]; if (j === i || !q.alive || q.inv > 0) continue; const t = rayCircle(ox, oy, dx, dy, q.x, q.y, K.PR + 1); if (t >= 0 && t < best) { best = t; hit = j; } }
    const ex = ox + dx * best, ey = oy + dy * best;
    emit(s, ['sh', i, rd(ox), rd(oy), rd(ex), rd(ey), p.w, hit >= 0 ? 1 : 0]);
    if (hit >= 0) { damage(s, hit, W.dmg, i, ex, ey, p.w); if (s.over) return; }
  }
}
export function step(s, cmds) {
  s.evNow = []; s.tick++;
  if (s.over) return;
  if (s.ph === 0) {
    for (let i = 0; i < s.n; i++) { const c = clean(cmds[i]); s.p[i].aim = c.a; s.p[i].light = c.l; }
    if (s.tick >= K.COUNT_T) { s.ph = 1; s.t0 = s.tick; emit(s, ['go']); }
    return;
  }
  for (let i = 0; i < s.n; i++) {
    const p = s.p[i]; const c = clean(cmds[i]);
    if (!p.alive) { if (--p.rt <= 0) respawn(s, i); continue; }
    p.aim = c.a; p.light = c.l;
    const ox = p.x, oy = p.y; K.moveP(s.map, p, c.mx, c.my, p.spd); if (p.x !== ox || p.y !== oy) p.moved++;
    if (p.cd > 0) p.cd--; if (p.flash > 0) p.flash--; if (p.inv > 0) p.inv--;
    if (c.w >= 0 && c.w !== p.w && (p.have >> c.w) & 1) { p.w = c.w; p.rl = 0; p.cd = 8; }
    const W = WEAPONS[p.w];
    if (p.rl > 0) { if (--p.rl === 0) { const need = W.mag - p.mag[p.w]; const take = W.res < 0 ? need : Math.min(need, p.res[p.w]); p.mag[p.w] += take; if (W.res >= 0) p.res[p.w] -= take; } }
    else if (c.r && p.mag[p.w] < W.mag && p.res[p.w] !== 0) p.rl = W.rl;
    if (c.f && p.cd <= 0 && p.rl === 0) {
      if (p.mag[p.w] > 0) { if (W.auto || !p.fh) { shoot(s, i); if (s.over) return; } }
      else if (p.res[p.w] !== 0) p.rl = W.rl;
    }
    p.fh = c.f;
    for (let k = 0; k < s.items.length; k++) {   // sbírání předmětů (jen těch, které hráč vidí; sdílené zmizí všem, kdo je vidí)
      const pk = s.pick[k], def = s.items[k]; if (!pk.on || !((def.own >> i) & 1) || Math.hypot(def.x - p.x, def.y - p.y) > 24) continue;
      if (def.k === 0) { if (p.hp >= p.hpMax) continue; p.hp = Math.min(p.hpMax, p.hp + 50); }
      else { const wi = def.k, Wn = WEAPONS[wi]; if ((p.have >> wi) & 1) { if (p.res[wi] >= Wn.mag * 3) continue; p.res[wi] += Wn.mag * 2; } else { p.have |= 1 << wi; p.mag[wi] = Wn.mag; p.res[wi] = Wn.res; p.w = wi; p.rl = 0; } }
      let rs = Infinity; s.p.forEach((q, j) => { if ((def.own >> j) & 1) rs = Math.min(rs, def.k === 0 ? 25 * K.TPS : K.respawnOf(q.up[3])); });
      pk.on = 0; pk.t = s.tick + rs; emit(s, ['pk', k, i]);
    }
  }
  for (const pk of s.pick) if (!pk.on && s.tick >= pk.t) pk.on = 1;
  if (s.tick - s.t0 >= K.MATCH_T) finish(s, 'time');
}

// ---------------------------------------------------------------- viditelnost a snímky
export function canSee(s, v, e) {
  const dx = e.x - v.x, dy = e.y - v.y, d = Math.hypot(dx, dy);
  if (d > K.FLASH_RANGE || !K.los(s.map, v.x, v.y, e.x, e.y)) return false;
  if (d <= v.amb) return true;
  if (v.light && d <= v.cr) { let da = Math.atan2(dy, dx) - v.aim; da = Math.abs(((da + Math.PI * 3) % (Math.PI * 2)) - Math.PI); if (da <= v.ch) return true; }
  if (e.light && d <= K.GLOW_RANGE) return true;
  return e.flash > 0;
}
const r1 = (v) => Math.round(v * 10) / 10;
export function snapFor(s, vi) {
  const me = s.p[vi]; const list = [];
  for (let j = 0; j < s.n; j++) {
    if (j === vi) continue; const q = s.p[j]; if (!q.alive || !me.alive) { continue; }
    if (canSee(s, me, q)) list.push([j, rd(q.x), rd(q.y), Math.round(q.aim * 100) / 100, q.hp, q.light, q.flash > 0 ? 1 : 0, q.inv > 0 ? 1 : 0, q.w]);
  }
  const vis = new Set(list.map((l) => l[0])); const ev = []; const heard = new Set();
  for (const e of s.ev) {
    const t = e[0];
    if (t === 'sh') {
      const sh = e[1]; const q = s.p[sh];
      if (sh === vi || vis.has(sh)) { ev.push(e); continue; }
      if (me.alive && K.los(s.map, me.x, me.y, e[4], e[5]) && Math.hypot(e[4] - me.x, e[5] - me.y) < 140) { ev.push(e); continue; }
      const d = Math.hypot(q.x - me.x, q.y - me.y);
      if (d < K.HEAR_RANGE && !heard.has(sh)) { heard.add(sh); ev.push(['hr', Math.round(Math.atan2(q.y - me.y, q.x - me.x) * 100) / 100, Math.round((1 - d / K.HEAR_RANGE) * 100) / 100, e[6]]); }
    } else if (t === 'ht') { if (e[1] === vi || e[5] === vi || vis.has(e[1])) ev.push(e); }
    else ev.push(e);
  }
  const bits = s.pick.reduce((a, pk, k) => a | ((pk.on && ((s.items[k].own >> vi) & 1) ? 1 : 0) << k), 0);   // jen předměty, které viewer vidí
  const W = WEAPONS[me.w];
  return {
    k: s.tick, ph: s.ph, tm: s.ph === 0 ? Math.ceil((K.COUNT_T - s.tick) / K.TPS) : Math.max(0, Math.ceil((K.MATCH_T - (s.tick - s.t0)) / K.TPS)),
    me: [r1(me.x), r1(me.y), Math.round(me.aim * 100) / 100, me.hp, me.alive, me.rt, me.w, me.mag[me.w], me.res[me.w], me.have, me.rl ? Math.round((1 - me.rl / W.rl) * 100) / 100 : 0, me.light, me.inv > 0 ? 1 : 0],
    p: list, sc: s.p.map((p) => [p.kills, p.deaths]), pk: bits, ev, ov: s.over ? s.over.winner : null,
  };
}
export const clearEvents = (s) => { s.ev = []; };
