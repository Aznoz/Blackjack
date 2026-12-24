// Testy hry Žravé koule: pravidla simulace, traity, boti, server (arény, snímky, neviditelnost) a shoda klientských kopií.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as K from './koule/shared.js?v=3';
import * as S from './koule/sim.js?v=3';
import { botThink } from './koule/bot.js?v=3';
const M = await import('./koule/koule.js');
const ok = (m) => console.log('  ok ' + m), sec = (m) => console.log(m);
const calm = (o = {}) => { const W = S.createWorld({ seed: 11, bots: false, ...o }); W.pel = []; W.vir = []; return W; };
const put = (W, p, x, y, m) => { p.cells[0].x = x; p.cells[0].y = y; if (m) p.cells[0].m = m; p.cells[0].vx = p.cells[0].vy = 0; p.sp = 0; };
const run = (W, n) => { for (let i = 0; i < n; i++) S.step(W); };
const mk = (W, trait = 0, name = 'X') => { const p = S.addPlayer(W, { name, trait }); p.cd = 0; return p; };

sec('pravidla');
{
  const W = calm(); const a = mk(W), b = mk(W); put(W, a, 1000, 1000, 100); put(W, b, 1005, 1000, 60); run(W, 2);
  assert.ok(!b.alive && a.alive, 'větší buňka sežere menší'); assert.ok(a.cells[0].m > 150, 'získá hmotu'); assert.equal(W.ev.some((e) => e[0] === 'kill'), true); ok('větší sežere menší (1,25×) a kill událost');
  const W2 = calm(); const c = mk(W2), d = mk(W2); put(W2, c, 1000, 1000, 100); put(W2, d, 1010, 1000, 90); run(W2, 3); assert.ok(c.alive && d.alive); ok('podobně velké se nesnědí');
  const W3 = calm(); const e = mk(W3), f = mk(W3); put(W3, e, 1000, 1000, 100); put(W3, f, 1090, 1000, 60); run(W3, 2); assert.ok(f.alive, 'kontakt okrajů nestačí, střed musí být uvnitř'); ok('musí se překrýt dost');
  const W4 = calm(); const g = mk(W4); W4.pel.push({ x: 500, y: 500, c: 0 }); put(W4, g, 500, 500, 20); run(W4, 1); assert.ok(g.cells[0].m > 20 && W4.pel.length >= 12, 'jídlo se doplňuje'); ok('pellet se sní a vyroste nový');
}
sec('dělení, výstřel, slévání, viry');
{
  const W = calm(); const a = mk(W); put(W, a, 2000, 2000, 100); S.setInput(a, 0, 1); S.split(W, a, 0); assert.equal(a.cells.length, 2); assert.ok(Math.abs(a.cells[0].m - 50) < 0.01); run(W, 10); assert.ok(a.cells[1].x > a.cells[0].x + 40, 'nová buňka vyletí'); ok('dělení na polovinu');
  const t0 = W.tk; while (a.cells.length > 1 && W.tk - t0 < 40 * K.TPS) { S.setInput(a, 0, 0); S.step(W); } assert.equal(a.cells.length, 1); assert.ok(W.tk - t0 > 5.5 * K.TPS, 'slévání až po čase'); assert.ok(Math.abs(a.cells[0].m - 100) < 4); ok('buňky se po čase slijí');
  const W2 = calm(); const b = mk(W2); put(W2, b, 2000, 2000, 20); S.eject(W2, b, 0); assert.equal(W2.ej.length, 0, 'malá buňka nestřílí'); b.cells[0].m = 100; S.eject(W2, b, 0); assert.equal(W2.ej.length, 1); assert.equal(b.cells[0].m, 84); ok('výstřel hmoty jen z velké buňky');
  const W3 = calm(); const c = mk(W3); put(W3, c, 2000, 2000, 300); W3.vir.push({ id: 9999, x: 2005, y: 2000, m: 100, feed: 0, vx: 0, vy: 0, dead: 0 }); run(W3, 2); assert.ok(c.cells.length >= 6, 'virus roztrhne velkou buňku: ' + c.cells.length); ok('virus roztrhne velkou buňku');
  const W4 = calm(); const d = mk(W4); put(W4, d, 2000, 2000, 40); W4.vir.push({ id: 9999, x: 2000, y: 2000, m: 100, feed: 0, vx: 0, vy: 0, dead: 0 }); run(W4, 3); assert.equal(d.cells.length, 1); ok('malá buňka virem nic neudělá');
  const W5 = calm(); W5.vir.push({ id: 9998, x: 3000, y: 3000, m: 100, feed: 0, vx: 0, vy: 0, dead: 0 }); const h = mk(W5); put(W5, h, 2000, 3000, 400); for (let i = 0; i < 7; i++) W5.ej.push({ id: 100 + i, o: 0, x: 2990, y: 3000, vx: 0, vy: 0, k: 0, age: 50, dead: 0 }); h.cells[0].x = 100; run(W5, 2); assert.equal(W5.vir.length, 2, 'sedm výstřelů do viru vyrobí nový'); ok('krmení viru');
}
sec('traity');
{
  const T = (id) => K.TR[id];
  let W = calm(); let a = mk(W, T('dash')); put(W, a, 1000, 1000, 100); S.setInput(a, 0, 1); const x0 = a.cells[0].x; run(W, 5); const normal = a.cells[0].x - x0; assert.ok(S.ability(W, a)); const x1 = a.cells[0].x; run(W, 5); assert.ok(a.cells[0].x - x1 > normal * 2.5); assert.ok(a.cd > 0 && !S.ability(W, a)); ok('Šipka: sprint a čekání');
  W = calm(); a = mk(W, T('tank')); let b = mk(W); put(W, a, 1000, 1000, 100); put(W, b, 1010, 1000, 130); run(W, 2); assert.ok(a.alive, 'Obr: 1,3× nestačí'); b.cells[0].m = 150; run(W, 2); assert.ok(!a.alive); ok('Obr: odolnější proti sežrání');
  W = calm(); a = mk(W, T('tank')); b = mk(W); put(W, a, 1000, 1000, 50); put(W, b, 1010, 1000, 400); S.ability(W, a); run(W, 10); assert.ok(a.alive, 'pancíř'); run(W, 120); assert.ok(!a.alive, 'po skončení pancíře ho sní'); ok('Obr: pancíř');
  W = calm(); a = mk(W, T('toxic')); b = mk(W); put(W, a, 1000, 1000, 100); put(W, b, 1010, 1000, 300); const m0 = b.cells[0].m; run(W, 2); assert.ok(!a.alive); assert.ok(Math.abs(b.cells[0].m - (m0 + 70)) < 3, 'jedovatka dá jen 70 %'); ok('Jedovatka: pasivní jed');
  W = calm(); a = mk(W, T('toxic')); put(W, a, 1000, 1000, 100); S.ability(W, a); assert.equal(W.ej.filter((e) => e.k === 1).length, 6); ok('Jedovatka: 6 spor');
  W = calm(); a = mk(W, T('magnet')); put(W, a, 1000, 1000, 100); for (let i = 0; i < 20; i++) W.pel.push({ x: 1000 + 300 + i, y: 1000, c: 0 }); S.ability(W, a); run(W, 45); assert.ok(a.cells[0].m > 110, 'pulz stáhne jídlo: ' + a.cells[0].m); ok('Magnet: pulz');
  W = calm(); a = mk(W, T('ghost')); b = mk(W); put(W, a, 1000, 1000, 100); put(W, b, 2000, 2000, 100); S.ability(W, a); let v = S.viewFor(W, b); b.view = [1200, 1200]; v = S.viewFor(W, b); assert.ok(!v.cells.some((c) => c[1] === a.id), 'přízrak je z dálky neviditelný'); put(W, b, 1100, 1000); v = S.viewFor(W, b); assert.ok(v.cells.some((c) => c[1] === a.id), 'zblízka ho vidíš'); const c0 = b.cells[0].m; put(W, a, 1000, 1000, 400); put(W, b, 1005, 1000, 100); run(W, 3); assert.ok(b.alive, 'přízrak nemůže žrát hráče'); ok('Přízrak: neviditelnost a nežere');
  W = calm(); a = mk(W, T('frost')); b = mk(W); put(W, a, 1000, 1000, 100); put(W, b, 1200, 1000, 100); S.ability(W, a); assert.ok(b.slow > 50); S.setInput(b, 0, 1); const xb = b.cells[0].x; run(W, 30); const slowD = b.cells[0].x - xb; b.slow = 0; b.aura = 0; put(W, b, 1500, 1000); const xc = b.cells[0].x; run(W, 30); assert.ok(slowD < (b.cells[0].x - xc) * 0.6); ok('Mráz: zpomalení');
  W = calm(); a = mk(W, T('vamp')); b = mk(W); put(W, a, 1000, 1000, 100); put(W, b, 1150, 1000, 200); S.ability(W, a); assert.ok(Math.abs(b.cells[0].m - 184) < 0.5 && Math.abs(a.cells[0].m - 108) < 0.5, 'vysátí ' + b.cells[0].m + ' ' + a.cells[0].m); ok('Upír: vysátí');
  W = calm(); a = mk(W, T('burst')); put(W, a, 1000, 1000, 200); S.ability(W, a); assert.equal(a.cells.length, 4); assert.ok(Math.abs(a.cells.reduce((s, c) => s + c.m, 0) - 200) < 0.01); ok('Bouchač: výbuch na 4 kusy');
  W = calm(); a = mk(W, T('burst')); put(W, a, 1000, 1000, 100); S.split(W, a, 0); assert.ok(a.cells[0].mt < K.mergeTicks(100, 0)); ok('Bouchač: rychlejší slévání');
}
sec('jídlo v snímku');
{
  const W = S.createWorld({ seed: 4, botFn: botThink, target: 14 }); const me = mk(W, 0, 'Já'); S.fillBots(W); me.view = [900, 560];
  for (let i = 0; i < 600; i++) { S.setInput(me, i * 0.03, 0.8); S.step(W); S.clearEvents(W); if (i % 20 === 0) { const v = S.viewFor(W, me); const [cx, cy] = S.center(me); const want = W.pel.filter((q) => Math.abs(q.x - cx) < 1020 && Math.abs(q.y - cy) < 680).length; assert.equal(v.pel.length / 3, want, 'jídlo v snímku odpovídá světu (tik ' + i + ')'); } }
  ok('snímek obsahuje přesně jídlo z výhledu (nic neblikne)');
}
sec('slévání po dělení');
{
  const meas = (m0) => { const W = calm(); const a = mk(W, 0); const put2 = (W2, p, x, y, m) => { p.cells[0].x = x; p.cells[0].y = y; p.cells[0].m = m; }; put2(W, a, 2500, 2500, m0); S.split(W, a, 0); let n = 0; for (; n < 30 * 60 && a.cells.length > 1; n++) { S.setInput(a, 0, 0.6); S.step(W); } return n / 30; };
  const t100 = meas(100), t500 = meas(500); console.log('    slití po dělení: hmota 100 =', t100.toFixed(1), 's, hmota 500 =', t500.toFixed(1), 's');
  assert.ok(t100 < 10 && t500 < 16, 'slévání je dost rychlé'); ok('buňky se po dělení slijí rychle');
}
sec('snímky: buňky každý tik, jídlo jen občas');
{
  const W = S.createWorld({ seed: 4, botFn: botThink, target: 14 }); const me = mk(W, 0, 'Já'); S.fillBots(W); me.view = [900, 560]; let full = 0, lite = 0, bytesFull = 0, bytesLite = 0;
  for (let i = 0; i < 300; i++) { S.setInput(me, i * 0.03, 0.8); S.step(W); const f = i % 2 === 1, v = S.viewFor(W, me, f); S.clearEvents(W); assert.equal(v.tk, W.tk); const js = JSON.stringify(v).length; if (f) { assert.ok(Array.isArray(v.pel) && Array.isArray(v.vir)); full++; bytesFull += js; } else { assert.equal(v.pel, null); assert.equal(v.vir, null); assert.ok(v.cells.length > 0); lite++; bytesLite += js; } }
  console.log('    průměrná velikost snímku: s jídlem', Math.round(bytesFull / full), 'B, bez jídla', Math.round(bytesLite / lite), 'B, dohromady při 30 Hz asi', Math.round((bytesFull + bytesLite) / (full + lite) * 30 / 1024), 'kB/s na hráče');
  ok('snímky bez jídla mají buňky a tik, jídlo chodí každý druhý');
}
sec('boti a svět');
{
  const W = S.createWorld({ seed: 3, botFn: botThink, target: 14 }); const me = mk(W, 0, 'Já'); S.fillBots(W); assert.equal(W.players.length, 14); assert.equal(W.players.filter((p) => p.bot).length, 13);
  for (let i = 0; i < 6000; i++) { if (me.alive) S.setInput(me, i * 0.02, 0.5); S.step(W); S.viewFor(W, me); S.clearEvents(W); for (const c of W.cells) assert.ok(Number.isFinite(c.x + c.y + c.m) && c.m > 0 && c.x >= 0 && c.x <= K.WORLD, 'cell sane'); }
  assert.ok(W.players.filter((p) => p.bot && p.mass > 40).length >= 3, 'boti rostou'); assert.equal(W.pel.length, K.PEL_N); assert.ok(W.vir.length >= K.VIR_N - 2); ok('boti hrají, svět zůstává v pořádku');
  const m2 = mk(W, 1, 'Další'); S.fillBots(W); assert.equal(W.players.length, 14); S.removePlayer(W, m2.id); S.fillBots(W); assert.equal(W.players.length, 14); ok('počet hráčů drží cíl: víc lidí = míň botů');
  const lv = (L) => { const w = S.createWorld({ seed: 9, botFn: botThink, target: 0 }); const ps = [1, 2, 3].map((l) => S.addPlayer(w, { name: 'b' + l, trait: l, bot: l, level: l })); for (let i = 0; i < 9000; i++) S.step(w); return ps.map((p) => Math.round(p.peak)); };
  console.log('    nejvyšší hmota botů L1/L2/L3:', lv().join(' / '));
}
sec('server');
{
  M.init({ TOKEN_RE: /^[A-Za-z0-9_-]{20,64}$/, markDirty() {}, resolveAccount: ({ token }) => ({ acc: { name: 'Tester ' + token.slice(0, 2), avatar: null }, linked: true }) });
  const fake = () => { const h = {}; const ws = { readyState: 1, sent: [], on(e, f) { h[e] = f; }, send(d) { this.sent.push(JSON.parse(d)); }, ping() {}, terminate() {}, emit(e, d) { h[e](d); } }; M.handleConnection(ws); return ws; };
  const tk = (c) => c.repeat(24); const say = (ws, o) => ws.emit('message', Buffer.from(JSON.stringify(o)));
  const A = fake(), B = fake(); say(A, { t: 'join', token: tk('a'), trait: 2 }); say(B, { t: 'join', token: tk('b'), trait: 0 });
  const ha = A.sent.find((m) => m.t === 'hello'), hb = B.sent.find((m) => m.t === 'hello'); assert.equal(ha.code, hb.code, 'rychlá hra: stejná aréna'); assert.ok(/^Tester/.test(ha.name)); assert.notEqual(ha.you, hb.you); ok('rychlá hra spojí hráče do jedné arény, jméno z účtu');
  await new Promise((r) => setTimeout(r, 400)); const sn = A.sent.filter((m) => m.t === 's'); assert.ok(sn.length >= 3, 'snímky chodí'); const s = sn[sn.length - 1]; assert.ok(s.cells.some((c) => c[1] === ha.you) && s.pl.length + A.sent.some((m) => m.t === 's' && m.pl.length) > 0 && s.lb); assert.ok(JSON.stringify(s).length < 6000); ok('snímky obsahují mé buňky, hráče a žebříček');
  say(A, { t: 'in', a: 0.5, p: 1, vw: 900, vh: 500 }); say(A, { t: 'ab' }); say(A, { t: 'sp' }); say(A, { t: 'ej' }); say(A, { t: 'bad' }); A.emit('message', Buffer.from('nesmysl')); ok('příkazy a zlé zprávy server přežije');
  const code = M.arenas.get(ha.code); assert.ok(code.w.players.length === 14); const C = fake(); say(C, { t: 'join', token: tk('c'), priv: 1 }); const hc = C.sent.find((m) => m.t === 'hello'); assert.ok(hc.priv && hc.code !== ha.code); const D = fake(); say(D, { t: 'join', token: tk('d'), code: hc.code }); assert.equal(D.sent.find((m) => m.t === 'hello').code, hc.code); const E = fake(); say(E, { t: 'join', token: tk('e'), code: 'ZZZZ' }); assert.ok(E.sent.some((m) => m.t === 'err')); ok('soukromá aréna s kódem');
  A.emit('close'); assert.equal(code.clients.size, 1); assert.equal(code.w.players.length, 14); ok('odchod hráče: boti dorovnají počet');
  const r = M.api('me', { token: tk('a') }); assert.equal(r.json.account, true); assert.ok(r.json.name); assert.equal(M.api('me', { token: 'x' }).json.account, false); ok('api me');
  say(B, { t: 'respawn', trait: 3 }); say(B, { t: 'leave' }); assert.ok(B.sent.some((m) => m.t === 'left')); ok('respawn a odchod');
}
sec('klientské kopie');
{ for (const f of ['shared', 'sim', 'bot']) assert.equal(fs.readFileSync(`koule/${f}.js`, 'utf8'), fs.readFileSync(`public/koule/${f}.js`, 'utf8'), f + '.js se liší'); ok('kopie v public/koule jsou stejné'); }
console.log('test-koule: OK'); process.exit(0);
