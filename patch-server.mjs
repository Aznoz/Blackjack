// Přidá Žravé koule do server.js (Render). Spuštění ve složce, kde je server.js:
//     node patch-server.mjs            (nebo: node patch-server.mjs cesta/k/server.js)
// Skript je bezpečný: když nenajde některou kotvu přesně jednou, nezapíše NIC. Dá se pustit i víckrát (už hotové úpravy přeskočí).
// Před zápisem uloží kopii jako server.js.bak-pred-koulemi.
import fs from 'node:fs';
import path from 'node:path';

const file = path.resolve(process.argv[2] || 'server.js');
if (!fs.existsSync(file)) { console.error('Nenalezen soubor ' + file + '\nSpusť skript ve složce se server.js, nebo zadej cestu jako parametr.'); process.exit(1); }
let src = fs.readFileSync(file, 'utf8');
const nl = src.includes('\r\n') ? '\r\n' : '\n';
const fix = (s) => s.replace(/\r?\n/g, nl);

const CLEAN = `function cleanKoule(t) {   // Žravé koule: coiny, nejlepší hmotnost, odehrané hry, sežrané koule, skiny, barva a trait (podrobná kontrola je v koule/koule.js, kouleOf)
  t = t && typeof t === 'object' ? t : {};
  const n = (v, max) => (Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);
  const out = { coins: n(t.coins, 1e9), best: n(t.best, 1e7), games: n(t.games, 1e7), kills: n(t.kills, 1e7) };
  if (Array.isArray(t.owned)) out.owned = [...new Set(t.owned.filter((k) => typeof k === 'string' && /^[a-z]{2,16}$/.test(k)))].slice(0, 40);
  if (typeof t.skin === 'string' && /^[a-z]{2,16}$/.test(t.skin)) out.skin = t.skin;
  if (Number.isFinite(t.hue)) out.hue = ((Math.floor(t.hue) % 360) + 360) % 360;
  if (typeof t.trait === 'string' && /^[a-z]{2,16}$/.test(t.trait)) out.trait = t.trait;
  return out;
}

`;
const API = `if (p.startsWith('/api/koule/') && req.method === 'POST') { // Žravé koule: me (profil), buy / equip (skiny), pref (barva a trait)
      if (!koule) return apiJson(res, 503, { error: 'Server se spouští.' }, cors);
      const r = koule.api(p.slice('/api/koule/'.length), await readJson(req));
      return apiJson(res, r.status, r.json, cors);
    }
    `;
const HEALTH = `if (p === '/koule/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify({ ok: true, ...(koule ? koule.stats() : {}), uptime: Math.round(process.uptime()) }));
  }
  `;
const WSS = `// Žravé koule: /koule = agar.io s traity (složka koule/): online místnosti pro 1–4 hráče, zbytek arény doplňují boti; coiny a skiny se ukládají v účtu
const kouleWss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
let koule = null;
import('./koule/koule.js').then((m) => { m.init({ resolveAccount, markDirty, TOKEN_RE }); koule = m; console.log('Žravé koule: načteno (WebSocket /koule).'); }).catch((e) => console.error('Žravé koule se nenačetly:', e.message));
kouleWss.on('connection', (ws) => { if (!koule) { ws.close(1013, 'Server se spouští, zkus to za chvilku.'); return; } koule.handleConnection(ws); });

`;

// { name, marker (už hotovo), anchor (musí být přesně 1×), apply(src) , optional }
const edits = [
  { name: 'čištění účtu (cleanKoule)', marker: 'function cleanKoule(', anchor: 'function cleanBombic(t) {', to: (a) => fix(CLEAN) + a },
  { name: 'účet: makeAccount', marker: 'koule: cleanKoule(d.koule)', anchor: 'bombic: cleanBombic(d.bombic),', to: (a) => 'koule: cleanKoule(d.koule),' + nl + '    ' + a },
  { name: 'účet: ukládání na disk / Upstash', marker: 'koule: a.koule', anchor: 'bombic: a.bombic,', to: (a) => a + ' koule: a.koule,' },
  { name: 'účet: úklid starých účtů', marker: 'a.koule.games', anchor: '!(a.bombic && a.bombic.xp) &&', to: (a) => a + ' !(a.koule && a.koule.games) &&', optional: true },
  { name: 'HTTP API /api/koule/', marker: "'/api/koule/'", anchor: "if (p.startsWith('/api/bombic/') && req.method === 'POST') {", to: (a) => fix(API) + a },
  { name: 'HTTP /koule/health', marker: "'/koule/health'", anchor: "if (p === '/bombic/health') {", to: (a) => fix(HEALTH) + a },
  { name: 'WebSocket server a načtení modulu', marker: 'const kouleWss', anchor: "server.on('upgrade'", to: (a) => fix(WSS) + a },
  { name: 'WebSocket upgrade /koule', marker: "p === '/koule'", anchor: "const target = p === '/ws' ? wss :", to: (a) => a + " p === '/koule' ? kouleWss :" },
];

const count = (s, sub) => { let n = 0, i = 0; while ((i = s.indexOf(sub, i)) !== -1) { n++; i += sub.length; } return n; };
let out = src, changed = 0, problems = 0;
for (const e of edits) {
  if (out.includes(e.marker)) { console.log('  přeskočeno (už hotovo): ' + e.name); continue; }
  const c = count(out, e.anchor);
  if (c !== 1) {
    if (e.optional) { console.log('  ! volitelné, kotva nalezena ' + c + '×, přeskakuji: ' + e.name); continue; }
    console.error('  CHYBA: kotva pro „' + e.name + '“ nalezena ' + c + '× (čekám 1×): ' + e.anchor); problems++; continue;
  }
  out = out.replace(e.anchor, () => e.to(e.anchor)); changed++;
  console.log('  upraveno: ' + e.name);
}
if (problems) { console.error('\nNic jsem nezapsal. Pošli mi aktuální server.js a upravím skript, nebo vlož úpravy ručně podle README.'); process.exit(2); }
if (!changed) { console.log('\nHotovo: server.js už Žravé koule obsahuje.'); process.exit(0); }
fs.writeFileSync(file + '.bak-pred-koulemi', src);
fs.writeFileSync(file, out);
console.log('\nHotovo. Zálohu najdeš v ' + path.basename(file) + '.bak-pred-koulemi. Nezapomeň nahrát i složku koule/.');
