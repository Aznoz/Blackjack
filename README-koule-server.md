# Žravé koule – serverová část (GitHub / Render)

Nová hra **Žravé koule** (agar.io s traity) běží na stejném serveru jako ostatní hry, na cestě `/koule`.
Servíruje simulaci pro 1–4 lidi v jedné aréně, zbytek hráčů doplňují boti (lehká 19, střední 25, těžká 31 koulí celkem).
Coiny, skiny, barva a trait se ukládají do účtu (Upstash) stejně jako u Bombicu. **Žádné nové proměnné prostředí nejsou potřeba.**

## Co nahrát na GitHub
1. Složku **`koule/`** (4 soubory: `package.json`, `shared.js`, `sim.js`, `koule.js`) vedle `server.js` – tedy do kořene repozitáře, stejně jako je tam `bombic/`.
2. Upravený **`server.js`** – viz dále (dvě možnosti).

> Důležité: tvoje záloha, ze které jsem vycházel, je stará a neobsahuje hry Železné pěsti ani Tma. Proto ti **neposílám celý nový `server.js`** (přepsal by tyhle hry v ostatních hrách). Místo toho se do tvého aktuálního `server.js` přidá jen to, co koule potřebují.

## Možnost A – skript (doporučuji, 10 vteřin)
Potřebuješ Node.js (stejný, co máš na počítači). Stáhni si aktuální `server.js` z GitHubu do nějaké složky, ulož sem `patch-server.mjs` a ve složce spusť:

```
node patch-server.mjs
```

Skript upraví `server.js` na místě (zálohu uloží jako `server.js.bak-pred-koulemi`). Když nenajde některé místo přesně jednou, **nezapíše nic** a napíše proč. Jde pustit i víckrát. Upravený `server.js` pak nahraj na GitHub spolu se složkou `koule/`.

## Možnost B – ručně (kopírování v editoru na GitHubu)
V `server.js` udělej těchto 8 vložení. Vždy najdi uvedený řádek a vlož text podle popisu.

**1) Čištění účtu** – těsně PŘED řádek `function cleanBombic(t) {` vlož:
```js
function cleanKoule(t) {   // Žravé koule
  t = t && typeof t === 'object' ? t : {};
  const n = (v, max) => (Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);
  const out = { coins: n(t.coins, 1e9), best: n(t.best, 1e7), games: n(t.games, 1e7), kills: n(t.kills, 1e7) };
  if (Array.isArray(t.owned)) out.owned = [...new Set(t.owned.filter((k) => typeof k === 'string' && /^[a-z]{2,16}$/.test(k)))].slice(0, 40);
  if (typeof t.skin === 'string' && /^[a-z]{2,16}$/.test(t.skin)) out.skin = t.skin;
  if (Number.isFinite(t.hue)) out.hue = ((Math.floor(t.hue) % 360) + 360) % 360;
  if (typeof t.trait === 'string' && /^[a-z]{2,16}$/.test(t.trait)) out.trait = t.trait;
  return out;
}

```
**2) Účet (makeAccount)** – těsně PŘED řádek `bombic: cleanBombic(d.bombic),` vlož řádek:
```js
    koule: cleanKoule(d.koule),
```
**3) Ukládání účtu** – v řádku s `out[k] = { name: a.name, …` najdi `bombic: a.bombic,` a hned za to připiš ` koule: a.koule,`.

**4) Úklid starých účtů (volitelné)** – v dlouhé podmínce s `!(a.bombic && a.bombic.xp) &&` připiš za to ` !(a.koule && a.koule.games) &&`.

**5) HTTP API** – těsně PŘED řádek `if (p.startsWith('/api/bombic/') && req.method === 'POST') {` vlož:
```js
    if (p.startsWith('/api/koule/') && req.method === 'POST') { // Žravé koule: me, buy, equip, pref
      if (!koule) return apiJson(res, 503, { error: 'Server se spouští.' }, cors);
      const r = koule.api(p.slice('/api/koule/'.length), await readJson(req));
      return apiJson(res, r.status, r.json, cors);
    }
```
**6) Health** – těsně PŘED řádek `if (p === '/bombic/health') {` vlož:
```js
  if (p === '/koule/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify({ ok: true, ...(koule ? koule.stats() : {}), uptime: Math.round(process.uptime()) }));
  }
```
**7) WebSocket + načtení modulu** – těsně PŘED řádek `server.on('upgrade', …` vlož:
```js
// Žravé koule: /koule
const kouleWss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
let koule = null;
import('./koule/koule.js').then((m) => { m.init({ resolveAccount, markDirty, TOKEN_RE }); koule = m; console.log('Žravé koule: načteno (WebSocket /koule).'); }).catch((e) => console.error('Žravé koule se nenačetly:', e.message));
kouleWss.on('connection', (ws) => { if (!koule) { ws.close(1013, 'Server se spouští, zkus to za chvilku.'); return; } koule.handleConnection(ws); });

```
**8) Upgrade** – v řádku `const target = p === '/ws' ? wss : …` vlož hned za `p === '/ws' ? wss :` text ` p === '/koule' ? kouleWss :`.

## Jak poznáš, že běží
Po nasazení na Renderu v logu uvidíš `Žravé koule: načteno (WebSocket /koule).` a adresa `https://blackjack-9fvu.onrender.com/koule/health` vrátí `{"ok":true,…}`.

## Co jsem ověřil
- Simulace: 10 minut hry se 31 koulemi – žádné NaN, stabilní počet kuliček/virů, ~1,2 ms na tik, ~17 KB/s na hráče.
- Server end-to-end (vlastní testy přes WebSocket): hra proti botům, místnost na kód, plná místnost, připojení po výpadku, výplata coinů, koupě skinů, uložení účtu.
- Skutečný `server.js` z tvé zálohy s přidanými úpravami: načte modul, `/koule/health` a `/api/koule/me` odpovídají, účet přežije restart (trait, barva, coiny).
- Boti: upravené vyhýbání se stěnám a rohům (dřív umírali hlavně při útěku u okraje).
