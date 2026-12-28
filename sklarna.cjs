/* Sklárna – klany, chat a žebříčky.
   Připojení ke stávajícímu serveru: na PRVNÍ řádek hlavního souboru serveru přidej
       require('./sklarna.cjs');          (nebo  import './sklarna.cjs';  když server používá import)
   Obslouží jen adresy začínající /sklarna, ostatní požadavky a WebSockety nechá být.
   Ukládá do Upstash (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN). Kontrola: otevři /sklarna v prohlížeči.
   Samostatné spuštění:  node sklarna.cjs                                                              */
'use strict';
const http = require('http'), crypto = require('crypto'), fs = require('fs'), path = require('path');

const PRE = '/sklarna', MAX_MEMBERS = 30, KEEP = 80, EMOTES = 40, FLUSH = +process.env.SKLARNA_FLUSH || 4000;
const env = process.env, U = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL || Object.keys(env).filter(k => /^https:\/\/\S+\.upstash\.io/.test(env[k])).map(k => env[k])[0];
const T = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN || Object.keys(env).filter(k => /(UPSTASH|REDIS)/i.test(k) && /TOKEN/i.test(k) && !/READ_?ONLY/i.test(k)).map(k => env[k])[0];
/* týdenní závod o hvězdičky: první začíná 28. 12. 2026 v 17:37 našeho času, každý trvá 7 dní */
const PACE = +env.SKLARNA_PACE || 12000, EV0 = Date.parse(env.SKLARNA_EVENT_START || '2026-12-28T16:37:00Z'), EVL = +env.SKLARNA_EVENT_LEN || 7 * 864e5;
const evId = () => Date.now() < EV0 ? 0 : Math.floor((Date.now() - EV0) / EVL) + 1, evt = () => { const i = evId(); return { id: i, from: EV0 + Math.max(0, i - 1) * EVL, to: i ? EV0 + i * EVL : EV0, start: EV0, len: EVL }; };
const FILE = env.SKLARNA_FILE || path.join(__dirname, 'sklarna-data.json'), cloud = !!(U && T);

/* ---------- úložiště: vše v paměti, změny se dávkově zapisují ---------- */
const users = new Map(), clans = new Map(), chats = new Map(), meta = new Map(), names = new Map();
const dirty = { u: new Set(), c: new Set(), m: new Set(), x: new Set() };
let ready = false, loading = null, running = null;
async function redis(cmds) {
  const r = await fetch(U.replace(/\/$/, '') + '/pipeline', { method: 'POST', headers: { Authorization: 'Bearer ' + T }, body: JSON.stringify(cmds), signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('Upstash ' + r.status);
  const j = await r.json(); for (const q of j) if (q.error) throw new Error('Upstash: ' + q.error);
  return j.map(q => q.result);
}
const pairs = a => { const o = []; for (let i = 0; i < (a || []).length; i += 2) o.push([a[i], JSON.parse(a[i + 1])]); return o; };
function load() {
  if (ready) return Promise.resolve();
  return loading || (loading = (async () => {
    let d = { u: [], c: [], m: [], x: [] };
    if (cloud) { const [u, c, m, x] = await redis([['HGETALL', 'sklarna:u'], ['HGETALL', 'sklarna:c'], ['HGETALL', 'sklarna:m'], ['HGETALL', 'sklarna:x']]); d = { u: pairs(u), c: pairs(c), m: pairs(m), x: pairs(x) }; }
    else { try { d = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
    d.u.forEach(([k, v]) => users.set(k, v)); d.c.forEach(([k, v]) => { clans.set(k, v); names.set(norm(v.name), k); }); d.m.forEach(([k, v]) => chats.set(k, v)); (d.x || []).forEach(([k, v]) => meta.set(k, v));
    ready = true;
    console.log(`[sklarna] načteno: ${users.size} hráčů, ${clans.size} klanů, úložiště: ${cloud ? 'Upstash' : 'soubor (na Renderu se po restartu smaže!)'}`);
  })().finally(() => { loading = null; }));
}
/* počká na rozběhnutý zápis a pak uloží i zbytek – při vypínání se tak nic neztratí */
async function flush() {
  while (running) await running;
  if (!ready || !(dirty.u.size + dirty.c.size + dirty.m.size + dirty.x.size)) return;
  running = write().finally(() => { running = null; }); return running;
}
async function write() {
  const take = {}; for (const k in dirty) { take[k] = [...dirty[k]]; dirty[k].clear(); }
  try {
    if (cloud) {
      const cmds = []; for (const [k, map] of [['u', users], ['c', clans], ['m', chats], ['x', meta]]) {
        const set = [], del = []; for (const id of take[k]) map.has(id) ? set.push(id, JSON.stringify(map.get(id))) : del.push(id);
        for (let i = 0; i < set.length; i += 100) cmds.push(['HSET', 'sklarna:' + k, ...set.slice(i, i + 100)]); if (del.length) cmds.push(['HDEL', 'sklarna:' + k, ...del]);
      }
      await redis(cmds);
    } else { fs.writeFileSync(FILE + '.tmp', JSON.stringify({ u: [...users], c: [...clans], m: [...chats], x: [...meta] })); fs.renameSync(FILE + '.tmp', FILE); }
  } catch (e) { for (const k in take) take[k].forEach(x => dirty[k].add(x)); console.error('[sklarna] zápis se nepovedl, zkusím znovu:', e.message); }
}
setInterval(() => { if (!running) flush(); }, FLUSH).unref();
let ending = false;
process.on('SIGTERM', () => { if (ending) return; ending = true; flush().finally(() => { if (process.listenerCount('SIGTERM') <= 1) process.exit(0); }); });

/* ---------- pomůcky ---------- */
const E = (m, code) => Object.assign(new Error(m), { user: true, code });
const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]/gu, '');
const clean = (s, n) => [...String(s === undefined || s === null ? '' : s).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').replace(/\p{M}{3,}/gu, '').replace(/\s+/g, ' ').trim()].slice(0, n).join('');
const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const uid = n => crypto.randomBytes(n).toString('base64url');
const int = (v, a, b) => { v = Math.floor(+v); return v >= a && v <= b ? v : a; };
const BAD = ['kurv', 'pica', 'pico', 'picus', 'kokot', 'curak', 'mrdk', 'mrdat', 'zmrd', 'jebat', 'jebu', 'jeban', 'debil', 'buzer', 'hovno', 'sracka', 'negr', 'nigger', 'nigga', 'fuck', 'cunt', 'bitch', 'faggot', 'hitler', 'porno'];
const flat = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[@4]/g, 'a').replace(/3/g, 'e').replace(/[1!]/g, 'i').replace(/0/g, 'o');
const rude = s => { const f = flat(s).replace(/[^a-z]/g, ''); return BAD.some(b => f.includes(b)); };
const censor = s => s.split(' ').map(w => rude(w) ? '*'.repeat([...w].length) : w).join(' ').replace(/(https?:\/\/|www\.)\S+|\b[\w-]+\.(com|cz|sk|net|org|io|gg|ru|xyz|info|eu)\b\S*/gi, '[odkaz]');
const hits = new Map();
function limit(key, max, sec) { const t = Date.now(); let h = hits.get(key); if (!h || t > h.t) hits.set(key, h = { n: 0, t: t + sec * 1000 }); if (++h.n > max) throw E('Moc rychle. Zkus to za chvilku.', 'slow'); }
setInterval(() => { const t = Date.now(); for (const [k, h] of hits) if (t > h.t) hits.delete(k); }, 60000).unref();

const stars = u => u.st || 0, weekly = u => u.ev && u.ev === evId() ? u.es || 0 : 0;       // hvězdičky celkem / v tomhle závodě
const pubU = u => ({ id: u.id, name: u.name, av: u.av, lvl: u.lvl, sc: stars(u), wk: weekly(u) });
const mem = c => c.members.map(i => users.get(i)).filter(Boolean);
const pubC = c => { const m = mem(c); return { id: c.id, name: c.name, motto: c.motto, em: c.em, n: c.members.length, max: MAX_MEMBERS, sc: m.reduce((a, u) => a + stars(u), 0), wk: m.reduce((a, u) => a + weekly(u), 0) }; };
const last = cid => { const m = chats.get(cid); return m && m.length ? m[m.length - 1].n : 0; };
const save = (k, id) => dirty[k].add(id);

/* ---------- chat s dlouhým dotazem (zpráva dorazí hned) ---------- */
const waiting = new Map();
function wake(cid) { const w = waiting.get(cid); if (w) { waiting.delete(cid); w.forEach(f => f()); } }
function post(cid, msg) {
  const m = chats.get(cid) || []; const c = clans.get(cid); c.seq = (c.seq || 0) + 1; msg.n = c.seq; msg.t = Date.now(); m.push(msg);
  while (m.length > KEEP) m.shift(); chats.set(cid, m); save('m', cid); save('c', cid); wake(cid); return msg;
}
function leave(u, why) {
  const c = clans.get(u.clan); u.clan = null; save('u', u.id); if (!c) return;
  c.members = c.members.filter(i => i !== u.id); save('c', c.id);
  if (!c.members.length) { clans.delete(c.id); names.delete(norm(c.name)); chats.delete(c.id); save('m', c.id); wake(c.id); return; }
  if (c.leader === u.id) c.leader = mem(c).sort((a, b) => stars(b) - stars(a))[0].id;
  post(c.id, { sys: why || 'leave', name: u.name });
}
const mine = u => { const c = u.clan && clans.get(u.clan); if (!c) throw E('Nejsi v žádném klanu.', 'noclan'); return c; };
const boss = (u, c) => { if (c.leader !== u.id) throw E('Tohle může jen vedoucí klanu.'); };
const sync = (u, q) => {
  if (q.name !== undefined) { const n = clean(q.name, 14); if (n && n !== u.name) { limit('nm' + u.id, 5, 600); u.name = rude(n) ? 'Hráč' : n; save('u', u.id); } }
  if (q.av !== undefined && int(q.av, 0, EMOTES) !== u.av) { u.av = int(q.av, 0, EMOTES); save('u', u.id); }
  if (q.lvl !== undefined) {
    const l = int(q.lvl, 1, 100000), s = int(q.st, 0, l * 3), cur = evId();                  // víc než 3 hvězdičky za úroveň mít nejde
    if (l > u.lvl) {
      const c = clans.get(u.clan); if (c && Math.floor((l - 1) / 10) > Math.floor((u.lvl - 1) / 10)) post(c.id, { sys: 'level', name: u.name, x: Math.floor((l - 1) / 10) * 10 });
      u.lvl = l; save('u', u.id);
    }
    if (s > stars(u)) { u.st = s; save('u', u.id); }
    if (cur && +q.ev === cur) {
      const e = Math.min(int(q.es, 0, l * 3), Math.floor((Date.now() - (EV0 + (cur - 1) * EVL)) / PACE) * 3 + 3);   // rychleji se hrát nedá
      if (u.ev !== cur) { u.ev = cur; u.es = 0; u.ea = 0; }
      if (e > u.es) { u.es = e; u.ea = Date.now(); save('u', u.id); }
    }
  }
};
/* vyhodnocení skončených závodů: tři místa, odměna čeká u hráče, dokud si ji nevyzvedne */
const race = l => l.sort((a, b) => b.es - a.es || a.ea - b.ea || (a.id < b.id ? -1 : 1));
function close() {
  if (!ready) return; const cur = evId(), m = meta.get('ev') || { done: 0, last: null }; if (cur - 1 <= m.done) return;
  const by = new Map(); for (const u of users.values()) if (u.ev > m.done && u.ev < cur && u.es > 0) { if (!by.has(u.ev)) by.set(u.ev, []); by.get(u.ev).push(u); }
  for (const id of [...by.keys()].sort((a, b) => a - b)) {
    const top = race(by.get(id)).slice(0, 3); m.last = { id, top: top.map(u => ({ id: u.id, name: u.name, av: u.av, es: u.es })) };
    top.forEach((u, i) => { u.rw = (u.rw || []).concat({ ev: id, place: i + 1, es: u.es }).slice(-10); save('u', u.id); if (u.clan && clans.has(u.clan)) post(u.clan, { sys: 'win', name: u.name, x: i + 1 }); });
    console.log('[sklarna] závod', id, 'vyhráli', top.map(u => u.name + ' ' + u.es).join(', '));
  }
  m.done = cur - 1; meta.set('ev', m); save('x', 'ev');
}
setInterval(close, 5000).unref();
const me = u => { const c = u.clan && clans.get(u.clan), w = weekly(u); return { now: Date.now(), evt: evt(), pos: w ? 1 + [...users.values()].filter(x => x !== u && weekly(x) && (x.es > w || x.es === w && x.ea < u.ea)).length : 0, rw: u.rw || [], me: pubU(u), clan: c ? Object.assign(pubC(c), { leader: c.leader, by: c.by, last: last(c.id) }) : null }; };
const rank = (list, k) => list.sort((a, b) => b[k] - a[k] || b.sc - a.sc || (a.id < b.id ? -1 : 1));

const open = {
  register(q, ip) {
    limit('rg' + ip, 12, 3600); const n = clean(q.name, 14) || 'Hráč', t = uid(24), id = uid(8);
    const u = { id, th: hash(t), name: rude(n) ? 'Hráč' : n, av: int(q.av, 0, EMOTES), lvl: 1, st: 0, ev: 0, es: 0, ea: 0, clan: null, at: Date.now() };
    users.set(id, u); save('u', id); sync(u, { lvl: q.lvl, st: q.st, ev: q.ev, es: q.es }); return Object.assign({ id, t }, me(u));
  }
};
const api = {
  sync(u, q) { sync(u, q); return me(u); },
  clans(u, q) {
    const s = norm(clean(q.q, 18)); let l = [...clans.values()]; if (s) l = l.filter(c => norm(c.name).includes(s));
    l = l.map(pubC); return { list: rank(l, 'wk').sort((a, b) => (a.n >= a.max) - (b.n >= b.max)).slice(0, 40) };
  },
  create(u, q) {
    if (u.clan) throw E('Už v klanu jsi.'); limit('cr' + u.id, 6, 3600);
    const name = clean(q.name, 18), key = norm(name); if ([...key].length < 3) throw E('Název musí mít aspoň 3 znaky.');
    if (rude(name)) throw E('Zkus slušnější název.'); if (names.has(key)) throw E('Klan s tímhle názvem už existuje.');
    const em = Array.isArray(q.em) ? [int(q.em[0], 0, 5), int(q.em[1], 0, 7)] : [0, 0];
    const c = { id: uid(6), name, motto: censor(clean(q.motto, 60)), em, leader: u.id, by: u.id, members: [u.id], seq: 0, at: Date.now() };
    clans.set(c.id, c); names.set(key, c.id); u.clan = c.id; save('u', u.id); post(c.id, { sys: 'create', name: u.name }); return me(u);
  },
  join(u, q) {
    if (u.clan) throw E('Už v klanu jsi.'); limit('jn' + u.id, 12, 600); const c = clans.get(String(q.clan)); if (!c) throw E('Tenhle klan už neexistuje.');
    if ((c.ban || []).includes(u.id)) throw E('Z tohohle klanu tě vedoucí vyřadil.'); if (c.members.length >= MAX_MEMBERS) throw E('Klan je plný.');
    c.members.push(u.id); u.clan = c.id; save('c', c.id); save('u', u.id); post(c.id, { sys: 'join', name: u.name }); return me(u);
  },
  leave(u) { mine(u); leave(u); return me(u); },
  kick(u, q) { const c = mine(u); boss(u, c); const v = users.get(String(q.who)); if (!v || v.clan !== c.id || v.id === u.id) throw E('Tenhle hráč v klanu není.'); c.ban = (c.ban || []).concat(v.id).slice(-50); leave(v, 'kick'); return api.members(u); },
  members(u) { const c = mine(u); return Object.assign(me(u), { list: rank(mem(c).map(pubU), 'sc') }); },
  send(u, q) {
    const c = mine(u); limit('ms' + u.id, 6, 8); limit('mh' + u.id, 60, 300);
    const m = { u: u.id, name: u.name, av: u.av };
    if (q.e !== undefined && q.e !== null) m.e = int(q.e, 0, EMOTES); else { m.x = censor(clean(q.x, 160)); if (!m.x) throw E('Prázdná zpráva.'); }
    post(c.id, m); return { ok: 1 };
  },
  async poll(u, q, req) {
    const c = mine(u), since = int(q.since, 0, 1e12), rev = int(q.rev, 0, 1e12), cid = c.id;
    const out = () => { if (u.clan !== cid) throw E('Nejsi v žádném klanu.', 'noclan'); const k = clans.get(cid); return { msgs: (chats.get(cid) || []).filter(m => m.n > since), last: last(cid), rev: k.rev || 0, gone: (k.rev || 0) !== rev ? k.gone || [] : [] }; };
    if (last(cid) > since || (c.rev || 0) !== rev || q.now) return out();
    await new Promise(r => { const set = waiting.get(cid) || new Set(); waiting.set(cid, set); const done = () => { clearTimeout(t); set.delete(done); r(); }, t = setTimeout(done, 22000); set.add(done); req.on('close', done); });
    return out();
  },
  del(u, q) { const c = mine(u), m = chats.get(c.id) || [], i = m.findIndex(k => k.n === +q.n); if (i < 0) return { ok: 1 }; if (m[i].u !== u.id) boss(u, c); m.splice(i, 1); c.gone = (c.gone || []).concat(+q.n).slice(-40); c.rev = (c.rev || 0) + 1; save('m', c.id); save('c', c.id); wake(c.id); return { ok: 1 }; },
  report(u, q) { const c = mine(u), m = (chats.get(c.id) || []).find(k => k.n === +q.n); limit('rp' + u.id, 10, 3600); if (m && m.u) { const line = { kdy: new Date().toISOString(), klan: c.name, autor: m.name, autorId: m.u, zprava: m.x || 'emot ' + m.e, nahlasil: u.name }; console.log('[sklarna] NAHLÁŠENO', JSON.stringify(line)); if (cloud) redis([['LPUSH', 'sklarna:reports', JSON.stringify(line)], ['LTRIM', 'sklarna:reports', 0, 199]]).catch(() => {}); } return { ok: 1 }; },
  event(u) { const l = race([...users.values()].filter(weekly)), i = l.indexOf(u), m = meta.get('ev'); return Object.assign(me(u), { list: l.slice(0, 50).map(pubU), pos: i + 1, own: pubU(u), last: m && m.last, count: l.length }); },
  claim(u, q) { u.rw = (u.rw || []).filter(r => r.ev !== +q.ev); save('u', u.id); return { ok: 1 }; },
  top(u, q) {
    const k = q.k === 'wk' ? 'wk' : 'sc', cl = q.w === 'clans', all = rank(cl ? [...clans.values()].map(pubC) : [...users.values()].filter(x => stars(x) > 0 || x.id === u.id).map(pubU), k), id = cl ? u.clan : u.id, i = all.findIndex(x => x.id === id);
    return { list: all.slice(0, 50), pos: i + 1, own: i >= 0 ? all[i] : null };
  },
  erase(u) { if (u.clan) leave(u); for (const [cid, m] of chats) if (m.some(k => k.u === u.id)) { chats.set(cid, m.filter(k => k.u !== u.id)); save('m', cid); } const m = meta.get('ev'); if (m && m.last && m.last.top.some(k => k.id === u.id)) { m.last.top = m.last.top.filter(k => k.id !== u.id); save('x', 'ev'); } users.delete(u.id); save('u', u.id); return { ok: 1 }; }
};

/* ---------- HTTP ---------- */
function handle(req, res) {
  const p = (req.url || '').split('?')[0].replace(/\/+$/, ''); if (p !== PRE && p !== PRE + '/api') return false;
  const send = (code, o) => { if (res.writableEnded || res.destroyed) return; res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
  if (req.method === 'OPTIONS') { send(200, {}); return true; }
  if (req.method === 'GET') { load().then(() => send(200, { ok: true, hra: 'Sklárna', hracu: users.size, klanu: clans.size, zavod: evId() ? { cislo: evId(), konci: new Date(evt().to).toISOString() } : { zacina: new Date(EV0).toISOString() }, uloziste: cloud ? 'Upstash' : 'jen soubor - po restartu se smaže, nastav UPSTASH_REDIS_REST_URL a UPSTASH_REDIS_REST_TOKEN' }), e => send(503, { ok: false, chyba: e.message })); return true; }
  if (req.method !== 'POST') { send(405, { err: 'POST' }); return true; }
  let b = '', over = false; req.setEncoding('utf8');
  req.on('data', d => { if (over) return; b += d; if (b.length > 4096) { over = true; send(413, { err: 'Moc dlouhé.' }); } });
  req.on('end', async () => {
    if (over) return;
    try {
      let q; try { q = JSON.parse(b); } catch (e) { q = null; } if (!q || typeof q !== 'object') throw E('Neplatný požadavek.');
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(); limit('ip' + ip, 240, 60);
      try { await load(); } catch (e) { console.error('[sklarna] načtení:', e.message); return send(503, { err: 'Server teď nemá spojení s databází.' }); }
      close();
      if (Object.hasOwn(open, q.a)) return send(200, open[q.a](q, ip));
      const u = users.get(String(q.id)); if (!u || typeof q.t !== 'string' || !crypto.timingSafeEqual(Buffer.from(hash(q.t)), Buffer.from(u.th))) throw E('Neznámý hráč.', 'auth');
      if (!Object.hasOwn(api, q.a)) throw E('Neznámý požadavek.');
      send(200, await api[q.a](u, q, res));
    } catch (e) { if (e.user) send(200, { err: e.message, code: e.code }); else { console.error('[sklarna]', e); send(500, { err: 'Chyba serveru.' }); } }
  });
  return true;
}
/* zachytí jen /sklarna na jakémkoli http serveru v tomhle procesu */
const emit = http.Server.prototype.emit;
if (!http.Server.prototype.__sklarna) { http.Server.prototype.__sklarna = true; http.Server.prototype.emit = function (ev, req, res) { if (ev === 'request' && handle(req, res)) return true; return emit.apply(this, arguments); }; }
if (require.main === module) http.createServer((q, r) => { r.writeHead(404); r.end(); }).listen(env.PORT || 3000, () => console.log('[sklarna] běží na portu ' + (env.PORT || 3000)));
module.exports = { handle, flush, censor };
