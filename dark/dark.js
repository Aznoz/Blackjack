// TMA – top-down střílečka ve tmě pro 2 až 4 hráče (zbytek doplní boti). Server řídí celou hru (sim.js, 30 tiků/s) a každému hráči posílá jen to, co ve tmě vidí.
// Online: rychlá hra, kód místnosti, nebo proti botům. Coiny, statistiky a koupené skiny jsou v účtu. WebSocket obsluhuje hlavní server na cestě /dark. Účty dodává init().
import crypto from 'node:crypto';
import * as K from './shared.js?v=2';
import * as S from './sim.js?v=2';
import { Bot } from './bot.js?v=2';

const SC = Number(process.env.DARK_SCALE) > 0 ? Number(process.env.DARK_SCALE) : 1;   // jen pro testy
const AUTO_START_MS = Number(process.env.DARK_AUTO_MS) || 12_000;                      // rychlá hra: po téhle době začne, chybějící hráče doplní boti
const EMPTY_ROOM_MS = 120_000;
const HOURLY_CAP = 20;                                                                // nejvíc zápasů s coiny za hodinu na účet
const CODE_CHARS = 'ABCDEFGHJKLMNPRSTUVXYZ';
const MS_TICK = 1000 / K.TPS;
const rooms = new Map();
const now = () => Date.now();
let deps = null;
export function init(d) { deps = d; }
const dirty = () => { try { deps && deps.markDirty(); } catch { /* nic */ } };

// ------------------------------------------------------------------ účet
export const START_COINS = 100;
export function darkOf(acc) {
  let t = acc.dark; if (!t || typeof t !== 'object') t = acc.dark = {};
  for (const k of ['wins', 'games', 'kills', 'deaths']) t[k] = Math.max(0, Math.min(1e7, Math.floor(Number(t[k]) || 0)));
  t.coins = Number.isFinite(t.coins) ? Math.max(0, Math.min(1e9, Math.floor(t.coins))) : START_COINS;
  const own = new Set(); if (Array.isArray(t.own)) for (const k of t.own) { const s = typeof k === 'string' ? K.skinOf(k) : null; if (s && s.price > 0) own.add(s.id); }
  t.own = [...own]; t.eq = K.cleanEq(t.eq, own); t.up = K.cleanUp(t.up);
  return t;
}
function profileOf(acc, linked) {
  const t = darkOf(acc);
  return { account: true, linked: !!linked, name: acc.name, avatar: acc.avatar, dark: { wins: t.wins, games: t.games, kills: t.kills, deaths: t.deaths, coins: t.coins, own: t.own, eq: t.eq, up: t.up }, coinRules: K.COINS };
}
function identify(msg) {
  if (!deps || !msg || typeof msg.token !== 'string' || !deps.TOKEN_RE.test(msg.token)) return null;
  try { return deps.resolveAccount({ token: msg.token, session: typeof msg.session === 'string' ? msg.session : undefined, name: msg.name }); } catch { return null; }
}
/** HTTP: me (profil pro menu), buy (koupě skinu), equip (nasazení skinu), upgrade (vylepšení rychlosti, světla, životů a zbraní). */
export function api(action, body) {
  body = body || {};
  if (action === 'me') { const ident = identify(body); return { status: 200, json: ident ? profileOf(ident.acc, ident.linked) : { account: false } }; }
  if (action === 'upgrade') {
    const ident = identify(body); if (!ident) return { status: 401, json: { error: 'Do obchodu se musíš přihlásit.' } };
    const t = darkOf(ident.acc); const i = K.upIdx(String(body.id ?? ''));
    if (i < 0) return { status: 400, json: { error: 'Neznámé vylepšení.' } };
    if (t.up[i] >= K.UP_MAX) return { status: 409, json: { error: 'Tohle vylepšení už je na maximu.' } };
    const cost = K.upCost(t.up[i] + 1); if (t.coins < cost) return { status: 402, json: { error: `Chybí ti ${cost - t.coins} coinů.` } };
    t.coins -= cost; t.up[i]++; dirty(); return { status: 200, json: profileOf(ident.acc, ident.linked) };
  }
  if (action === 'buy' || action === 'equip') {
    const ident = identify(body); if (!ident) return { status: 401, json: { error: 'Do obchodu se musíš přihlásit.' } };
    const t = darkOf(ident.acc); const sk = K.skinOf(String(body.id ?? ''));
    if (!sk) return { status: 400, json: { error: 'Neznámý skin.' } };
    const owned = sk.price === 0 || t.own.includes(sk.id);
    if (action === 'equip') { if (!owned) return { status: 403, json: { error: 'Tenhle skin ještě nemáš.' } }; t.eq = sk.id; dirty(); return { status: 200, json: profileOf(ident.acc, ident.linked) }; }
    if (owned) return { status: 409, json: { error: 'Tenhle skin už máš.' } };
    if (t.coins < sk.price) return { status: 402, json: { error: `Chybí ti ${sk.price - t.coins} coinů.` } };
    t.coins -= sk.price; t.own.push(sk.id); t.eq = sk.id; dirty(); return { status: 200, json: profileOf(ident.acc, ident.linked) };
  }
  return { status: 404, json: { error: 'Neznámá akce.' } };
}

// ------------------------------------------------------------------ pomocné
function cleanName(s) { const t = String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14); return t || 'Hráč'; }
function makeCode() { for (let i = 0; i < 200; i++) { let c = ''; for (let j = 0; j < 4; j++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]; if (!rooms.has(c)) return c; } return null; }
function send(ws, obj) { if (ws && ws.readyState === 1) { try { ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj)); } catch { /* spojení padlo */ } } }
const humans = (room) => room.players.filter((p) => !p.bot);
const live = (room) => room.players.filter((p) => p.connected && !p.bot && !p.left);
const cleanSettings = (m) => ({ slots: K.clamp(Math.floor(Number(m.slots)) || 4, 2, 4), level: K.clamp(Math.floor(Number(m.level)) || 2, 1, 3), goal: K.GOALS.includes(Number(m.goal)) ? Number(m.goal) : 15 });

function playerView(p) { const t = p.acc ? darkOf(p.acc) : null; return { name: p.name, avatar: p.acc ? p.acc.avatar : null, bot: p.bot || 0, connected: p.connected, skin: p.skin || (t ? t.eq : K.DEFAULT_SKIN), up: p.up || [0, 0, 0, 0], left: !!p.left, wins: t ? t.wins : 0, games: t ? t.games : 0 }; }
function view(room, pid) {
  return {
    t: 'state', code: room.code, phase: room.phase, you: room.players.findIndex((p) => p.id === pid), host: room.players.findIndex((p) => p.id === room.host), quick: !!room.quick, solo: !!room.solo,
    set: room.set, players: room.players.map(playerView), result: room.result, rematch: room.players.map((p) => !!(p.bot || room.rematch.has(p.id))), matchId: room.matchId, seed: room.seed,
    auto: room.quick && room.autoAt ? Math.max(0, Math.round((room.autoAt - now()) / 1000)) : null,
  };
}
function publish(room) { for (const p of room.players) if (p.ws) send(p.ws, view(room, p.id)); }

// ------------------------------------------------------------------ průběh zápasu
function startMatch(room) {
  // chybějící místa doplní boti; kdo odešel, zůstane ve hře řízený botem
  while (room.players.length < room.set.slots) addBot(room);
  const used = new Set();
  for (const p of room.players) {   // skiny: lidé podle účtu, boti a duplicity dostanou volné
    let sk = p.bot ? null : (p.acc ? darkOf(p.acc).eq : K.DEFAULT_SKIN);
    if (!sk || used.has(sk)) { const free = K.SKINS.filter((s) => !used.has(s.id)); sk = free[crypto.randomInt(free.length)].id; }
    used.add(sk); p.skin = sk; p.q = []; p.last = null; p.ack = 0;
  }
  for (const p of room.players) p.up = p.bot ? new Array(4).fill(K.BOT_UP[p.bot - 1]) : p.acc ? darkOf(p.acc).up.slice() : [0, 0, 0, 0];   // vylepšení z účtu (boti podle obtížnosti)
  room.seed = crypto.randomInt(1, 2 ** 31);
  room.sim = S.newSim({ seed: room.seed, n: room.players.length, goal: room.set.goal, ups: room.players.map((p) => p.up) });
  room.bots = room.players.map((p, i) => (p.bot ? new Bot(p.bot - 1, i, crypto.randomInt(1, 2 ** 31)) : null));
  room.result = null; room.rematch = new Set(); room.matchId = (room.matchId || 0) + 1; room.autoAt = null; room.phase = 'play'; room.nextAt = now(); room.tn = 0;
  publish(room); sendTick(room, true);
}
const capLog = new WeakMap();
function capOk(acc) {
  const t = now(); const a = (capLog.get(acc) || []).filter((x) => t - x < 3_600_000);
  if (a.length >= HOURLY_CAP) { capLog.set(acc, a); return false; }
  a.push(t); capLog.set(acc, a); return true;
}
function finish(room) {
  if (room.phase === 'over') return;
  const s = room.sim; room.phase = 'over';
  const winner = s.over ? s.over.winner : -1;
  const rank = s.over ? s.over.rank : s.p.map((p, i) => i);
  room.result = { winner, reason: s.over ? s.over.reason : 'end', rank: rank.map((i) => ({ idx: i, kills: s.p[i].kills, deaths: s.p[i].deaths })), coins: {} };
  const enough = s.tick - s.t0 >= K.MIN_TICKS;
  const botF = room.players.filter((p) => p.bot).map((p) => K.COINS.botFactor[p.bot - 1]); const hum = room.players.length - botF.length;
  const factor = (hum - 1 + botF.reduce((a, b) => a + b, 0)) / Math.max(1, room.players.length - 1);
  room.players.forEach((p, i) => {
    if (p.bot || !p.acc) return;
    const t = darkOf(p.acc); const st = s.p[i]; p.acc.lastSeen = now();
    t.games++; t.kills += st.kills; t.deaths += st.deaths; if (winner === i && !p.left) t.wins++;
    if (p.left) { room.result.coins[i] = { gain: 0, total: t.coins, why: 'left' }; return; }
    if (!enough || st.shots < K.MIN_SHOTS || st.moved < 60 || !capOk(p.acc)) { room.result.coins[i] = { gain: 0, total: t.coins, why: 'short' }; return; }
    const cg = Math.max(1, Math.round((K.COINS.base + Math.min(K.COINS.killCap, st.kills * K.COINS.kill) + (winner === i ? K.COINS.win : 0)) * factor));
    t.coins = Math.min(1e9, t.coins + cg); room.result.coins[i] = { gain: cg, total: t.coins };
  });
  dirty(); sendTick(room, true); publish(room);
}
function sendTick(room, force) {
  const s = room.sim; if (!s) return;
  room.players.forEach((p, i) => { if (p.ws && !p.bot && p.connected && p.ws.bufferedAmount < 300_000) { const sn = S.snapFor(s, i); sn.t = 'tk'; sn.ack = p.ack; send(p.ws, sn); } });
  S.clearEvents(s); void force;
}
function stepRoom(room) {
  const s = room.sim; const cmds = [];
  for (let i = 0; i < room.players.length; i++) {
    const p = room.players[i];
    if (room.bots[i]) cmds.push(room.bots[i].step(s));
    else if (p.left || !p.connected) { if (!p.takeover) p.takeover = new Bot(1, i, crypto.randomInt(1, 2 ** 31)); cmds.push(p.takeover.step(s)); }
    else { p.takeover = null; if (p.q.length) { const c = p.q.shift(); p.last = c; p.ack = c.q; } cmds.push(p.last || {}); }
  }
  S.step(s, cmds); room.tn++;
  if (s.over && room.phase === 'play') { finish(room); return; }
  if (room.tn % 2 === 0) sendTick(room);
}
function tickRoom(room, t) {
  if (room.phase === 'lobby') { if (room.quick && room.autoAt && t >= room.autoAt && humans(room).length >= 1) startMatch(room); return; }
  if (room.phase !== 'play' || !room.sim) return;
  if (t - room.nextAt > 250) room.nextAt = t - MS_TICK;
  let n = 0;
  while (t >= room.nextAt && n < 3 && room.phase === 'play') { room.nextAt += MS_TICK; n++; stepRoom(room); }
}
let ticker = null;
export function startTicker() {
  if (ticker) return;
  ticker = setInterval(() => { const t = now(); for (const r of rooms.values()) { try { tickRoom(r, t); } catch (e) { console.error('dark: chyba ticku', e); } } }, Math.max(2, Math.round(8 * SC)));
  ticker.unref();
}
startTicker();
/** Jen pro testy: posune zápas o n tiků hned. */
export function advance(room, n) { for (let i = 0; i < n && room.phase === 'play'; i++) stepRoom(room); }

// ------------------------------------------------------------------ místnosti a spojení
function newRoom(set) {
  const code = makeCode(); if (!code) return null;
  const room = { code, players: [], nextId: 1, host: null, phase: 'lobby', quick: false, solo: false, set: set || cleanSettings({}), seed: 0, sim: null, bots: [], result: null, rematch: new Set(), emptySince: now(), matchId: 0, autoAt: null, nextAt: 0, tn: 0 };
  rooms.set(code, room); return room;
}
function addPlayer(room, ws, msg) {
  const ident = identify(msg);
  if (ident && room.players.some((p) => p.acc === ident.acc)) return { err: 'Tenhle účet už v místnosti hraje.' };
  const base = ident && ident.linked ? ident.acc.name : (String(msg.name ?? '').trim() ? msg.name : ident ? ident.acc.name : msg.name);
  let n = cleanName(base); let k = 2;
  while (room.players.some((p) => p.name === n)) n = `${cleanName(base).slice(0, 11)} ${k++}`;
  const pl = { id: 'p' + room.nextId++, name: n, token: crypto.randomBytes(12).toString('hex'), ws, connected: true, acc: ident ? ident.acc : null, bot: 0, left: false, skin: null, q: [], last: null, ack: 0, takeover: null };
  room.players.push(pl); if (!room.host) room.host = pl.id; bind(ws, room, pl); return { pl };
}
function addBot(room) {
  const lv = room.set.level; let nm = 'Bot ' + K.BOT_NAMES[lv - 1]; let k = 2; while (room.players.some((p) => p.name === nm)) nm = `Bot ${K.BOT_NAMES[lv - 1]} ${k++}`;
  room.players.push({ id: 'bot' + room.nextId++, name: nm, token: null, ws: null, connected: true, acc: null, bot: lv, left: false, skin: null, q: [], last: null, ack: 0, takeover: null });
}
function bind(ws, room, pl) {
  if (pl.ws && pl.ws !== ws) { pl.ws.ctx = null; try { pl.ws.close(4000, 'Přihlášení z jiného okna'); } catch { /* nic */ } }
  pl.ws = ws; pl.connected = true; ws.ctx = { code: room.code, pid: pl.id }; room.emptySince = null; pl.takeover = null;
  send(ws, { t: 'joined', code: room.code, you: room.players.indexOf(pl), token: pl.token });
}
function destroy(room) { room.matchId++; room.phase = 'dead'; rooms.delete(room.code); }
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
    return publish(room);
  }
  if (voluntary) { pl.left = true; pl.token = null; room.rematch.delete(pl.id); if (humans(room).every((p) => p.left)) return destroy(room); publish(room); }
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
      if (room.phase !== 'lobby' || humans(room).length >= room.set.slots) return send(ws, { t: 'err', fatal: true, msg: 'Místnost je plná nebo už hraje.' });
    } else if (msg.t === 'quick') {
      const ident = identify(msg);
      room = [...rooms.values()].find((r) => r.quick && r.phase === 'lobby' && humans(r).length < r.set.slots && !(ident && r.players.some((p) => p.acc === ident.acc)));
      if (!room) { room = newRoom({ slots: 4, level: 2, goal: 15 }); if (!room) return send(ws, { t: 'err', fatal: true, msg: 'Server je plný, zkus to později.' }); room.quick = true; room.autoAt = now() + AUTO_START_MS; }
    } else {
      room = newRoom(cleanSettings(msg)); if (!room) return send(ws, { t: 'err', fatal: true, msg: 'Server je plný, zkus to později.' });
    }
    const r = addPlayer(room, ws, msg);
    if (r.err) { if (room.players.length === 0) destroy(room); return send(ws, { t: 'err', fatal: true, msg: r.err }); }
    if (msg.t === 'bot') { room.solo = true; return startMatch(room); }
    if (humans(room).length >= room.set.slots && !room.quick) { /* plno: čeká na start od zakladatele */ }
    return publish(room);
  }
  if (msg.t === 'resume') {
    if (ws.ctx) return;
    const room = rooms.get(String(msg.code || '').toUpperCase());
    const pl = room && room.players.find((p) => p.token && p.token === msg.token);
    if (!pl) return send(ws, { t: 'err', fatal: true, gone: true, msg: 'Zápas už neexistuje.' });
    bind(ws, room, pl); publish(room); if (room.sim && room.phase !== 'lobby') { const i = room.players.indexOf(pl); const sn = S.snapFor(room.sim, i); sn.t = 'tk'; sn.ack = pl.ack; send(ws, sn); } return;
  }
  const ctx = ws.ctx; if (!ctx) return;
  const room = rooms.get(ctx.code); if (!room) return;
  const pl = room.players.find((p) => p.id === ctx.pid); if (!pl) return;
  switch (msg.t) {
    case 'in': {   // jeden příkaz = jeden tik: směr, zaměřovač, střelba, svítilna, přebíjení, zbraň; q = pořadové číslo pro predikci
      if (room.phase !== 'play') return; const c = msg.c; if (!c || typeof c !== 'object') return;
      const q = Number(c.q); if (!Number.isInteger(q)) return;
      const cc = S.clean(c); cc.q = q; pl.q.push(cc); if (pl.q.length > 4) pl.q.splice(0, pl.q.length - 4); return;
    }
    case 'start': {   // jen zakladatel; chybějící hráče doplní boti
      if (room.phase !== 'lobby' || room.host !== pl.id) return; return startMatch(room);
    }
    case 'leave': return leave(ws, true);
    case 'rematch': {
      if (room.phase !== 'over') return;
      if (room.solo) return startMatch(room);
      room.rematch.add(pl.id);
      const act = live(room); if (act.length && act.every((p) => room.rematch.has(p.id))) { room.players = room.players.filter((p) => !p.bot); return startMatch(room); }
      return publish(room);
    }
    default:
  }
}

const clients = new Set();
export function handleConnection(ws) {
  clients.add(ws); ws.isAlive = true; ws.ctx = null; ws.bucket = { n: 200, t: now() };
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (data) => {
    const t = now(); ws.bucket.n = Math.min(200, ws.bucket.n + ((t - ws.bucket.t) / 1000) * 70); ws.bucket.t = t;   // příkazy chodí ~30× za sekundu
    if (ws.bucket.n < 1) return; ws.bucket.n -= 1;
    let msg; try { msg = JSON.parse(data.toString()); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;
    try { handle(ws, msg); } catch (e) { console.error('dark: chyba obsluhy', e); }
  });
  ws.on('close', () => { clients.delete(ws); leave(ws, false); });
  ws.on('error', () => {});
}
setInterval(() => { for (const ws of clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; try { ws.ping(); } catch { /* nic */ } } }, 25_000).unref();
setInterval(() => { for (const r of rooms.values()) if (live(r).length === 0 && r.emptySince && now() - r.emptySince > EMPTY_ROOM_MS) destroy(r); }, 15_000).unref();
setInterval(() => { for (const r of rooms.values()) if (r.phase === 'lobby') publish(r); }, 1000).unref();   // odpočet rychlé hry

export const stats = () => ({ rooms: rooms.size, clients: clients.size });
export { rooms, K, S };
