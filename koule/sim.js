// ŽRAVÉ KOULE – simulace arény (agar.io s traity). Čistá logika bez DOM i Node API, takže ji používá
// server (koule.js, online místnosti) i klient (offline trénink). Simulace běží s pevným krokem TICK.
import {
  WORLD, TAU, MAX_CELLS, START_MASS, PELLETS, VIRUSES, LEVELS, TICK, TRAITS, TRAIT_KEYS, PERKS, SKIN_IDS, BOT_NAMES,
  FX_KEYS, rad, clamp, modFor,
} from './shared.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const rndi = (a, b) => Math.floor(rnd(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const SUBSTEPS = 2;                // jeden tik serveru se počítá ve dvou menších krocích (přesnější srážky)
const MAX_PELLETS_SENT = 900;      // pojistka velikosti snímku
const MAX_EJECTS = 700;

// ------------------------------------------------------------------ vytvoření arény
/** cfg: { pop: kolik hráčů je v aréně celkem (lidé + boti), skill: 0.3–1 šikovnost botů, maxHumans } */
export function createArena(cfg = {}) {
  const a = {
    time: 0, tick: 0, nid: 1, cid: 1, pellets: [], ejects: [], viruses: [], zones: [], owners: [], ev: [],
    pop: Math.max(2, cfg.pop || 25), skill: cfg.skill ?? 0.78, maxHumans: cfg.maxHumans || 4,
  };
  for (let i = 0; i < PELLETS; i++) a.pellets.push(newPellet(a));
  for (let i = 0; i < VIRUSES; i++) a.viruses.push(newVirus(a));
  balanceBots(a);
  return a;
}

function newPellet(a) {
  const big = Math.random() < 0.12;
  return { id: a.nid++, x: rnd(20, WORLD - 20), y: rnd(20, WORLD - 20), m: big ? 3 : 1, h: rndi(0, 359), mv: 0 };
}
function newVirus(a, x, y) { return { id: a.nid++, x: x ?? rnd(300, WORLD - 300), y: y ?? rnd(300, WORLD - 300), m: 100, vx: 0, vy: 0, feed: 0 }; }

function newOwner(a, name, bot, trait) {
  const o = {
    id: a.nid++, ver: 1, name, bot, hue: rndi(0, 359), skin: 'shine', trait,
    perks: {}, pv: 1, mod: null, cells: [],
    fx: { dash: 0, shield: 0, phase: 0, magnet: 0, hunger: 0, drain: 0, poison: 0, slow: 0 },
    cd: 0, cdMax: 1, alive: false, kills: 0, peak: START_MASS, level: 0, pending: 0, offers: null,
    born: 0, respawnAt: 0, diedAt: 0, reviveUsed: false, killer: null, paid: false, uid: null,
    target: { x: WORLD / 2, y: WORLD / 2 }, mag: 1, ai: null, lastPos: { x: WORLD / 2, y: WORLD / 2 },
  };
  recompute(o);
  return o;
}
function recompute(o) { o.mod = modFor(o.trait, o.perks); }

export const totalMass = (o) => { let s = 0; for (const c of o.cells) s += c.m; return s; };
export function center(o) {
  let sx = 0, sy = 0, sm = 0;
  for (const c of o.cells) { sx += c.x * c.m; sy += c.y * c.m; sm += c.m; }
  return sm ? { x: sx / sm, y: sy / sm, m: sm } : { x: o.lastPos.x, y: o.lastPos.y, m: 0 };
}
function biggest(o) { let b = o.cells[0]; for (const c of o.cells) if (c.m > b.m) b = c; return b; }
const mkCell = (a, o, x, y, m) => ({ o, x, y, m, vx: 0, vy: 0, mergeAt: 0, id: a.cid++, dead: false });

function findSpawn(a) {
  let best = null, bd = -1;
  for (let i = 0; i < 14; i++) {
    const x = rnd(300, WORLD - 300), y = rnd(300, WORLD - 300);
    let md = 1e9;
    for (const o of a.owners) if (o.alive) for (const c of o.cells) {
      const d = Math.hypot(c.x - x, c.y - y) - rad(c.m);
      if (d < md) md = d;
    }
    if (md > bd) { bd = md; best = { x, y }; }
  }
  return best;
}
export function spawnOwner(a, o) {
  const p = findSpawn(a);
  recompute(o);
  const m = START_MASS * o.mod.start;
  o.cells = [mkCell(a, o, p.x, p.y, m)];
  o.alive = true; o.kills = 0; o.peak = m; o.level = 0; o.pending = 0; o.offers = null; o.born = a.time; o.paid = false;
  o.reviveUsed = false; o.killer = null; o.cd = 3; o.cdMax = 3;
  for (const k in o.fx) o.fx[k] = 0;
  o.fx.shield = 2.5;
  o.target = { x: p.x, y: p.y }; o.mag = 1; o.lastPos = { x: p.x, y: p.y };
  o.ver++; o.pv++;
}

// ------------------------------------------------------------------ lidé a boti
function botName(a) {
  const used = new Set(a.owners.map((o) => o.name));
  const free = BOT_NAMES.filter((n) => !used.has(n));
  return free.length ? pick(free) : pick(BOT_NAMES) + rndi(2, 99);
}
function addBot(a) {
  const b = newOwner(a, botName(a), true, pick(TRAIT_KEYS));
  b.skin = pick(SKIN_IDS);
  b.ai = { t: rnd(0, 0.3), skill: clamp(a.skill * rnd(0.85, 1.05), 0.3, 1), ang: rnd(0, TAU), mode: 'wander' };
  a.owners.push(b); spawnOwner(a, b);
  let k = rnd(1, 5);
  if (Math.random() < 0.15) k *= rnd(2, 5);
  b.cells[0].m = START_MASS * k;
  b.fx.shield = 0;
  return b;
}
/** Dorovná počet botů tak, aby (lidé + boti) = pop. Při přebytku odstraní mrtvé, jinak nejmenší. */
export function balanceBots(a) {
  const humans = a.owners.filter((o) => !o.bot).length;
  const want = Math.max(4, a.pop - humans);
  let bots = a.owners.filter((o) => o.bot);
  while (bots.length < want) { addBot(a); bots = a.owners.filter((o) => o.bot); }
  while (bots.length > want) {
    let v = bots.find((b) => !b.alive);
    if (!v) { v = bots[0]; for (const b of bots) if (totalMass(b) < totalMass(v)) v = b; }
    a.owners.splice(a.owners.indexOf(v), 1);
    bots = bots.filter((b) => b !== v);
  }
}
export const humansOf = (a) => a.owners.filter((o) => !o.bot);

/** Přidá hráče-člověka a hned ho vysadí do arény. info: { name, trait, hue, skin } (už ověřené). */
export function addHuman(a, info) {
  const o = newOwner(a, String(info.name || 'Hráč').slice(0, 14), false, TRAITS[info.trait] ? info.trait : 'sprint');
  applyLook(o, info);
  a.owners.push(o);
  spawnOwner(a, o);
  balanceBots(a);
  return o;
}
function applyLook(o, info) {
  if (info.name) o.name = String(info.name).slice(0, 14);
  if (TRAITS[info.trait]) o.trait = info.trait;
  if (Number.isFinite(info.hue)) o.hue = ((Math.floor(info.hue) % 360) + 360) % 360;
  if (SKIN_IDS.includes(info.skin)) o.skin = info.skin;
}
export function removeHuman(a, o) {
  const i = a.owners.indexOf(o);
  if (i >= 0) a.owners.splice(i, 1);
  o.alive = false; o.cells = [];
  balanceBots(a);
}
/** Znovu vysadí mrtvého člověka (s novým vzhledem a traitem). */
export function respawnHuman(a, o, info) {
  if (o.alive) return false;
  applyLook(o, info || {});
  o.perks = {};
  spawnOwner(a, o);
  return true;
}

// ------------------------------------------------------------------ akce hráče
export function setTarget(o, x, y, mag) {
  if (Number.isFinite(x) && Number.isFinite(y)) { o.target.x = clamp(x, -2000, WORLD + 2000); o.target.y = clamp(y, -2000, WORLD + 2000); }
  o.mag = Number.isFinite(mag) ? clamp(mag, 0, 1) : 1;
}

const ABIL = {
  sprint(a, o) { o.fx.dash = 1.6; },
  tank(a, o) { o.fx.shield = 3.5; },
  magnet(a, o) { o.fx.magnet = 5; },
  toxic(a, o) { const c = center(o); a.zones.push({ x: c.x, y: c.y, r: 190, t: 7, o }); },
  ghost(a, o) { o.fx.phase = 3; },
  hunter(a, o) {
    for (const c of o.cells) {
      const dx = o.target.x - c.x, dy = o.target.y - c.y, d = Math.hypot(dx, dy) || 1;
      c.vx += dx / d * 1400; c.vy += dy / d * 1400;
    }
  },
  glutton(a, o) { o.fx.hunger = 6; },
  vamp(a, o) { o.fx.drain = 5; },
};
export function useAbility(a, o) {
  if (!o.alive || o.cd > 0.1) return false;   // 0.1 s tolerance: key press slightly before the ring fills is not lost
  ABIL[o.trait](a, o);
  o.cdMax = Math.max(1, TRAITS[o.trait].cd * o.mod.cd); o.cd = o.cdMax;
  const c = center(o); a.ev.push({ k: 'abil', o: o.id, x: c.x, y: c.y });
  return true;
}
export function splitOwner(a, o) {
  if (!o.alive) return false;
  const cs = o.cells.slice().sort((p, q) => q.m - p.m);
  const total = totalMass(o);
  let did = false;
  for (const c of cs) {
    if (o.cells.length >= MAX_CELLS) break;
    if (c.m < 36) continue;
    const half = c.m / 2; c.m = half;
    const dx = o.target.x - c.x, dy = o.target.y - c.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
    const n = mkCell(a, o, c.x + ux * rad(half) * 0.5, c.y + uy * rad(half) * 0.5, half);
    const sp = (520 + rad(half) * 2) * o.mod.split;
    n.vx = ux * sp; n.vy = uy * sp;
    c.mergeAt = n.mergeAt = a.time + (10 + total * 0.012) * o.mod.merge;
    o.cells.push(n); did = true;
  }
  return did;
}
export function ejectMass(a, o) {
  if (!o.alive) return false;
  let did = false;
  for (const c of o.cells) {
    if (c.m < 35 || a.ejects.length > MAX_EJECTS) continue;
    const dx = o.target.x - c.x, dy = o.target.y - c.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
    c.m -= 14;
    const r = rad(c.m);
    a.ejects.push({ id: a.nid++, x: c.x + ux * r, y: c.y + uy * r, vx: ux * 820, vy: uy * 820, m: 12, o, age: 0 });
    c.vx -= ux * 40; c.vy -= uy * 40; did = true;
  }
  return did;
}
function popCell(a, c, o) {
  const room = MAX_CELLS - o.cells.length;
  c.m += 40;
  if (room <= 0) return;
  const k = Math.min(room, 6 + Math.floor(c.m / 220));
  const keep = c.m * 0.45, each = (c.m - keep) / k;
  if (each < 8) return;
  c.m = keep;
  const mt = (10 + totalMass(o) * 0.012) * o.mod.merge;
  c.mergeAt = a.time + mt;
  for (let i = 0; i < k; i++) {
    const ang = TAU * i / k + rnd(-0.2, 0.2);
    const n = mkCell(a, o, c.x, c.y, each);
    n.vx = Math.cos(ang) * 560; n.vy = Math.sin(ang) * 560; n.mergeAt = a.time + mt;
    o.cells.push(n);
  }
  a.ev.push({ k: 'pop', o: o.id, x: c.x, y: c.y, h: o.hue });
}

// ------------------------------------------------------------------ vylepšení (perky)
function makeOffers(o) {
  const av = PERKS.filter((p) => (o.perks[p.id] || 0) < p.max).map((p) => p.id);
  for (let i = av.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [av[i], av[j]] = [av[j], av[i]]; }
  o.offers = av.slice(0, 3);
  if (!o.offers.length) { o.offers = null; o.pending = 0; }
}
export function choosePerk(a, o, i) {
  if (!o.alive || !o.offers) return false;
  const id = o.offers[Math.floor(i)]; if (!id) return false;
  o.perks[id] = (o.perks[id] || 0) + 1; recompute(o); o.pv++;
  o.pending = Math.max(0, o.pending - 1); o.offers = null;
  if (o.pending > 0) makeOffers(o);
  a.ev.push({ k: 'perk', o: o.id, p: id });
  return true;
}
function botPerk(o) {
  const av = PERKS.filter((p) => (o.perks[p.id] || 0) < p.max);
  if (!av.length) return;
  const p = pick(av); o.perks[p.id] = (o.perks[p.id] || 0) + 1; recompute(o);
}

// ------------------------------------------------------------------ AI botů
function botUseAbility(a, o, ctx) {
  if (o.cd > 0) return;
  const t = o.trait;
  if (ctx === 'flee' && (t === 'sprint' || t === 'ghost' || t === 'tank' || t === 'toxic')) useAbility(a, o);
  else if (ctx === 'chase' && (t === 'hunter' || t === 'vamp' || t === 'sprint')) useAbility(a, o);
  else if (ctx === 'idle' && (t === 'magnet' || t === 'glutton') && Math.random() < 0.4) useAbility(a, o);
}
function botAI(a, o, dt) {
  const ai = o.ai;
  ai.t -= dt;
  if (ai.t > 0) return;
  ai.t = 0.16 + (1 - ai.skill) * 0.4 + Math.random() * 0.12;
  const c0 = center(o), big = biggest(o), br = rad(big.m);
  const vision = 650 + br * 2.2;
  let fx = 0, fy = 0, flee = 0, prey = null, preyS = 0, preyD = 0;
  for (const oo of a.owners) {
    if (oo === o || !oo.alive || oo.fx.phase > 0) continue;
    for (const c of oo.cells) {
      const dx = c.x - c0.x, dy = c.y - c0.y, d = Math.hypot(dx, dy) || 1;
      if (d > vision + rad(c.m)) continue;
      if (c.m > big.m * 1.18 && o.fx.shield <= 0) {
        const gap = d - rad(c.m) - br, reach = 380 + rad(c.m) * 1.5;
        if (gap < reach) { const w = 1 - Math.max(gap, 0) / reach; fx -= dx / d * w; fy -= dy / d * w; flee += w; }
      } else if (big.m > c.m * o.mod.eat * 1.08 && oo.fx.shield <= 0) {
        const s = c.m / (d + 60);
        if (s > preyS) { preyS = s; prey = c; preyD = d; }
      }
    }
  }
  // viry
  if (big.m > 140 && !o.mod.virusImmune) {
    for (const v of a.viruses) {
      const dx = v.x - c0.x, dy = v.y - c0.y, d = Math.hypot(dx, dy) || 1;
      if (d < br + 220 && big.m > v.m * 1.2) { fx -= dx / d * 0.6; fy -= dy / d * 0.6; flee += 0.3; }
    }
  }
  // zdi
  const M = 350;
  if (c0.x < M) fx += (M - c0.x) / M;
  if (c0.x > WORLD - M) fx -= (c0.x - (WORLD - M)) / M;
  if (c0.y < M) fy += (M - c0.y) / M;
  if (c0.y > WORLD - M) fy -= (c0.y - (WORLD - M)) / M;

  let tx, ty;
  if (flee > 0.25) {
    const l = Math.hypot(fx, fy) || 1;
    let ex = fx / l, ey = fy / l;
    // před zdí zahýbá dopředu: čím blíž je zeď, tím víc z útěku „do zdi“ se mění na útěk podél ní (jinak by ho tam dohnali)
    const wall = (pos, dir) => { const dist = dir < 0 ? pos : WORLD - pos; return dir === 0 ? 0 : clamp(1 - (dist - 150) / 700, 0, 1); };
    const wxk = wall(c0.x, ex < -1e-6 ? -1 : ex > 1e-6 ? 1 : 0), wyk = wall(c0.y, ey < -1e-6 ? -1 : ey > 1e-6 ? 1 : 0);
    if (wxk > 0.01 || wyk > 0.01) {
      if (wxk > 0.6 && wyk > 0.6) { ex = WORLD / 2 - c0.x; ey = WORLD / 2 - c0.y; }          // roh: zpátky ke středu
      else {
        const sx = fx !== 0 ? Math.sign(fx) : (c0.x < WORLD / 2 ? 1 : -1), sy = fy !== 0 ? Math.sign(fy) : (c0.y < WORLD / 2 ? 1 : -1);
        const nx = ex * (1 - wxk) + (wyk > 0 ? sx * wyk * 0.8 * (Math.abs(ex) < 0.35 ? 1 : 0.4) : 0);   // zeď nahoře/dole → pohyb do strany
        const ny = ey * (1 - wyk) + (wxk > 0 ? sy * wxk * 0.8 * (Math.abs(ey) < 0.35 ? 1 : 0.4) : 0);   // zeď vlevo/vpravo → pohyb nahoru/dolů
        ex = nx; ey = ny;
      }
      const q = Math.hypot(ex, ey) || 1; ex /= q; ey /= q;
    }
    tx = c0.x + ex * 700; ty = c0.y + ey * 700; ai.mode = 'flee';
    if (flee > 0.7) botUseAbility(a, o, 'flee');
  } else if (prey) {
    tx = prey.x; ty = prey.y; ai.mode = 'chase';
    if (preyD < 600) botUseAbility(a, o, 'chase');
    if (o.cells.length < 3 && big.m > 80 && prey.m * 2.3 < big.m && preyD < 360 && Math.random() < ai.skill * 0.55) {
      o.target.x = prey.x; o.target.y = prey.y; splitOwner(a, o);
    }
  } else {
    let bp = null, bs = 0;
    for (const p of a.pellets) {
      const dx = p.x - c0.x, dy = p.y - c0.y;
      if (dx > vision || dx < -vision || dy > vision || dy < -vision) continue;
      let s = p.m / (Math.hypot(dx, dy) + 40);
      if (p.x < 300 || p.y < 300 || p.x > WORLD - 300 || p.y > WORLD - 300) s *= 0.5;      // u zdi je to nebezpečné
      if (s > bs) { bs = s; bp = p; }
    }
    if (bp) { tx = bp.x; ty = bp.y; ai.mode = 'pellet'; botUseAbility(a, o, 'idle'); }
    else { ai.ang += rnd(-0.6, 0.6); tx = c0.x + Math.cos(ai.ang) * 600; ty = c0.y + Math.sin(ai.ang) * 600; ai.mode = 'wander'; }
  }
  o.target.x = clamp(tx, 60, WORLD - 60); o.target.y = clamp(ty, 60, WORLD - 60);
  o.mag = 1;
}

// ------------------------------------------------------------------ jedno sežrání
const aliveCount = (o) => { let n = 0; for (const c of o.cells) if (!c.dead) n++; return n; };
function eatCell(a, p, q, d) {
  const o = p.o, v = q.o;
  // druhá šance
  if (v.perks.revive > 0 && !v.reviveUsed && aliveCount(v) === 1) {
    v.reviveUsed = true;
    q.m = Math.max(30, v.peak * 0.4);
    const ux = (q.x - p.x) / (d || 1), uy = (q.y - p.y) / (d || 1);
    q.vx = ux * 900; q.vy = uy * 900; v.fx.shield = 3.5;
    a.ev.push({ k: 'rev', o: v.id, x: q.x, y: q.y });
    return;
  }
  let gain = q.m;
  if (v.mod.poison) { gain *= 0.8; o.fx.poison = 4.5; }
  if (o.mod.vamp) gain *= 1 + o.mod.vamp;
  p.m += gain; q.dead = true; v.killer = o;
  a.ev.push({ k: 'eat', o: o.id, v: v.id, x: q.x, y: q.y, h: v.hue, n: Math.min(24, 6 + ((q.m / 20) | 0)) });
}
function killOwner(a, o) {
  o.alive = false; o.diedAt = a.time;
  const k = o.killer;
  if (k && k !== o) k.kills++;
  a.ev.push({
    k: 'die', o: o.id, bot: o.bot, kid: k && k !== o ? k.id : 0, kname: k && k !== o ? k.name : '', vname: o.name,
    peak: o.peak, kills: o.kills, secs: a.time - o.born,
  });
  if (o.bot) o.respawnAt = a.time + rnd(2, 5);
}

// ------------------------------------------------------------------ jeden tik
export function stepArena(a, dt = TICK) {
  const h = dt / SUBSTEPS;
  for (let i = 0; i < SUBSTEPS; i++) stepOnce(a, h);
  a.tick++;
}

function stepOnce(a, dt) {
  a.time += dt;
  const t = a.time, owners = a.owners, pellets = a.pellets;

  /* --- AI, časovače, znovuzrození botů --- */
  for (const o of owners) {
    if (!o.alive) {
      if (o.bot && t >= o.respawnAt) {
        o.trait = pick(TRAIT_KEYS); o.skin = pick(SKIN_IDS); o.hue = rndi(0, 359); o.perks = {};
        o.name = botName(a); spawnOwner(a, o); o.fx.shield = 2;
      }
      continue;
    }
    for (const k in o.fx) if (o.fx[k] > 0) o.fx[k] = Math.max(0, o.fx[k] - dt);
    if (o.cd > 0) o.cd = Math.max(0, o.cd - dt);
    if (o.bot) botAI(a, o, dt);
  }

  /* --- pohyb buněk --- */
  for (const o of owners) {
    if (!o.alive) continue;
    const m = o.mod;
    const sp = m.speed * (o.fx.dash > 0 ? 1.9 : 1) * (o.fx.phase > 0 ? 1.15 : 1) * (o.fx.poison > 0 ? 0.62 : 1) * (o.fx.slow > 0 ? 0.7 : 1);
    const fr = Math.exp(-4.2 * dt);
    for (const c of o.cells) {
      const dx = o.target.x - c.x, dy = o.target.y - c.y, d = Math.hypot(dx, dy);
      let vx = 0, vy = 0;
      if (d > 4) { const s = 620 * Math.pow(c.m, -0.3) * sp * Math.min(1, d / 110) * o.mag; vx = dx / d * s; vy = dy / d * s; }
      c.x += (vx + c.vx) * dt; c.y += (vy + c.vy) * dt;
      c.vx *= fr; c.vy *= fr;
      const lim = rad(c.m) * 0.5;
      c.x = clamp(c.x, lim, WORLD - lim); c.y = clamp(c.y, lim, WORLD - lim);
      if (m.decay && c.m > 45) c.m -= (c.m - 30) * 0.0012 * dt * m.decay;
    }
    if (o.cells.length) { o.lastPos.x = o.cells[0].x; o.lastPos.y = o.cells[0].y; }
  }

  /* --- magnety --- */
  for (const o of owners) {
    if (!o.alive) continue;
    const mg = o.mod.magnet + (o.fx.magnet > 0 ? 420 : 0);
    if (mg <= 0) continue;
    for (const c of o.cells) {
      const R = rad(c.m) + mg, R2 = R * R;
      for (const p of pellets) {
        const dx = c.x - p.x; if (dx > R || dx < -R) continue;
        const dy = c.y - p.y; if (dy > R || dy < -R) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 < R2 && d2 > 1) {
          const d = Math.sqrt(d2), pull = (1 - d / R) * 650 + 80;
          p.x += dx / d * pull * dt; p.y += dy / d * pull * dt; p.mv = a.tick + 1;
        }
      }
    }
  }

  /* --- kuličky --- */
  for (const o of owners) {
    if (!o.alive) continue;
    const hungry = o.fx.hunger > 0, pm = o.mod.pellet * (hungry ? 2 : 1);
    for (const c of o.cells) {
      const R = rad(c.m) * (hungry ? 1.3 : 1), R2 = R * R;
      for (let i = 0; i < pellets.length; i++) {
        const p = pellets[i];
        const dx = p.x - c.x; if (dx > R || dx < -R) continue;
        const dy = p.y - c.y; if (dy > R || dy < -R) continue;
        if (dx * dx + dy * dy < R2) { c.m += p.m * pm; pellets[i] = newPellet(a); }
      }
    }
  }

  /* --- vyplivnutá hmota --- */
  for (let i = a.ejects.length - 1; i >= 0; i--) {
    const e = a.ejects[i];
    e.age += dt; e.x += e.vx * dt; e.y += e.vy * dt;
    const f = Math.exp(-3.2 * dt); e.vx *= f; e.vy *= f;
    e.x = clamp(e.x, 6, WORLD - 6); e.y = clamp(e.y, 6, WORLD - 6);
    let gone = false;
    for (const v of a.viruses) {
      if (Math.hypot(v.x - e.x, v.y - e.y) < rad(v.m)) {
        v.feed++; gone = true;
        const l = Math.hypot(e.vx, e.vy);
        v.dirx = l > 1 ? e.vx / l : v.dirx || 1; v.diry = l > 1 ? e.vy / l : v.diry || 0;
        if (v.feed >= 7) {
          v.feed = 0;
          if (a.viruses.length < 45) { const nv = newVirus(a, v.x + v.dirx * 90, v.y + v.diry * 90); nv.vx = v.dirx * 700; nv.vy = v.diry * 700; a.viruses.push(nv); }
        }
        break;
      }
    }
    if (!gone) {
      outer: for (const o of owners) {
        if (!o.alive || o.fx.phase > 0) continue;
        for (const c of o.cells) {
          if (e.o === o && e.age < 0.45) continue;
          const R = rad(c.m);
          if (Math.abs(c.x - e.x) < R && Math.abs(c.y - e.y) < R && Math.hypot(c.x - e.x, c.y - e.y) < R) { c.m += e.m; gone = true; break outer; }
        }
      }
    }
    if (gone) a.ejects.splice(i, 1);
  }

  /* --- viry --- */
  for (const v of a.viruses) {
    if (v.vx || v.vy) {
      v.x = clamp(v.x + v.vx * dt, 70, WORLD - 70); v.y = clamp(v.y + v.vy * dt, 70, WORLD - 70);
      const f = Math.exp(-3.5 * dt); v.vx *= f; v.vy *= f; if (Math.abs(v.vx) + Math.abs(v.vy) < 5) v.vx = v.vy = 0;
    }
  }
  for (const o of owners) {
    if (!o.alive || o.mod.virusImmune || o.fx.phase > 0) continue;
    for (const c of o.cells.slice()) {
      if (c.dead) continue;
      for (let i = a.viruses.length - 1; i >= 0; i--) {
        const v = a.viruses[i];
        if (c.m > v.m * 1.15 && Math.hypot(v.x - c.x, v.y - c.y) < rad(c.m) - rad(v.m) * 0.3) {
          a.viruses.splice(i, 1); popCell(a, c, o); break;
        }
      }
    }
  }
  if (a.viruses.length < VIRUSES && Math.random() < dt * 0.4) a.viruses.push(newVirus(a));

  /* --- buňka × buňka --- */
  const all = [];
  for (const o of owners) if (o.alive) for (const c of o.cells) all.push(c);
  for (let i = 0; i < all.length; i++) {
    const p0 = all[i];
    for (let j = i + 1; j < all.length; j++) {
      const q0 = all[j];
      if (p0.dead) break;
      if (q0.dead) continue;
      const ra = rad(p0.m), rb = rad(q0.m), R = ra + rb;
      const dx = q0.x - p0.x, dy = q0.y - p0.y;
      if (dx > R || dx < -R || dy > R || dy < -R) continue;
      const d2 = dx * dx + dy * dy;
      if (d2 > R * R) continue;
      const d = Math.sqrt(d2) || 0.001;
      if (p0.o === q0.o) {
        if (t < p0.mergeAt || t < q0.mergeAt) {
          const ov = R - d, ux = dx / d, uy = dy / d, tot = p0.m + q0.m, k = Math.min(1, 10 * dt) * ov;
          const wa = q0.m / tot, wb = p0.m / tot;
          p0.x -= ux * k * wa; p0.y -= uy * k * wa; q0.x += ux * k * wb; q0.y += uy * k * wb;
        } else if (d < Math.max(ra, rb) - Math.min(ra, rb) * 0.25) {
          if (p0.m >= q0.m) { p0.m += q0.m; q0.dead = true; } else { q0.m += p0.m; p0.dead = true; }
        }
      } else {
        let p = p0, q = q0;
        if (q0.m > p0.m) { p = q0; q = p0; }
        if (p.o.fx.phase > 0 || q.o.fx.phase > 0 || q.o.fx.shield > 0) continue;
        if (p.m < q.m * p.o.mod.eat) continue;
        if (d > rad(p.m) - rad(q.m) * 0.35) continue;
        eatCell(a, p, q, d);
      }
    }
  }

  /* --- toxické oblaky a upíří kousnutí --- */
  for (let i = a.zones.length - 1; i >= 0; i--) {
    const z = a.zones[i]; z.t -= dt;
    if (z.t <= 0) { a.zones.splice(i, 1); continue; }
    for (const o of owners) {
      if (!o.alive || o === z.o || o.fx.phase > 0) continue;
      for (const c of o.cells) {
        if (Math.hypot(c.x - z.x, c.y - z.y) < z.r + rad(c.m) * 0.5) {
          o.fx.slow = 0.25;
          if (c.m > 14) c.m = Math.max(12, c.m - c.m * 0.06 * dt - 1.2 * dt);
        }
      }
    }
  }
  for (const o of owners) {
    if (!o.alive || o.fx.drain <= 0) continue;
    for (const c of o.cells) {
      const R = rad(c.m) + 30;
      for (const oo of owners) {
        if (oo === o || !oo.alive || oo.fx.shield > 0 || oo.fx.phase > 0) continue;
        for (const cc of oo.cells) {
          if (cc.m <= 14 || Math.hypot(cc.x - c.x, cc.y - c.y) > R + rad(cc.m)) continue;
          const take = Math.min(cc.m - 12, cc.m * 0.09 * dt + 1.5 * dt);
          cc.m -= take; c.m += take * 0.9;
        }
      }
    }
  }

  /* --- úklid mrtvých buněk, smrti, úrovně --- */
  for (const o of owners) {
    if (!o.alive) continue;
    if (o.cells.some((c) => c.dead)) o.cells = o.cells.filter((c) => !c.dead);
    if (!o.cells.length) { killOwner(a, o); continue; }
    const tm = totalMass(o);
    if (tm > o.peak) o.peak = tm;
    while (o.level < LEVELS.length && tm >= LEVELS[o.level]) {
      o.level++;
      if (o.bot) botPerk(o);
      else { o.pending++; if (!o.offers) makeOffers(o); a.ev.push({ k: 'level', o: o.id }); }
    }
  }
}

// ------------------------------------------------------------------ snímky pro klienty
/** Stav jednoho klienta na straně serveru: co už o světě ví (kuličky, jména hráčů), aby se posílaly jen změny. */
export function newClient() { return { pk: new Map(), ok: new Map(), z: 0.6, w: 1280, h: 720, pv: 0, lbAt: -99, mmAt: -99, full: true }; }

const fxMask = (o) => { let m = 0; for (let i = 0; i < FX_KEYS.length; i++) if (o.fx[FX_KEYS[i]] > 0) m |= 1 << i; return m; };
const r1 = (v) => Math.round(v);

/**
 * Snímek světa pro hráče `me` (člověka): jeho buňky, buňky v okolí podle přiblížení kamery, kuličky jako rozdíl proti minulému
 * snímku, žebříček, minimapa a události. Formát čte klient (game.js, `onSnap`).
 */
export function viewFor(a, me, cs) {
  const c0 = center(me);
  const z = clamp(cs.z || 0.6, 0.05, 1.5);
  const hw = Math.min(WORLD, (cs.w / 2 / z) * 1.25 + 250), hh = Math.min(WORLD, (cs.h / 2 / z) * 1.25 + 250);
  const x0 = c0.x - hw, x1 = c0.x + hw, y0 = c0.y - hh, y1 = c0.y + hh;
  const msg = { t: 'snap', k: a.tick };

  // vlastní stav
  const you = { id: me.id, alive: me.alive, m: me.alive ? r1(c0.m) : 0, kills: me.kills, lvl: me.level, cd: Math.ceil(me.cd * 10 - 1e-9) / 10, cdMax: Math.round(me.cdMax * 10) / 10, pend: me.pending, offers: me.offers, peak: r1(me.peak), x: r1(c0.x), y: r1(c0.y) };
  if (cs.pv !== me.pv) { you.perks = me.perks; cs.pv = me.pv; }
  msg.you = you;

  // buňky
  const cells = [], owns = new Set();
  for (const o of a.owners) {
    if (!o.alive) continue;
    const mine = o === me;
    for (const c of o.cells) {
      const r = rad(c.m);
      if (!mine && (c.x + r < x0 || c.x - r > x1 || c.y + r < y0 || c.y - r > y1)) continue;
      cells.push([c.id, o.id, r1(c.x), r1(c.y), r1(c.m)]);
      owns.add(o);
    }
  }
  msg.c = cells;
  // vlastníci buněk: účinky + jména (jméno se pošle jen když ho klient ještě nezná)
  const ol = [], ro = [];
  for (const o of owns) {
    ol.push([o.id, fxMask(o)]);
    if (cs.ok.get(o.id) !== o.ver) { cs.ok.set(o.id, o.ver); ro.push([o.id, o.ver, o.name, o.hue, o.skin, o.trait, o.bot ? 1 : 0]); }
  }
  msg.o = ol; if (ro.length) msg.ro = ro;
  if (cs.ok.size > 200) { const live = new Set(a.owners.map((o) => o.id)); for (const id of cs.ok.keys()) if (!live.has(id)) cs.ok.delete(id); }

  // kuličky: jen změny
  const next = new Map(), pa = [];
  let sent = 0;
  for (const p of a.pellets) {
    if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
    const had = cs.pk.get(p.id);
    next.set(p.id, p.mv);
    if (had !== p.mv) { if (sent++ < MAX_PELLETS_SENT) pa.push([p.id, r1(p.x), r1(p.y), (p.h << 1) | (p.m > 1 ? 1 : 0)]); else next.delete(p.id); }
  }
  const pr = [];
  for (const id of cs.pk.keys()) if (!next.has(id)) pr.push(id);
  cs.pk = next;
  if (pa.length) msg.pa = pa;
  if (pr.length) msg.pr = pr;

  // vyplivnutá hmota, viry, oblaky
  const ej = [];
  for (const e of a.ejects) if (e.x > x0 && e.x < x1 && e.y > y0 && e.y < y1) ej.push([e.id, r1(e.x), r1(e.y), e.o.id]);
  msg.e = ej;
  const vr = [];
  for (const v of a.viruses) if (v.x > x0 - 100 && v.x < x1 + 100 && v.y > y0 - 100 && v.y < y1 + 100) vr.push([v.id, r1(v.x), r1(v.y), v.m]);
  msg.v = vr;
  if (a.zones.length) msg.z = a.zones.map((zn) => [r1(zn.x), r1(zn.y), zn.r, Math.round(zn.t * 10) / 10, zn.o.id]);

  // události: efekty v dohledu, zprávy do kill-feedu
  const ev = [], fd = [];
  for (const e of a.ev) {
    switch (e.k) {
      case 'eat': if (e.x > x0 && e.x < x1 && e.y > y0 && e.y < y1) ev.push([1, r1(e.x), r1(e.y), e.h, e.n, e.o, e.v]); break;
      case 'pop': if (e.x > x0 && e.x < x1 && e.y > y0 && e.y < y1) ev.push([2, r1(e.x), r1(e.y), e.h, 0, e.o]); break;
      case 'rev': if (e.x > x0 && e.x < x1 && e.y > y0 && e.y < y1) ev.push([3, r1(e.x), r1(e.y), 340, 30, e.o]); break;
      case 'abil': if (e.o === me.id || (e.x > x0 && e.x < x1 && e.y > y0 && e.y < y1)) ev.push([4, r1(e.x), r1(e.y), 0, 0, e.o]); break;
      case 'level': if (e.o === me.id) ev.push([5, 0, 0, 0, 0, e.o]); break;
      case 'die':
        if (e.kid === me.id) fd.push([1, e.kname, e.vname]);
        else if (e.o === me.id) fd.push([2, e.kname, e.vname]);
        else if (e.peak > 400 && e.kid) fd.push([3, e.kname, e.vname]);
        break;
      default:
    }
  }
  if (ev.length) msg.ev = ev;
  if (fd.length) msg.fd = fd;

  // žebříček (~2× za sekundu) a minimapa (~5× za sekundu)
  if (a.tick - cs.lbAt >= 8 || cs.full) {
    cs.lbAt = a.tick;
    const list = []; for (const o of a.owners) if (o.alive) list.push([o.name, r1(totalMass(o)), o.id]);
    list.sort((p, q) => q[1] - p[1]);
    msg.lb = list.slice(0, 8);
    const idx = list.findIndex((e) => e[2] === me.id);
    msg.rank = idx >= 0 ? idx + 1 : 0; msg.alive = list.length;
    if (idx >= 8) msg.lbMe = list[idx];
  }
  if (a.tick - cs.mmAt >= 4 || cs.full) {
    cs.mmAt = a.tick;
    const mm = [];
    for (const o of a.owners) { if (!o.alive) continue; const c = center(o); mm.push([r1(c.x), r1(c.y), r1(c.m), o.hue, o.id]); }
    msg.mm = mm;
  }
  cs.full = false;
  return msg;
}
export const clearEvents = (a) => { a.ev.length = 0; };
