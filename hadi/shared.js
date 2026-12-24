// HADÍ ARÉNA – sdílené konstanty a vzorce. Stejný soubor používá server (Node) i prohlížeč.
export const TPS = 30;
export const R = 2400;                     // poloměr kruhové arény
export const WORLD = R * 2;                // svět je čtverec 0..WORLD, aréna je kruh uprostřed
export const START_M = 10, BOOST_MIN = 12; // počáteční hmota a nejmenší hmota, se kterou jde ještě zrychlovat
export const SPEED = 185, BOOST_MUL = 1.95;
export const PEL_N = 3000;
export const MAX_HUMANS = 12, TARGET_POP = 14;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** Délka těla v pixelech podle hmoty (body = hmota). */
export const lengthOf = (m) => 60 + 22 * Math.pow(m, 0.75);
export const radiusOf = (m) => 9 + 1.25 * Math.sqrt(m);
/** Otáčení hlavy v rad/s: větší had zatáčí pomaleji. */
export const turnRate = (m) => 4.4 / Math.sqrt(1 + m / 450);
/** Cena zrychlení: hmota za sekundu. */
export const boostCost = (m) => 1.6 + 0.011 * m;
/** Přiblížení kamery: čím větší had, tím víc je vidět. */
export const scaleOf = (m) => clamp(Math.pow(14 / radiusOf(m), 0.55), 0.4, 1);
export const angDiff = (a, b) => { const T = Math.PI * 2; let d = (b - a) % T; if (d > Math.PI) d -= T; else if (d < -Math.PI) d += T; return d; };
export const sizeOf = (v) => (v < 1.4 ? 0 : v < 2.6 ? 1 : v < 4.5 ? 2 : 3);

/** Vzhledy hadů. k = způsob vzorování (grad = přechod od hlavy k ocasu, stripe = pruhy, dots = základ s příčnými pruhy, rainbow = duha), pc = barva jídla, které po něm zbude. */
export const SKINS = [
  { n: 'Smaragd', k: 'grad', c: ['#8bffb0', '#0b8a4c'], pc: 4 },
  { n: 'Oheň', k: 'grad', c: ['#ffe45e', '#e8281e'], pc: 1 },
  { n: 'Ledovec', k: 'stripe', per: 3, c: ['#d9f7ff', '#43b8ff'], pc: 6 },
  { n: 'Duha', k: 'rainbow', c: [], pc: 2 },
  { n: 'Ametyst', k: 'grad', c: ['#f0b3ff', '#6b1fb8'], pc: 9 },
  { n: 'Zebra', k: 'stripe', per: 2, c: ['#ffffff', '#1f2733'], pc: 7 },
  { n: 'Tygr', k: 'dots', every: 4, c: ['#ffa42e', '#2a1608'], pc: 1 },
  { n: 'Kobra', k: 'stripe', per: 2, c: ['#ffd34d', '#14171c'], pc: 2 },
  { n: 'Třešeň', k: 'dots', every: 6, c: ['#ff5c8a', '#ffd0dd'], pc: 11 },
  { n: 'Kyber', k: 'grad', c: ['#5cf2ff', '#2a4bff'], pc: 7 },
];
export const PEL_HUES = [0, 28, 48, 90, 140, 170, 195, 220, 255, 285, 315, 340];
export const BOT_NAMES = ['Užovka', 'Zmije', 'Kobra', 'Mamba', 'Anakonda', 'Krajta', 'Slepýš', 'Šlahoun', 'Kroužek', 'Pruhovaný', 'Sykot', 'Dlouhán', 'Šupinka', 'Zmijozel', 'Hadimrška', 'Jedlík', 'Plazil', 'Svinibrod', 'Žralok', 'Bludička'];
export const BOT_LEVELS = ['Nováček', 'Lovec', 'Stín'];
export const FULL_EVERY = 3;   // jídlo chodí jen každý třetí snímek, hadi a jejich hlavy každý

/** Tělo ze snímku (celá čísla, první bod absolutně, další jako rozdíly od předchozího, od hlavy k ocasu) -> stopa od ocasu k hlavě. */
export function decodeBody(b) {
  const x = [], y = []; let px = 0, py = 0;
  for (let i = 0; i < b.length; i += 2) { if (i === 0) { px = b[0]; py = b[1]; } else { px += b[i]; py += b[i + 1]; } x.push(px); y.push(py); }
  x.reverse(); y.reverse(); return { x, y };
}
/** Bod ve vzdálenosti s po stopě od hlavy (stopa: pole x, y, hlava poslední). Mimo stopu vrací konec. */
export function pointAt(x, y, t0, s) {
  let i = x.length - 1, acc = 0;
  while (i > t0) { const d = Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]); if (acc + d >= s) { const f = (s - acc) / (d || 1); return [x[i] + (x[i - 1] - x[i]) * f, y[i] + (y[i - 1] - y[i]) * f]; } acc += d; i--; }
  return [x[t0], y[t0]];
}
