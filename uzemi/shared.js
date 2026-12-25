// ÚZEMNÍ VÁLKA – sdílené konstanty. Stejný soubor používá server (Node) i prohlížeč.
export const VER = 1;
export const TPS = 20;                       // kroků světa za vteřinu
export const N = 110;                        // mapa je mřížka N × N buněk
export const CELLS = N * N;
export const SPEED = 7.2;                    // buněk za vteřinu
export const SPAWN_R = 2;                    // po zrození dostaneš území (2R+1)²: 5 × 5
export const SPAWN_PROT = 2.5;               // vteřin ochrany po zrození
export const MAX_HUMANS = 10, TARGET_POP = 10;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];   // směry: 0 nahoru, 1 doprava, 2 dolů, 3 doleva

/** Barvy hráčů (každý hráč v aréně má jinou). */
export const COLORS = [
  { n: 'Červená', c: '#ef4444' }, { n: 'Oranžová', c: '#f97316' }, { n: 'Žlutá', c: '#eab308' }, { n: 'Limetka', c: '#84cc16' },
  { n: 'Zelená', c: '#22c55e' }, { n: 'Tyrkys', c: '#14b8a6' }, { n: 'Azurová', c: '#06b6d4' }, { n: 'Modrá', c: '#3b82f6' },
  { n: 'Indigo', c: '#6366f1' }, { n: 'Fialová', c: '#a855f7' }, { n: 'Růžová', c: '#ec4899' }, { n: 'Hnědá', c: '#b45309' },
];
export const BOT_NAMES = ['Dobyvatel', 'Hraničář', 'Pionýr', 'Zeměměřič', 'Kolonista', 'Průzkumník', 'Statkář', 'Rytíř', 'Šerif', 'Vévoda', 'Baron', 'Hrabě', 'Kartograf', 'Plácek', 'Obdélník', 'Čtvereček', 'Zahrádkář', 'Farmář', 'Mezník', 'Okupant'];
export const BOT_LEVELS = ['Nováček', 'Lovec', 'Stín'];
export const WHY = { wall: 'Narazil jsi do zdi.', self: 'Narazil jsi do vlastní stopy.', trail: 'Někdo přeťal tvou stopu.', head: 'Čelní srážka s větším územím.', terr: 'Soupeř ti zabral všechno území.' };
export const idxOf = (x, y) => y * N + x;
/** RLE zápis vrstvy území: dvojice [hodnota, počet, ...]. */
export function rle(a) { const o = []; let v = a[0], n = 0; for (let i = 0; i < a.length; i++) { if (a[i] === v) n++; else { o.push(v, n); v = a[i]; n = 1; } } o.push(v, n); return o; }
export function unrle(r, a) { let i = 0; for (let k = 0; k + 1 < r.length; k += 2) { const v = r[k] | 0, n = r[k + 1] | 0; for (let j = 0; j < n && i < a.length; j++) a[i++] = v; } }
