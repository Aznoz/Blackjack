// ŽRAVÉ KOULE – server: arény (agar.io), zbytek doplní boti. Jméno hráče se bere z účtu. WebSocket obsluhuje hlavní server na cestě /koule. Účty dodává init().
import crypto from 'node:crypto';
import * as K from './shared.js?v=3';
import * as S from './sim.js?v=3';
import { botThink } from './bot.js?v=3';

const MS_TICK = 1000 / K.TPS, IDLE_KICK_MS = 150_000, EMPTY_ARENA_MS = 60_000;
const CODE_CHARS = 'ABCDEFGHJKLMNPRSTUVXYZ';
const arenas = new Map(), clients = new Set();
const now = () => Date.now();
let deps = null;
export function init(d) { deps = d; }

function identify(msg) {
  if (!deps || !msg || typeof msg.token !== 'string' || !deps.TOKEN_RE.test(msg.token)) return null;
  try { return deps.resolveAccount({ token: msg.token, session: typeof msg.session === 'string' ? msg.session : undefined, name: msg.name }); } catch { return null; }
}
/** HTTP: me = kdo jsem (jméno z účtu se ukazuje v menu). */
export function api(action, body) {
  if (action === 'me') { const id = identify(body || {}); return { status: 200, json: id ? { account: true, linked: !!id.linked, name: cleanName(id.acc.name), avatar: id.acc.avatar || null } : { account: false } }; }
  return { status: 404, json: { error: 'Neznámá akce.' } };
}
function cleanName(s) { const t = String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16); return t || 'Hráč'; }
function send(ws, obj) { if (ws && ws.readyState === 1) { try { ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj)); } catch { /* spojení padlo */ } } }
function makeCode() { for (let i = 0; i < 200; i++) { let c = ''; for (let j = 0; j < 4; j++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]; if (!arenas.has(c)) return c; } return null; }

function newArena(priv) {
  const code = makeCode(); if (!code) return null;
  const a = { code, priv: !!priv, w: S.createWorld({ botFn: botThink, target: K.TARGET_POP }), clients: new Set(), emptySince: now() };
  S.fillBots(a.w); arenas.set(code, a); return a;
}
const humansIn = (a) => a.clients.size;
function pickArena(code, priv) {
  if (code) return arenas.get(code) || null;
  if (priv) return newArena(true);
  let best = null; for (const a of arenas.values()) if (!a.priv && humansIn(a) < K.MAX_HUMANS && (!best || humansIn(a) > humansIn(best))) best = a;
  return best || newArena(false);
}
function uniqueName(a, name) { const used = new Set(a.w.players.map((p) => p.name)); if (!used.has(name)) return name; for (let i = 2; i < 30; i++) { const n = (name.slice(0, 13) + ' ' + i); if (!used.has(n)) return n; } return name + crypto.randomInt(100); }

function join(ws, msg) {
  if (ws.ctx) leave(ws);
  const a = pickArena(typeof msg.code === 'string' ? msg.code.toUpperCase().slice(0, 4) : '', !!msg.priv);
  if (!a) return send(ws, { t: 'err', msg: typeof msg.code === 'string' && msg.code ? 'Aréna s tímhle kódem neexistuje.' : 'Server je plný, zkus to za chvíli.' });
  if (humansIn(a) >= K.MAX_HUMANS) return send(ws, { t: 'err', msg: 'Aréna je plná.' });
  const id = identify(msg); const name = uniqueName(a, id ? cleanName(id.acc.name) : 'Host ' + (100 + crypto.randomInt(900)));
  const p = S.addPlayer(a.w, { name, trait: Math.floor(Number(msg.trait)) || 0, bot: 0 });
  a.clients.add(ws); a.emptySince = 0; ws.ctx = { a, p, lastIn: now() }; S.fillBots(a.w);
  send(ws, { t: 'hello', name, code: a.code, priv: a.priv, you: p.id, world: K.WORLD });
}
function leave(ws) {
  const c = ws.ctx; if (!c) return; ws.ctx = null; c.a.clients.delete(ws); S.removePlayer(c.a.w, c.p.id); S.fillBots(c.a.w);
  if (!c.a.clients.size) c.a.emptySince = now();
}
function handle(ws, msg) {
  if (msg.t === 'join') return join(ws, msg);
  if (msg.t === 'ping') return send(ws, { t: 'pong', n: Number(msg.n) || 0 });   // neprodlužuje nečinnost
  const c = ws.ctx; if (!c) return; const { a, p } = c; c.lastIn = now();
  switch (msg.t) {
    case 'in': S.setInput(p, Number(msg.a), Number(msg.p)); if (Number.isFinite(msg.vw) && Number.isFinite(msg.vh)) p.view = [K.clamp(msg.vw, 300, 2600), K.clamp(msg.vh, 200, 1800)]; break;
    case 'sp': S.split(a.w, p, Number.isFinite(msg.a) ? msg.a : undefined); break;
    case 'ej': S.eject(a.w, p, Number.isFinite(msg.a) ? msg.a : undefined); break;
    case 'ab': S.ability(a.w, p); break;
    case 'respawn': if (!p.alive) S.spawn(a.w, p, Math.floor(Number(msg.trait)) || 0); break;
    case 'leave': leave(ws); send(ws, { t: 'left' }); break;
  }
}
export function handleConnection(ws) {
  clients.add(ws); ws.isAlive = true; ws.ctx = null; ws.bucket = { n: 80, t: now() };
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (data) => {
    const t = now(); ws.bucket.n = Math.min(80, ws.bucket.n + ((t - ws.bucket.t) / 1000) * 45); ws.bucket.t = t;
    if (ws.bucket.n < 1) return; ws.bucket.n -= 1;
    let msg; try { msg = JSON.parse(data.toString()); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;
    try { handle(ws, msg); } catch (e) { console.error('koule: chyba obsluhy', e); }
  });
  ws.on('close', () => { clients.delete(ws); leave(ws); });
  ws.on('error', () => {});
}

// ---------------------------------------------------------------- hodiny
let acc = 0, last = now();
function tickAll() {
  const t = now(); acc += Math.min(t - last, 250); last = t;
  while (acc >= MS_TICK) {
    acc -= MS_TICK;
    for (const a of arenas.values()) {
      if (!a.clients.size) continue; S.step(a.w); a.sn = (a.sn || 0) + 1; const full = a.sn % 2 === 0;   // buňky chodí každý tik, jídlo a viry každý druhý
      for (const ws of a.clients) { const c = ws.ctx; if (c) send(ws, S.viewFor(a.w, c.p, full)); } S.clearEvents(a.w);
    }
  }
}
setInterval(tickAll, 15).unref();
setInterval(() => {
  const t = now();
  for (const ws of clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; try { ws.ping(); } catch { /* nic */ } if (ws.ctx && t - ws.ctx.lastIn > IDLE_KICK_MS) { send(ws, { t: 'err', msg: 'Byl jsi dlouho nečinný.' }); leave(ws); } }
  for (const [k, a] of arenas) if (!a.clients.size && a.emptySince && t - a.emptySince > EMPTY_ARENA_MS) arenas.delete(k);
}, 15_000).unref();

export const stats = () => ({ arenas: arenas.size, players: [...arenas.values()].reduce((n, a) => n + a.clients.size, 0), clients: clients.size });
export { arenas, K, S };
