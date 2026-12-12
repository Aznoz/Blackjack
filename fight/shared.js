// ŽELEZNÉ PĚSTI – sdílená data bojovky 1 na 1 (pohledem z boku): konstanty, tabulka útoků (snímková data), postavy, skiny a ceny.
// Stejný soubor používá server (rozhoduje o všem) i prohlížeč (trénink proti botovi a vykreslování).
export const TPS = 60;                    // tiků za sekundu
export const W = 1000;                    // šířka arény
export const WALL = 50;                   // postava se nedostane blíž ke kraji než sem
export const HW = 30;                     // půlka šířky těla
export const H_STAND = 190, H_CROUCH = 110, H_AIR = 150;
export const GRAV = 0.8, JUMP_VY = 15.5, JUMP_VX = 5;
export const ROUNDS_TO_WIN = 2;
export const ROUND_SECS = 60;
export const INTRO_T = 150, KO_T = 170, TIMEUP_T = 120;
export const METER_MAX = 100, SUPER_COST = 50;
export const BUF = 8;                     // tolik tiků si pamatuje stisknuté tlačítko (kvůli plynulým kombům)
export const BTN = { L: 1, R: 2, U: 4, D: 8, P: 16, K: 32, B: 64, S: 128 };
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Stavy postavy
export const ST = { IDLE: 0, WALK: 1, CROUCH: 2, PREJUMP: 3, AIR: 4, ATK: 5, BLOCK: 6, HIT: 7, BSTUN: 8, AIRHIT: 9, DOWN: 10, GETUP: 11, KO: 12, WIN: 13 };

/* Útok: s = rozjezd (tiky před zásahem), a = aktivní tiky, r = dohrání, dmg = poškození, hs = hitstun (jak dlouho je zasažený v šoku), bs = blockstun,
   ty = výška zásahu pro blok ('mid' blokuje stoj i dřep, 'low' jen dřep, 'ovh' jen vstoje), box = [od, do, spodek, vršek] před postavou,
   kb/kbb = odhození při zásahu / bloku, launch = vystřelí do vzduchu, kd = srazí na zem, mv = [[od, do, rychlost]] pohyb během útoku,
   inv = [od, do] nezranitelnost, cn = navazující útoky [tlačítko, cíl, 'h' jen při zásahu / 'c' i při bloku], sc = zrušení do speciálu při zásahu/bloku,
   proj = střela, acts = víc zásahů [od, do], fin = poslední zásah je silnější, crh = útok se dělá v podřepu (malé tělo), grab = chvat (neblokuje se). */
export const MOVES = {
  p1: { n: 'Jab', s: 5, a: 2, r: 8, dmg: 30, hs: 16, bs: 9, ty: 'mid', box: [20, 100, 118, 152], kb: 3, kbb: 3, pose: 'jab', cn: [['P', 'p2', 'c'], ['K', 'k1', 'c'], ['dK', 'sweep', 'h'], ['fK', 'knee', 'h'], ['dP', 'upper', 'h']], sc: 'c' },
  p2: { n: 'Přímý', s: 6, a: 2, r: 10, dmg: 40, hs: 18, bs: 9, ty: 'mid', box: [20, 115, 112, 150], kb: 4, kbb: 4, pose: 'cross', cn: [['P', 'p3', 'h'], ['K', 'k2', 'h'], ['dP', 'upper', 'h']], sc: 'c' },
  p3: { n: 'Hák', s: 9, a: 3, r: 17, dmg: 65, hs: 26, bs: 11, ty: 'mid', box: [20, 120, 95, 152], kb: 6, kbb: 6, pose: 'hook', cn: [['fK', 'knee', 'h'], ['dK', 'sweep', 'h']], sc: 'c' },
  k1: { n: 'Kopanec', s: 7, a: 3, r: 11, dmg: 40, hs: 17, bs: 10, ty: 'mid', box: [20, 115, 50, 95], kb: 3, kbb: 3, pose: 'kick', cn: [['K', 'k2', 'c'], ['P', 'p2', 'h'], ['dK', 'sweep', 'h']], sc: 'c' },
  k2: { n: 'Kop do těla', s: 9, a: 3, r: 15, dmg: 55, hs: 21, bs: 10, ty: 'mid', box: [20, 125, 70, 125], kb: 5, kbb: 5, pose: 'mid', cn: [['K', 'k3', 'h'], ['fP', 'heavy', 'h']], sc: 'c' },
  k3: { n: 'Otočka', s: 11, a: 3, r: 22, dmg: 75, hs: 0, bs: 12, ty: 'mid', box: [20, 140, 80, 170], kb: 8, kbb: 7, kd: true, pose: 'round', sc: 'h' },
  upper: { n: 'Uppercut', s: 7, a: 3, r: 19, dmg: 75, hs: 0, bs: 14, ty: 'mid', box: [10, 80, 50, 200], launch: 12, kb: 2, kbb: 4, crh: true, pose: 'upper', sc: 'h' },
  sweep: { n: 'Podmetení', s: 11, a: 3, r: 22, dmg: 55, hs: 0, bs: 14, ty: 'low', box: [20, 150, 0, 32], kd: true, kb: 4, kbb: 5, crh: true, pose: 'sweep' },
  knee: { n: 'Koleno', s: 9, a: 3, r: 13, dmg: 60, hs: 24, bs: 11, ty: 'mid', box: [15, 95, 55, 125], mv: [[0, 9, 2.5]], kb: 4, kbb: 4, pose: 'knee', cn: [['P', 'p2', 'h'], ['fP', 'heavy', 'h'], ['K', 'k2', 'h']], sc: 'h' },
  heavy: { n: 'Těžká rána', s: 13, a: 3, r: 19, dmg: 90, hs: 30, bs: 13, ty: 'ovh', box: [20, 130, 75, 150], mv: [[6, 13, 3]], kb: 9, kbb: 8, pose: 'heavy', sc: 'h' },
  ap: { n: 'Skok – pěst', air: true, s: 4, a: 14, r: 0, dmg: 50, hs: 20, bs: 12, ty: 'ovh', box: [10, 85, 10, 100], kb: 4, kbb: 4, pose: 'ap' },
  ak: { n: 'Skok – kop', air: true, s: 5, a: 14, r: 0, dmg: 60, hs: 22, bs: 12, ty: 'ovh', box: [10, 105, -20, 70], kb: 5, kbb: 4, pose: 'ak' },
  // --- Kai (ninja)
  kai_s: { n: 'Shuriken', s: 11, a: 1, r: 20, ty: 'mid', pose: 'cast', proj: { ox: 50, oy: 125, vx: 11, w: 30, h: 22, life: 80, dmg: 40, hs: 19, bs: 10, kb: 3, kind: 'shuriken' } },
  kai_ds: { n: 'Klouzavý sek', s: 10, a: 14, r: 18, dmg: 60, hs: 0, bs: 16, ty: 'low', box: [20, 120, 0, 40], mv: [[10, 24, 9]], kd: true, kb: 3, kbb: 6, crh: true, pose: 'slide' },
  kai_fs: { n: 'Stínový sek', s: 14, a: 14, r: 26, dmg: 55, hs: 20, bs: 14, ty: 'mid', box: [10, 120, 40, 170], mv: [[10, 30, 11]], acts: [[14, 17], [20, 23], [26, 29]], fin: { kd: true, dmg: 75 }, kb: 2, kbb: 6, cost: SUPER_COST, pose: 'super' },
  // --- Brutus (zápasník)
  bru_s: { n: 'Rameno', s: 14, a: 12, r: 22, dmg: 85, hs: 28, bs: 16, ty: 'mid', box: [10, 100, 40, 160], mv: [[14, 26, 8]], kb: 8, kbb: 9, pose: 'charge' },
  bru_ds: { n: 'Hromový hák', s: 4, a: 5, r: 30, dmg: 100, hs: 0, bs: 20, ty: 'mid', box: [0, 90, 20, 210], inv: [1, 9], launch: 13, kb: 2, kbb: 6, pose: 'dp' },
  bru_fs: { n: 'Chvat', s: 8, a: 2, r: 34, dmg: 200, hs: 0, bs: 0, ty: 'mid', box: [10, 95, 10, 170], kd: true, grab: true, kb: 6, kbb: 0, cost: SUPER_COST, pose: 'grab' },
  // --- Mira (ledová)
  mira_s: { n: 'Ledová střela', s: 14, a: 1, r: 24, ty: 'mid', pose: 'cast', proj: { ox: 50, oy: 110, vx: 6.5, w: 40, h: 40, life: 120, dmg: 55, hs: 26, bs: 12, kb: 4, kind: 'ice' } },
  mira_ds: { n: 'Krápník', s: 20, a: 1, r: 26, ty: 'mid', pose: 'ground', proj: { ox: 260, oy: 0, vx: 0, w: 50, h: 210, life: 10, delay: 10, dmg: 80, hs: 0, bs: 14, launch: 10, kb: 2, kind: 'spike' } },
  mira_fs: { n: 'Zmrazení', s: 18, a: 1, r: 30, ty: 'mid', cost: SUPER_COST, pose: 'cast', proj: { ox: 40, oy: 100, vx: 16, w: 110, h: 90, life: 60, dmg: 140, hs: 0, bs: 20, kd: true, kb: 8, kind: 'beam' } },
  // --- Zed (plamen)
  zed_s: { n: 'Ohnivá koule', s: 13, a: 1, r: 22, ty: 'mid', pose: 'cast', proj: { ox: 55, oy: 115, vx: 8.5, w: 44, h: 44, life: 100, dmg: 60, hs: 22, bs: 12, kb: 4, kind: 'fire' } },
  zed_ds: { n: 'Plamenný výstřel', s: 4, a: 6, r: 30, dmg: 90, hs: 0, bs: 18, ty: 'mid', box: [0, 80, 20, 210], inv: [1, 10], launch: 12, kb: 2, kbb: 6, pose: 'dp' },
  zed_fs: { n: 'Drak', s: 12, a: 14, r: 28, dmg: 50, hs: 20, bs: 14, ty: 'mid', box: [10, 120, 30, 180], mv: [[8, 26, 10]], acts: [[12, 15], [17, 20], [22, 25]], fin: { launch: 11, kd: true, dmg: 80 }, kb: 2, kbb: 6, cost: SUPER_COST, pose: 'super' },
};
for (const [id, m] of Object.entries(MOVES)) { m.id = id; if (!m.acts) m.acts = [[m.s, m.s + m.a]]; m.total = m.s + m.a + m.r; if (m.air) m.total = 999; }

export const CHARS = [
  { id: 'kai', name: 'Kai', title: 'Stínový ninja', hp: 960, walk: 4.8, back: 3.6, dmg: 1.0, sp: { S: 'kai_s', dS: 'kai_ds', fS: 'kai_fs' }, info: ['Rychlý a mrštný', 'Shuriken, klouzavý sek, Stínový sek'] },
  { id: 'bru', name: 'Brutus', title: 'Zápasník', hp: 1150, walk: 3.6, back: 2.8, dmg: 1.1, sp: { S: 'bru_s', dS: 'bru_ds', fS: 'bru_fs' }, info: ['Pomalý, ale odolný', 'Rameno, Hromový hák, nezablokovatelný Chvat'] },
  { id: 'mira', name: 'Mira', title: 'Ledová čarodějka', hp: 1000, walk: 4.2, back: 3.2, dmg: 1.0, sp: { S: 'mira_s', dS: 'mira_ds', fS: 'mira_fs' }, info: ['Hlídá si odstup', 'Ledová střela, Krápník, Zmrazení'] },
  { id: 'zed', name: 'Zed', title: 'Plamenný bojovník', hp: 1000, walk: 4.2, back: 3.2, dmg: 1.05, sp: { S: 'zed_s', dS: 'zed_ds', fS: 'zed_fs' }, info: ['Vyvážený útočník', 'Ohnivá koule, Plamenný výstřel, Drak'] },
];
export const charIdx = (v) => { const n = Number(v); if (Number.isInteger(n) && n >= 0 && n < CHARS.length) return n; const i = CHARS.findIndex((c) => c.id === v); return i; };

/* Skiny: barvy [kůže, oblek, doplněk, vlasy/maska, aura]. První skin každé postavy je zdarma, ostatní se kupují za coiny. */
export const SKINS = {
  kai: [
    { id: 'kai0', n: 'Černý stín', price: 0, c: ['#e8b98a', '#1d2433', '#c0392b', '#11151f', null] },
    { id: 'kai1', n: 'Karmínový', price: 150, c: ['#e8b98a', '#7a1426', '#f2c14e', '#2a0b12', null] },
    { id: 'kai2', n: 'Sněžný duch', price: 250, c: ['#e9d3bd', '#e8eef6', '#4aa3df', '#8fa7c2', null] },
    { id: 'kai3', n: 'Zlatý drak', price: 450, c: ['#e8b98a', '#2b2113', '#ffd34d', '#ffd34d', '#ffd34d'] },
  ],
  bru: [
    { id: 'bru0', n: 'Zápasník', price: 0, c: ['#d79a6b', '#b23a2e', '#f1e3c2', '#3a2418', null] },
    { id: 'bru1', n: 'Ocelový', price: 150, c: ['#d79a6b', '#59626e', '#c9d1da', '#1d1d1d', null] },
    { id: 'bru2', n: 'Lesní obr', price: 250, c: ['#c98a5a', '#2f6b3c', '#8c5a2b', '#5a3a1a', null] },
    { id: 'bru3', n: 'Král ringu', price: 450, c: ['#d79a6b', '#5b2a86', '#ffd34d', '#ffd34d', '#b46bff'] },
  ],
  mira: [
    { id: 'mira0', n: 'Ledová', price: 0, c: ['#f0d2bd', '#2f7fb8', '#d8f1ff', '#e8f6ff', null] },
    { id: 'mira1', n: 'Fialová noc', price: 150, c: ['#f0d2bd', '#5a2d8c', '#c9a6ff', '#1e0f33', null] },
    { id: 'mira2', n: 'Mátová', price: 250, c: ['#f0d2bd', '#2a9d8f', '#e9fff9', '#124c45', null] },
    { id: 'mira3', n: 'Polární záře', price: 450, c: ['#f0d2bd', '#173a5e', '#7dffd2', '#7dffd2', '#7dffd2'] },
  ],
  zed: [
    { id: 'zed0', n: 'Plamen', price: 0, c: ['#e0a070', '#d4561f', '#2a2a2a', '#3b1a0e', null] },
    { id: 'zed1', n: 'Modrý oheň', price: 150, c: ['#e0a070', '#1f5fd4', '#e0f0ff', '#0b1a3a', null] },
    { id: 'zed2', n: 'Popel', price: 250, c: ['#e0a070', '#3a3a3f', '#ff7a2f', '#111', null] },
    { id: 'zed3', n: 'Slunce', price: 450, c: ['#e0a070', '#e8b21f', '#fff4b0', '#fff4b0', '#ffcf3a'] },
  ],
};
export function skinOf(skinId) { for (const k of Object.keys(SKINS)) for (const s of SKINS[k]) if (s.id === skinId) return { char: k, ...s }; return null; }
export const defaultSkin = (charId) => SKINS[charId][0].id;
export function cleanEq(eq, own) {
  const out = {};
  for (const c of CHARS) { const want = eq && typeof eq === 'object' ? eq[c.id] : null; const s = typeof want === 'string' ? skinOf(want) : null; out[c.id] = s && s.char === c.id && (s.price === 0 || (own && own.has(s.id))) ? s.id : defaultSkin(c.id); }
  return out;
}
export const BOT_LEVELS = [
  { n: 'Začátečník', d: 'Bojuje nejistě, málo blokuje a kombo nezvládne.' },
  { n: 'Bojovník', d: 'Střídá útoky, občas blokuje a spojí dva údery.' },
  { n: 'Veterán', d: 'Dobře blokuje, trestá chyby a umí celé kombo.' },
  { n: 'Mistr', d: 'Skoro bez chyb: čte tvoje útoky, trestá a míchá kombinace.' },
];
export const COINS = { play: 10, win: 30, botWin: [6, 12, 20, 32], botPlay: 3, round: 2 };   // coiny: zápas s člověkem, výhra, výhra nad botem podle obtížnosti, za vyhrané kolo
export const MIN_ACTIONS = 8;   // aby zápas "počítal" coiny, musí hráč v něm opravdu zaútočit aspoň tolikrát
