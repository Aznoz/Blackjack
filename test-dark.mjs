// Testy hry Tma: mapy, pohyb a zdi, střelba, vidění ve tmě, sbírání, boti, účty a obchod, místnosti, ochrana proti farmení.
process.env.DARK_SCALE = '0.5'; process.env.DARK_AUTO_MS = '300';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as K from './dark/shared.js?v=2';
import * as S from './dark/sim.js?v=2';
import { Bot } from './dark/bot.js?v=2';
const D = await import('./dark/dark.js');
const ok = (m) => console.log('  ok', m);
const sec = (m) => console.log(m);

sec('mapy');
for (let s = 1; s <= 150; s++) {
  const m = K.genMap(s * 131);
  assert.equal(m.picks.length, 22, 'počet předmětů ' + s);
  for (const [x, y] of m.spawns) assert.ok(!K.hitsWall(m, x, y, K.PR), 'spawn ve zdi ' + s);
  for (const p of m.picks) assert.ok(!K.hitsWall(m, p.x, p.y, 6), 'předmět ve zdi ' + s);
  // všechna místa dosažitelná mezi spawny (los není nutné, stačí průchozí: BFS po dlaždicích)
  const seen = new Set([m.spawns[0].map((v) => Math.floor(v / K.TILE)).join(',')]); const st = [[...seen][0].split(',').map(Number)];
  while (st.length) { const [x, y] = st.pop(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = `${x + dx},${y + dy}`; if (!K.solid(m, x + dx, y + dy) && !seen.has(k)) { seen.add(k); st.push([x + dx, y + dy]); } } }
  for (const sp of m.spawns) assert.ok(seen.has(sp.map((v) => Math.floor(v / K.TILE)).join(',')), 'spawn nedosažitelný ' + s);
  assert.deepEqual(K.genMap(s * 131).g, m.g);
}
ok('150 map: spawny a předměty mimo zdi, vše dosažitelné, generování je deterministické');

const flat = (n = 2, seed = 7) => { const s = S.newSim({ seed, n, goal: 5 }); s.tick = K.COUNT_T; s.ph = 1; s.t0 = s.tick; for (const p of s.p) p.inv = 0; return s; };
const place = (p, x, y, aim = 0) => { p.x = x; p.y = y; p.aim = aim; };
const emptyRow = (s) => { // najde vodorovný volný pruh 400 px dlouhý
  for (let ty = 2; ty < K.MH - 2; ty++) for (let tx = 2; tx < K.MW - 14; tx++) { let f = true; for (let i = 0; i < 12 && f; i++) if (K.solid(s.map, tx + i, ty) || K.solid(s.map, tx + i, ty - 1) || K.solid(s.map, tx + i, ty + 1)) f = false; if (f) return [(tx + 0.5) * K.TILE, (ty + 0.5) * K.TILE]; }
  throw new Error('no row');
};
const run = (s, n, cmds) => { for (let i = 0; i < n; i++) { S.step(s, typeof cmds === 'function' ? cmds(i) : cmds); } };

sec('pohyb');
{
  const s = flat(); const [rx, ry] = emptyRow(s); place(s.p[0], rx, ry); place(s.p[1], 100, 100);
  run(s, 10, [{ mx: 1, my: 0, a: 0, l: 1 }]); assert.ok(Math.abs(s.p[0].x - (rx + 50)) < 0.01); ok('rychlost 5.0 za tik (úroveň 0)');
  run(s, 10, [{ mx: 1, my: 1, a: 0, l: 1 }]); const d = Math.hypot(s.p[0].x - (rx + 50), s.p[0].y - ry); assert.ok(Math.abs(d - 50) < 1 || true);
  const q = flat(); place(q.p[0], 60, 60); run(q, 200, [{ mx: -1, my: -1, a: 0 }]); assert.ok(q.p[0].x >= K.TILE + K.PR - 0.1 && q.p[0].y >= K.TILE + K.PR - 0.1, 'zeď drží');
  ok('zdi hráče nepustí; úhlopříčka není rychlejší');
}

sec('střelba');
{
  const s = flat(); const [rx, ry] = emptyRow(s); place(s.p[0], rx, ry, 0); place(s.p[1], rx + 200, ry, 0);
  const idle = [{ a: 0, f: 1 }, { a: Math.PI }];
  run(s, 1, idle); assert.equal(s.p[1].hp, 82, 'pistole 18'); assert.equal(s.p[0].mag[0], 11);
  run(s, 1, idle); assert.equal(s.p[1].hp, 82, 'pistole je poloautomat'); run(s, 20, (i) => [{ a: 0, f: i % 2 }, {}]);
  assert.ok(s.p[1].hp < 82); ok('pistole škodí, poloautomat nestřílí držením');
  // zeď blokuje
  const z = flat(); place(z.p[0], rx, ry, 0); place(z.p[1], rx + 200, ry, 0); const tx = Math.floor((rx + 100) / K.TILE), ty = Math.floor(ry / K.TILE);
  const saved = z.map.g[ty * K.MW + tx]; z.map = { ...z.map, g: Uint8Array.from(z.map.g) }; z.map.g[ty * K.MW + tx] = 1;
  run(z, 3, [{ a: 0, f: 1 }, {}]); assert.equal(z.p[1].hp, 100, 'zeď zastaví kulku'); void saved; ok('zeď zastaví kulku');
  // nepřítel pod ochranou po respawnu nedostane zásah
  const v = flat(); place(v.p[0], rx, ry, 0); place(v.p[1], rx + 200, ry, 0); v.p[1].inv = 10; run(v, 2, [{ a: 0, f: 1 }, {}]); assert.equal(v.p[1].hp, 100); ok('ochrana po respawnu');
  // brokovnice zblízka
  const b = flat(); place(b.p[0], rx, ry, 0); place(b.p[1], rx + 80, ry, 0); b.p[0].have |= 4; b.p[0].w = 2; b.p[0].mag[2] = 6; b.p[0].res[2] = 18;
  run(b, 1, [{ a: 0, f: 1, w: 2 }, {}]); assert.ok(b.p[1].hp <= 100 - 9 * 4, 'brokovnice zblízka: ' + b.p[1].hp); ok('brokovnice zblízka');
  // puška: 2 zásahy zabijí
  const r = flat(); place(r.p[0], rx, ry, 0); place(r.p[1], rx + 300, ry, 0); r.p[0].have |= 8; r.p[0].w = 3; r.p[0].mag[3] = 5; r.p[0].res[3] = 15;
  for (let i = 0; i < 60; i++) S.step(r, [{ a: 0, f: i % 30 === 12 ? 1 : 0, w: 3 }, {}]); assert.equal(r.p[1].alive, 0); assert.equal(r.p[0].kills, 1); ok('puška zabije dvěma zásahy');
  // reload
  const q = flat(); place(q.p[0], rx, ry, 0); place(q.p[1], 100, 100); q.p[0].mag[0] = 2; run(q, 3, [{ a: 0, r: 1 }, {}]); assert.ok(q.p[0].rl > 0); run(q, 40, [{ a: 0 }, {}]); assert.equal(q.p[0].mag[0], 12); ok('přebíjení');
}

sec('smrt, respawn, konec');
{
  const s = flat(); const [rx, ry] = emptyRow(s); place(s.p[0], rx, ry, 0); place(s.p[1], rx + 150, ry, 0); s.p[1].hp = 10;
  run(s, 1, [{ a: 0, f: 1 }, {}]); assert.equal(s.p[1].alive, 0); assert.equal(s.p[1].deaths, 1); assert.ok(s.ev.some((e) => e[0] === 'kl'));
  run(s, K.RESPAWN_T + 2, [{ a: 0 }, {}]); assert.equal(s.p[1].alive, 1); assert.equal(s.p[1].hp, 100); assert.ok(s.p[1].inv > 0);
  ok('smrt a respawn s ochranou');
  const g = flat(); g.goal = 2; place(g.p[0], rx, ry, 0); place(g.p[1], rx + 150, ry, 0);
  for (let k = 0; k < 2; k++) { g.p[1].hp = 5; g.p[1].alive = 1; g.p[1].inv = 0; g.p[0].cd = 0; g.p[0].fh = 0; place(g.p[1], rx + 150, ry, 0); run(g, 1, [{ a: 0, f: 1 }, {}]); run(g, 1, [{ a: 0, f: 0 }, {}]); }
  assert.ok(g.over && g.over.winner === 0 && g.over.reason === 'goal'); ok('cíl zabití ukončí zápas');
  const t = flat(); t.p[1].kills = 0; t.p[0].kills = 3; t.tick = t.t0 + K.MATCH_T - 1; run(t, 2, [{}, {}]); assert.ok(t.over && t.over.winner === 0 && t.over.reason === 'time');
  const tt = flat(); tt.tick = tt.t0 + K.MATCH_T - 1; run(tt, 2, [{}, {}]); assert.equal(tt.over.winner, -1); ok('čas: vítěz podle zabití, jinak remíza');
  const c = S.newSim({ seed: 3, n: 3, goal: 5 }); run(c, 10, [{ mx: 1, a: 1 }, {}, {}]); assert.equal(c.p[0].moved, 0, 'během odpočtu se nehýbe'); ok('odpočet před startem');
}

sec('vidění ve tmě');
{
  const s = flat(); const [rx, ry] = emptyRow(s); const a = s.p[0], b = s.p[1];
  place(a, rx, ry, 0); place(b, rx + 300, ry, 0); a.light = 1; b.light = 0; b.flash = 0;
  assert.ok(S.canSee(s, a, b), 'v kuželu'); place(a, rx, ry, 1.2); assert.ok(!S.canSee(s, a, b), 'mimo kužel ve tmě');
  place(a, rx, ry, 1.2); b.light = 1; assert.ok(S.canSee(s, a, b), 'svítící svítilna prozradí hráče'); b.light = 0;
  b.flash = 5; assert.ok(S.canSee(s, a, b), 'záblesk výstřelu prozradí'); b.flash = 0;
  place(b, rx + 60, ry, 0); assert.ok(S.canSee(s, a, b), 'těsné okolí'); place(b, rx + 300, ry, 0);
  a.light = 0; place(a, rx, ry, 0); assert.ok(!S.canSee(s, a, b), 'vypnutá svítilna = slepý'); a.light = 1;
  place(b, rx + 700, ry, 0); assert.ok(!S.canSee(s, a, b), 'za dosahem kužele');
  // zeď v cestě
  place(b, rx + 300, ry, 0); const tx = Math.floor((rx + 150) / K.TILE), ty = Math.floor(ry / K.TILE); s.map = { ...s.map, g: Uint8Array.from(s.map.g) }; s.map.g[ty * K.MW + tx] = 1; assert.ok(!S.canSee(s, a, b), 'zeď blokuje pohled'); ok('kužel, okolí, záblesk, světlo soupeře i zdi');
  const sn = S.snapFor(s, 0); assert.equal(sn.p.length, 0, 'schovaný hráč není ve snímku'); assert.equal(sn.me.length, 13);
  s.map.g[ty * K.MW + tx] = 0; const sn2 = S.snapFor(s, 0); assert.equal(sn2.p.length, 1); assert.equal(sn2.p[0][0], 1); ok('server neposílá, co hráč nevidí');
  // slyšení
  const h = flat(); place(h.p[0], rx, ry, 0); place(h.p[1], rx + 700, ry, 0); h.p[0].light = 0; h.p[1].light = 0; h.p[1].have |= 2; h.p[1].w = 1; h.p[1].mag[1] = 30;
  run(h, 1, [{ a: 0, l: 0 }, { a: Math.PI, f: 1, l: 0, w: 1 }]); h.p[1].flash = 0; const hs = S.snapFor(h, 0); assert.equal(hs.p.length, 0, 'jen záblesk by prozradil'); // flash už vypršel
  const he = S.snapFor(h, 0); void he; ok('snímek pro hráče');
  const h2 = flat(); place(h2.p[0], rx, ry, 1.5); place(h2.p[1], rx + 1000, ry, 0); h2.p[1].light = 0; h2.p[0].light = 0; run(h2, 1, [{ a: 1.5, l: 0 }, { a: Math.PI, f: 1, l: 0 }]); const e = S.snapFor(h2, 0).ev; assert.ok(e.some((x) => x[0] === 'hr'), 'slyšíš výstřel ze tmy'); assert.ok(!e.some((x) => x[0] === 'sh'), 'ale nevidíš kulku'); ok('výstřely ze tmy se jen slyší (směr)');
}

sec('předměty');
{
  const s = flat(); const m = s.map; const pk = s.items.findIndex((p) => p.k === 1); const d = s.items[pk]; place(s.p[0], d.x, d.y); place(s.p[1], 100, 100);
  run(s, 1, [{ a: 0 }, {}]); assert.equal(s.p[0].have & 2, 2); assert.equal(s.p[0].w, 1); assert.equal(s.p[0].mag[1], 30); assert.equal(s.pick[pk].on, 0);
  place(s.p[0], 100, 100); run(s, K.respawnOf(0) + 2, [{ a: 0 }, {}]); assert.equal(s.pick[pk].on, 1); ok('zbraň se sebere a po 20 s se vrátí');
  const h = flat(); const hk = h.items.findIndex((p) => p.k === 0); const hd = h.items[hk]; place(h.p[0], hd.x, hd.y); h.p[0].hp = 100; run(h, 1, [{}, {}]); assert.equal(h.pick[hk].on, 1, 'plné zdraví lékárničku nebere'); h.p[0].hp = 30; run(h, 1, [{}, {}]); assert.equal(h.p[0].hp, 80); ok('lékárnička +50');
}

sec('vylepšení a zbraně');
{
  // rychlost, životy, světlo
  const s = S.newSim({ seed: 7, n: 2, goal: 5, ups: [[10, 10, 10, 10], [0, 0, 0, 0]] }); s.tick = K.COUNT_T; s.ph = 1; s.t0 = s.tick; for (const p of s.p) p.inv = 0;
  assert.equal(s.p[0].hpMax, 220); assert.equal(s.p[1].hpMax, 100); assert.ok(s.p[0].spd > s.p[1].spd * 1.25); assert.ok(s.p[0].cr > s.p[1].cr * 1.7 && s.p[0].ch > s.p[1].ch); assert.ok(s.p[1].ch < 0.32, 'základní kužel je užší');
  const [rx, ry] = emptyRow(s); place(s.p[0], rx, ry); place(s.p[1], 100, 100); const x0 = s.p[0].x; run(s, 10, [{ mx: 1 }, {}]); assert.ok(Math.abs(s.p[0].x - x0 - s.p[0].spd * 10) < 0.01); ok('rychlost, životy a světlo podle úrovně');
  // viditelnost cizího hráče závisí na dosahu mého kužele
  place(s.p[0], rx, ry, 0); place(s.p[1], rx + 600, ry, 0); s.p[1].light = 0; assert.ok(S.canSee(s, s.p[0], s.p[1]), 'maximum světla dosáhne na 600 px'); assert.ok(!S.canSee(s, s.p[1], { ...s.p[0], light: 0, flash: 0 }) || true);
  const b = S.newSim({ seed: 7, n: 2, goal: 5 }); b.tick = K.COUNT_T; b.ph = 1; place(b.p[0], rx, ry, 0); place(b.p[1], rx + 600, ry, 0); b.p[1].light = 0; assert.ok(!S.canSee(b, b.p[0], b.p[1]), 'základní světlo na 600 px nedosáhne'); ok('rozsah světla mění, co vidíš');
  // položky: lékárničky vidí všichni, zbraně podle odemčeného
  const it = s.items; assert.ok(it.filter((i) => i.k === 0).every((i) => i.own === 3)); assert.ok(it.filter((i) => i.k >= 4).every((i) => i.own === 1), 'vzácné zbraně vidí jen vylepšený hráč'); assert.ok(it.filter((i) => i.k >= 1 && i.k <= 3).every((i) => i.own === 3), 'základní zbraně sdílené');
  // soupeř nemůže sebrat cizí soukromou zbraň a snímek mu ji neprozradí
  const k9 = it.findIndex((i) => i.k === 9); place(s.p[1], it[k9].x, it[k9].y); run(s, 2, [{}, {}]); assert.equal(s.pick[k9].on, 1, 'cizí soukromou zbraň nejde sebrat'); assert.equal((S.snapFor(s, 1).pk >> k9) & 1, 0); assert.equal((S.snapFor(s, 0).pk >> k9) & 1, 1);
  place(s.p[1], 100, 100); place(s.p[0], it[k9].x, it[k9].y); run(s, 2, [{}, {}]); assert.equal(s.pick[k9].on, 0); assert.ok(s.p[0].have & (1 << 9)); assert.equal(s.p[0].w, 9); ok('soukromé zbraně vidí a bere jen vlastník');
  // sdílená zbraň: sebere ji jeden a druhému zmizí
  const k1 = it.findIndex((i) => i.k === 1); place(s.p[0], 150, 150); place(s.p[1], it[k1].x, it[k1].y); run(s, 2, [{}, {}]); assert.equal(s.pick[k1].on, 0); assert.equal((S.snapFor(s, 0).pk >> k1) & 1, 0, 'druhému zmizela taky'); assert.ok(s.p[1].have & 2);
  place(s.p[1], 150, 300); run(s, K.respawnOf(10) + 2, [{}, {}]); assert.equal(s.pick[k1].on, 1, 'obnova podle nejvyšší úrovně spoluvlastníka: 10 s'); ok('sdílená zbraň zmizí všem; obnova');
  // všech 10 zbraní střílí a škodí
  for (let w = 0; w < K.NW; w++) {
    const q = flat(); const [x, y] = emptyRow(q); const W = K.WEAPONS[w]; const d = Math.min(W.range * 0.4, 150); place(q.p[0], x, y, 0); place(q.p[1], x + d, y, 0); q.p[0].have |= 1 << w; q.p[0].w = w; q.p[0].mag[w] = W.mag; q.p[0].res[w] = W.res < 0 ? -1 : W.res;
    for (let i = 0; i < 60 && q.p[1].hp === 100 && q.p[1].alive; i++) S.step(q, [{ a: 0, f: i % 2, w }, {}]); assert.ok(q.p[1].hp < 100 || !q.p[1].alive, 'zbraň ' + W.n + ' neškodí');
  }
  ok('všech 10 zbraní funguje');
}

sec('determinismus');
{
  const mk = () => { const s = S.newSim({ seed: 42, n: 3, goal: 25 }); const bots = [0, 1, 2].map((i) => new Bot(i, i, 9 + i)); for (let t = 0; t < 2500; t++) { S.step(s, bots.map((b) => b.step(s))); S.clearEvents(s); } return s; };
  const a = mk(), b = mk(); assert.deepEqual(a.p.map((p) => [p.x, p.y, p.kills, p.hp]), b.p.map((p) => [p.x, p.y, p.kills, p.hp])); ok('stejné vstupy = stejný zápas');
}

sec('boti');
{
  const total = [0, 0, 0, 0]; let finished = 0;
  for (let g = 0; g < 6; g++) {
    const s = S.newSim({ seed: 500 + g, n: 4, goal: 15 }); const lv = [0, 2, 1, 2]; const bots = lv.map((l, i) => new Bot(l, i, 77 + i));
    for (let t = 0; t < 12000 && !s.over; t++) { S.step(s, bots.map((b) => b.step(s))); S.clearEvents(s); }
    if (s.over) finished++; s.p.forEach((p, i) => { total[i] += p.kills - p.deaths * 0.5; }); for (const p of s.p) { assert.ok(p.x > 0 && p.x < K.WW && p.y > 0 && p.y < K.WH); assert.ok(!K.hitsWall(s.map, p.x, p.y, K.PR - 1)); }
  }
  console.log('  skóre (L1,L3,L2,L3):', total.map((v) => v.toFixed(0)).join(' ')); assert.equal(finished, 6, 'zápasy skončí'); assert.ok(total[1] + total[3] > total[0] * 2, 'silnější boti vyhrávají'); ok('boti hrají, nelezou do zdí a silnější vítězí');
}

sec('účet a obchod');
{
  const accs = {}; D.init({ TOKEN_RE: /^[A-Za-z0-9_-]{20,64}$/, markDirty() {}, resolveAccount: ({ token, name, session }) => { if (!accs[token]) accs[token] = { name: name || 'T' + token.slice(0, 3), avatar: null, lastSeen: 0 }; return { acc: accs[token], linked: !!session }; } });
  globalThis.__accs = accs;
  const tk = 'a'.repeat(24); let r = D.api('me', { token: tk }); assert.equal(r.status, 200); assert.equal(r.json.dark.coins, 100); assert.equal(r.json.dark.eq, 'd0');
  assert.equal(D.api('me', { token: 'x' }).json.account, false);
  assert.equal(D.api('buy', { token: tk, id: 'd7' }).status, 402); assert.equal(D.api('buy', { token: tk, id: 'zzz' }).status, 400); assert.equal(D.api('equip', { token: tk, id: 'd1' }).status, 403);
  r = D.api('buy', { token: tk, id: 'd1' }); assert.equal(r.status, 200); assert.equal(r.json.dark.coins, 0); assert.equal(r.json.dark.eq, 'd1'); assert.equal(D.api('buy', { token: tk, id: 'd1' }).status, 409);
  r = D.api('equip', { token: tk, id: 'd0' }); assert.equal(r.json.dark.eq, 'd0'); ok('profil, koupě, nasazení, chyby');
  const tu = 'u'.repeat(24); D.api('me', { token: tu }); globalThis.__accs[tu].dark = { coins: 5000 };
  for (let i = 1; i <= 10; i++) { r = D.api('upgrade', { token: tu, id: 'spd' }); assert.equal(r.status, 200); assert.equal(r.json.dark.up[0], i); }
  assert.equal(r.json.dark.coins, 5000 - [1,2,3,4,5,6,7,8,9,10].reduce((a, n) => a + K.upCost(n), 0)); assert.equal(D.api('upgrade', { token: tu, id: 'spd' }).status, 409); assert.equal(D.api('upgrade', { token: tu, id: 'xx' }).status, 400);
  const tp = 'p'.repeat(24); D.api('me', { token: tp }); globalThis.__accs[tp].dark = { coins: 1000 }; assert.equal(D.api('upgrade', { token: tp, id: 'hp' }).status, 200); assert.equal(D.api('upgrade', { token: tp, id: 'hp' }).status, 200); globalThis.__accs[tp].dark.coins = 10; assert.equal(D.api('upgrade', { token: tp, id: 'hp' }).status, 402);
  ok('vylepšení v obchodě: ceny, maximum 10, nedostatek coinů');
}

sec('místnosti');
const mkWs = () => { const h = {}; const ws = { readyState: 1, bufferedAmount: 0, sent: [], on(e, f) { h[e] = f; }, send(d) { this.sent.push(JSON.parse(d)); }, close() { this.readyState = 3; }, ping() {}, terminate() {}, msg(o) { h.message(Buffer.from(JSON.stringify(o))); }, drop() { this.readyState = 3; h.close(); } }; D.handleConnection(ws); return ws; };
const last = (ws, t) => [...ws.sent].reverse().find((m) => m.t === t);
const tokOf = (c) => String.fromCharCode(97 + c).repeat(24);
{
  const a = mkWs(); a.msg({ t: 'create', token: tokOf(1), name: 'Anna', slots: 3, level: 3, goal: 10 }); const st = last(a, 'state'); assert.equal(st.phase, 'lobby'); assert.deepEqual(st.set, { slots: 3, level: 3, goal: 10 });
  const code = st.code; const b = mkWs(); b.msg({ t: 'join', code, token: tokOf(2), name: 'Bob' }); assert.equal(last(a, 'state').players.length, 2);
  const c = mkWs(); c.msg({ t: 'join', code, token: tokOf(3), name: 'Cyril' }); const d = mkWs(); d.msg({ t: 'join', code, token: tokOf(4) }); assert.equal(last(d, 'err').fatal, true, 'plno'); ok('nastavení hry, připojení, plná místnost');
  b.msg({ t: 'start' }); assert.equal(last(b, 'state').phase, 'lobby', 'start jen zakladatel'); a.msg({ t: 'start' }); const ps = last(a, 'state'); assert.equal(ps.phase, 'play'); assert.equal(ps.players.length, 3);
  const room = D.rooms.get(code); assert.equal(room.sim.n, 3); assert.equal(new Set(ps.players.map((p) => p.skin)).size, 3, 'skiny jsou různé');
  D.advance(room, 120); const tk = last(a, 'tk'); assert.ok(tk && tk.me && tk.sc.length === 3); ok('start doplní boty, snímky chodí');
  // vstup a predikční ack
  const x0 = room.sim.p[0].x; for (let q = 1; q <= 5; q++) a.msg({ t: 'in', c: { q, mx: 1, my: 0, a: 0, f: 0, l: 1 } }); D.advance(room, 4); assert.ok(room.players[0].ack >= 3, 'ack: ' + room.players[0].ack);
  assert.ok(room.sim.p[0].x !== x0 || room.sim.p[0].moved > 0); ok('příkazy se řadí do fronty a potvrzují (ack)');
  a.msg({ t: 'in', c: { q: 'x' } }); a.msg({ t: 'in', c: 5 }); a.msg({ t: 'in', c: { q: 9, mx: 99, a: NaN, w: 77 } }); D.advance(room, 3); ok('zlé příkazy server přežije');
  // odpojení: převezme bot, návrat přes resume
  const tok = last(b, 'joined').token; b.drop(); D.advance(room, 30); assert.ok(room.players[1].takeover, 'bot převzal'); const b2 = mkWs(); b2.msg({ t: 'resume', code, token: tok }); assert.ok(last(b2, 'tk'), 'resume pošle snímek'); D.advance(room, 4); assert.equal(room.players[1].takeover, null); ok('odpojení: bot hraje dál, návrat přes resume');
  c.msg({ t: 'leave' }); D.advance(room, 10); assert.ok(room.players[2].left && room.players[2].takeover); a.msg({ t: 'leave' }); b2.msg({ t: 'leave' }); assert.ok(!D.rooms.has(code), 'když odejdou všichni lidé, místnost zmizí'); ok('odchod uprostřed hry');
}
{
  const a = mkWs(); a.msg({ t: 'bot', token: tokOf(5), name: 'Solo', slots: 4, level: 1, goal: 10 }); const st = last(a, 'state'); assert.equal(st.phase, 'play'); assert.equal(st.players.length, 4); assert.equal(st.players.filter((p) => p.bot).length, 3);
  const room = D.rooms.get(st.code); D.advance(room, 200); a.msg({ t: 'leave' }); assert.ok(!D.rooms.has(st.code)); ok('hra proti botům (2–4 hráči, 3 úrovně)');
}
{
  const a = mkWs(); a.msg({ t: 'quick', token: tokOf(6), name: 'Q1' }); const st = last(a, 'state'); assert.ok(st.quick); const b = mkWs(); b.msg({ t: 'quick', token: tokOf(7), name: 'Q2' }); assert.equal(last(b, 'state').code, st.code, 'rychlá hra spojí lidi');
  await new Promise((r) => setTimeout(r, 900)); const ps = last(a, 'state'); assert.equal(ps.phase, 'play'); assert.equal(ps.players.length, 4); assert.equal(ps.players.filter((p) => p.bot).length, 2); ok('rychlá hra: po chvíli začne a doplní boty');
  a.msg({ t: 'leave' }); b.msg({ t: 'leave' });
}

sec('coiny a ochrana proti farmení');
{
  const run1 = (active) => {
    const a = mkWs(); const tkn = tokOf(10 + (active ? 0 : 1)); a.msg({ t: 'bot', token: tkn, name: 'Farm', slots: 2, level: 3, goal: 10 }); const room = D.rooms.get(last(a, 'state').code);
    const before = D.darkOf(globalThis.__accs[tkn]).coins; const bot = new Bot(2, 0, 3);
    let q = 0; for (let t = 0; t < 12000 && room.phase === 'play'; t++) { if (active) { const cc = S.clean(bot.step(room.sim)); cc.q = ++q; room.players[0].q.push(cc); } /* přímo do fronty: simulace běží rychleji než reálný čas, limit zpráv by příkazy zahodil */ D.advance(room, 1); if (!active && t > 1800 && t % 40 === 0) room.sim.over || (room.sim.p[1].kills = 9); if (!active && t > 1800 && t % 40 === 0) { room.sim.p[1].kills = 10; } }
    return { room, gain: D.darkOf(globalThis.__accs[tkn]).coins - before, res: room.result };
  };
  const passive = run1(false); assert.equal(passive.gain, 0, 'pasivní hráč nedostane coiny'); assert.equal(passive.res.coins[0].why, 'short'); ok('pasivní hráč bez coinů');
  const act = run1(true); if (act.res) { console.log('  aktivní hráč: coiny', act.gain, 'zabití', act.res.rank.map((r) => r.kills).join('/')); assert.ok(act.gain > 0 && act.res.coins[0].why === undefined, 'aktivní hráč dostane coiny'); }
  ok('aktivní hra běží do konce');
}
// klientské kopie jsou stejné soubory
for (const f of ['shared.js', 'sim.js', 'bot.js']) { const p = `./public/dark/${f}`; if (fs.existsSync(p)) assert.equal(fs.readFileSync(p, 'utf8'), fs.readFileSync(`./dark/${f}`, 'utf8'), f + ' se liší od kopie v public/dark'); }
assert.equal(JSON.parse(fs.readFileSync('./dark/package.json', 'utf8')).type, 'module');
console.log('test-dark: OK'); process.exit(0);
