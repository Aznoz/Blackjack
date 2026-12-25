// Testy simulace hry Územní válka.  Spuštění: node test-uzemi.mjs
import * as K from './uzemi/shared.js?v=1';
import * as S from './uzemi/sim.js?v=1';
import { botThink } from './uzemi/bot.js?v=1';
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('CHYBA:', m); } };
const N = K.N;
function mk(seed = 1) { return S.createWorld({ seed, botFn: botThink, target: 0 }); }
function place(W, p, x, y, dir = 1) { // vyčistí a postaví hráče
  S.removePlayer(W, p.id); }
// ruční krok o jednu buňku: nastaví směr a posune sim o přesně jeden krok
function go(W, p, dir, n = 1) {
  for (let i = 0; i < n; i++) {
    for (const q of W.players) if (q !== p) q.prog = -100;   // ostatní stojí
    S.setInput(p, dir); p.prog = 0.999; S.step(W);   // jedna buňka (po dokončení kroku prog ≈ 0)
    p.prog = 0;
  }
}
function consistency(W, tag) {
  const cnt = new Map(); for (let c = 0; c < K.CELLS; c++) if (W.own[c]) cnt.set(W.own[c], (cnt.get(W.own[c]) || 0) + 1);
  for (const p of W.players) { ok((cnt.get(p.id) || 0) === p.terr, `${tag}: terr hráče ${p.name} ${p.terr} ≠ ${cnt.get(p.id) || 0}`); if (!p.alive) ok(p.terr === 0 && p.trail.length === 0, `${tag}: mrtvý má území/stopu`); }
  for (let c = 0; c < K.CELLS; c++) if (W.tr[c]) { const p = W.byId.get(W.tr[c]); ok(p && p.alive && p.trail.includes(c), `${tag}: stopa bez majitele na ${c}`); }
  for (const p of W.players) for (const c of p.trail) ok(W.tr[c] === p.id, `${tag}: trail neodpovídá vrstvě`);
}

// 1) uzavření čtverce: 5×5 start, smyčka 6 doprava, 4 dolů, 6 doleva, nahoru zpět
{
  const W = mk(); const a = S.addPlayer(W, { name: 'A', skin: 0 }); a.sp = 0;
  const t0 = a.terr; ok(t0 === 25, 'start 25 buněk, je ' + t0);
  const x0 = a.x, y0 = a.y;
  a.dir = 1; a.q.length = 0;
  go(W, a, 1, 4);     // 2 buňky po vlastním, 2 venku
  ok(a.trail.length === 2, 'stopa 2, je ' + a.trail.length);
  go(W, a, 2, 4); go(W, a, 3, 4); go(W, a, 0, 4);
  consistency(W, 'čtverec');
  ok(a.trail.length === 0, 'po návratu bez stopy, je ' + a.trail.length);
  ok(a.terr > t0, 'zabráno víc než 25: ' + a.terr);
  console.log('čtverec: území', t0, '→', a.terr);
}
// 2) přeťatá stopa: A venku, B přejede přes stopu A
{
  const W = mk(2); const a = S.addPlayer(W, { name: 'A', skin: 0 }), b = S.addPlayer(W, { name: 'B', skin: 1 }); a.sp = b.sp = 0;
  // ručně postav A venku a B pod něj
  const sx = 40, sy = 40; for (const p of [a, b]) { S.removePlayer(W, p.id); }
  const A = S.addPlayer(W, { name: 'A', skin: 0 }), B = S.addPlayer(W, { name: 'B', skin: 1 }); A.sp = B.sp = 0;
  // vynuť pozice: A jede doprava ven ze svého území
  A.dir = 1; for (let i = 0; i < 6; i++) go(W, A, 1);
  ok(A.trail.length > 0, 'A má stopu');
  const tc = A.trail[1], tx = tc % N, ty = (tc / N) | 0;
  // B teleportujeme těsně nad stopu A a pošleme dolů
  B.x = tx; B.y = ty - 1; B.px = B.x; B.py = B.y; B.dir = 2; B.q = []; B.prog = 0;
  const before = B.kills; go(W, B, 2);
  ok(!A.alive, 'A zemřel přeťatou stopou'); ok(B.kills === before + 1, 'B má zabití');
  consistency(W, 'přetnutí');
}
// 3) vlastní stopa a zeď
{
  const W = mk(3); const a = S.addPlayer(W, { name: 'A', skin: 0 }); a.sp = 0; a.dir = 1;
  go(W, a, 1, 6); go(W, a, 2, 1); go(W, a, 3, 1); go(W, a, 0, 1);   // malá smyčka do sebe
  ok(!a.alive, 'srážka s vlastní stopou zabije');
  const b = S.addPlayer(W, { name: 'B', skin: 1 }); b.sp = 0; b.x = N - 2; b.y = 50; b.px = b.x; b.py = b.y; b.dir = 1; b.q = []; b.trail = [N * 50 + N - 2]; W.tr[N * 50 + N - 2] = b.id;
  go(W, b, 1, 2);
  ok(!b.alive, 'zeď venku zabije');
}
// 4) čelní srážka: větší území přežije
{
  const W = mk(4); const a = S.addPlayer(W, { name: 'A', skin: 0 }), b = S.addPlayer(W, { name: 'B', skin: 1 }); a.sp = b.sp = 0;
  a.terr = 100; b.terr = 30;   // jen pro porovnání (konzistence se nekontroluje)
  const mid = 60; a.x = a.px = 50; a.y = a.py = mid; b.x = b.px = 52; b.y = b.py = mid; a.dir = 1; b.dir = 3; a.q = []; b.q = []; a.prog = 0; b.prog = 0;
  a.trail = [mid * N + 49]; W.tr[mid * N + 49] = a.id; b.trail = [mid * N + 53]; W.tr[mid * N + 53] = b.id;
  a.prog = 0.999; b.prog = -100; S.step(W); console.log('po 1. kroku A', a.x, a.alive, 'B', b.x, b.alive);   // A se posune na 51
  a.prog = -100; b.prog = 0.999; S.step(W); console.log('po 2. kroku A', a.x, a.alive, 'B', b.x, b.alive);                     // B vjede do A (51)
  ok(a.alive && !b.alive, 'větší území přežije čelní srážku (a: ' + a.alive + ', b: ' + b.alive + ')');
}
// 5) zabrání celého území soupeře => smrt
{
  const W = mk(5); const a = S.addPlayer(W, { name: 'A', skin: 0 }), b = S.addPlayer(W, { name: 'B', skin: 1 }); a.sp = b.sp = 0;
  S.removePlayer(W, b.id); const B = S.addPlayer(W, { name: 'B', skin: 1 }); B.sp = 0;
  // A obejde celé území B
  const R = K.SPAWN_R; const bx = B.x, by = B.y; a.x = a.px = bx - R - 2; a.y = a.py = by - R - 2; a.bb = [a.x - 1, a.y - 1, a.x + 1, a.y + 1]; a.dir = 1; a.q = [];
  // vlastní území A je jinde: zařídíme návrat tak, že A dostane buňku vlastního území jako start smyčky
  const c0 = a.y * N + a.x; W.own[c0] = a.id; a.terr++; W.own[c0 + 1] = a.id; a.terr++;
  a.terr += 0; a.bb = [a.x, a.y, a.x + 1, a.y];
  const side = 2 * R + 5;
  go(W, a, 1, side); go(W, a, 2, side); go(W, a, 3, side); go(W, a, 0, side);
  consistency(W, 'zabrání území');
  ok(!B.alive || B.terr > 0, 'B bez území má zemřít');
  console.log('B po obklíčení: alive=', B.alive, 'terr=', B.terr, ' A.terr=', a.terr);
}
// 6) simulace s boty: dlouhý běh, invarianty, výkon
{
  const W = S.createWorld({ seed: 77, botFn: botThink, target: 10 }); S.fillBots(W);
  let kills = 0, caps = 0, deaths = 0; const t0 = performance.now(); let maxT = 0;
  const reasons = {};
  for (let i = 0; i < 20 * 60 * 10; i++) {
    const t1 = performance.now(); S.step(W); const dt = performance.now() - t1; if (dt > maxT) maxT = dt;
    for (const e of W.ev) { if (e.k === 'd') { deaths++; reasons[e.why] = (reasons[e.why] || 0) + 1; if (e.by) kills++; } if (e.k === 'c') caps++; }
    S.clearEvents(W);
    if (i % 600 === 0) consistency(W, 'běh ' + i);
  }
  consistency(W, 'konec');
  const ms = performance.now() - t0;
  console.log(`10 minut se 10 boty: ${Math.round(ms)} ms celkem, nejdelší krok ${maxT.toFixed(1)} ms, zabrání ${caps}, smrtí ${deaths} (zabití ${kills})`, JSON.stringify(reasons));
  const terrs = W.players.map((p) => `${p.name}(L${p.level}):${(p.terr / K.CELLS * 100).toFixed(1)}%${p.alive ? '' : '†'}`); console.log(terrs.join('  '));
  ok(caps > 50, 'boti mají zabírat území');
  ok(W.players.some((p) => p.terr > 60), 'někdo má víc než jen start');
}
console.log(fails ? 'test-uzemi: ' + fails + ' chyb' : 'test-uzemi: OK'); process.exit(fails ? 1 : 0);
