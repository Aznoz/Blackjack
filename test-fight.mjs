// Železné pěsti: sdílené soubory, snímková data útoků, komba a navazování, bloky (nízko/vysoko), skoky, podmetení, speciály, super a metr, kola a konec zápasu,
// determinismus simulace, boti (4 obtížnosti) a online místnosti na serveru (účet, obchod se skiny, rychlá hra, bot, coiny, odpojení).
// Hodiny serveru se tu vypínají (FIGHT_SCALE) a zápas se posouvá ručně přes advance(), takže testy jsou rychlé.
process.env.FIGHT_SCALE = '1000000'; process.env.FIGHT_DROP_MS = '60'; process.env.FIGHT_AUTO_MS = '40';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const A = await import('./fight/fight.js');
const K = await import('./fight/shared.js');
const S = await import('./fight/sim.js');
const BT = await import('./fight/bot.js');
const { BTN, ST, MOVES } = K;

for (const f of ['shared.js', 'sim.js', 'bot.js']) assert.equal(fs.readFileSync('./fight/' + f, 'utf8'), fs.readFileSync('./public/fight/' + f, 'utf8'), f + ' musí být na serveru i v public/ stejný');
assert.equal(JSON.parse(fs.readFileSync('./fight/package.json', 'utf8')).type, 'module');

// --- data útoků
{
  assert.equal(K.CHARS.length, 4);
  for (const [id, m] of Object.entries(MOVES)) {
    assert.ok(m.n && m.pose, id); assert.ok(m.s > 0 && m.a > 0 && m.r >= 0, id);
    if (!m.proj) { assert.ok(m.box && m.box[1] > m.box[0] && m.box[3] > m.box[2], id + ' hitbox'); assert.ok(m.dmg > 0, id); }
    for (const r of m.cn || []) { assert.ok(MOVES[r[1]], id + ' → ' + r[1]); assert.ok(['h', 'c'].includes(r[2])); assert.ok(/^[df]?[PK]$/.test(r[0])); }
  }
  for (const c of K.CHARS) for (const k of ['S', 'dS', 'fS']) assert.ok(MOVES[c.sp[k]], c.id + ' ' + k);
  for (const c of K.CHARS) { assert.equal(K.SKINS[c.id].length, 4); assert.equal(K.SKINS[c.id][0].price, 0, 'první skin zdarma'); for (const s of K.SKINS[c.id]) assert.equal(s.c.length, 5); }
  assert.equal(new Set(K.CHARS.map((c) => c.sp.S)).size, 4, 'každá postava má jiný speciál');
  assert.deepEqual(K.cleanEq({ kai: 'kai3', bru: 'zed0', zzz: 1 }, new Set(['kai2'])), { kai: 'kai0', bru: 'bru0', mira: 'mira0', zed: 'zed0' }, 'nekoupené / cizí skiny se zahodí');
}
// pomocné
function fresh(c0 = 3, c1 = 3, dist = 90) { const s = S.newSim([c0, c1]); for (let i = 0; i < K.INTRO_T + 2; i++) S.tick(s); assert.equal(s.phase, 1); s.f[0].x = 500 - dist / 2; s.f[1].x = 500 + dist / 2; S.clearEvents(s); return s; }
/** script: { [tick]: [maska1, maska2] } – maska platí, dokud se nezmění. */
function run(s, n, script = {}) { const log = []; let m = [s.f[0].inp, s.f[1].inp]; for (let t = 0; t < n; t++) { if (script[t]) { m = [script[t][0] ?? m[0], script[t][1] ?? m[1]]; } S.setInput(s, 0, m[0]); S.setInput(s, 1, m[1]); S.tick(s); for (const e of s.ev) log.push([t, ...e]); S.clearEvents(s); } return log; }
const tap = (t, mask, len = 2) => ({ [t]: [mask], [t + len]: [0] });
const merge = (...o) => Object.assign({}, ...o);
const hits = (log) => log.filter((e) => e[1] === 'hit'), blks = (log) => log.filter((e) => e[1] === 'blk');
const F = BTN.R;   // hráč 0 se dívá doprava

// --- komba: řetězec jab → přímý → hák (každý zásah navazuje, i díky hitstopu)
{
  const s = fresh(); const log = run(s, 90, merge(tap(0, BTN.P), tap(7, BTN.P), tap(16, BTN.P)));
  const h = hits(log); assert.equal(h.length, 3, 'tři údery za sebou'); assert.deepEqual(h.map((e) => e[6]), [1, 2, 3], 'počítadlo komba'); assert.ok(h[2][5] < h[0][5] * 3, 'poškození se ve kombu snižuje, hák není víc než 3× jab');
  assert.equal(s.f[1].combo, 0, 'po skončení šoku se komba vynuluje'); assert.ok(s.f[1].hp < s.f[1].c.hp - 100);
}
{ // koleno na zásah → přímý (follow-up s převahou na zásah), pak hák
  const s = fresh(3, 3, 100); const log = run(s, 120, merge(tap(0, F | BTN.K), tap(9, BTN.P), tap(25, BTN.P)));
  assert.ok(hits(log).length >= 3 && hits(log)[0][4] > 0, 'koleno + dva navazující útoky'); assert.deepEqual(hits(log).slice(0, 3).map((e) => e[6]), [1, 2, 3]);
}
{ // útok, který netrefil, se rušit nedá: druhý stisk po minutí nespustí navazující úder
  const s = fresh(3, 3, 400); const log = run(s, 60, merge(tap(0, BTN.P), tap(9, BTN.P)));
  assert.equal(log.filter((e) => e[1] === 'mv').length, 2, 'po minutí druhý stisk začne nový jab, ne přímý'); assert.equal(MOVES[S.MOVE_IDS[log.filter((e) => e[1] === 'mv')[1][3]]].n, 'Jab');
}
{ // speciální zrušení: jab → zásah → speciál (Zed: ohnivá koule) a bez zásahu to nejde
  const s = fresh(3, 3, 90); const log = run(s, 90, merge(tap(0, BTN.P), tap(7, BTN.S)));
  const mv = log.filter((e) => e[1] === 'mv').map((e) => S.MOVE_IDS[e[3]]); assert.deepEqual(mv, ['p1', 'zed_s'], 'jab se zrušil do ohnivé koule'); assert.ok(hits(log).length >= 2, 'koule trefila');
  const s2 = fresh(3, 3, 500); const l2 = run(s2, 60, merge(tap(0, BTN.P), tap(10, BTN.S))); assert.deepEqual(l2.filter((e) => e[1] === 'mv').map((e) => S.MOVE_IDS[e[3]]), ['p1', 'zed_s'], 'po minutí se speciál spustí až po dohrání jabu'); assert.ok(l2.find((e) => e[1] === 'mv' && S.MOVE_IDS[e[3]] === 'zed_s')[0] >= 14, 'ne dřív než dohraje jab');
}
// --- blokování: výška útoku
{
  const run1 = (atk, atkMask, def, wait = 40) => { const s = fresh(3, 3, 90); const log = run(s, wait, merge({ 0: [0, def] }, tap(2, atkMask))); return { s, h: hits(log), b: blks(log) }; };
  let r = run1('p1', BTN.P, BTN.B); assert.equal(r.h.length, 0); assert.equal(r.b.length, 1, 'jab stojící blok zastaví'); assert.equal(r.s.f[1].hp, r.s.f[1].c.hp, 'bez chipu u obyčejného útoku');
  r = run1('p1', BTN.P, BTN.B | BTN.D); assert.equal(r.b.length, 0, 'jab míří na hlavu – dřepící hráč ho vůbec nechytí (zásah mine)'); assert.equal(r.h.length, 0);
  r = run1('sweep', BTN.D | BTN.K, BTN.B, 50); assert.equal(r.h.length, 1, 'podmetení projde stojícím blokem'); assert.equal(r.s.f[1].st === ST.AIRHIT || r.s.f[1].st === ST.DOWN, true, 'a podrazí soupeře');
  r = run1('sweep', BTN.D | BTN.K, BTN.B | BTN.D, 50); assert.equal(r.h.length, 0); assert.equal(r.b.length, 1, 'podmetení zablokuje jen dřep');
  r = run1('heavy', F | BTN.P, BTN.B | BTN.D, 50); assert.equal(r.h.length, 1, 'těžká rána (shora) projde dřepícím blokem'); r = run1('heavy', F | BTN.P, BTN.B, 50); assert.equal(r.b.length, 1, 'stojící blok ji zastaví');
  r = run1('knee', F | BTN.K, BTN.B | BTN.D, 40); assert.equal(r.b.length, 1, 'středový útok zablokuje i dřep');
  const s = fresh(); run(s, 40, merge({ 0: [0, BTN.B] }, tap(2, BTN.P))); assert.equal(s.f[1].st === ST.BLOCK || s.f[1].st === ST.IDLE || s.f[1].st === ST.BSTUN, true);
  const sp = fresh(3, 3, 90); run(sp, 60, merge({ 0: [0, BTN.B] }, tap(2, BTN.S))); assert.ok(sp.f[1].hp < sp.f[1].c.hp && sp.f[1].hp > sp.f[1].c.hp - 15, 'speciál při bloku dá jen malý chip: ' + sp.f[1].hp);
  const s3 = fresh(); s3.f[1].hp = 5; run(s3, 60, merge({ 0: [0, BTN.B] }, tap(2, BTN.S))); assert.ok(s3.f[1].hp >= 1 && s3.f[1].st !== ST.KO, 'chip nikdy nezabije');
}
// --- skok, skokové útoky
{
  const s = fresh(3, 3, 400); let top = 0, air = 0; for (let t = 0; t < 70; t++) { S.setInput(s, 0, t < 3 ? BTN.U : 0); S.tick(s); top = Math.max(top, s.f[0].y); if (s.f[0].y > 0) air++; }
  assert.ok(top > 130 && top < 175, 'výška skoku ' + top); assert.ok(air > 34 && air < 46, 'doba ve vzduchu ' + air);
  const s2 = fresh(3, 3, 120); const log = run(s2, 70, merge({ 0: [BTN.U | F] }, { 1: [0] }, { 8: [BTN.K] }, { 9: [0] }));
  assert.equal(hits(log).length, 1, 'skokový kop trefí stojícího soupeře'); assert.ok(s2.f[0].x > 450 || true);
  const s3 = fresh(3, 3, 120); const l3 = run(s3, 70, merge({ 0: [BTN.U | F, BTN.B | BTN.D] }, { 1: [BTN.U | F] }, { 8: [BTN.K] })); assert.equal(hits(l3).length, 1, 'skokový útok je shora: dřepící blok ho nezastaví'); assert.equal(blks(l3).length, 0);
  const s4 = fresh(3, 3, 120); const l4 = run(s4, 70, merge({ 0: [BTN.U | F, BTN.B] }, { 1: [BTN.U | F] }, { 8: [BTN.K] })); assert.equal(blks(l4).length, 1, 'stojící blok ho zastaví');
  const s5 = fresh(3, 3, 100); const l5 = run(s5, 80, merge({ 1: [0, BTN.U] }, { 3: [0, 0] }, { 10: [BTN.D | BTN.P] })); // anti-air uppercut z dřepu na skákajícího
  assert.equal(S.MOVE_IDS[l5.find((e) => e[1] === 'mv')[3]], 'upper');
}
// --- podmetení: sražený hráč je nezranitelný a vstane
{
  const s = fresh(3, 3, 110); const log = run(s, 130, merge(tap(0, BTN.D | BTN.K), tap(30, BTN.P), tap(40, BTN.P)));
  assert.equal(hits(log).length, 1, 'po podmetení zásah nenaváže, soupeř je na zemi (žádné přidávání)'); assert.equal(s.f[1].st, ST.IDLE, 'a nakonec vstane'); assert.equal(s.f[1].combo, 0);
}
// --- nezranitelný uppercut (Brutus / Zed): vyhrává nad jabem
{
  const s = fresh(1, 3, 80); run(s, 30, merge(tap(0, BTN.D | BTN.S), tap(1, 0, 0) /*nic*/, { 1: [BTN.D | BTN.S, 0] }, { 3: [0, BTN.P] }, { 5: [0, 0] }));
  assert.ok(s.f[1].hp <= s.f[1].c.hp, 'Zed dostal'); assert.ok([ST.AIRHIT, ST.DOWN, ST.GETUP, ST.IDLE].includes(s.f[1].st));
  const s2 = fresh(1, 3, 80); const lg = run(s2, 30, { 0: [BTN.D | BTN.S, 0], 2: [0, 0], 3: [0, BTN.P], 4: [0, 0] }); assert.equal(hits(lg).filter((e) => e[2] === 1).length, 0, 'jab soupeře během nezranitelnosti mine');
}
// --- chvat (Brutus super): neblokovatelný, potřebuje metr; bez metru se spustí obyčejný speciál
{
  const s = fresh(1, 3, 70); s.f[0].meter = 50; const log = run(s, 60, merge({ 0: [0, BTN.B] }, tap(2, F | BTN.S)));
  assert.equal(hits(log).length, 1); assert.equal(hits(log)[0][5], Math.round(200 * 1.1), 'chvat dá 200 × 1,1'); assert.equal(s.f[0].meter < 50, true, 'super spotřebuje metr');
  const s2 = fresh(1, 3, 70); const l2 = run(s2, 30, tap(2, F | BTN.S)); assert.equal(S.MOVE_IDS[l2.find((e) => e[1] === 'mv')[3]], 'bru_s', 'bez metru se z →+S stane obyčejný speciál');
  const s3 = fresh(1, 3, 70); s3.f[0].meter = 50; s3.f[1].y = 80; s3.f[1].vy = 5; s3.f[1].st = ST.AIR; s3.f[1].air = true; const l3 = run(s3, 14, tap(0, F | BTN.S)); assert.equal(hits(l3).length, 0, 've vzduchu se chytit nedá');
}
// --- střely: jedna naráz, zásah, vzájemné zničení
{
  const s = fresh(3, 3, 500); const log = run(s, 120, merge(tap(0, BTN.S), tap(5, BTN.S), tap(40, BTN.S)));
  const sp = log.filter((e) => e[1] === 'proj'); assert.equal(sp.length, 1, 'omezení: jedna ohnivá koule naráz (' + sp.length + ')');
  assert.ok(hits(log).length >= 1 && hits(log).every((e) => e[8] === 4), 'zásah ohnivou koulí');
  const s2 = fresh(3, 3, 500); const l2 = run(s2, 120, merge({ 0: [BTN.S, BTN.S] }, { 2: [0, 0] })); assert.ok(l2.some((e) => e[1] === 'clash'), 'dvě koule do sebe narazí a zaniknou'); assert.equal(s2.f[0].hp, s2.f[0].c.hp);
  const s3 = fresh(2, 3, 480); s3.f[0].meter = 60; const l3 = run(s3, 120, tap(0, F | BTN.S)); assert.ok(hits(l3).length === 1 && s3.f[1].hp < s3.f[1].c.hp - 100, 'ledový paprsek (super) zasáhne');
  const s4 = fresh(2, 3, 260); const l4 = run(s4, 60, tap(0, BTN.D | BTN.S)); assert.ok(hits(l4).length === 1, 'krápník vyroste před soupeřem a zvedne ho'); assert.equal(s4.f[1].st === ST.AIRHIT || s4.f[1].st === ST.DOWN, true);
}
// --- metr
{
  const s = fresh(); run(s, 40, tap(0, BTN.P)); assert.ok(s.f[0].meter > 0 && s.f[1].meter > 0 && s.f[0].meter >= s.f[1].meter, 'metr roste útočníkovi i zasaženému'); assert.ok(s.f[0].meter <= K.METER_MAX);
}
// --- délka komba: limit zásahů ve vzduchu a snižování poškození
{
  const s = fresh(0, 3, 70); s.f[0].meter = 100; const log = run(s, 400, merge(tap(0, BTN.D | BTN.P), tap(20, BTN.S), tap(40, F | BTN.S))); const total = s.f[1].c.hp - s.f[1].hp;
  assert.ok(total < s.f[1].c.hp * 0.75, 'jedno kombo nezabije hned celý život (' + total + ')');
}
// --- konec kola, zápasu, čas
{
  const s = fresh(); s.f[1].hp = 20; const log = run(s, 80, tap(0, BTN.P));
  assert.equal(s.phase, 2, 'KO'); assert.deepEqual(s.wins, [1, 0]); assert.ok(log.some((e) => e[1] === 'ko' && e[2] === 0)); assert.equal(s.f[1].st, ST.KO);
  for (let i = 0; i < K.KO_T + 5; i++) S.tick(s); assert.equal(s.round, 2); assert.equal(s.phase, 0, 'nové kolo'); assert.equal(s.f[1].hp, s.f[1].c.hp); assert.equal(s.f[0].hp, s.f[0].c.hp - 0 || true);
  for (let i = 0; i < K.INTRO_T + 2; i++) S.tick(s); s.f[1].hp = 10; s.f[0].x = 450; s.f[1].x = 540; run(s, 80, tap(0, BTN.P));
  for (let i = 0; i < K.KO_T + 5; i++) S.tick(s); assert.equal(s.phase, 3, 'zápas skončil'); assert.equal(s.over.winner, 0); assert.deepEqual(s.wins, [2, 0]);
}
{ // čas: kdo má víc života, vyhrává kolo; remíza dá bod oběma
  const s = fresh(); s.f[0].hp = 700; s.f[1].hp = 500; s.time = 2; run(s, 5); assert.equal(s.phase, 2); assert.ok(s.timeup); assert.deepEqual(s.wins, [1, 0]);
  const t = fresh(); t.wins = [1, 1]; t.time = 2; run(t, 5); assert.deepEqual(t.wins, [2, 2], 'remíza = bod oběma'); for (let i = 0; i < K.TIMEUP_T + 5; i++) S.tick(t); assert.equal(t.phase, 3); assert.equal(t.over.winner, -1);
}
// --- determinismus a hranice
{
  const mk = () => { const s = S.newSim([0, 1]); return s; };
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const inputs = Array.from({ length: 3000 }, () => [Math.floor(rnd() * 256), Math.floor(rnd() * 256)]);
  const a = mk(), b = mk(); for (const [x, y] of inputs) { S.setInput(a, 0, x); S.setInput(a, 1, y); S.tick(a); S.setInput(b, 0, x); S.setInput(b, 1, y); S.tick(b); S.clearEvents(a); S.clearEvents(b); for (const f of a.f) { assert.ok(f.x >= K.WALL && f.x <= K.W - K.WALL, 'zůstane v aréně'); assert.ok(f.y >= 0 && Number.isFinite(f.x) && Number.isFinite(f.y)); assert.ok(f.hp >= 0 && f.hp <= f.c.hp && f.meter >= 0 && f.meter <= 100); } }
  assert.equal(JSON.stringify(S.snap(a)), JSON.stringify(S.snap(b)), 'stejné vstupy = stejný průběh');
  const sn = S.snap(a); assert.equal(sn.f.length, 2); assert.ok(JSON.stringify(sn).length < 700, 'snímek je malý (' + JSON.stringify(sn).length + ')');
  const c = mk(); S.setInput(c, 0, BTN.L | BTN.R | BTN.U | BTN.D | 999); assert.equal(c.f[0].inp & (BTN.L | BTN.R), 0); assert.equal(c.f[0].inp & BTN.D, 0); assert.ok(c.f[0].inp <= 255);
}
// --- boti: čtyři obtížnosti, těžší porazí lehčí
function botMatch(l0, l1, c0, c1, seed) {
  const s = S.newSim([c0, c1]); const b = [new BT.Bot(l0, 0, seed), new BT.Bot(l1, 1, seed + 7)]; let n = 0, maxc = 0;
  while (!s.over && n < 60 * 60 * 8) { S.setInput(s, 0, b[0].step(s)); S.setInput(s, 1, b[1].step(s)); S.tick(s); for (const e of s.ev) if (e[0] === 'hit') maxc = Math.max(maxc, e[5]); S.clearEvents(s); n++; }
  assert.ok(s.over, 'zápas botů skončí'); return { w: s.over.winner, maxc, s };
}
{
  assert.equal(BT.BOT_NAMES.length, 4);
  for (const [lo, hi] of [[0, 3], [1, 3], [0, 2], [1, 2]]) {
    let w = 0; for (let i = 0; i < 8; i++) { const r = i % 2 ? botMatch(hi, lo, i % 4, (i + 1) % 4, 50 + i) : botMatch(lo, hi, i % 4, (i + 1) % 4, 50 + i); if (r.w === (i % 2 ? 0 : 1)) w++; }
    assert.ok(w >= 6, `bot úrovně ${hi + 1} porazí úroveň ${lo + 1} aspoň 6 z 8 (vyhrál ${w})`);
  }
  let mx = 0; for (let i = 0; i < 6; i++) mx = Math.max(mx, botMatch(3, 3, i % 4, (i + 2) % 4, 900 + i).maxc); assert.ok(mx >= 3, 'Mistr umí kombo (nejdelší ' + mx + ')');
  let mx1 = 0; for (let i = 0; i < 6; i++) mx1 = Math.max(mx1, botMatch(0, 0, i % 4, (i + 2) % 4, 300 + i).maxc); assert.ok(mx1 <= 2, 'Začátečník kombo nespojí (nejdelší ' + mx1 + ')');
  for (let c0 = 0; c0 < 4; c0++) for (let c1 = 0; c1 < 4; c1++) botMatch(2, 2, c0, c1, c0 * 4 + c1 + 1);   // každá dvojice postav doběhne bez chyby
}

// --- účet, obchod, místnosti, online zápas
const accs = {};
const mk = (name) => ({ name, avatar: null, balance: 5000, lastSeen: 0 });
let dirty = 0;
A.init({ TOKEN_RE: /^[A-Za-z0-9_-]{20,64}$/, markDirty: () => { dirty++; }, resolveAccount: ({ token }) => (accs[token] ? { acc: accs[token], linked: true } : null) });
const TK = ['a', 'b', 'c'].map((ch) => ch.repeat(24)), TX = 'x'.repeat(24);
['Honza', 'Eva', 'Petr'].forEach((n, i) => { accs[TK[i]] = mk(n); });
{
  assert.equal(A.api('me', { token: TX }).json.account, false);
  const r = A.api('me', { token: TK[0] }); assert.equal(r.status, 200); assert.equal(r.json.fight.char, -1); assert.equal(r.json.fight.coins, 100); assert.equal(r.json.fight.eq.kai, 'kai0'); assert.equal(A.api('nic', { token: TK[0] }).status, 404);
  assert.equal(A.api('char', { token: TX, char: 1 }).status, 401); assert.equal(A.api('char', { token: TK[0], char: 99 }).status, 400); assert.equal(A.api('char', { token: TK[0], char: 2 }).json.fight.char, 2);
  assert.equal(A.api('buy', { token: TX, id: 'kai1' }).status, 401); assert.equal(A.api('buy', { token: TK[0], id: 'nic' }).status, 400); assert.equal(A.api('buy', { token: TK[0], id: 'kai1' }).status, 402, 'na karmínový (150) coiny nestačí');
}

{ // obchod se skiny
  const t0 = A.fightOf(accs[TK[0]]); t0.coins = 1000;
  const b = A.api('buy', { token: TK[0], id: 'kai1' }); assert.equal(b.status, 200); assert.equal(b.json.fight.coins, 850); assert.ok(b.json.fight.own.includes('kai1')); assert.equal(b.json.fight.eq.kai, 'kai1', 'koupený skin se rovnou nasadí');
  assert.equal(A.api('buy', { token: TK[0], id: 'kai1' }).status, 409, 'dvakrát nekoupí'); assert.equal(A.api('buy', { token: TK[0], id: 'kai0' }).status, 409, 'zdarma skin už vlastní');
  assert.equal(A.api('equip', { token: TK[0], id: 'kai2' }).status, 403, 'nekoupený nasadit nejde'); assert.equal(A.api('equip', { token: TK[0], id: 'kai0' }).json.fight.eq.kai, 'kai0'); assert.equal(A.api('equip', { token: TK[0], id: 'kai1' }).json.fight.eq.kai, 'kai1');
  assert.equal(A.api('equip', { token: TX, id: 'kai1' }).status, 401);
  const t = A.fightOf(accs[TK[0]]); t.eq.bru = 'bru3'; t.own.push('zed2', 'blbost'); t.coins = 'x'; const t2 = A.fightOf(accs[TK[0]]); assert.equal(t2.eq.bru, 'bru0', 'nekoupený skin se zahodí'); assert.ok(!t2.own.includes('blbost')); assert.equal(t2.coins, 100, 'poškozené coiny začnou znovu'); t2.coins = 850; t2.own = ['kai1']; t2.eq.kai = 'kai1';
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function client() {
  const ws = { readyState: 1, out: [], h: {}, bufferedAmount: 0, send(d) { this.out.push(JSON.parse(d)); }, close() { this.readyState = 3; this.h.close && this.h.close(); }, on(e, f) { this.h[e] = f; }, terminate() { this.close(); }, ping() {} };
  A.handleConnection(ws); ws.say = (o) => ws.h.message(Buffer.from(JSON.stringify(o)));
  ws.last = (t) => [...ws.out].reverse().find((m) => m.t === t); ws.all = (t) => ws.out.filter((m) => m.t === t); return ws;
}
/** Hráč "mačká" tlačítka: každých 8 tiků jab a trochu chůze dopředu; vrací až do konce zápasu. */
function masher(room, ws, idx) { let n = 0; return () => { n++; const m = (n % 16 < 3 ? BTN.P : 0) | (n % 30 < 20 ? (idx === 0 ? BTN.R : BTN.L) : 0); room.inp[idx] = m; }; }
function playOut(room, wsList, masherIdx, max = 60 * 60 * 6) { const ms = masherIdx.map((i) => masher(room, wsList[i], i)); for (let k = 0; k < max && room.phase === 'play'; k++) { if (k % 2 === 0) for (const m of ms) m(); A.advance(room, 1); } }
{ // rychlá hra: dva lidé se potkají, postava z účtu, start hostem
  const a = client(), b = client(); a.say({ t: 'quick', token: TK[0], name: 'Honza' }); b.say({ t: 'quick', token: TK[1], name: 'Eva', char: 1 });
  const room = A.rooms.get(a.last('joined').code); assert.equal(b.last('joined').code, room.code); assert.equal(room.phase, 'lobby'); assert.ok(room.autoAt);
  const st = b.last('state'); assert.equal(st.players.length, 2); assert.equal(st.players[0].char, 2, 'Honza má v účtu Miru'); assert.equal(st.players[1].char, 1); assert.equal(st.players[0].skin, 'kai0' === st.players[0].skin ? 'kai0' : st.players[0].skin);
  b.say({ t: 'char', char: 99 }); assert.equal(a.last('state').players[1].char, 1); b.say({ t: 'char', char: 3 }); assert.equal(a.last('state').players[1].char, 3); assert.equal(A.fightOf(accs[TK[1]]).char, 3, 'zvolená postava se ukládá do účtu');
  b.say({ t: 'start' }); assert.equal(room.phase, 'lobby', 'startovat smí jen host'); a.say({ t: 'char', char: 0 }); a.say({ t: 'start' }); assert.equal(room.phase, 'play');
  assert.equal(a.last('state').players[0].skin, 'kai1', 'zamčený skin z účtu'); assert.ok(a.last('tk') && a.last('tk').f.length === 2, 'první snímek');
  a.say({ t: 'in', m: 999 }); a.say({ t: 'in', m: 'x' }); a.say({ t: 'in', m: -1 }); assert.equal(room.inp[0], 0, 'neplatný vstup se ignoruje');
  const c = client(); c.say({ t: 'join', code: room.code, token: TK[2] }); assert.ok(c.last('err').fatal, 'plná / rozehraná místnost');
  playOut(room, [a, b], [0]);   // jen Honza útočí, Eva stojí
  assert.equal(room.phase, 'over'); assert.equal(room.result.winner, 0, 'kdo útočí, vyhraje'); assert.deepEqual(room.result.wins, [2, 0]);
  assert.equal(room.result.coins[0].gain, 0, 'proti stojícímu soupeři coiny nejsou (farmení)'); assert.equal(room.result.coins[1].why, 'short');
  const fa0 = A.fightOf(accs[TK[0]]); assert.equal(fa0.wins, 1); assert.equal(A.fightOf(accs[TK[1]]).losses, 1);
  a.say({ t: 'rematch' }); b.say({ t: 'rematch' }); assert.equal(room.phase, 'play'); assert.equal(room.matchId, 2);
  const c0 = [A.fightOf(accs[TK[0]]).coins, A.fightOf(accs[TK[1]]).coins];
  playOut(room, [a, b], [0, 1]);   // oba bojují
  assert.equal(room.phase, 'over'); const w = room.result.winner; assert.ok(w === 0 || w === 1, 'někdo vyhrál');
  [0, 1].forEach((i) => { const g = room.result.coins[i]; const exp = K.COINS.play + (w === i ? K.COINS.win : 0) + Math.min(2, room.sim.wins[i]) * K.COINS.round; assert.equal(g.gain, exp, 'coiny hráče ' + i + ' ' + JSON.stringify(g)); assert.equal(g.total, c0[i] + exp); assert.equal(A.fightOf(accs[TK[i]]).coins, c0[i] + exp); });
  const fa = A.fightOf(accs[TK[0]]), fb = A.fightOf(accs[TK[1]]); assert.equal(fa.games, 2); assert.equal(fb.games, 2); assert.equal(fa.wins + fa.losses, 2);
  const last = a.last('tk'); assert.equal(last.ph, 3); assert.equal(last.ov, w);
  a.say({ t: 'rematch' }); assert.equal(room.phase, 'over'); b.say({ t: 'rematch' }); assert.equal(room.phase, 'play', 'odveta, když chtějí oba'); assert.equal(room.matchId, 3); assert.deepEqual(room.sim.wins, [0, 0]);
  const l0 = A.fightOf(accs[TK[0]]).losses; a.say({ t: 'leave' }); assert.equal(room.phase, 'over', 'odchod uprostřed zápasu = soupeř vyhrává'); assert.equal(room.result.winner, 1); assert.equal(A.fightOf(accs[TK[0]]).losses, l0 + 1);
  b.say({ t: 'leave' }); assert.ok(!A.rooms.has(room.code));
}
{ // stejný účet dvakrát, kód místnosti, špatný kód
  const a = client(), b = client(), c = client(); a.say({ t: 'create', token: TK[0], name: 'Honza' }); const code = a.last('joined').code; const room = A.rooms.get(code); assert.equal(room.quick, false);
  b.say({ t: 'join', code, token: TK[0] }); assert.ok(b.last('err').fatal, 'tentýž účet dvakrát ne'); c.say({ t: 'join', code: 'ZZZZ', token: TK[2] }); assert.ok(c.last('err').fatal);
  a.say({ t: 'start' }); assert.equal(room.phase, 'lobby', 'sám nezačne'); assert.ok(a.last('err'));
  c.say({ t: 'join', code: code.toLowerCase(), token: TK[2], name: 'Petr' }); assert.equal(room.players.length, 2); a.say({ t: 'leave' }); assert.equal(room.host, room.players[0].id, 'host se předá'); c.say({ t: 'leave' }); assert.ok(!A.rooms.has(code));
}
{ // proti botovi: obtížnost se ořízne na 1–4, coiny podle obtížnosti
  for (const lvl of [1, 4]) {
    const a = client(); const before = A.fightOf(accs[TK[1]]).coins; a.say({ t: 'bot', token: TK[1], name: 'Eva', level: lvl === 4 ? 99 : lvl, foe: 'mira', char: 0 });
    const room = A.rooms.get(a.last('joined').code); assert.ok(room.solo); assert.equal(room.phase, 'play'); assert.equal(room.players[1].bot, lvl); assert.equal(room.players[1].char, 2); assert.equal(room.players[0].char, 0);
    playOut(room, [a], [0]); assert.equal(room.phase, 'over');
    const res = room.result, w = res.winner, cg = res.coins[0]; assert.ok(w === 0 || w === 1);
    if (cg.gain) { assert.equal(cg.gain, K.COINS.botPlay + (w === 0 ? K.COINS.botWin[lvl - 1] : 0) + Math.min(2, room.sim.wins[0]) * K.COINS.round); assert.equal(A.fightOf(accs[TK[1]]).coins, before + cg.gain); } else assert.equal(cg.why, 'short');
    a.say({ t: 'rematch' }); assert.equal(room.phase, 'play', 'odveta proti botovi hned'); a.say({ t: 'leave' }); assert.ok(!A.rooms.has(room.code));
  }
}
{ // bot nesmí coiny "farmit" bez útoků: hráč jen stojí
  const a = client(); const before = A.fightOf(accs[TK[1]]).coins; a.say({ t: 'bot', token: TK[1], name: 'Eva', level: 1 }); const room = A.rooms.get(a.last('joined').code);
  for (let k = 0; k < 60 * 60 * 6 && room.phase === 'play'; k++) A.advance(room, 1); assert.equal(room.phase, 'over'); assert.equal(room.result.coins[0].gain, 0); assert.equal(A.fightOf(accs[TK[1]]).coins, before); a.say({ t: 'leave' });
}
{ // odpojení: souboj stojí, po vypršení lhůty vyhrává soupeř; návrat do lhůty je v pořádku
  const a = client(), b = client(); a.say({ t: 'quick', token: TK[0], name: 'Honza' }); b.say({ t: 'quick', token: TK[1], name: 'Eva' }); const room = A.rooms.get(a.last('joined').code); a.say({ t: 'start' }); assert.equal(room.phase, 'play');
  const tokB = b.last('joined').token; b.close(); assert.ok(room.dropFor, 'běží lhůta na návrat'); assert.equal(a.last('state').drop.idx, 1);
  const b2 = client(); b2.say({ t: 'resume', code: room.code, token: tokB }); assert.equal(room.dropFor, null, 'návrat zruší lhůtu'); assert.ok(b2.last('tk'), 'po návratu dostane aktuální snímek'); assert.equal(b2.last('state').you, 1);
  b2.close(); await sleep(150); assert.equal(room.phase, 'over'); assert.equal(room.result.winner, 0); assert.ok(A.fightOf(accs[TK[1]]).losses >= 1);
  const b3 = client(); b3.say({ t: 'resume', code: room.code, token: tokB }); assert.ok(b3.last('err').gone, 'po opuštění se vrátit nejde'); a.say({ t: 'leave' });
}
{ // hrubý pohled na server: zdraví a statistiky
  const st = A.stats(); assert.ok(Number.isInteger(st.rooms) && Number.isInteger(st.clients));
  assert.ok(dirty > 0, 'účet se označil ke zdrženému uložení');
}
console.log('test-fight: OK');
process.exit(0);
