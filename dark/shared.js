// TMA – sdílené konstanty, zbraně, skiny a generátor map (stejný soubor používá server, boti i prohlížeč).
export const TPS = 30, TILE = 40, MW = 48, MH = 32, WW = MW * TILE, WH = MH * TILE;
export const PR = 13, SPEED = 5.2, HP_MAX = 100;
export const CONE_HALF = 0.30, CONE_RANGE = 420, AMBIENT = 70, GLOW_RANGE = 780, FLASH_RANGE = 950, HEAR_RANGE = 1150, FLASH_T = 8;
export const COUNT_T = 90, RESPAWN_T = 75, INV_T = 45, MATCH_T = 300 * TPS;
export const GOALS = [10, 15, 25];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// res: -1 = nekonečná záloha. rof = ticků mezi výstřely, rl = ticků přebíjení
export const WEAPONS = [
  { id: 'pistol', n: 'Pistole', dmg: 18, rof: 9, mag: 12, res: -1, spread: 0.03, pel: 1, range: 720, auto: false, rl: 36 },
  { id: 'smg', n: 'Samopal', dmg: 9, rof: 3, mag: 30, res: 60, spread: 0.09, pel: 1, range: 620, auto: true, rl: 50 },
  { id: 'shotgun', n: 'Brokovnice', dmg: 9, rof: 24, mag: 6, res: 18, spread: 0.2, pel: 7, range: 380, auto: false, rl: 66 },
  { id: 'rifle', n: 'Puška', dmg: 55, rof: 26, mag: 5, res: 15, spread: 0.006, pel: 1, range: 1200, auto: false, rl: 58 },
  { id: 'revolver', n: 'Revolver', dmg: 42, rof: 19, mag: 6, res: 24, spread: 0.015, pel: 1, range: 820, auto: false, rl: 58 },
  { id: 'assault', n: 'Útočná puška', dmg: 14, rof: 4, mag: 30, res: 90, spread: 0.05, pel: 1, range: 900, auto: true, rl: 56 },
  { id: 'double', n: 'Dvouhlavňovka', dmg: 11, rof: 32, mag: 2, res: 14, spread: 0.24, pel: 8, range: 340, auto: false, rl: 70 },
  { id: 'sniper', n: 'Odstřelovačka', dmg: 90, rof: 48, mag: 4, res: 12, spread: 0.002, pel: 1, range: 1500, auto: false, rl: 84 },
  { id: 'minigun', n: 'Minigun', dmg: 7, rof: 2, mag: 120, res: 240, spread: 0.12, pel: 1, range: 680, auto: true, rl: 150 },
  { id: 'flame', n: 'Plamenomet', dmg: 5, rof: 1, mag: 100, res: 200, spread: 0.22, pel: 1, range: 230, auto: true, rl: 110 },
];
export const NW = WEAPONS.length;   // 10 zbraní; pistole (0) je vždy u sebe, ostatních 9 se sbírá na mapě
export const NPICK = NW - 1;
export const PICK_PAIRS = [0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9];   // páry předmětů na mapě (symetricky): 0 = lékárnička, 1–9 = zbraň podle čísla
// ---------------------------------------------------------------- vylepšení (obchod): každé 0 až 10 úrovní
export const UP_MAX = 10;
export const UPS = [
  { id: 'spd', n: 'Rychlost', d: 'Běháš rychleji.' },
  { id: 'cone', n: 'Rozsah světla', d: 'Delší a širší kužel svítilny i větší okolí kolem tebe.' },
  { id: 'hp', n: 'Životy', d: 'Vydržíš víc zásahů.' },
  { id: 'wpn', n: 'Zbraně na mapě', d: 'Odemyká další druhy zbraní a zkracuje jejich obnovu. Vidíš je jen ty (kromě těch, které má odemčené i soupeř).' },
];
export const upCost = (n) => 25 + 25 * n;   // cena za dosažení úrovně n (1 až 10)
export const speedOf = (l) => 5.0 + 0.14 * l;
export const hpOf = (l) => 100 + 12 * l;
export const coneOf = (l) => ({ half: 0.3 + 0.022 * l, range: 420 + 34 * l, amb: 70 + 2 * l });
export const poolSize = (l) => 3 + Math.round((l * 6) / 10);   // kolik druhů zbraní (1..9) hráč na mapě vidí
export const respawnOf = (l) => (20 - l) * TPS;
export const BOT_UP = [0, 2, 5];   // vylepšení botů podle obtížnosti
export function upInfo(id, l) {
  if (id === 'spd') return `${Math.round((speedOf(l) / speedOf(0)) * 100)} % rychlosti`;
  if (id === 'cone') { const c = coneOf(l); return `dosah ${c.range}, úhel ${Math.round(c.half * 2 * 57.3)}°`; }
  if (id === 'hp') return `${hpOf(l)} zdraví`;
  return `${poolSize(l)} druhů zbraní, obnova ${Math.round(respawnOf(l) / TPS)} s`;
}
export const upGain = (id, l) => (id === 'wpn' && l > 0 && poolSize(l) > poolSize(l - 1) ? `Odemkne: ${WEAPONS[poolSize(l)].n}` : id === 'wpn' ? 'Zbraně se na mapě obnovují rychleji' : '');
export function cleanUp(u) { const o = [0, 0, 0, 0]; if (Array.isArray(u)) for (let i = 0; i < 4; i++) { const v = Math.floor(Number(u[i])); o[i] = Number.isFinite(v) ? clamp(v, 0, UP_MAX) : 0; } return o; }   // [spd, cone, hp, wpn]
export const upIdx = (id) => UPS.findIndex((u) => u.id === id);

export const SKINS = [
  { id: 'd0', n: 'Zelený oddíl', price: 0, c: ['#3f7a4a', '#b6e36a', '#fff2c4'] },
  { id: 'd1', n: 'Noční hlídka', price: 100, c: ['#2e4a8a', '#8fb4ff', '#cfe6ff'] },
  { id: 'd2', n: 'Rudý kat', price: 100, c: ['#8a2b2b', '#ff8a6b', '#ffd9c0'] },
  { id: 'd3', n: 'Fialový duch', price: 150, c: ['#5b3a8c', '#c8a6ff', '#eadcff'] },
  { id: 'd4', n: 'Zlatý žoldák', price: 150, c: ['#8a6a1e', '#ffd24a', '#fff0b0'] },
  { id: 'd5', n: 'Toxický', price: 250, c: ['#2d6b3a', '#6dff5a', '#c8ffb8'] },
  { id: 'd6', n: 'Ledový', price: 250, c: ['#2c6a7a', '#7ae8ff', '#d4f7ff'] },
  { id: 'd7', n: 'Zlatá legenda', price: 450, c: ['#2a2a2a', '#ffd700', '#ffffff'] },
];
export const skinOf = (id) => SKINS.find((s) => s.id === id) || null;
export const DEFAULT_SKIN = 'd0';
export function cleanEq(eq, own) { const id = typeof eq === 'string' ? eq : ''; const s = skinOf(id); return s && (s.price === 0 || (own && own.has(s.id))) ? s.id : DEFAULT_SKIN; }

export const BOT_LEVELS = [{ n: 'Nováček', d: 'Pomalý, často mine, zapomíná na tebe.' }, { n: 'Lovec', d: 'Slušná mířidla, hlídá si zbraně i lékárničky.' }, { n: 'Stín', d: 'Rychlé reakce, přesný, slyší výstřely.' }];
export const BOT_NAMES = ['Nováček', 'Lovec', 'Stín'];
export const COINS = { base: 6, kill: 1, killCap: 20, win: 25, botFactor: [0.4, 0.7, 1] };
export const MIN_SHOTS = 12, MIN_TICKS = 40 * TPS;

// ---------------------------------------------------------------- mapa
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const SPAWN_T = [[4, 4], [43, 27], [43, 4], [4, 27], [23, 5], [24, 26], [8, 15], [39, 16]];
export const solid = (m, tx, ty) => tx < 0 || ty < 0 || tx >= MW || ty >= MH || m.g[ty * MW + tx] === 1;
function build(seed) {
  const r = rng(seed); const g = new Uint8Array(MW * MH);
  const nearSpawn = (x, y) => SPAWN_T.some(([sx, sy]) => Math.abs(sx - x) <= 2 && Math.abs(sy - y) <= 2);
  const put = (x, y) => { if (x < 0 || y < 0 || x >= MW || y >= MH || nearSpawn(x, y)) return; g[y * MW + x] = 1; g[(MH - 1 - y) * MW + (MW - 1 - x)] = 1; };
  for (let x = 0; x < MW; x++) for (let y = 0; y < MH; y++) if (x === 0 || y === 0 || x === MW - 1 || y === MH - 1) g[y * MW + x] = 1;
  for (let i = 0; i < 15; i++) { const w = 1 + Math.floor(r() * 3), h = 1 + Math.floor(r() * 3), x = 2 + Math.floor(r() * (MW - 6)), y = 2 + Math.floor(r() * (MH - 6)); for (let a = 0; a < w; a++) for (let b = 0; b < h; b++) put(x + a, y + b); }
  for (let i = 0; i < 6; i++) {
    const len = 5 + Math.floor(r() * 7), hor = r() < 0.5, x = 3 + Math.floor(r() * (MW - 12)), y = 3 + Math.floor(r() * (MH - 10)), gap = 1 + Math.floor(r() * (len - 3));
    for (let a = 0; a < len; a++) { if (a === gap || a === gap + 1) continue; put(hor ? x + a : x, hor ? y : y + a); }
  }
  return { g, r };
}
function reach(g) {
  const seen = new Uint8Array(MW * MH); const st = [SPAWN_T[0][1] * MW + SPAWN_T[0][0]]; seen[st[0]] = 1;
  while (st.length) { const c = st.pop(); const x = c % MW, y = (c / MW) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue; const k = ny * MW + nx; if (!seen[k] && !g[k]) { seen[k] = 1; st.push(k); } } }
  return seen;
}
const cache = new Map();
export function genMap(seed) {
  seed = seed >>> 0; if (cache.has(seed)) return cache.get(seed);
  let m = null;
  for (let attempt = 0; attempt < 40 && !m; attempt++) {
    const { g, r } = build(seed + attempt * 7919); const seen = reach(g);
    if (!SPAWN_T.every(([x, y]) => seen[y * MW + x])) continue;
    let walls = 0; for (let i = 0; i < g.length; i++) { if (!g[i] && !seen[i]) g[i] = 1; walls += g[i]; }
    const f = walls / g.length; if (f < 0.1 || f > 0.3) continue;
    const picks = []; const taken = [];
    for (let tries = 0; tries < 4000 && picks.length < PICK_PAIRS.length * 2; tries++) {
      const x = 5 + Math.floor(r() * 19), y = 3 + Math.floor(r() * 26); const mx = MW - 1 - x, my = MH - 1 - y;
      if (g[y * MW + x] || g[my * MW + mx]) continue;
      if (SPAWN_T.some(([sx, sy]) => Math.hypot(sx - x, sy - y) < 5) || taken.some(([tx, ty]) => Math.hypot(tx - x, ty - y) < 5 || Math.hypot(tx - mx, ty - my) < 5)) continue;
      const k = PICK_PAIRS[picks.length / 2]; taken.push([x, y], [mx, my]);
      picks.push({ x: (x + 0.5) * TILE, y: (y + 0.5) * TILE, k }, { x: (mx + 0.5) * TILE, y: (my + 0.5) * TILE, k });
    }
    if (picks.length < PICK_PAIRS.length * 2) continue;
    m = { g, spawns: SPAWN_T.map(([x, y]) => [(x + 0.5) * TILE, (y + 0.5) * TILE]), picks, theme: seed % 3 };
  }
  if (!m) { const g = new Uint8Array(MW * MH); for (let x = 0; x < MW; x++) for (let y = 0; y < MH; y++) if (x === 0 || y === 0 || x === MW - 1 || y === MH - 1) g[y * MW + x] = 1; m = { g, spawns: SPAWN_T.map(([x, y]) => [(x + 0.5) * TILE, (y + 0.5) * TILE]), picks: [{ x: 600, y: 400, k: 0 }, { x: 1320, y: 880, k: 0 }], theme: 0 }; }
  if (cache.size > 20) cache.clear(); cache.set(seed, m); return m;
}
/** Předměty na mapě pro dané hráče: lékárničky vidí všichni, zbraň jen ti, kdo ji mají odemčenou (own = maska hráčů). wl = úrovně vylepšení „zbraně na mapě“ po hráčích. */
export function buildItems(m, wl) {
  const all = (1 << wl.length) - 1;
  return m.picks.map((p) => { let own = 0; if (p.k === 0) own = all; else wl.forEach((l, i) => { if (poolSize(l) >= p.k) own |= 1 << i; }); return { x: p.x, y: p.y, k: p.k, own }; });
}
export function hitsWall(m, x, y, r) {
  const x0 = Math.floor((x - r) / TILE), x1 = Math.floor((x + r) / TILE), y0 = Math.floor((y - r) / TILE), y1 = Math.floor((y + r) / TILE);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    if (!solid(m, tx, ty)) continue;
    const nx = clamp(x, tx * TILE, tx * TILE + TILE), ny = clamp(y, ty * TILE, ty * TILE + TILE);
    if ((x - nx) ** 2 + (y - ny) ** 2 < r * r) return true;
  }
  return false;
}
/** Pohyb hráče (společný pro server i predikci v prohlížeči). */
export function moveP(m, p, mx, my, spd = SPEED) {
  const l = Math.hypot(mx, my); if (!l) return;
  const vx = (mx / l) * spd, vy = (my / l) * spd;
  if (!hitsWall(m, p.x + vx, p.y, PR)) p.x += vx;
  if (!hitsWall(m, p.x, p.y + vy, PR)) p.y += vy;
}
/** Vzdálenost k první zdi po paprsku (DDA), nejvýš maxd. */
export function rayWall(m, ox, oy, dx, dy, maxd) {
  let tx = Math.floor(ox / TILE), ty = Math.floor(oy / TILE);
  if (solid(m, tx, ty)) return 0;
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  const tdx = dx ? Math.abs(TILE / dx) : Infinity, tdy = dy ? Math.abs(TILE / dy) : Infinity;
  let tmx = dx ? ((dx > 0 ? (tx + 1) * TILE - ox : ox - tx * TILE) / Math.abs(dx)) : Infinity, tmy = dy ? ((dy > 0 ? (ty + 1) * TILE - oy : oy - ty * TILE) / Math.abs(dy)) : Infinity;
  for (let i = 0; i < 200; i++) {
    let d; if (tmx < tmy) { d = tmx; tx += sx; tmx += tdx; } else { d = tmy; ty += sy; tmy += tdy; }
    if (d >= maxd) return maxd; if (solid(m, tx, ty)) return d;
  }
  return maxd;
}
export function los(m, x0, y0, x1, y1) { const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy); if (d < 1) return true; return rayWall(m, x0, y0, dx / d, dy / d, d) >= d - 0.5; }
