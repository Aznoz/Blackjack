// Testy hry Hadí aréna: pravidla simulace, zrychlení za body, kolize, snímky (tělo se skládá u klienta), boti, server a shoda klientských kopií.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as K from './hadi/shared.js?v=1';
import * as S from './hadi/sim.js?v=1';
import { botThink } from './hadi/bot.js?v=1';
const M = await import('./hadi/hadi.js');
const ok = (m) => console.log('  ok ' + m), sec = (m) => console.log(m);
const calm = (o = {}) => { const W = S.createWorld({ seed: 11, bots: false, pellets: false, ...o }); W.pn = K.PEL_N; return W; };   // pn na maximu: nic se samo nedoplňuje
const mk = (W, name = 'X', skin = 0) => S.addPlayer(W, { name, skin });
/** Postaví hada rovně: hlava v (x,y) míří do směru a, tělo za ní. */
const place = (W, p, x, y, a, m) => {
  p.m = m ?? p.m; p.hx = x; p.hy = y; p.ha = a; p.ang = a; p.tx = []; p.ty = []; p.t0 = 0; const n = Math.ceil((K.lengthOf(p.m) + 60) / 6);
  for (let i = n; i >= 0; i--) { p.tx.push(x - Math.cos(a) * 6 * i); p.ty.push(y - Math.sin(a) * 6 * i); } p.tl = n * 6; p.sp = 0; p.alive = true; p.boost = 0;
};
const run = (W, n) => { for (let i = 0; i < n; i++) S.step(W); };
const C = K.R;

sec('pohyb a růst');
{
  const W = calm(); const a = mk(W); place(W, a, C, C, 0); const x0 = a.hx; run(W, 30); assert.ok(Math.abs(a.hx - x0 - K.SPEED) < 1.5, 'rychlost ' + (a.hx - x0)); ok('hlava jede rychlostí ' + K.SPEED + ' px/s');
  const b = mk(W, 'B'); place(W, b, C, C + 600, 0); b.ang = Math.PI; S.step(W); const turned = Math.abs(K.angDiff(0, b.ha)); assert.ok(turned > 0 && turned <= K.turnRate(b.m) / K.TPS + 1e-9, 'zatáčení je omezené'); ok('zatáčí jen omezenou rychlostí');
  const c = mk(W, 'C'); place(W, c, C - 900, C, 0); run(W, 60); const len = c.tl; assert.ok(len >= K.lengthOf(c.m) && len < K.lengthOf(c.m) + 60, 'délka stopy ' + len + ' vs ' + K.lengthOf(c.m)); ok('stopa má délku podle hmoty');
  const W2 = calm(); const d = mk(W2); place(W2, d, 1500, 1500, 0); S.putPellet(W2, 1540, 1500, 0, 2); S.putPellet(W2, 1540, 1900, 0, 2); const n0 = W2.pn, m0 = d.m; run(W2, 3); const has = (x, y) => { for (const arr of W2.pg.values()) for (const q of arr) if (q.x === x && q.y === y) return true; return false; }; assert.ok(Math.abs(d.m - m0 - 2) < 1e-9 && !has(1540, 1500) && has(1540, 1900), 'sní jen to, co je v dosahu: ' + (d.m - m0)); ok('jídlo se sní a přidá hodnotu');
  const e = mk(W2, 'E'); place(W2, e, 1200, 1200, 0, 100); const L0 = K.lengthOf(100); S.putPellet(W2, 1250, 1200, 0, 50); run(W2, 2); assert.ok(e.m > 149); run(W2, 60); assert.ok(e.tl >= K.lengthOf(e.m)); ok('tělo po jídle dorůstá');
  const W3 = calm(); W3.pn = 0; run(W3, 3); assert.ok(W3.pn >= 12, 'jídlo se doplňuje'); ok('jídlo se doplňuje');
}
sec('zrychlení stojí body');
{
  const W = calm(); const a = mk(W); place(W, a, 1400, C, 0, 60); a.boost = 1; const m0 = a.m, x0 = a.hx, n0 = W.pn; run(W, 30);
  const dist = a.hx - x0; assert.ok(Math.abs(dist - K.SPEED * K.BOOST_MUL) < 3, 'zrychlený pohyb ' + dist); const paid = m0 - a.m; assert.ok(Math.abs(paid - K.boostCost(m0)) < 0.6, 'cena ' + paid + ' vs ' + K.boostCost(m0)); assert.ok(W.pn > n0, 'za hadem zbývá jídlo');
  let dropped = 0; for (const arr of W.pg.values()) for (const q of arr) if (q.v < 1.2) dropped += q.v; assert.ok(dropped > 0.3 * paid && dropped < paid, 'vrací se jen část: ' + dropped.toFixed(2) + ' z ' + paid.toFixed(2)); ok('zrychlení odečte body (' + paid.toFixed(2) + ' za sekundu při 60) a část nechá za sebou jako jídlo');
  const b = mk(W, 'B'); place(W, b, 800, 1000, 0, K.BOOST_MIN - 0.5); b.boost = 1; const bx = b.hx; run(W, 30); assert.ok(Math.abs(b.hx - bx - K.SPEED) < 1.5, 'malý had nezrychlí'); assert.equal(b.m, K.BOOST_MIN - 0.5); ok('pod ' + K.BOOST_MIN + ' bodů se zrychlit nedá');
  const c = mk(W, 'C'); place(W, c, 800, 1700, 0, 200); c.boost = 1; run(W, 30); const big = 200 - c.m; assert.ok(big > paid, 'větší had platí víc'); ok('větší had platí za zrychlení víc');
  const Wd = calm(); const d = mk(Wd, 'D'); place(Wd, d, 1700, 1700, 0, 40); d.boost = 1; for (let i = 0; i < 30 * 40 && d.m > K.BOOST_MIN; i++) { d.ang = d.ha + 1; S.step(Wd); } assert.ok(d.m <= K.BOOST_MIN + 0.1 && d.m > 11, 'zrychlení se zastaví na minimu: ' + d.m); ok('zrychlováním se nejde zmenšit pod minimum');
}
sec('kolize');
{
  const W = calm(); const a = mk(W, 'A'), b = mk(W, 'B'); place(W, a, 1000, 1000, 0, 80); place(W, b, 1300, 1300, 0, 80); run(W, 5); assert.ok(a.alive && b.alive); ok('vedle sebe se hadi nesrazí');
  // A narazí hlavou do těla B
  const W2 = calm(); const x = mk(W2, 'X'), y = mk(W2, 'Y'); place(W2, y, 1500, 1500, 0, 100); place(W2, x, 1420, 1560, -Math.PI / 2, 100); run(W2, 45); assert.ok(!x.alive && y.alive, 'narazil do těla'); assert.equal(y.kills, 1); const ev = W2.ev.find((e) => e[0] === 'kill'); assert.equal(ev[1], 'Y'); ok('narazí-li had do cizího těla, zemře a zabijákovi se přičte zabití');
  // rozsypání
  let tot = 0, cnt = 0; for (const arr of W2.pg.values()) for (const q of arr) { tot += q.v; cnt++; } assert.ok(Math.abs(tot - 0.82 * x.m) < 1.5 && cnt >= 8, 'rozsypáno ' + tot.toFixed(1) + ' v ' + cnt + ' kusech'); ok('mrtvý had se rozsype na jídlo (82 % hmoty, ' + cnt + ' kusů)');
  // sám do sebe
  const W3 = calm(); const s = mk(W3, 'S'); place(W3, s, 1500, 1500, 0, 300); for (let i = 0; i < 120; i++) { s.ang = s.ha + 2; S.step(W3); } assert.ok(s.alive, 'do sebe nenarazí'); ok('do vlastního těla se narazit nedá');
  // čelně: umřou oba
  const W4 = calm(); const p = mk(W4, 'P'), q = mk(W4, 'Q'); place(W4, p, 1000, 1000, 0, 60); place(W4, q, 1100, 1000, Math.PI, 60); run(W4, 12); assert.ok(!p.alive && !q.alive, 'čelní střet'); ok('čelní střet hlav zabije oba');
  // ochrana po zrození
  const W5 = calm(); const r = mk(W5, 'R'), t = mk(W5, 'T'); place(W5, t, 1500, 1500, 0, 100); place(W5, r, 1420, 1560, -Math.PI / 2, 100); r.sp = 60; run(W5, 40); assert.ok(r.alive, 'chráněný přežije'); ok('po zrození je chvíli ochrana');
  // zeď
  const W6 = calm(); const w = mk(W6, 'W'); place(W6, w, C + K.R - 120, C, 0, 30); run(W6, 40); assert.ok(!w.alive); assert.equal(W6.ev.find((e) => e[0] === 'kill')[1], ''); ok('okraj arény zabíjí');
}
sec('snímky a skládání těla u klienta');
{
  const W = S.createWorld({ seed: 4, botFn: botThink, target: 14 }); const me = mk(W, 'Já', 3); S.fillBots(W); me.view = [900, 560];
  const mirror = new Map();   // klient: id -> { x:[], y:[], lf }
  let bodies = 0, maxErr = 0, checked = 0, lite = 0, fullN = 0;
  const brute = (v) => { const [cx, cy] = me.cam, hw = 900 + 160, hh = 560 + 160; let n = 0; for (const arr of W.pg.values()) for (const q of arr) if (Math.abs(q.x - cx) <= hw && Math.abs(q.y - cy) <= hh) n++; return n; };
  for (let i = 0; i < 1500; i++) {
    if (!me.alive) S.spawn(W, me); S.setInput(me, Math.sin(i / 50) * 2, i % 90 < 20); S.step(W); const v = S.viewFor(W, me, i % K.FULL_EVERY === 0); S.clearEvents(W);
    assert.equal(v.tk, W.tk);
    if (v.pel) { fullN++; assert.equal(v.pel.length / 3, brute(v), 'jídlo ve výhledu přesně'); } else lite++;
    const seen = new Set();
    for (const [id, hx, hy, ha, fl, m, lf, body] of v.sn) {
      seen.add(id); let c = mirror.get(id);
      if (body) { bodies++; const d = K.decodeBody(body); c = { x: d.x, y: d.y, lf }; mirror.set(id, c); } else { assert.ok(c && c.lf === lf, 'bez těla jen u známého hada'); c.x.push(hx); c.y.push(hy); }
      const sv = W.byId.get(id); assert.equal(c.x[c.x.length - 1], Math.round(sv.hx));
      if (i % 7 === 0 && sv.alive) { const L = K.lengthOf(sv.m); for (const f of [0.25, 0.5, 0.9]) { const a = K.pointAt(sv.tx, sv.ty, sv.t0, L * f), b = K.pointAt(c.x, c.y, 0, L * f), e = Math.hypot(a[0] - b[0], a[1] - b[1]); if (e > maxErr) maxErr = e; checked++; } }
    }
    for (const id of [...mirror.keys()]) if (!seen.has(id)) mirror.delete(id);
  }
  assert.ok(fullN > 100 && lite > 200 && bodies > 10, 'snímky obou druhů'); assert.ok(maxErr < 8, 'tělo u klienta se liší o ' + maxErr.toFixed(2) + ' px'); ok(`jídlo ve snímku přesně sedí, tělo složené u klienta se liší nejvýš o ${maxErr.toFixed(2)} px (${checked} kontrol, ${bodies}× celé tělo)`);
}
sec('boti a svět');
{
  const W = S.createWorld({ seed: 3, botFn: botThink, target: 14 }); const me = mk(W, 'Já'); S.fillBots(W); assert.equal(W.players.length, 14); assert.equal(W.players.filter((p) => p.bot).length, 13);
  let deaths = 0, walls = 0, peak = 0;
  for (let i = 0; i < 6000; i++) { if (me.alive) S.setInput(me, i * 0.02, 0); else S.spawn(W, me); S.step(W); for (const e of W.ev) if (e[0] === 'kill') { deaths++; if (!e[1]) walls++; } S.clearEvents(W); for (const p of W.players) { if (!p.alive) continue; peak = Math.max(peak, p.m); assert.ok(Number.isFinite(p.hx + p.hy + p.m) && p.m > 5, 'had je v pořádku'); } }
  assert.ok(peak > 150, 'boti rostou: ' + peak); assert.ok(deaths > 10, 'boti se loví'); assert.ok(walls < deaths * 0.3, 'boti většinou nenarážejí do zdi: ' + walls + '/' + deaths); assert.ok(W.pn > 1500 && W.pn < 6000, 'jídla je rozumně: ' + W.pn);
  console.log('    za 200 s: úmrtí', deaths, '(zeď ' + walls + '), nejvyšší hmota', Math.round(peak), ', jídla', W.pn);
  ok('boti hrají, rostou, vyhýbají se okraji, svět zůstává v pořádku');
  const m2 = mk(W, 'Další'); S.fillBots(W); assert.equal(W.players.length, 14); S.removePlayer(W, m2.id); S.fillBots(W); assert.equal(W.players.length, 14); ok('počet hadů drží cíl: víc lidí = míň botů');
  const tm = Date.now(); const W2 = S.createWorld({ seed: 8, botFn: botThink, target: 16 }); S.fillBots(W2); for (let i = 0; i < 3000; i++) { S.step(W2); S.clearEvents(W2); } const per = (Date.now() - tm) / 3000; assert.ok(per < 3, 'tik trvá ' + per.toFixed(2) + ' ms'); console.log('    jeden tik světa:', per.toFixed(2), 'ms');
}
sec('server');
{
  M.init({ TOKEN_RE: /^[A-Za-z0-9_-]{20,64}$/, markDirty() {}, resolveAccount: ({ token }) => ({ acc: { name: 'Tester ' + token.slice(0, 2), avatar: null }, linked: true }) });
  const fake = () => { const h = {}; const ws = { readyState: 1, sent: [], on(e, f) { h[e] = f; }, send(d) { this.sent.push(JSON.parse(d)); }, ping() {}, terminate() {}, emit(e, d) { h[e](d); } }; M.handleConnection(ws); return ws; };
  const tk = (c) => c.repeat(24); const say = (ws, o) => ws.emit('message', Buffer.from(JSON.stringify(o)));
  const A = fake(), B = fake(); say(A, { t: 'join', token: tk('a'), skin: 2 }); say(B, { t: 'join', token: tk('b'), skin: 0 });
  const ha = A.sent.find((m) => m.t === 'hello'), hb = B.sent.find((m) => m.t === 'hello'); assert.equal(ha.code, hb.code, 'rychlá hra: stejná aréna'); assert.ok(/^Tester/.test(ha.name)); assert.notEqual(ha.you, hb.you); assert.equal(ha.R, K.R); ok('rychlá hra spojí hráče do jedné arény, jméno z účtu');
  const arena = M.arenas.get(ha.code); assert.equal(arena.w.byId.get(ha.you).skin, 2); ok('vzhled hada se přenese');
  await new Promise((r) => setTimeout(r, 400)); const sn = A.sent.filter((m) => m.t === 's'); assert.ok(sn.length >= 8, 'snímky chodí každý tik: ' + sn.length); const s = sn[sn.length - 1]; assert.ok(s.sn.some((e) => e[0] === ha.you) && s.lb); assert.ok(sn.some((m) => m.pel) && sn.some((m) => !m.pel)); ok('snímky obsahují mého hada a žebříček, jídlo chodí jen občas');
  say(A, { t: 'in', a: 0.5, b: 1, vw: 900, vh: 500 }); assert.equal(arena.w.byId.get(ha.you).boost, 1); say(A, { t: 'in', a: 0.5, b: 0, vw: 900, vh: 500 }); assert.equal(arena.w.byId.get(ha.you).boost, 0); say(A, { t: 'bad' }); A.emit('message', Buffer.from('nesmysl')); say(A, { t: 'in', a: 'x', b: 1e9 }); ok('vstup, zrychlení a zlé zprávy');
  say(A, { t: 'ping', n: 123 }); assert.deepEqual(A.sent[A.sent.length - 1], { t: 'pong', n: 123 }); ok('ping a pong');
  assert.ok(arena.w.players.length === 14); const Cc = fake(); say(Cc, { t: 'join', token: tk('c'), priv: 1 }); const hc = Cc.sent.find((m) => m.t === 'hello'); assert.ok(hc.priv && hc.code !== ha.code); const D = fake(); say(D, { t: 'join', token: tk('d'), code: hc.code }); assert.equal(D.sent.find((m) => m.t === 'hello').code, hc.code); const E = fake(); say(E, { t: 'join', token: tk('e'), code: 'ZZZZ' }); assert.ok(E.sent.some((m) => m.t === 'err')); ok('soukromá aréna s kódem');
  A.emit('close'); assert.equal(arena.clients.size, 1); assert.equal(arena.w.players.length, 14); ok('odchod hráče: boti dorovnají počet');
  const r = M.api('me', { token: tk('a') }); assert.equal(r.json.account, true); assert.ok(r.json.name); assert.equal(M.api('me', { token: 'x' }).json.account, false); ok('api me');
  const pb = arena.w.byId.get(hb.you); S.kill(arena.w, pb, null); assert.ok(!pb.alive); say(B, { t: 'respawn', skin: 5 }); assert.ok(pb.alive && pb.skin === 5); say(B, { t: 'leave' }); assert.ok(B.sent.some((m) => m.t === 'left')); ok('respawn s jiným vzhledem a odchod');
}
sec('klientské kopie');
{ for (const f of ['shared', 'sim', 'bot']) assert.equal(fs.readFileSync(`hadi/${f}.js`, 'utf8'), fs.readFileSync(`public/hadi/${f}.js`, 'utf8'), f + '.js se liší'); ok('kopie v public/hadi jsou stejné'); }
console.log('test-hadi: OK'); process.exit(0);
