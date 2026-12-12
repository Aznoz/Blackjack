// ŽELEZNÉ PĚSTI – simulace souboje 1 na 1 (pevný krok 60 tiků za sekundu, bez náhody, takže stejné vstupy dají vždy stejný průběh).
// Server podle ní rozhoduje o všem; prohlížeč ji používá jen v tréninku. Vstup hráče je maska tlačítek (BTN).
import { TPS, W, WALL, HW, H_STAND, H_CROUCH, H_AIR, GRAV, JUMP_VY, JUMP_VX, ROUNDS_TO_WIN, ROUND_SECS, INTRO_T, KO_T, TIMEUP_T, METER_MAX, SUPER_COST, BUF, BTN, ST, MOVES, CHARS, clamp } from './shared.js';

export const MOVE_IDS = Object.keys(MOVES);
export const KINDS = ['shuriken', 'ice', 'spike', 'beam', 'fire'];
export const PHASES = ['intro', 'fight', 'ko', 'over'];
const ACTIONABLE = new Set([ST.IDLE, ST.WALK, ST.CROUCH, ST.BLOCK]);
export const isActionable = (f) => ACTIONABLE.has(f.st) && f.lock <= 0;

function mkFighter(ci, idx) {
  const c = CHARS[ci];
  return { idx, ci, c, x: 0, y: 0, vx: 0, vy: 0, face: 1, st: ST.IDLE, t: 0, hp: c.hp, meter: 0, mv: null, fr: -1, actTick: -1, hitW: [], contact: 0, air: false, airUsed: false, cr: false, stun: 0, lock: 0, combo: 0, jug: 0, jd: 0, dead: false, inp: 0, prev: 0, buf: [], acts: 0, hits: 0, dmgDone: 0 };
}
export function newSim(chars) {
  const s = { tick: 0, phase: 0, pt: 0, round: 1, wins: [0, 0], time: ROUND_SECS * TPS, freeze: 0, f: [mkFighter(chars[0], 0), mkFighter(chars[1], 1)], pr: [], pid: 0, ev: [], over: null, timeup: false, koWinner: -1, roundLog: [] };
  resetRound(s);
  return s;
}
function resetRound(s) {
  s.phase = 0; s.pt = 0; s.time = ROUND_SECS * TPS; s.pr = []; s.freeze = 0; s.timeup = false; s.koWinner = -1;
  s.f.forEach((f, i) => {
    f.x = W / 2 + (i === 0 ? -170 : 170); f.y = 0; f.vx = 0; f.vy = 0; f.face = i === 0 ? 1 : -1; f.st = ST.IDLE; f.t = 0; f.hp = f.c.hp; f.meter = 0; f.mv = null; f.fr = -1; f.actTick = -1; f.hitW = [];
    f.contact = 0; f.air = false; f.airUsed = false; f.cr = false; f.stun = 0; f.lock = 0; f.combo = 0; f.jug = 0; f.dead = false; f.buf = []; f.prev = f.inp;
  });
  s.ev.push(['round', s.round]);
}
export function setInput(s, i, mask) {
  let m = (Number(mask) | 0) & 255;
  if ((m & BTN.L) && (m & BTN.R)) m &= ~(BTN.L | BTN.R);
  if ((m & BTN.U) && (m & BTN.D)) m &= ~BTN.D;
  s.f[i].inp = m;
}
const fwdBit = (f) => (f.face > 0 ? BTN.R : BTN.L);
const backBit = (f) => (f.face > 0 ? BTN.L : BTN.R);

function updateBuffer(s, f) {
  const pressed = f.inp & ~f.prev; f.prev = f.inp;
  const dir = f.inp & BTN.D ? 'd' : f.inp & fwdBit(f) ? 'f' : '';
  for (const [bit, k] of [[BTN.P, 'P'], [BTN.K, 'K'], [BTN.S, 'S']]) if (pressed & bit) f.buf.push({ k, dir, t: s.tick });
  if (f.buf.length) f.buf = f.buf.filter((e) => e.t > s.tick - BUF).slice(-4);
}
/** Který útok se spustí z daného stisku. */
function pickMove(s, f, e, air) {
  const c = f.c;
  if (air) { if (f.airUsed) return null; return e.k === 'P' ? 'ap' : e.k === 'K' ? 'ak' : null; }
  if (e.k === 'P') return e.dir === 'd' ? 'upper' : e.dir === 'f' ? 'heavy' : 'p1';
  if (e.k === 'K') return e.dir === 'd' ? 'sweep' : e.dir === 'f' ? 'knee' : 'k1';
  let id = e.dir === 'd' ? c.sp.dS : e.dir === 'f' ? (f.meter >= SUPER_COST ? c.sp.fS : c.sp.S) : c.sp.S;
  const m = MOVES[id];
  if (m.proj && m.proj.kind !== 'beam' && s.pr.some((p) => p.ow === f.idx && p.kind === m.proj.kind)) return null;   // z každé střely jen jedna naráz
  if (m.cost && f.meter < m.cost) id = c.sp.S;
  return id;
}
function startMove(s, f, id) {
  const m = MOVES[id]; f.st = ST.ATK; f.t = 0; f.mv = id; f.fr = -1; f.hitW = []; f.contact = 0; f.buf = []; f.acts++;
  if (m.cost) f.meter -= m.cost;
  if (m.air) f.airUsed = true;
  s.ev.push(['mv', f.idx, MOVE_IDS.indexOf(id)]);
}
function spawnProj(s, f, m) {
  const P = m.proj; let x = f.x + f.face * P.ox; if (P.kind === 'spike') x = clamp(x, WALL, W - WALL);
  const y = P.oy === 0 ? 0 : f.y + P.oy - P.h / 2;
  s.pr.push({ id: ++s.pid, ow: f.idx, x, y, vx: f.face * P.vx, w: P.w, h: P.h, life: P.life, delay: P.delay || 0, kind: P.kind, face: f.face, P, done: false });
  s.ev.push(['proj', f.idx, KINDS.indexOf(P.kind)]);
}
function faceOpp(s, f) { const o = s.f[1 - f.idx]; if (Math.abs(o.x - f.x) > 3) f.face = o.x > f.x ? 1 : -1; }

function stepFighter(s, f, o) {
  const fighting = s.phase === 1;
  f.actTick = -1;
  if (f.lock > 0 && f.st !== ST.ATK) f.lock--;
  if (ACTIONABLE.has(f.st) || f.st === ST.PREJUMP) { f.combo = 0; f.jug = 0; }
  switch (f.st) {
    case ST.IDLE: case ST.WALK: case ST.CROUCH: case ST.BLOCK: {
      f.vx *= 0.7; faceOpp(s, f);
      if (!fighting || f.lock > 0) { f.st = ST.IDLE; break; }
      if (f.buf.length) {   // nejnovější stisk ze zásobníku spustí útok
        for (let k = f.buf.length - 1; k >= 0; k--) { const id = pickMove(s, f, f.buf[k], false); if (id) { startMove(s, f, id); stepAttack(s, f, o); return; } }
      }
      const inp = f.inp;
      if (inp & BTN.U) { f.st = ST.PREJUMP; f.t = 0; f.jd = inp & BTN.L ? -1 : inp & BTN.R ? 1 : 0; break; }
      if (inp & BTN.B) { f.st = ST.BLOCK; f.cr = !!(inp & BTN.D); f.t++; break; }
      if (inp & BTN.D) { f.st = ST.CROUCH; f.cr = true; break; }
      f.cr = false;
      const dx = inp & BTN.R ? 1 : inp & BTN.L ? -1 : 0;
      if (dx) { const fwd = dx === f.face; f.vx = dx * (fwd ? f.c.walk : f.c.back); f.st = ST.WALK; } else f.st = ST.IDLE;
      break;
    }
    case ST.PREJUMP:
      f.t++; if (f.t >= 4) { f.st = ST.AIR; f.air = true; f.airUsed = false; f.vy = JUMP_VY; f.vx = f.jd * JUMP_VX; f.y = 0.01; f.t = 0; s.ev.push(['jump', f.idx]); }
      break;
    case ST.AIR:
      f.t++; physicsAir(s, f);
      if (fighting && f.buf.length) for (let k = f.buf.length - 1; k >= 0; k--) { const id = pickMove(s, f, f.buf[k], true); if (id) { startMove(s, f, id); stepAttack(s, f, o); return; } }
      break;
    case ST.ATK: stepAttack(s, f, o); return;
    case ST.HIT: f.t++; f.vx *= 0.82; if (f.t >= f.stun) { f.st = ST.IDLE; f.t = 0; } break;
    case ST.BSTUN: f.t++; f.vx *= 0.82; f.cr = !!(f.inp & BTN.D); if (f.t >= f.stun) { f.st = f.inp & BTN.B ? ST.BLOCK : ST.IDLE; f.t = 0; } break;
    case ST.AIRHIT: f.t++; physicsAir(s, f); break;
    case ST.DOWN: f.t++; f.vx *= 0.85; if (f.t >= 42 && !f.dead) { f.st = ST.GETUP; f.t = 0; } break;
    case ST.GETUP: f.t++; if (f.t >= 18) { f.st = ST.IDLE; f.t = 0; f.lock = 0; } break;
    case ST.KO: f.vx *= 0.85; f.t++; break;
    case ST.WIN: f.t++; f.vx *= 0.8; break;
    default:
  }
  f.x += f.vx; f.x = clamp(f.x, WALL, W - WALL);
}
function physicsAir(s, f) {
  f.x += f.vx; f.y += f.vy; f.vy -= GRAV;
  f.x = clamp(f.x, WALL, W - WALL);
  if (f.y <= 0 && f.vy < 0) {
    f.y = 0; f.air = false;
    if (f.st === ST.AIRHIT) {
      f.vx *= 0.4; f.vy = 0;
      if (f.dead) { f.st = ST.KO; f.t = 0; } else { f.st = ST.DOWN; f.t = 0; }
      s.ev.push(['down', f.idx, f.x]);
    } else { f.vx = 0; f.vy = 0; f.st = ST.IDLE; f.t = 0; f.lock = 3; s.ev.push(['land', f.idx]); }
  }
}
function lastActEnd(m) { return m.acts[m.acts.length - 1][1]; }
function stepAttack(s, f, o) {
  const m = MOVES[f.mv]; const fr = f.t;
  const fighting = s.phase === 1;
  // zrušení do dalšího útoku (komba): po konci aktivních tiků, když útok zasáhl (nebo byl zablokován)
  if (fighting && f.contact && f.buf.length && fr >= lastActEnd(m) && !m.air) {
    for (let k = f.buf.length - 1; k >= 0; k--) {
      const e = f.buf[k]; let id = null;
      const key = (e.k === 'S' ? '' : e.dir) + e.k;
      for (const r of m.cn || []) if (r[0] === key && (r[2] === 'c' ? f.contact >= 1 : f.contact === 2)) { id = r[1]; break; }
      if (!id && e.k === 'S' && m.sc && (m.sc === 'c' ? f.contact >= 1 : f.contact === 2)) id = pickMove(s, f, e, false);
      if (id) { startMove(s, f, id); return stepAttack(s, f, o); }
    }
  }
  if (!m.air && fr >= m.total) { f.st = ST.IDLE; f.t = 0; f.mv = null; f.vx = 0; return; }
  if (m.mv) for (const [a, b, v] of m.mv) if (fr >= a && fr < b) f.x += v * f.face;
  if (m.proj && fr === m.s) spawnProj(s, f, m);
  if (m.air) { physicsAir(s, f); if (!f.air) { f.mv = null; f.lock = 4; return; } } else { f.vx *= 0.82; f.x += f.vx; }
  f.x = clamp(f.x, WALL, W - WALL);
  f.fr = fr; f.actTick = s.tick; f.t++;
}

// ---------------------------------------------------------------- zásahy
function hurtRect(f) {
  if (f.st === ST.DOWN || f.st === ST.GETUP || f.st === ST.KO) return null;
  let h = H_STAND;
  if (f.y > 0.5 || f.st === ST.AIR || f.st === ST.AIRHIT) h = H_AIR;
  else if (f.st === ST.CROUCH || ((f.st === ST.BLOCK || f.st === ST.BSTUN) && f.cr) || (f.st === ST.ATK && MOVES[f.mv] && MOVES[f.mv].crh)) h = H_CROUCH;
  return { x0: f.x - HW, x1: f.x + HW, y0: f.y, y1: f.y + h };
}
const overlap = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
function isInv(f) { if (f.st === ST.ATK && f.mv) { const m = MOVES[f.mv]; if (m.inv && f.fr >= m.inv[0] && f.fr <= m.inv[1]) return true; } return false; }

function collect(s) {
  const out = [];
  for (const a of s.f) {
    if (a.st !== ST.ATK || a.actTick !== s.tick) continue;
    const m = MOVES[a.mv]; if (!m.box) continue;
    const wi = m.acts.findIndex(([x, y]) => a.fr >= x && a.fr < y); if (wi < 0 || a.hitW[wi]) continue;
    const d = s.f[1 - a.idx]; const hr = hurtRect(d); if (!hr || isInv(d)) continue;
    if (m.grab && (d.air || d.st === ST.HIT || d.st === ST.AIRHIT)) continue;
    const [b0, b1, y0, y1] = m.box;
    const rect = a.face > 0 ? { x0: a.x + b0, x1: a.x + b1 } : { x0: a.x - b1, x1: a.x - b0 };
    rect.y0 = a.y + y0; rect.y1 = a.y + y1;
    if (overlap(rect, hr)) out.push({ a, d, m, wi, p: null });
  }
  for (const p of s.pr) {
    if (p.done || p.delay > 0) continue;
    const a = s.f[p.ow], d = s.f[1 - p.ow]; const hr = hurtRect(d); if (!hr || isInv(d)) continue;
    if (overlap({ x0: p.x - p.w / 2, x1: p.x + p.w / 2, y0: p.y, y1: p.y + p.h }, hr)) out.push({ a, d, m: { ...p.P, ty: 'mid', box: true, acts: [[0, 1]] }, wi: 0, p });
  }
  return out;
}
function applyHit(s, r) {
  const { a, d, m, wi, p } = r;
  const away = a.x <= d.x ? 1 : -1;
  const special = !!p || !!m.cost || a.c.sp.S === m.id || a.c.sp.dS === m.id;
  const last = !p && m.fin && wi === m.acts.length - 1;
  const mm = last ? { ...m, ...m.fin } : m;
  if (!p) a.hitW[wi] = true; else if (!p.P.pierce) p.done = true;
  // blok
  const holding = (d.inp & BTN.B) && !d.air && !m.grab && (ACTIONABLE.has(d.st) || d.st === ST.BSTUN);
  const cb = !!(d.inp & BTN.D);
  const blocked = holding && !(mm.ty === 'low' && !cb) && !(mm.ty === 'ovh' && cb);
  const atWall = d.x <= WALL + 6 || d.x >= W - WALL - 6;
  if (blocked) {
    d.st = ST.BSTUN; d.t = 0; d.stun = mm.bs; d.cr = cb; d.vx = away * (mm.kbb ?? mm.kb ?? 3); d.mv = null;
    if (atWall) a.vx = -away * (mm.kbb ?? 3) * 0.9;
    const chip = special ? Math.round(mm.dmg * 0.1 * a.c.dmg) : 0; if (chip) d.hp = Math.max(1, d.hp - chip);
    a.contact = Math.max(a.contact, 1); a.meter = Math.min(METER_MAX, a.meter + 2); d.meter = Math.min(METER_MAX, d.meter + 2);
    s.freeze = Math.max(s.freeze, 3); s.ev.push(['blk', a.idx, (a.x + d.x) / 2, d.y + 110, chip]);
    return;
  }
  if (d.st === ST.AIRHIT && d.jug >= 4 && !d.dead) return;   // limit komba ve vzduchu
  d.combo++;
  const scale = Math.max(0.3, 1 - 0.07 * (d.combo - 1));
  const dmg = Math.max(1, Math.round(mm.dmg * a.c.dmg * scale));
  d.hp = Math.max(0, d.hp - dmg); a.hits++; a.dmgDone += dmg;
  a.contact = 2; a.meter = Math.min(METER_MAX, a.meter + Math.round(dmg * 0.09)); d.meter = Math.min(METER_MAX, d.meter + Math.round(dmg * 0.05));
  const launch = mm.launch || 0;
  const airborne = d.y > 0.5 || d.st === ST.AIR || d.st === ST.AIRHIT;
  const dead = d.hp <= 0;
  if (dead) d.dead = true;
  if (launch || airborne || mm.kd || dead) {
    const wasAir = d.st === ST.AIRHIT;
    d.st = ST.AIRHIT; d.t = 0; d.air = true; d.mv = null; d.jug = wasAir ? d.jug + 1 : 1;
    d.vy = dead ? 10 : launch ? launch : airborne ? Math.max(6.5, wasAir ? 6.5 : 8) : 6;
    d.vx = away * (dead ? 5 : launch ? 3.5 : airborne ? 3 : 3.2 + (mm.kb || 0) * 0.15); d.y = Math.max(d.y, 1);
  } else {
    d.st = ST.HIT; d.t = 0; d.mv = null; d.stun = Math.max(9, mm.hs - Math.max(0, d.combo - 4)); d.vx = away * (mm.kb ?? 3);
  }
  if (atWall) a.vx = -away * (mm.kb || 3) * 0.8;
  const heavy = launch || mm.kd || dmg >= 60 ? 1 : 0;
  s.freeze = Math.max(s.freeze, dead ? 16 : launch || mm.kd ? 9 : dmg >= 55 ? 6 : 4);
  s.ev.push(['hit', a.idx, (a.x + d.x) / 2, d.y + (m.box && m.box !== true ? (m.box[2] + m.box[3]) / 2 : 110), dmg, d.combo, heavy, p ? KINDS.indexOf(p.kind) : -1]);
}

// ---------------------------------------------------------------- tik
function stepProjectiles(s) {
  for (const p of s.pr) {
    if (p.delay > 0) { p.delay--; continue; }
    p.x += p.vx; p.life--;
    if (p.life <= 0 || p.x < -80 || p.x > W + 80) p.done = true;
  }
  // střely proti sobě se zničí (paprsek ničí ostatní)
  for (let i = 0; i < s.pr.length; i++) for (let j = i + 1; j < s.pr.length; j++) {
    const a = s.pr[i], b = s.pr[j]; if (a.done || b.done || a.ow === b.ow || a.delay > 0 || b.delay > 0 || a.kind === 'spike' || b.kind === 'spike') continue;
    if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 && a.y < b.y + b.h && b.y < a.y + a.h) {
      if (a.kind !== 'beam') a.done = true; if (b.kind !== 'beam') b.done = true; s.ev.push(['clash', (a.x + b.x) / 2, a.y + a.h / 2]);
    }
  }
  s.pr = s.pr.filter((p) => !p.done);
}
function separate(s) {
  const [a, b] = s.f;
  if (a.y > 40 || b.y > 40) return;
  const dx = b.x - a.x; const gap = 2 * HW - 2;
  if (Math.abs(dx) < gap) {
    const push = (gap - Math.abs(dx)); const dir = dx === 0 ? (a.face > 0 ? 1 : -1) : Math.sign(dx);
    let pa = push / 2, pb = push / 2;
    if ((a.x <= WALL + 0.5 && dir > 0) || (a.x >= W - WALL - 0.5 && dir < 0)) { pa = 0; pb = push; }
    if ((b.x >= W - WALL - 0.5 && dir > 0) || (b.x <= WALL + 0.5 && dir < 0)) { pb = 0; pa = push; }
    a.x -= dir * pa; b.x += dir * pb;
  }
  a.x = clamp(a.x, WALL, W - WALL); b.x = clamp(b.x, WALL, W - WALL);
}
function endRound(s, winner, timeup) {
  s.phase = 2; s.pt = 0; s.koWinner = winner; s.timeup = !!timeup;
  if (winner >= 0) s.wins[winner]++; else { s.wins[0]++; s.wins[1]++; }
  s.roundLog.push({ winner, hp: s.f.map((f) => f.hp), timeup: !!timeup });
  s.ev.push([timeup ? 'time' : 'ko', winner]);
}
export function tick(s) {
  s.tick++;
  for (const f of s.f) updateBuffer(s, f);
  if (s.phase === 0) {
    s.pt++; for (const f of s.f) stepFighter(s, f, s.f[1 - f.idx]); separate(s);
    if (s.pt >= INTRO_T) { s.phase = 1; s.pt = 0; s.ev.push(['fight']); }
    return;
  }
  if (s.freeze > 0) { s.freeze--; for (const f of s.f) for (const e of f.buf) e.t++; return; }   // při hitstopu zásobník stisků nestárne
  s.pt++;
  if (s.phase === 1) s.time--;
  for (const f of s.f) stepFighter(s, f, s.f[1 - f.idx]);
  stepProjectiles(s);
  if (s.phase === 1) {
    for (const r of collect(s)) applyHit(s, r);
    separate(s);
    const [a, b] = s.f;
    if (a.dead || b.dead) { endRound(s, a.dead && b.dead ? -1 : a.dead ? 1 : 0, false); }
    else if (s.time <= 0) { const ra = a.hp / a.c.hp, rb = b.hp / b.c.hp; endRound(s, Math.abs(ra - rb) < 1e-9 ? -1 : ra > rb ? 0 : 1, true); }
    return;
  }
  separate(s);
  if (s.phase === 2) {
    if (s.koWinner >= 0 && s.pt > 50) { const w = s.f[s.koWinner]; if (ACTIONABLE.has(w.st) || w.st === ST.WIN) { if (w.st !== ST.WIN) { w.st = ST.WIN; w.t = 0; } } }
    if (s.pt >= (s.timeup ? TIMEUP_T : KO_T)) {
      const [w0, w1] = s.wins;
      if (w0 >= ROUNDS_TO_WIN || w1 >= ROUNDS_TO_WIN) {
        s.phase = 3; s.pt = 0; s.over = { winner: w0 === w1 ? -1 : w0 > w1 ? 0 : 1 };
        s.ev.push(['over', s.over.winner]);
        for (const f of s.f) if (f.idx === s.over.winner && f.st !== ST.WIN && !f.dead) { f.st = ST.WIN; f.t = 0; }
      } else { s.round++; resetRound(s); }
    }
    return;
  }
  if (s.phase === 3) s.pt++;
}

// ---------------------------------------------------------------- snímek pro klienty
const r1 = (v) => Math.round(v * 10) / 10;
export function snap(s) {
  const o = {
    k: s.tick, ph: s.phase, pt: s.pt, tm: Math.ceil(s.time / TPS), rd: s.round, w: s.wins.slice(), fz: s.freeze > 0 ? 1 : 0,
    f: s.f.map((f) => [r1(f.x), r1(f.y), f.face, f.st, f.t, f.mv ? MOVE_IDS.indexOf(f.mv) : -1, f.hp, Math.round(f.meter), f.combo, f.cr ? 1 : 0, f.fr, f.vx > 0.5 ? 1 : f.vx < -0.5 ? -1 : 0]),
    p: s.pr.map((p) => [p.id, KINDS.indexOf(p.kind), r1(p.x), r1(p.y), p.face, p.w, p.h, p.delay]),
  };
  if (s.ev.length) o.ev = s.ev;
  if (s.over) o.ov = s.over.winner;
  return o;
}
export const clearEvents = (s) => { s.ev = []; };
