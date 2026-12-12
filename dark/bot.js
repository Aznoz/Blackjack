// TMA – boti. Vidí a slyší jen to, co smí vidět a slyšet hráč (canSee, ozvěny výstřelů); cesty hledají po dlaždicích (BFS). Tři úrovně: Nováček, Lovec, Stín.
import * as K from './shared.js?v=2';
import { canSee } from './sim.js?v=2';
const { TILE, MW, MH } = K;
const LV = [
  { react: 22, err: 0.26, turn: 0.055, mem: 50, hear: 0.1, items: 0.25, strafe: 0 },
  { react: 11, err: 0.1, turn: 0.1, mem: 110, hear: 0.6, items: 1, strafe: 1 },
  { react: 5, err: 0.035, turn: 0.18, mem: 180, hear: 1, items: 1, strafe: 1 },
];
const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
function field(map, gx, gy) {
  const d = new Int16Array(MW * MH).fill(-1); const q = [gy * MW + gx]; d[q[0]] = 0;
  for (let h = 0; h < q.length; h++) {
    const c = q[h], x = c % MW, y = (c / MW) | 0;
    for (const [dx, dy] of NB) {
      const nx = x + dx, ny = y + dy; if (K.solid(map, nx, ny) || d[ny * MW + nx] >= 0) continue;
      if (dx && dy && (K.solid(map, x + dx, y) || K.solid(map, x, y + dy))) continue;
      d[ny * MW + nx] = d[c] + 1; q.push(ny * MW + nx);
    }
  }
  return d;
}
function angDiff(a, b) { let d = a - b; d = ((d + Math.PI * 3) % (Math.PI * 2)) - Math.PI; return d; }
export class Bot {
  constructor(level, idx, seed) {
    this.L = LV[K.clamp(level | 0, 0, 2)]; this.idx = idx; this.rs = (seed >>> 0) || 1;
    this.goal = null; this.fld = null; this.fKey = -1; this.fAt = -99; this.aim = null; this.noise = 0; this.seenSince = -1; this.lastSeen = null; this.lastTick = -99; this.inv = null;
    this.side = 1; this.sideAt = 0; this.px = 0; this.py = 0; this.stuckAt = 0; this.decideAt = 0; this.scan = this.rnd() * 6;
  }
  rnd() { this.rs = (this.rs + 0x6D2B79F5) >>> 0; let t = this.rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  setGoal(s, x, y) { const tx = K.clamp(Math.floor(x / TILE), 1, MW - 2), ty = K.clamp(Math.floor(y / TILE), 1, MH - 2); this.goal = [tx, ty]; this.fKey = -1; }
  wander(s) { for (let i = 0; i < 30; i++) { const tx = 2 + Math.floor(this.rnd() * (MW - 4)), ty = 2 + Math.floor(this.rnd() * (MH - 4)); if (!K.solid(s.map, tx, ty)) { this.goal = [tx, ty]; this.fKey = -1; return; } } }
  /** Směr po nejkratší cestě k cíli (dlaždice), vrací [mx,my] nebo null. */
  follow(s, me, tick) {
    if (!this.goal) return null;
    const key = this.goal[1] * MW + this.goal[0];
    if (key !== this.fKey || tick - this.fAt > 30) { this.fld = field(s.map, this.goal[0], this.goal[1]); this.fKey = key; this.fAt = tick; }
    const tx = Math.floor(me.x / TILE), ty = Math.floor(me.y / TILE), cur = this.fld[ty * MW + tx];
    if (cur === 0) return null; if (cur < 0) { this.goal = null; return null; }
    let best = null, bd = cur;
    for (const [dx, dy] of NB) {
      const nx = tx + dx, ny = ty + dy; if (K.solid(s.map, nx, ny)) continue; if (dx && dy && (K.solid(s.map, tx + dx, ty) || K.solid(s.map, tx, ty + dy))) continue;
      const v = this.fld[ny * MW + nx]; if (v >= 0 && v < bd) { bd = v; best = [nx, ny]; }
    }
    if (!best) return null;
    const cx = (best[0] + 0.5) * TILE - me.x, cy = (best[1] + 0.5) * TILE - me.y;
    return [Math.abs(cx) > 7 ? Math.sign(cx) : 0, Math.abs(cy) > 7 ? Math.sign(cy) : 0];
  }
  step(s) {
    const me = s.p[this.idx], L = this.L, t = s.tick;
    const cmd = { mx: 0, my: 0, a: me.aim, f: 0, l: 1, r: 0, w: me.w };
    if (!me.alive || s.ph !== 1) { this.goal = null; this.seenSince = -1; return cmd; }
    // vidím někoho?
    let tgt = null, td = 1e9;
    for (let j = 0; j < s.n; j++) { if (j === this.idx || !s.p[j].alive) continue; const q = s.p[j]; if (!canSee(s, me, q)) continue; const d = Math.hypot(q.x - me.x, q.y - me.y); if (d < td) { td = d; tgt = q; } }
    if (tgt) { if (t - this.lastTick > 12 || this.seenSince < 0) this.seenSince = t; this.lastSeen = { x: tgt.x, y: tgt.y, t }; this.lastTick = t; }
    else if (t - this.lastTick > 12) this.seenSince = -1;
    for (const e of s.evNow) {   // slyším výstřel
      if (e[0] !== 'sh' || e[1] === this.idx) continue; const q = s.p[e[1]]; const d = Math.hypot(q.x - me.x, q.y - me.y);
      if (d < K.HEAR_RANGE && this.rnd() < L.hear * 0.15 && !tgt) { this.lastSeen = { x: q.x + (this.rnd() - 0.5) * 240, y: q.y + (this.rnd() - 0.5) * 240, t }; this.goal = null; this.decideAt = 0; }
    }
    // rozhodnutí o cíli cesty
    if (!tgt && t >= this.decideAt) {
      this.decideAt = t + 20;
      const needHp = me.hp < me.hpMax * 0.45 && L.items > 0.5;
      let g = null;
      if (needHp) { let bd = 1e9; s.items.forEach((d, k) => { if (d.k === 0 && s.pick[k].on && ((d.own >> this.idx) & 1)) { const dd = Math.hypot(d.x - me.x, d.y - me.y); if (dd < bd) { bd = dd; g = d; } } }); }
      if (!g && this.lastSeen && t - this.lastSeen.t < L.mem) g = this.lastSeen;
      if (!g && this.rnd() < L.items * 0.5) { let bd = 1e9; s.items.forEach((d, k) => { if (!s.pick[k].on || d.k === 0 || !((d.own >> this.idx) & 1)) return; const wi = d.k; if ((me.have >> wi) & 1 && me.res[wi] > 20) return; const dd = Math.hypot(d.x - me.x, d.y - me.y); if (dd < bd) { bd = dd; g = d; } }); }
      if (g) this.setGoal(s, g.x, g.y); else if (!this.goal) this.wander(s);
    }
    // zbraň: vybere tu, která se na dané vzdálenost nejvíc vyplatí (poškození za sekundu × šance trefit)
    let w = 0, best = -1, curSc = -1;
    const dd = tgt ? td : 400;
    for (let i = 0; i < K.NW; i++) {
      if (!((me.have >> i) & 1) || (me.mag[i] === 0 && me.res[i] === 0)) continue; const Wi = K.WEAPONS[i];
      if (tgt && dd > Wi.range) continue;
      let sc = Wi.dmg * Wi.pel * (K.TPS / Math.max(Wi.rof, Wi.auto ? 1 : 12)) * K.clamp(1 - (Wi.spread * dd) / 30, 0.08, 1);
      if (me.mag[i] === 0) sc *= 0.3; if (!tgt) sc = Wi.range + Wi.dmg;   // bez cíle: dosah a síla
      if (i === me.w) curSc = sc;
      if (sc > best) { best = sc; w = i; }
    }
    if (curSc >= 0 && curSc * 1.3 >= best) w = me.w;   // kvůli přepínání se neztrácí čas
    cmd.w = w;
    const W = K.WEAPONS[me.w];
    let wantA = null, mv = null;
    if (tgt) {
      wantA = Math.atan2(tgt.y - me.y, tgt.x - me.x);
      const range = K.clamp(K.WEAPONS[me.w].range * 0.5, 160, 560);
      if (td > range + 70) { if (!this.goal || this.goal[0] !== Math.floor(tgt.x / TILE) || this.goal[1] !== Math.floor(tgt.y / TILE)) this.setGoal(s, tgt.x, tgt.y); mv = this.follow(s, me, t); }
      else {
        if (L.strafe) { if (t > this.sideAt) { this.side = this.rnd() < 0.5 ? -1 : 1; this.sideAt = t + 25 + Math.floor(this.rnd() * 40); } const px = -Math.sin(wantA) * this.side, py = Math.cos(wantA) * this.side; mv = [Math.abs(px) > 0.35 ? Math.sign(px) : 0, Math.abs(py) > 0.35 ? Math.sign(py) : 0]; }
        if (td < range - 90) { const bx = -Math.cos(wantA), by = -Math.sin(wantA); mv = [(mv ? mv[0] : 0) + (Math.abs(bx) > 0.35 ? Math.sign(bx) : 0), (mv ? mv[1] : 0) + (Math.abs(by) > 0.35 ? Math.sign(by) : 0)].map((v) => K.clamp(v, -1, 1)); }
      }
    } else {
      mv = this.follow(s, me, t);
      if (mv) wantA = Math.atan2(mv[1], mv[0]) + Math.sin(t * 0.045 + this.scan) * 0.55;
      else { this.goal = null; this.decideAt = 0; wantA = me.aim + 0.05; }
    }
    if (mv) { cmd.mx = mv[0]; cmd.my = mv[1]; }
    // zaseknutí
    if (t - this.stuckAt >= 24) { if (mv && (mv[0] || mv[1]) && Math.hypot(me.x - this.px, me.y - this.py) < 8) { if (!tgt) this.wander(s); this.side = -this.side; } this.px = me.x; this.py = me.y; this.stuckAt = t; }
    // míření (omezená rychlost otáčení + chyba)
    if (this.aim === null) this.aim = me.aim;
    if (t % 6 === 0) this.noise = (this.rnd() - 0.5) * 2 * L.err;
    if (wantA !== null) { const d = angDiff(wantA + (tgt ? this.noise : 0), this.aim); this.aim += K.clamp(d, -L.turn, L.turn); }
    cmd.a = this.aim;
    if (tgt && t - this.seenSince >= L.react && Math.abs(angDiff(wantA, this.aim)) < 0.07 + L.err * 0.5 && td < W.range) cmd.f = W.auto ? 1 : (t & 1);
    if (me.mag[me.w] === 0 || (!tgt && me.mag[me.w] < W.mag * 0.4)) cmd.r = 1;
    return cmd;
  }
}
