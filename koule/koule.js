// ŽRAVÉ KOULE – agar.io s traity pro 1 až 4 lidi a zbytek arény doplňují boti. Online (rychlá hra, kód místnosti)
// nebo sólo proti botům. Simulaci počítá server (sim.js, 20 tiků za sekundu) a každému hráči posílá snímek jeho okolí.
// WebSocket obsluhuje hlavní server na cestě /koule, profil (coiny, skiny, trait, barva) je v účtu (acc.koule).
import crypto from 'node:crypto';
import * as K from './shared.js';
import * as S from './sim.js';

const DROP_MS = Number(process.env.KOULE_DROP_MS) || 15_000;       // jak dlouho se čeká na návrat odpojeného hráče
const CODE_CHARS = 'ABCDEFGHJKLMNPRSTUVXYZ';

const rooms = new Map();
const now = () => Date.now();
let deps = null;
export function init(d) { deps = d; }

// ------------------------------------------------------------------ účet: profil
const int = (v, max) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(max, Math.floor(Number(v)))) : 0);
export function kouleOf(acc) {
  let t = acc.koule; if (!t || typeof t !== 'object') t = acc.koule = {};
  t.coins = int(t.coins, 1e9); t.best = int(t.best, 1e7); t.games = int(t.games, 1e7); t.kills = int(t.kills, 1e7);
  const own = new Set(K.FREE_SKINS);
  if (Array.isArray(t.owned)) for (const id of t.owned) if (K.SKIN_BY[id]) own.add(id);
  t.owned = K.SKIN_IDS.filter((id) => own.has(id));
  if (!t.owned.includes(t.skin)) t.skin = 'shine';
  t.hue = Number.isFinite(t.hue) ? ((Math.floor(t.hue) % 360) + 360) % 360 : 150;
  if (!K.TRAITS[t.trait]) t.trait = 'sprint';
  return t;
}
const dirty = () => { try { deps && deps.markDirty(); } catch { /* nic */ } };
function profileOf(acc, linked) {
  const t = kouleOf(acc);
  return { account: true, linked: !!linked, name: acc.name, koule: { coins: t.coins, best: t.best, games: t.games, kills: t.kills, owned: t.owned, skin: t.skin, hue: t.hue, trait: t.trait } };
}
function identify(msg) {
  if (!deps || !msg || typeof msg.token !== 'string' || !deps.TOKEN_RE.test(msg.token)) return null;
  try { return deps.resolveAccount({ token: msg.token, session: typeof msg.session === 'string' ? msg.session : undefined, name: msg.name }); } catch { return null; }
}
const validHue = (h) => (Number.isFinite(Number(h)) && h !== null && h !== '' ? ((Math.floor(Number(h)) % 360) + 360) % 360 : null);

/** HTTP: me (profil pro menu), buy / equip (obchod se skiny), pref (barva a trait). */
export function api(action, body) {
  body = body || {};
  const ident = identify(body);
  if (action === 'me') return { status: 200, json: ident ? profileOf(ident.acc, ident.linked) : { account: false } };
  if (!ident) return { status: 401, json: { error: 'Pro obchod a ukládání se musíš přihlásit.' } };
  const t = kouleOf(ident.acc);
  if (action === 'equip') {
    const id = String(body.skin ?? '');
    if (!K.SKIN_BY[id]) return { status: 400, json: { error: 'Neznámý skin.' } };
    if (!t.owned.includes(id)) return { status: 403, json: { error: 'Tenhle skin ještě nemáš.' } };
    t.skin = id; dirty(); return { status: 200, json: profileOf(ident.acc, ident.linked) };
  }
  if (action === 'buy') {
    const s = K.SKIN_BY[String(body.skin ?? '')];
    if (!s) return { status: 400, json: { error: 'Neznámý skin.' } };
    if (t.owned.includes(s.id)) return { status: 409, json: { error: 'Tenhle skin už máš.' } };
    if (t.coins < s.price) return { status: 402, json: { error: `Chybí ti ${s.price - t.coins} coinů.` } };
    t.coins -= s.price; t.owned.push(s.id); t.skin = s.id; kouleOf(ident.acc); dirty();
    return { status: 200, json: profileOf(ident.acc, ident.linked) };
  }
  if (action === 'pref') {
    const h = validHue(body.hue);
    if (h !== null) t.hue = h;
    if (K.TRAITS[body.trait]) t.trait = body.trait;
    dirty(); return { status: 200, json: profileOf(ident.acc, ident.linked) };
  }
  return { status: 404, json: { error: 'Neznámá akce.' } };
}

// ------------------------------------------------------------------ pomocné
function cleanName(s) { const t = String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14); return t || 'Hráč'; }
function makeCode() { for (let i = 0; i < 200; i++) { let c = ''; for (let j = 0; j < 4; j++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]; if (!rooms.has(c)) return c; } return null; }
function send(ws, obj) { if (ws && ws.readyState === 1) { try { ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj)); } catch { /* spojení padlo */ } } }

/** Vzhled hráče při vstupu / znovuzrození: z účtu (jen koupené skiny), bez účtu z hlášení klienta. */
function lookFor(room, pl, msg) {
  const acc = pl.acc;
  if (acc) {
    const t = kouleOf(acc);
    if (msg) {   // klient při vstupu a při znovuzrození říká, jaký trait a barvu zrovna zvolil → uloží se do účtu
      if (K.TRAITS[msg.trait]) t.trait = msg.trait;
      const h = validHue(msg.hue); if (h !== null) t.hue = h;
      dirty();
    }
    return { name: pl.name, trait: t.trait, hue: t.hue, skin: t.skin };
  }
  return { name: pl.name, trait: K.TRAITS[msg && msg.trait] ? msg.trait : 'sprint', hue: validHue(msg && msg.hue) ?? 150, skin: 'shine' };
}

// ------------------------------------------------------------------ místnosti
function newRoom(opts) {
  const code = makeCode(); if (!code) return null;
  const D = K.DIFF[opts.diff] ? opts.diff : 'normal';
  const maxHumans = opts.solo ? 1 : Math.max(2, Math.min(K.MAX_HUMANS, Math.floor(Number(opts.max)) || K.MAX_HUMANS));
  const arena = S.createArena({ pop: K.DIFF[D].pop, skill: K.DIFF[D].skill, maxHumans });
  const room = { code, arena, players: [], nextId: 1, quick: !!opts.quick, solo: !!opts.solo, diff: D, maxHumans };
  rooms.set(code, room); return room;
}
function destroyRoom(room) { rooms.delete(room.code); }
function roomInfo(room) { return { t: 'room', code: room.code, humans: room.players.length, max: room.maxHumans, solo: room.solo, quick: room.quick, diff: room.diff, names: room.players.map((p) => p.name) }; }
function broadcastInfo(room) { const m = JSON.stringify(roomInfo(room)); for (const p of room.players) if (p.connected) send(p.ws, m); }

function addPlayer(room, ws, msg) {
  const ident = identify(msg);
  if (ident && room.players.some((p) => p.acc === ident.acc)) return { err: 'Tenhle účet už v místnosti hraje.' };
  const base = ident && ident.linked ? ident.acc.name : (String(msg.name ?? '').trim() ? msg.name : ident ? ident.acc.name : msg.name);
  let n = cleanName(base); let k = 2;
  while (room.players.some((p) => p.name === n)) n = `${cleanName(base).slice(0, 11)} ${k++}`;
  const pl = { id: 'p' + room.nextId++, name: n, token: crypto.randomBytes(12).toString('hex'), ws, connected: true, acc: ident ? ident.acc : null, owner: null, cs: S.newClient(), dropAt: 0, leftAt: 0 };
  pl.owner = S.addHuman(room.arena, lookFor(room, pl, msg));
  room.players.push(pl);
  bind(ws, room, pl, false);
  return { pl };
}
function bind(ws, room, pl, resumed) {
  if (pl.ws && pl.ws !== ws) { pl.ws.ctx = null; try { pl.ws.close(4000, 'Přihlášení z jiného okna'); } catch { /* nic */ } }
  pl.ws = ws; pl.connected = true; pl.dropAt = 0; ws.ctx = { code: room.code, pid: pl.id };
  pl.cs = S.newClient();
  send(ws, { t: 'joined', code: room.code, token: pl.token, you: pl.owner.id, resumed: !!resumed, max: room.maxHumans, solo: room.solo, quick: room.quick, diff: room.diff });
  broadcastInfo(room);
}
/** Vyplatí coiny za rozehraný život (jen jednou) a zapíše statistiku do účtu. */
function payOut(pl, peak, kills, secs) {
  const o = pl.owner; if (!o || o.paid) return null;
  o.paid = true;
  const reward = K.rewardFor(peak, kills);
  if (!pl.acc) return { reward, coins: 0 };
  const t = kouleOf(pl.acc);
  t.coins = Math.min(1e9, t.coins + reward); t.games++; t.kills = Math.min(1e7, t.kills + kills); if (peak > t.best) t.best = Math.floor(peak);
  pl.acc.lastSeen = now(); dirty();
  return { reward, coins: t.coins };
}
function removePlayer(room, pl) {
  const o = pl.owner;
  if (o && o.alive && !o.paid) payOut(pl, o.peak, o.kills, room.arena.time - o.born);
  S.removeHuman(room.arena, o);
  room.players = room.players.filter((p) => p !== pl);
  if (!room.players.length) return destroyRoom(room);       // prázdná místnost zaniká hned
  broadcastInfo(room);
}
function leave(ws, voluntary) {
  const ctx = ws.ctx; if (!ctx) return; ws.ctx = null;
  const room = rooms.get(ctx.code); if (!room) return;
  const pl = room.players.find((p) => p.id === ctx.pid);
  if (!pl || (pl.ws && pl.ws !== ws)) return;
  pl.ws = null; pl.connected = false;
  if (voluntary) return removePlayer(room, pl);
  S.setTarget(pl.owner, pl.owner.target.x, pl.owner.target.y, 0);     // odpojený hráč stojí a čeká na návrat
  pl.dropAt = now() + DROP_MS;
}

// ------------------------------------------------------------------ smrti a snímky
function onDeath(room, e) {
  const pl = room.players.find((p) => p.owner.id === e.o); if (!pl) return;
  const r = payOut(pl, e.peak, e.kills, e.secs);
  if (pl.ws) send(pl.ws, { t: 'dead', killer: e.kname || '', peak: Math.floor(e.peak), kills: e.kills, secs: Math.floor(e.secs), reward: r ? r.reward : 0, coins: r ? r.coins : 0 });
}
export function tickRoom(room) {
  const a = room.arena;
  S.stepArena(a);
  for (const e of a.ev) if (e.k === 'die' && !e.bot) { try { onDeath(room, e); } catch (err) { console.error('koule: chyba smrti', err); } }
  for (const pl of room.players) {
    if (!pl.connected || !pl.ws || pl.ws.readyState !== 1) continue;
    if (pl.ws.bufferedAmount > 400_000) continue;       // pomalý klient: snímek se přeskočí (stav klienta se tím nemění)
    send(pl.ws, JSON.stringify(S.viewFor(a, pl.owner, pl.cs)));
  }
  S.clearEvents(a);
  const t = now();
  for (const pl of room.players.slice()) if (!pl.connected && pl.dropAt && t >= pl.dropAt) removePlayer(room, pl);
}
let ticker = null;
export function startTicker() {
  if (ticker) return;
  ticker = setInterval(() => { for (const r of [...rooms.values()]) { try { tickRoom(r); } catch (e) { console.error('koule: chyba ticku', e); } } }, K.TICK * 1000);
  ticker.unref();
}
startTicker();
/** Jen pro testy: posune místnost o n tiků hned. */
export function advance(room, n) { for (let i = 0; i < n; i++) tickRoom(room); }

// ------------------------------------------------------------------ zprávy od klientů
function handle(ws, msg) {
  if (msg.t === 'ping') return send(ws, { t: 'pong' });
  if (msg.t === 'create' || msg.t === 'join' || msg.t === 'quick' || msg.t === 'bot') {
    if (ws.ctx) return;
    let room;
    if (msg.t === 'join') {
      room = rooms.get(String(msg.code || '').toUpperCase().trim());
      if (!room) return send(ws, { t: 'err', fatal: true, msg: 'Místnost s tímhle kódem neexistuje.' });
      if (room.solo || room.players.length >= room.maxHumans) return send(ws, { t: 'err', fatal: true, msg: 'Místnost je plná.' });
    } else if (msg.t === 'quick') {
      const ident = identify(msg);
      room = [...rooms.values()].find((r) => r.quick && r.players.length < r.maxHumans && !(ident && r.players.some((p) => p.acc === ident.acc)));
      if (!room) { room = newRoom({ quick: true, diff: 'normal', max: K.MAX_HUMANS }); if (!room) return send(ws, { t: 'err', fatal: true, msg: 'Server je plný, zkus to později.' }); }
    } else if (msg.t === 'bot') {
      room = newRoom({ solo: true, diff: msg.diff });
      if (!room) return send(ws, { t: 'err', fatal: true, msg: 'Server je plný, zkus to později.' });
    } else {
      room = newRoom({ diff: msg.diff, max: msg.max });
      if (!room) return send(ws, { t: 'err', fatal: true, msg: 'Server je plný, zkus to později.' });
    }
    const r = addPlayer(room, ws, msg);
    if (r.err) { if (!room.players.length) destroyRoom(room); return send(ws, { t: 'err', fatal: true, msg: r.err }); }
    return;
  }
  if (msg.t === 'resume') {
    if (ws.ctx) return;
    const room = rooms.get(String(msg.code || '').toUpperCase());
    const pl = room && room.players.find((p) => p.token && p.token === msg.token);
    if (!pl) return send(ws, { t: 'err', fatal: true, gone: true, msg: 'Hra už neexistuje.' });
    return bind(ws, room, pl, true);
  }
  const ctx = ws.ctx; if (!ctx) return;
  const room = rooms.get(ctx.code); if (!room) return;
  const pl = room.players.find((p) => p.id === ctx.pid); if (!pl) return;
  const o = pl.owner, a = room.arena;
  const aim = () => { if (Number.isFinite(msg.x) && Number.isFinite(msg.y)) S.setTarget(o, msg.x, msg.y, o.mag); };
  switch (msg.t) {
    case 'in':
      if (o.alive) S.setTarget(o, msg.x, msg.y, Number.isFinite(msg.m) ? msg.m : 1);
      if (Number.isFinite(msg.z)) pl.cs.z = K.clamp(msg.z, 0.05, 1.5);
      if (Number.isFinite(msg.w)) pl.cs.w = K.clamp(msg.w, 200, 4000);
      if (Number.isFinite(msg.h)) pl.cs.h = K.clamp(msg.h, 200, 4000);
      return;
    case 'split': if (o.alive) { aim(); S.splitOwner(a, o); } return;
    case 'eject': if (o.alive) { aim(); S.ejectMass(a, o); } return;
    case 'abil': if (o.alive) { aim(); S.useAbility(a, o); } return;
    case 'perk': S.choosePerk(a, o, Number(msg.i)); return;
    case 'respawn': if (!o.alive) { S.respawnHuman(a, o, lookFor(room, pl, msg)); pl.cs.full = true; } return;
    case 'leave': return leave(ws, true);
    default:
  }
}

const clients = new Set();
export function handleConnection(ws) {
  clients.add(ws); ws.isAlive = true; ws.ctx = null; ws.bucket = { n: 80, t: now() };
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (data) => {
    const t = now(); ws.bucket.n = Math.min(80, ws.bucket.n + ((t - ws.bucket.t) / 1000) * 40); ws.bucket.t = t;
    if (ws.bucket.n < 1) return; ws.bucket.n -= 1;
    let msg; try { msg = JSON.parse(data.toString()); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;
    try { handle(ws, msg); } catch (e) { console.error('koule: chyba obsluhy', e); }
  });
  ws.on('close', () => { clients.delete(ws); leave(ws, false); });
  ws.on('error', () => {});
}
setInterval(() => { for (const ws of clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; try { ws.ping(); } catch { /* nic */ } } }, 25_000).unref();

export const stats = () => ({ rooms: rooms.size, clients: clients.size, humans: [...rooms.values()].reduce((n, r) => n + r.players.length, 0) });
export { rooms, K, S };
