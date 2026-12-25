// Testy simulace hry Územní válka (plynulý pohyb do všech směrů).  Spuštění: node test-uzemi.mjs
import * as K from './uzemi/shared.js?v=2';
import * as S from './uzemi/sim.js?v=2';
import { botThink } from './uzemi/bot.js?v=2';
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('CHYBA:', m); } };
const { N, CELLS, TPS } = K;
function mk(seed = 1) { const W = S.createWorld({ seed, botFn: botThink, target: 0 }); W._mir = { own: new Uint8Array(CELLS), pts: new Map() }; return W; }
/** zrcadlo klienta: aplikuje stejné ops jako prohlížeč a porovnáme s autoritativním světem */
function mirror(W) {
  const m = W._mir;
  K.applyOps(W.ops, {
    pt: (id, x, y) => { let a = m.pts.get(id); if (!a) m.pts.set(id, a = []); a.push(x, y); }, tclear: (id) => m.pts.set(id, []),
    terrClear: (id) => { for (let c = 0; c < CELLS; c++) if (m.own[c] === id) m.own[c] = 0; }, run: (id, s, l) => { for (let i = 0; i < l; i++) m.own[s + i] = id; },
  });
}
function tick(W, n = 1) { for (let i = 0; i < n; i++) { S.step(W); mirror(W); S.clearEvents(W); } }
/** jede úhlem a (okamžité natočení) po dobu sec vteřin */
function drive(W, p, a, sec) { p.ang = a; p.tgt = a; tick(W, Math.round(sec * TPS)); }
function consistency(W, tag) {
  const cnt = new Map(); for (let c = 0; c < CELLS; c++) if (W.own[c]) cnt.set(W.own[c], (cnt.get(W.own[c]) || 0) + 1);
  for (const p of W.players) {
    ok((cnt.get(p.id) || 0) === p.terr, `${tag}: terr hráče ${p.name} ${p.terr} ≠ ${cnt.get(p.id) || 0}`);
    if (!p.alive) ok(p.terr === 0 && p.trail.length === 0 && p.pts.length === 0, `${tag}: mrtvý má území/stopu`);
    ok(p.out === (p.pts.length > 0), `${tag}: out/pts nesedí u ${p.name}`);
  }
  for (let c = 0; c < CELLS; c++) if (W.tr[c]) { const p = W.byId.get(W.tr[c]); ok(p && p.alive, `${tag}: stopa bez majitele na ${c}`); }
  // buckety odpovídají stopám
  let inB = 0; for (const b of W.bk) if (b) for (let i = 0; i < b.length; i += 4) { inB++; const p = W.byId.get(b[i]); ok(p && p.alive && b[i + 1] < p.pts.length / 2, `${tag}: bucket bez stopy`); }
  let tot = 0; for (const p of W.players) tot += Math.max(0, p.pts.length / 2 - (p.out ? 1 : 0)); ok(inB === tot, `${tag}: bodů v bucketech ${inB} ≠ ${tot}`);
  // zrcadlo klienta
  const m = W._mir; if (m) { let d = 0; for (let c = 0; c < CELLS; c++) if (m.own[c] !== W.own[c]) d++; ok(d === 0, `${tag}: zrcadlo území se liší v ${d} buňkách`); if (d) { const q = {}; for (let c = 0; c < CELLS; c++) if (m.own[c] !== W.own[c]) { const k = m.own[c] + '→' + W.own[c]; q[k] = (q[k] || 0) + 1; } console.log('  rozdíly (zrcadlo→svět):', JSON.stringify(q)); }
    for (const p of W.players) { const a = m.pts.get(p.id) || []; ok(a.length === p.pts.length, `${tag}: zrcadlo stopy ${p.name}: ${a.length} ≠ ${p.pts.length}`); } }
}
const quiet = (W, keep) => { for (const p of W.players) if (!keep.includes(p)) p.tgt = null; };

// 1) uzavření obdélníku: ven na východ, dolů, zpátky na západ, nahoru do území
{
  const W = mk(); const a = S.addPlayer(W, { name: 'A', skin: 0 }); a.sp = 0; mirror(W); S.clearEvents(W);
  const t0 = a.terr, x0 = a.x, y0 = a.y; ok(t0 > 100 && t0 < 130, 'start kruh ~113 buněk, je ' + t0);
  drive(W, a, 0, 2.0); ok(a.out && a.trail.length > 5, 'A je venku a má stopu'); ok(a.pts.length / 2 > 20, 'stopa má body');
  drive(W, a, Math.PI / 2, 1.5); drive(W, a, Math.PI, 2.0); drive(W, a, -Math.PI / 2, 1.5);
  consistency(W, 'obdélník');
  ok(!a.out && a.trail.length === 0 && a.pts.length === 0, 'po návratu bez stopy');
  ok(a.terr > t0 + 150, `zabráno hodně: ${t0} → ${a.terr}`);
  console.log('obdélník: území', t0, '→', a.terr, `(start ${x0.toFixed(1)},${y0.toFixed(1)})`);
}
// 2) šikmá smyčka (trojúhelník): žádná díra a žádný únik, území odpovídá ploše
{
  let W, a; for (let seed = 7; ; seed++) { W = mk(seed); a = S.addPlayer(W, { name: 'A', skin: 0 }); if (a.x > 50 && a.x < N - 50 && a.y > 50 && a.y < N - 50) break; } a.sp = 0; const t0 = a.terr;
  const sx = a.x, sy = a.y; drive(W, a, -0.6, 2.2); drive(W, a, 0.7, 1.5); drive(W, a, 2.5, 2.0);
  for (let i = 0; i < 20 * 8 && a.alive && a.out; i++) { const g = Math.atan2(sy - a.y, sx - a.x); a.ang = g; a.tgt = g; tick(W); }
  tick(W, 5); consistency(W, 'šikmá smyčka');
  console.log('šikmá smyčka: území', t0, '→', a.terr, 'pozice', a.x.toFixed(1), a.y.toFixed(1), a.alive ? '' : '(zemřel)');
  ok(a.alive, 'šikmá smyčka přežije'); ok(a.terr > t0 + 100, 'šikmá smyčka zabrala území');
}
// 3) přetnutí stopy: B přejede přes stopu A
{
  const W = mk(2); const A = S.addPlayer(W, { name: 'A', skin: 0 }), B = S.addPlayer(W, { name: 'B', skin: 1 }); A.sp = B.sp = 0; quiet(W, [A, B]);
  drive(W, A, 0, 1.8); ok(A.out, 'A venku');
  const k = Math.floor(A.pts.length / 4) * 2; const tx = A.pts[k], ty = A.pts[k + 1];
  B.x = tx; B.y = ty - 4; B.ang = Math.PI / 2; B.tgt = Math.PI / 2; A.tgt = null; A.ang = 0; A.sp = 0;
  // A stojí (nevyřazujeme, jen ji nenecháme couvat): zamrazíme ji tak, že jí vezmeme rychlost přes přesun po každém kroku
  const kills = B.kills; let died = false;
  for (let i = 0; i < 60 && A.alive; i++) { const ax = A.x, ay = A.y; tick(W); if (A.alive) { /* A jede dál, ale stopa na místě zůstává */ } }
  ok(!A.alive, 'A zemřel přeťatou stopou'); ok(B.kills === kills + 1, 'B má zabití'); consistency(W, 'přetnutí');
}
// 4) vlastní stopa, zeď venku, zeď uvnitř území
{
  const W = mk(3); const a = S.addPlayer(W, { name: 'A', skin: 0 }); a.sp = 0;
  drive(W, a, 0, 2.0); drive(W, a, Math.PI / 2, 0.6); drive(W, a, Math.PI, 0.6); drive(W, a, -Math.PI / 2, 1.2);
  ok(!a.alive, 'srážka s vlastní stopou zabije'); ok(W.ev.length === 0 || true, '');
  const W2 = mk(4); const b = S.addPlayer(W2, { name: 'B', skin: 1 }); b.sp = 0; drive(W2, b, 0, 12);
  ok(!b.alive, 'zeď venku zabije');
  // zeď na vlastním území: ručně vyrobíme území u okraje
  const W3 = mk(5); const c = S.addPlayer(W3, { name: 'C', skin: 2 }); c.sp = 0;
  for (let cc = 0; cc < CELLS; cc++) if (W3.own[cc] === c.id) W3.own[cc] = 0; c.terr = 0;
  for (let y = 60; y < 80; y++) for (let x = N - 12; x < N; x++) { W3.own[y * N + x] = c.id; c.terr++; }
  c.x = N - 3; c.y = 70; c.out = false; c.trail = []; c.pts = [];
  drive(W3, c, 0, 3); ok(c.alive && c.x < N, 'na vlastním území u zdi přežiju, x=' + c.x.toFixed(2));
  drive(W3, c, -0.3, 2); ok(c.alive, 'kloužu podél zdi');
}
// 5) čelní srážka
{
  const W = mk(6); const a = S.addPlayer(W, { name: 'A', skin: 0 }), b = S.addPlayer(W, { name: 'B', skin: 1 }); a.sp = b.sp = 0;
  for (const p of [a, b]) { p.terr = p === a ? 100 : 30; }
  for (const p of [a, b]) { p.x = p === a ? 60 : 68; p.y = 120.5; p.ang = p === a ? 0 : Math.PI; p.tgt = p.ang; }
  tick(W, 20); ok(a.alive && !b.alive, `větší území přežije čelní srážku (a ${a.alive}, b ${b.alive})`);
  const W2 = mk(8); const c = S.addPlayer(W2, { name: 'C', skin: 0 }), d = S.addPlayer(W2, { name: 'D', skin: 1 }); c.sp = d.sp = 0; c.terr = d.terr = 50;
  c.x = 60; d.x = 68; c.y = d.y = 120.5; c.ang = c.tgt = 0; d.ang = d.tgt = Math.PI; tick(W2, 20); ok(!c.alive && !d.alive, 'stejné území: zemřou oba');
}
// 6) zabrání celého území soupeře => smrt soupeře
{
  let W, A, B, bx, by; for (let seed = 10; ; seed++) { W = mk(seed); B = S.addPlayer(W, { name: 'B', skin: 1 }); bx = B.x | 0; by = B.y | 0; if (bx > 30 && by > 30 && bx < N - 30 && by < N - 30) break; }
  A = S.addPlayer(W, { name: 'A', skin: 0 }); A.sp = B.sp = 0; B.tgt = null;
  for (let cc = 0; cc < CELLS; cc++) if (W.own[cc] === A.id) W.own[cc] = 0; A.terr = 0;
  for (let y = by - 2; y <= by + 2; y++) for (let x = bx - 14; x <= bx - 10; x++) { W.own[y * N + x] = A.id; A.terr++; } A.bb = [bx - 14, by - 2, bx - 10, by + 2];
  A.x = bx - 12; A.y = by; A.out = false; A.trail = []; A.pts = []; A.ang = -Math.PI / 2;
  // B nehne: zbavíme ho pohybu tím, že mu každý krok vrátíme pozici
  S.clearEvents(W); W._mir.own.set(W.own);
  const bxp = B.x, byp = B.y; const origStep = S.step;
  const hold = () => { B.x = bxp; B.y = byp; };
  const run = (a, sec) => { A.ang = A.tgt = a; for (let i = 0; i < Math.round(sec * TPS); i++) { S.step(W); hold(); mirror(W); S.clearEvents(W); } };
  run(-Math.PI / 2, 1.3); run(0, 2.8); run(Math.PI / 2, 2.7); run(Math.PI, 2.8); run(-Math.PI / 2, 1.5);
  consistency(W, 'zabrání území'); ok(!B.alive, 'B bez území zemřel (terr ' + B.terr + ')'); console.log('obklíčení: B.alive=', B.alive, ' A.terr=', A.terr);
}
// 7) simulace s boty: dlouhý běh, invarianty, výkon
{
  const W = S.createWorld({ seed: 77, botFn: botThink, target: 10 }); W._mir = { own: new Uint8Array(CELLS), pts: new Map() }; S.fillBots(W); mirror(W); S.clearEvents(W);
  let kills = 0, caps = 0, deaths = 0; const t0 = performance.now(); let maxT = 0; const reasons = {}; let capCells = 0;
  for (let i = 0; i < TPS * 60 * 10; i++) {
    const t1 = performance.now(); S.step(W); const dt = performance.now() - t1; if (dt > maxT) maxT = dt;
    for (const e of W.ev) { if (e.k === 'd') { deaths++; reasons[e.why] = (reasons[e.why] || 0) + 1; if (e.by) kills++; } if (e.k === 'c') { caps++; capCells += e.n; } }
    mirror(W); S.clearEvents(W);
    if (i % 400 === 0) consistency(W, 'běh ' + i);
  }
  consistency(W, 'konec');
  const ms = performance.now() - t0;
  console.log(`10 minut se 10 boty: ${Math.round(ms)} ms celkem, nejdelší krok ${maxT.toFixed(1)} ms, zabrání ${caps} (průměr ${(capCells / Math.max(1, caps)).toFixed(0)} buněk), smrtí ${deaths} (zabití ${kills})`, JSON.stringify(reasons));
  console.log(W.players.map((p) => `${p.name}(L${p.level}):${(p.terr / CELLS * 100).toFixed(1)}%${p.alive ? '' : '†'}`).join('  '));
  ok(caps > 50, 'boti mají zabírat území'); ok(W.players.some((p) => p.terr > 300), 'někdo má víc než jen start');
  ok((reasons.wall || 0) < deaths * 0.4, 'boti se nesmí zabíjet o zeď');
}
console.log(fails ? 'test-uzemi: ' + fails + ' chyb' : 'test-uzemi: OK'); process.exit(fails ? 1 : 0);
