// ÚZEMNÍ VÁLKA – sdílené konstanty. Stejný soubor používá server (Node) i prohlížeč.
// Hráči se pohybují plynule do všech směrů (jako v Paper.io), území je jemná mřížka N × N buněk.
export const VER = 2;
export const TPS = 20;                       // kroků světa za vteřinu
export const SUB = 2;                        // dílčích kroků pohybu v jednom kroku světa
export const N = 180;                        // mapa je mřížka N × N buněk (buňka je zhruba velikosti hlavy)
export const CELLS = N * N;
export const SPEED = 10;                     // buněk za vteřinu
export const TURN = 4.0;                     // nejvyšší rychlost zatáčení (radiány za vteřinu), poloměr zatáčky je SPEED / TURN = 2,5 buňky
export const SPAWN_R = 6;                    // po zrození dostaneš kruhové území o tomto poloměru (v buňkách)
export const SPAWN_PROT = 2.5;               // vteřin ochrany po zrození
export const KILL_R = 0.8;                   // vzdálenost, ve které hlava zasáhne stopu
export const HEAD_R = 1.5;                   // vzdálenost čelní srážky dvou hlav
export const SELF_SKIP = 7;                  // kolik posledních bodů vlastní stopy hlava nezasáhne (7 × 0,25 buňky)
export const Q = 50;                         // přesnost souřadnic v síťových zprávách (1/Q buňky)
export const MAX_HUMANS = 10, TARGET_POP = 10;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const normAng = (a) => { a %= 6.283185307179586; return a > Math.PI ? a - 6.283185307179586 : a <= -Math.PI ? a + 6.283185307179586 : a; };
export const angDiff = (to, from) => normAng(to - from);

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
/** Přírůstky světa (ops), jedna sada pro server, sólo hru i testy:
 *  1 id x y = stopě hráče id přibyl bod, 2 id = stopa hráče id zmizela, 3 id = celé území hráče id zmizelo, 5 id start délka = buňky start … start+délka-1 patří id. */
export function applyOps(o, h) {
  for (let i = 0; i < o.length;) {
    switch (o[i]) {
      case 1: h.pt(o[i + 1], o[i + 2] / Q, o[i + 3] / Q); i += 4; break;
      case 2: h.tclear(o[i + 1]); i += 2; break;
      case 3: h.terrClear(o[i + 1]); i += 2; break;
      case 5: h.run(o[i + 1], o[i + 2], o[i + 3]); i += 4; break;
      default: return;
    }
  }
}
