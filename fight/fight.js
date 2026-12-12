// ŽELEZNÉ PĚSTI – bojovka 1 na 1 z boku (jako Mortal Kombat): bloky, skoky, kopy, údery, podmetení, kolena, komba a speciální útoky každé postavy.
// Soubojem hýbe jen server (sim.js, 60 tiků za sekundu): hráči posílají jen stisknutá tlačítka, server posílá snímky. Online (rychlá hra, kód místnosti)
// nebo proti botovi (4 obtížnosti). Coiny, výhry a koupené skiny jsou v účtu. WebSocket obsluhuje hlavní server na cestě /fight. Účty dodává init().
import crypto from 'node:crypto';
import * as K from './shared.js';
import * as S from './sim.js';
import { Bot, BOT_NAMES } from './bot.js';

const SC = Number(process.env.FIGHT_SCALE) > 0 ? Number(process.env.FIGHT_SCALE) : 1;   // jen pro testy: zrychlení hodin
const DROP_GRACE_MS = Number(process.env.FIGHT_DROP_MS) || 30_000;
const AUTO_START_MS = Number(process.env.FIGHT_AUTO_MS) || 5_000;     // rychlá hra: po připojení druhého hráče se za tuhle chvíli začne
const EMPTY_ROOM_MS = 120_000;
const MIN_FIGHT_TICKS = 25 * K.TPS;                                    // kratší zápas nepočítá coiny (ochrana před farmením)
const HOURLY_CAP = 25;                                                 // nejvíc zápasů s coiny za hodinu na účet
const CODE_CHARS = 'ABCDEFGHJKLMNPRSTUVXYZ';
const MS_TICK = 1000 / K.TPS;
const rooms = new Map();
const now = () => Date.now();
let deps = null;
export function init(d) { deps = d; }
const dirty = () => { try { deps && deps.markDirty(); } catch { /* nic */ } };

// ------------------------------------------------------------------ účet
export const START_COINS = 100;
export function fightOf(acc) {
  let t = acc.fight; if (!t || typeof t !== 'object') t = acc.fight = {};
  for (const k of ['wins', 'games', 'losses', 'kos']) t[k] = Math.max(0, Math.min(1e7, Math.floor(Number(t[k]) || 0)));
  t.char = K.charIdx(t.char);   // -1 = ještě nevybráno
  t.coins = Number.isFinite(t.coins) ? Math.max(0, Math.min(1e9, Math.floor(t.coins))) : START_COINS;
  const own = new Set(); if (Array.isArray(t.own)) for (const k of t.own) { const s = typeof k === 'string' ? K.skinOf(k) : null; if (s && s.price > 0) own.add(s.id); }
  t.own = [...own]; t.eq = K.cleanEq(t.eq, own);
  return t;
}
function profileOf(acc, linked) {
  const t = fightOf(acc);
  return { account: true, linked: !!linked, name: acc.name, avatar: acc.avatar, fight: { char: t.char, wins: t.wins, games: t.games, losses: t.losses, coins: t.coins, own: t.own, eq: t.eq }, coinRules: K.COINS };
}
function identify(msg) {
  if (!deps || !msg || typeof msg.token !== 'string' || !deps.TOKEN_RE.test(msg.token)) return null;
  try { return deps.resolveAccount({ token: msg.token, session: typeof msg.session === 'string' ? msg.session : undefined, name: msg.name }); } catch { return null; }
}
/** HTTP: me (profil pro menu), char (uložení postavy), buy (koupě skinu), equip (nasazení skinu). */
export function api(action, body) {
  body = body || {};
  if (action === 'me') { const ident = identify(body); return { status: 200, json: ident ? profileOf(ident.acc, ident.linked) : { account: false } }; }
  if (action === 'char') {
    const ident = identify(body); if (!ident) return { status: 401, json: { error: 'Pro uložení postavy se musíš přihlásit.' } };
    const c = K.charIdx(body.char); if (c < 0) return { status: 400, json: { error: 'Neznámá postava.' } };
    fightOf(ident.acc).char = c; dirty(); return { status: 200, json: profileOf(ident.acc, ident.linked) };
  }
  if (action === 'buy' || action === 'equip') {
    const ident = identify(body); if (!ident) return { status: 401, json: { error: 'Do obchodu se musíš přihlásit.' } };
    const t = fightOf(ident.acc); const sk = K.skinOf(String(body.id ?? ''));
    if (!sk) return { status: 400, json: { error: 'Neznámý skin.' } };
    const owned = sk.price === 0 || t.own.includes(sk.id);
    if (action === 'equip') {
      if (!owned) return { status: 403, json: { error: 'Tenhle skin ještě nemáš.' } };
      t.eq[sk.char] = sk.id; dirty(); return { status: 200, json: profileOf(ident.acc, ident.linked) };
    }
    if (owned) return { status: 409, json: { error: 'Tenhle skin už máš.' } };
    if (t.coins < sk.price) return { status: 402, json: { error: `Chybí ti ${sk.price - t.coins} coinů.` } };
    t.coins -= sk.price; t.own.push(sk.id); t.eq[sk.char] = sk.id; dirty(); return { status: 200, json: profileOf(ident.acc, ident.linked) };
  }
  return { status: 404, json: { error: 'Neznámá akce.' } };
}

// ------------------------------------------------------------------ pomocné
function cleanName(s) { const t = String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14); return t || 'Hráč'; }
function makeCode() { for (let i = 0; i < 200; i++) { let c = ''; for (let j = 0; j < 4; j++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]; if (!rooms.has(c)) return c; } return null; }
function send(ws, obj) { if (ws && ws.readyState === 1) { try { ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj)); } catch { /* spojení padlo */ } } }
const humans = (room) => room.players.filter((p) => !p.bot);
const live = (room) => room.players.filter((p) => p.connected && !p.bot);
function broadcast(room, obj) { const json = typeof obj === 'string' ? obj : JSON.stringify(obj); for (const p of room.players) if (p.ws && !p.bot && p.ws.bufferedAmount < 300_000) send(p.ws, json); }

function skinFor(p) {
  const id = K.CHARS[p.char].id;
  if (p.bot) return K.SKINS[id][Math.floor(Math.random() * K.SKINS[id].length)].id;
  return p.acc ? fightOf(p.acc).eq[id] : K.defaultSkin(id);
}
function playerView(p) {
  const t = p.acc ? fightOf(p.acc) : null;
  return { name: p.name, avatar: p.acc ? p.acc.avatar : null, bot: p.bot || 0, connected: p.connected, char: p.char, skin: p.skinLock || (p.acc ? fightOf(p.acc).eq[K.CHARS[p.char].id] : K.defaultSkin(K.CHARS[p.char].id)), left: !!p.left, wins: t ? t.wins : 0, games: t ? t.games : 0 };
}
function view(room, pid) {
  return {
    t: 'state', code: room.code, phase: room.phase, you: room.players.findIndex((p) => p.id === pid), host: room.players.findIndex((p) => p.id === room.host), quick: !!room.quick, solo: !!room.solo,
    players: room.players.map(playerView), result: room.result, rematch: room.players.map((p) => p.bot || room.rematch.has(p.id)), matchId: room.matchId,
    auto: room.quick && room.autoAt ? Math.max(0, Math.round((room.autoAt - now()) / 1000)) : null,
    drop: room.dropFor ? { idx: room.players.findIndex((p) => p.id === room.dropFor), left: Math.max(0, Math.round((room.dropAt - now()) / 1000)) } : null,
  };
}
function publish(room) { for (const p of room.players) if (p.ws) send(p.ws, view(room, p.id)); }

// ------------------------------------------------------------------ průběh zápasu
function startMatch(room) {
  for (const p of room.players) { p.left = false; p.skinLock = skinFor(p); }
  room.sim = S.newSim(room.players.map((p) => p.char));
  room.bots = room.players.map((p, i) => (p.bot ? new Bot(p.bot - 1, i, crypto.randomInt(1, 2 ** 31)) : null));
  room.inp = [0, 0]; room.result = null; room.rematch = new Set(); room.matchId = (room.matchId || 0) + 1; room.autoAt = null; room.phase = 'play'; room.lastActive = now();
  room.nextAt = now(); room.tn = 0; room.fightTicks = 0;
  publish(room); broadcast(room, { t: 'tk', ...S.snap(room.sim) }); S.clearEvents(room.sim);
}
const capLog = new WeakMap();
function capOk(acc) {
  const t = now(); const a = (capLog.get(acc) || []).filter((x) => t - x < 3_600_000);
  if (a.length >= HOURLY_CAP) { capLog.set(acc, a); return false; }
  a.push(t); capLog.set(acc, a); return true;
}
function finish(room, forcedWinner) {
  if (room.phase === 'over') return;
  const s = room.sim; room.phase = 'over';
  const winner = forcedWinner !== undefined ? forcedWinner : s.over ? s.over.winner : -1;
  if (forcedWinner !== undefined && !s.over) { s.over = { winner }; s.phase = 3; }
  const vsBot = room.players.some((p) => p.bot);
  const enough = s.tick >= MIN_FIGHT_TICKS + K.INTRO_T && s.f.every((f, i) => room.players[i].bot || f.acts >= K.MIN_ACTIONS || room.players[i].left);
  room.result = { winner, wins: s.wins.slice(), coins: {}, ko: s.roundLog.length };
  room.players.forEach((p, i) => {
    if (p.bot || !p.acc) return;
    const t = fightOf(p.acc); p.acc.lastSeen = now();
    if (p.left) { t.games++; t.losses++; return; }     // kdo odešel uprostřed zápasu, prohrál
    t.games++; if (winner === i) t.wins++; else if (winner >= 0) t.losses++;
    t.kos += s.roundLog.filter((r) => r.winner === i && !r.timeup).length;
    if (!enough || s.f[i].acts < K.MIN_ACTIONS || !capOk(p.acc)) { room.result.coins[i] = { gain: 0, total: t.coins, why: 'short' }; return; }
    let cg = vsBot ? K.COINS.botPlay + (winner === i ? K.COINS.botWin[room.players.find((q) => q.bot).bot - 1] : 0) : K.COINS.play + (winner === i ? K.COINS.win : 0);
    cg += Math.min(2, s.wins[i]) * K.COINS.round;
    t.coins = Math.min(1e9, t.coins + cg); room.result.coins[i] = { gain: cg, total: t.coins };
  });
  dirty(); publish(room);
}
function sendTick(room) {
  const sn = S.snap(room.sim); sn.t = 'tk'; broadcast(room, sn); S.clearEvents(room.sim);
}
function tickRoom(room, t) {
  if (room.phase === 'lobby') { if (room.quick && room.autoAt && t >= room.autoAt && room.players.length >= 2) startMatch(room); return; }
  if (room.phase !== 'play' || !room.sim) return;
  if (room.dropFor) { room.nextAt = t; return; }   // někdo se odpojil: souboj stojí, než se vrátí
  let n = 0;
  if (t - room.nextAt > 200) room.nextAt = t - MS_TICK;   // server se zasekl: nedohánět všechno naráz
  while (t >= room.nextAt && n < 4 && room.phase === 'play') {
    room.nextAt += MS_TICK; n++;
    const s = room.sim;
    for (let i = 0; i < 2; i++) S.setInput(s, i, room.bots[i] ? room.bots[i].step(s) : room.inp[i]);
    S.tick(s); room.tn++;
    if (s.phase === 1) room.fightTicks++;
    if (s.over && room.phase === 'play') { sendTick(room); finish(room); return; }
    if (room.tn % 2 === 0 || s.ev.length > 6) sendTick(room);
  }
}
let ticker = null;
export function startTicker() {
  if (ticker) return;
  ticker = setInterval(() => { const t = now(); for (const r of rooms.values()) { try { tickRoom(r, t); } catch (e) { console.error('fight: chyba ticku', e); } } }, Math.max(2, Math.round(6 * SC)));
  ticker.unref();
}
startTicker();
/** Jen pro testy: posune zápas o n tiků hned (bez čekání na hodiny). */
export function advance(room, n) {
  for (let i = 0; i < n && room.phase === 'play'; i++) {
    const s = room.sim; for (let k = 0; k < 2; k++) S.setInput(s, k, room.bots[k] ? room.bots[k].step(s) : room.inp[k]);
    S.tick(s); room.tn++; if (s.phase === 1) room.fightTicks++;
    if (s.over) { sendTick(room); finish(room); return; }
    if (room.tn % 2 === 0) sendTick(room);
  }
}

// ------------------------------------------------------------------ místnosti a spojení
function newRoom() {
  const code = makeCode(); if (!code) return null;
  const room = { code, players: [], nextId: 1, host: null, phase: 'lobby', quick: false, solo: false, sim: null, bots: [null, null], inp: [0, 0], result: null, rematch: new Set(), emptySince: now(), matchId: 0, dropTimer: null, dropAt: null, dropFor: null, autoAt: null, nextAt: 0, tn: 0, fightTicks: 0 };
  rooms.set(code, room); return room;
}
function addPlayer(room, ws, msg) {
  const ident = identify(msg);
  if (ident && room.players.some((p) => p.acc === ident.acc)) return { err: 'Tenhle účet už v místnosti hraje.' };
  const base = ident && ident.linked ? ident.acc.name : (String(msg.name ?? '').trim() ? msg.name : ident ? ident.acc.name : msg.name);
  let n = cleanName(base); let k = 2;
  while (room.players.some((p) => p.name === n)) n = `${cleanName(base).slice(0, 11)} ${k++}`;
  let want = K.charIdx(msg.char); if (want < 0 && ident) want = fightOf(ident.acc).char; if (want < 0) want = crypto.randomInt(K.CHARS.length);
  const pl = { id: 'p' + room.nextId++, name: n, token: crypto.randomBytes(12).toString('hex'), ws, connected: true, acc: ident ? ident.acc : null, bot: 0, left: false, char: want, skinLock: null };
  room.players.push(pl); if (!room.host) room.host = pl.id; bind(ws, room, pl); return { pl };
}
function addBot(room, level, char) {
  const nm = 'Bot ' + BOT_NAMES[level - 1];
  const pl = { id: 'bot' + room.nextId++, name: nm, token: null, ws: null, connected: true, acc: null, bot: level, left: false, char: K.charIdx(char) >= 0 ? K.charIdx(char) : crypto.randomInt(K.CHARS.length), skinLock: null };
  room.players.push(pl);
}
function bind(ws, room, pl) {
  if (pl.ws && pl.ws !== ws) { pl.ws.ctx = null; try { pl.ws.close(4000, 'Přihlášení z jiného okna'); } catch { /* nic */ } }
  pl.ws = ws; pl.connected = true; ws.ctx = { code: room.code, pid: pl.id };
  if (room.dropFor === pl.id) { clearTimeout(room.dropTimer); room.dropTimer = null; room.dropAt = null; room.dropFor = null; }
  room.emptySince = null;
  send(ws, { t: 'joined', code: room.code, you: room.players.indexOf(pl), token: pl.token });
}
function destroy(room) { room.matchId++; room.phase = 'dead'; if (room.dropTimer) clearTimeout(room.dropTimer); rooms.delete(room.code); }
/** Hráč opustil rozehraný zápas: soupeř vyhrává. */
function forfeit(room, pl) {
  pl.left = true; pl.ws = null; pl.connected = false; pl.token = null;
  const i = room.players.indexOf(pl);
  if (room.phase === 'play' && room.sim) { const other = room.players[1 - i]; if (other && !other.bot) finish(room, 1 - i); else return destroy(room); }
  if (humans(room).every((p) => p.left)) return destroy(room);
  publish(room);
}
function leave(ws, voluntary) {
  const ctx = ws.ctx; if (!ctx) return; ws.ctx = null;
  const room = rooms.get(ctx.code); if (!room) return;
  const pl = room.players.find((p) => p.id === ctx.pid);
  if (!pl || (pl.ws && pl.ws !== ws)) return;
  pl.ws = null; pl.connected = false;
  if (room.phase === 'lobby') {
    room.players = room.players.filter((p) => p !== pl); const hs = humans(room);
    if (!hs.length) return destroy(room);
    if (room.host === pl.id) room.host = hs[0].id;
    if (room.players.length < 2) room.autoAt = null;
    return publish(room);
  }
  if (room.phase === 'play') {
    if (room.solo) { if (voluntary) return destroy(room); room.emptySince = now(); return; }
    if (voluntary) return forfeit(room, pl);
    if (!room.dropTimer) {   // odpojení: krátká doba na návrat, souboj mezitím stojí
      room.dropFor = pl.id; room.dropAt = now() + DROP_GRACE_MS;
      room.dropTimer = setTimeout(() => { room.dropTimer = null; room.dropAt = null; room.dropFor = null; if (!pl.connected && !pl.left) forfeit(room, pl); }, DROP_GRACE_MS);
      publish(room);
    }
  } else { // over
    if (room.solo) { if (voluntary) destroy(room); return; }
    if (voluntary) { pl.token = null; pl.left = true; room.rematch.delete(pl.id); if (!humans(room).some((p) => !p.left)) return destroy(room); publish(room); }
  }
  if (live(room).length === 0) room.emptySince = now();
}

function handle(ws, msg) {
  if (msg.t === 'ping') return send(ws, { t: 'pong', c: typeof msg.c === 'number' ? msg.c : 0 });
  if (msg.t === 'create' || msg.t === 'join' || msg.t === 'quick' || msg.t === 'bot') {
    if (ws.ctx) return;
    let room;
    if (msg.t === 'join') {
      room = rooms.get(String(msg.code || '').toUpperCase().trim());
      if (!room) return send(ws, { t: 'err', fatal: true, msg: 'Místnost s tímhle kódem neexistuje.' });
      if (room.phase !== 'lobby' || room.players.length >= 2) return send(ws, { t: 'err', fatal: true, msg: 'Místnost je plná nebo už hraje.' });
    } else if (msg.t === 'quick') {
      const ident = identify(msg);
      room = [...rooms.values()].find((r) => r.quick && r.phase === 'lobby' && r.players.length < 2 && live(r).length === r.players.length && !(ident && r.players.some((p) => p.acc === ident.acc)));
      if (!room) { room = newRoom(); if (!room) return send(ws, { t: 'err', fatal: true, msg: 'Server je plný, zkus to později.' }); room.quick = true; }
    } else {
      room = newRoom(); if (!room) return send(ws, { t: 'err', fatal: true, msg: 'Server je plný, zkus to později.' });
    }
    const r = addPlayer(room, ws, msg);
    if (r.err) { if (room.players.length === 0) destroy(room); return send(ws, { t: 'err', fatal: true, msg: r.err }); }
    if (msg.t === 'bot') { room.solo = true; addBot(room, K.clamp(Math.floor(Number(msg.level)) || 2, 1, 4), msg.foe); return startMatch(room); }
    if (room.quick && room.players.length >= 2 && !room.autoAt) room.autoAt = now() + AUTO_START_MS;
    return publish(room);
  }
  if (msg.t === 'resume') {
    if (ws.ctx) return;
    const room = rooms.get(String(msg.code || '').toUpperCase());
    const pl = room && room.players.find((p) => p.token && p.token === msg.token);
    if (!pl) return send(ws, { t: 'err', fatal: true, gone: true, msg: 'Zápas už neexistuje.' });
    bind(ws, room, pl); publish(room); if (room.sim && (room.phase === 'play' || room.phase === 'over')) send(ws, { t: 'tk', ...S.snap(room.sim) }); return;
  }
  const ctx = ws.ctx; if (!ctx) return;
  const room = rooms.get(ctx.code); if (!room) return;
  const pl = room.players.find((p) => p.id === ctx.pid); if (!pl) return;
  const i = room.players.indexOf(pl);
  switch (msg.t) {
    case 'in': { const m = Number(msg.m); if (Number.isInteger(m) && m >= 0 && m < 256 && room.phase === 'play') { room.inp[i] = m; room.lastActive = now(); } return; }
    case 'char': {   // výběr postavy v čekárně
      if (room.phase !== 'lobby') return; const c = K.charIdx(msg.char); if (c < 0) return;
      pl.char = c; if (pl.acc) { fightOf(pl.acc).char = c; dirty(); } return publish(room);
    }
    case 'start': {   // jen zakladatel: začít, když jsou dva hráči
      if (room.phase !== 'lobby' || room.host !== pl.id) return;
      if (room.players.length < 2) return send(ws, { t: 'err', msg: 'Na souboj jsou potřeba dva hráči.' });
      return startMatch(room);
    }
    case 'leave': return leave(ws, true);
    case 'rematch': {
      if (room.phase !== 'over') return;
      if (room.solo) return startMatch(room);
      room.rematch.add(pl.id);
      if (humans(room).filter((p) => !p.left).length === 2 && humans(room).every((p) => !p.left && room.rematch.has(p.id) && p.connected)) return startMatch(room);
      return publish(room);
    }
    default:
  }
}

const clients = new Set();
export function handleConnection(ws) {
  clients.add(ws); ws.isAlive = true; ws.ctx = null; ws.bucket = { n: 150, t: now() };
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (data) => {
    const t = now(); ws.bucket.n = Math.min(150, ws.bucket.n + ((t - ws.bucket.t) / 1000) * 80); ws.bucket.t = t;   // vstupy chodí jen při změně tlačítek
    if (ws.bucket.n < 1) return; ws.bucket.n -= 1;
    let msg; try { msg = JSON.parse(data.toString()); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;
    try { handle(ws, msg); } catch (e) { console.error('fight: chyba obsluhy', e); }
  });
  ws.on('close', () => { clients.delete(ws); leave(ws, false); });
  ws.on('error', () => {});
}
setInterval(() => { for (const ws of clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; try { ws.ping(); } catch { /* nic */ } } }, 25_000).unref();
setInterval(() => { for (const r of rooms.values()) if (live(r).length === 0 && r.emptySince && now() - r.emptySince > EMPTY_ROOM_MS) destroy(r); }, 15_000).unref();
setInterval(() => { for (const r of rooms.values()) if (r.phase === 'lobby') publish(r); }, 1000).unref();   // odpočet automatického startu

export const stats = () => ({ rooms: rooms.size, clients: clients.size });
export { rooms, K, S };
