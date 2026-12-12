// ŽELEZNÉ PĚSTI – klient: menu s výběrem bojovníka, obchod se skiny, čekárna a samotný souboj na canvasu. Souboj online počítá server (sim.js), prohlížeč jen posílá stisknutá
// tlačítka a vykresluje snímky; trénink běží celý tady (stejná simulace i bot). Ovládání: klávesnice nebo dotyková tlačítka přes hru.
import * as K from './shared.js?v=1';
import * as S from './sim.js?v=1';
import { Bot } from './bot.js?v=1';
import * as A from './art.js?v=1';
import { createMusic } from './music.js?v=1';
const { CHARS, SKINS, BTN, ST, MOVES, TPS } = K;

const CFG = window.FIGHT_CONFIG || {};
const $ = (id) => document.getElementById(id);
const LS = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* nic */ } }, del(k) { try { localStorage.removeItem(k); } catch (e) { /* nic */ } } };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const API = String(CFG.SERVER_URL || '').replace(/^wss:/, 'https:').replace(/^ws:/, 'http:').replace(/\/fight\/?$/, '');
const TOUCH = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;
const VIEW_H = 500, GROUND = 420, DELAY = 70;
const SPECIAL_KEYS = [['S', 'S'], ['dS', '↓ + S'], ['fS', '→ + S (50 % metru)']];
const svgI = { speaker: (off) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9.5h4l5-4v13l-5-4H3z" fill="currentColor"/>${off ? '<path d="M15.5 9l6 6m0-6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' : '<path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>'}</svg>`, note: (off) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l10-2v12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><circle cx="6.5" cy="18" r="3" fill="currentColor"/><circle cx="16.5" cy="16" r="3" fill="currentColor"/>${off ? '<path d="M3 3l18 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>' : ''}</svg>`, pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>', full: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' };

// ------------------------------------------------------------------ identita
let memToken = null;
function getToken() {
  let t = null;
  try { t = JSON.parse(LS.get('bj_token')); } catch (e) { t = LS.get('bj_token'); }
  t = t || memToken;
  if (!t || !/^[A-Za-z0-9_-]{20,64}$/.test(t)) {
    const b = new Uint8Array(24); crypto.getRandomValues(b);
    t = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    LS.set('bj_token', JSON.stringify(t)); memToken = t;
  }
  return t;
}
function getSession() { let x = LS.get('portal_session'); try { x = JSON.parse(x); } catch (e) { /* surový řetězec */ } return typeof x === 'string' ? x : undefined; }
const ident = () => ({ token: getToken(), session: getSession() });
let prof = null;
const myName = () => { const el = $('name'); const v = el && !el.closest('[hidden]') ? el.value.trim() : ''; return v || (prof && prof.name) || LS.get('fight_name') || undefined; };
async function call(action, body) {
  const r = await fetch(API + '/api/fight/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...ident(), ...body }), signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Chyba ' + r.status); return j;
}
function toast(msg, ms = 3200) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, ms); }

// ------------------------------------------------------------------ zvuk (syntetický)
let ac = null, noiseBuf = null, muted = LS.get('fight_mute') === '1';
function audio() { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } } if (ac.state === 'suspended') ac.resume(); return ac; }
function tone(freq, dur, type = 'triangle', vol = 0.08, slide = 0, delay = 0) {
  if (muted) return; const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain(), t0 = a.currentTime + delay; o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(25, freq + slide), t0 + dur);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); o.connect(g).connect(a.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
function noise(dur, vol, f0, f1, type = 'lowpass', delay = 0) {
  if (muted) return; const a = audio(); if (!a) return;
  if (!noiseBuf) { noiseBuf = a.createBuffer(1, a.sampleRate, a.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = a.createBufferSource(); s.buffer = noiseBuf; s.loop = true; const f = a.createBiquadFilter(); f.type = type; const t0 = a.currentTime + delay; f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(60, f1), t0 + dur);
  const g = a.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); s.connect(f).connect(g).connect(a.destination); s.start(t0); s.stop(t0 + dur + 0.05);
}
const sfx = {
  whoosh() { noise(0.12, 0.05, 2200, 500, 'bandpass'); },
  hit(heavy) { noise(0.09, heavy ? 0.28 : 0.2, 3000, 300); tone(heavy ? 110 : 160, heavy ? 0.2 : 0.12, 'square', heavy ? 0.16 : 0.1, -70); },
  block() { tone(900, 0.07, 'square', 0.05, -300); noise(0.05, 0.08, 4000, 1500, 'highpass'); },
  jump() { noise(0.1, 0.035, 1200, 600, 'bandpass'); },
  land() { noise(0.08, 0.06, 500, 150); },
  down() { noise(0.2, 0.22, 600, 80); tone(70, 0.25, 'sine', 0.18, -30); },
  proj(k) { if (k === 3) { noise(0.5, 0.12, 6000, 600, 'bandpass'); tone(300, 0.5, 'sawtooth', 0.06, 700); } else if (k === 4) { noise(0.3, 0.1, 1800, 400, 'bandpass'); tone(200, 0.3, 'sawtooth', 0.05, 500); } else tone(700, 0.18, 'triangle', 0.06, k === 0 ? 800 : -300); },
  ko() { noise(0.7, 0.3, 900, 60); tone(80, 0.8, 'sine', 0.3, -50); tone(520, 0.5, 'sawtooth', 0.06, -380, 0.05); },
  bell() { tone(660, 0.5, 'sine', 0.1); tone(990, 0.5, 'sine', 0.05); },
  fight() { tone(196, 0.35, 'sawtooth', 0.12); tone(293, 0.35, 'sawtooth', 0.1, 0, 0.12); noise(0.25, 0.1, 3000, 300); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.28, 'square', 0.07, 0, i * 0.12)); },
  lose() { [330, 262, 196].forEach((f, i) => tone(f, 0.36, 'triangle', 0.09, 0, i * 0.18)); },
  coin() { tone(988, 0.08, 'square', 0.05); tone(1319, 0.2, 'square', 0.05, 0, 0.07); },
};
const music = createMusic(); let musicOn = LS.get('fight_music') !== '0';
function refreshAudioBtns() { $('muteBtn').innerHTML = svgI.speaker(muted); $('musicBtn').innerHTML = svgI.note(!musicOn); $('pauseBtn').innerHTML = svgI.pause; $('fsBtn').innerHTML = svgI.full; $('muteBtn').setAttribute('aria-pressed', String(!muted)); $('musicBtn').setAttribute('aria-pressed', String(musicOn)); }
function applyMusic() { if (musicOn && !document.hidden) music.start(screenName === 'game' ? 'fight' : 'menu'); else music.stop(); if (musicOn) music.setMode(screenName === 'game' ? 'fight' : 'menu'); }
$('muteBtn').onclick = () => { muted = !muted; LS.set('fight_mute', muted ? '1' : '0'); refreshAudioBtns(); if (!muted) sfx.coin(); };
$('musicBtn').onclick = () => { musicOn = !musicOn; LS.set('fight_music', musicOn ? '1' : '0'); refreshAudioBtns(); applyMusic(); };
addEventListener('pointerdown', () => { audio(); if (musicOn && !music.playing && !document.hidden) applyMusic(); }, { once: false });
document.addEventListener('visibilitychange', () => { if (document.hidden) { music.stop(); releaseInputs(); } else if (musicOn) applyMusic(); });

// ------------------------------------------------------------------ obrazovky
let screenName = 'menu';
function show(name) {
  screenName = name;
  for (const id of ['menu', 'lobby', 'game']) $(id).hidden = id !== name;
  if (name !== 'game') { for (const id of ['result', 'pause', 'conn', 'rotate']) $(id).hidden = true; }
  applyMusic(); layout(); updateRotate();
}
function modal(id, on) { $(id).hidden = !on; }
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => { b.closest('.modal').hidden = true; }; });
document.querySelectorAll('.modal').forEach((m) => { m.addEventListener('pointerdown', (e) => { if (e.target === m) m.hidden = true; }); });
function tryFullscreen() {
  if (!TOUCH) return;
  try { const el = document.documentElement; if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); } catch (e) { /* nic */ }
  try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* nic */ }
}
if (document.fullscreenEnabled) { $('fsBtn').hidden = false; $('fsBtn').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); }; }
function updateRotate() { $('rotate').hidden = !(screenName === 'game' && TOUCH && innerHeight > innerWidth); }

// ------------------------------------------------------------------ postavy, skiny
const skinColors = (skinId) => { const s = K.skinOf(skinId); return s ? s.c : SKINS.kai[0].c; };
const eqSkin = (charId) => (prof && prof.fight && prof.fight.eq && prof.fight.eq[charId]) || K.defaultSkin(charId);
let myChar = K.charIdx(LS.get('fight_char')); if (myChar < 0) myChar = 3;
function drawPortrait(cv, charId, skinId, w = 120, h = 160) {
  cv.width = w; cv.height = h; const c = cv.getContext('2d'); c.clearRect(0, 0, w, h);
  const g = c.createRadialGradient(w / 2, h * 0.55, 6, w / 2, h * 0.55, h * 0.7); g.addColorStop(0, 'rgba(230,57,70,.28)'); g.addColorStop(1, 'rgba(230,57,70,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.save(); const s = (h - 16) / 222; c.translate(w / 2 - 8 * s, h - 8); c.scale(s, s);
  A.drawFighter(c, { char: charId, c: skinColors(skinId), face: 1, st: ST.IDLE, t: 0, mv: null, y: 0, cr: false, dirx: 0, seed: 0 }, 400);
  c.restore();
}
function buildChars(el) {
  el.innerHTML = '';
  CHARS.forEach((ch, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'cc' + (i === myChar ? ' on' : ''); b.setAttribute('aria-label', ch.name);
    const cv = document.createElement('canvas'); drawPortrait(cv, ch.id, eqSkin(ch.id)); const nm = document.createElement('b'); nm.textContent = ch.name; b.append(cv, nm);
    b.onclick = () => selectChar(i); el.append(b);
  });
}
function renderInfo() {
  const c = CHARS[myChar];
  $('charInfo').innerHTML = `<div class="ct">${esc(c.name)} – ${esc(c.title)}</div><div>${esc(c.info[0])}</div><div class="sp">${SPECIAL_KEYS.map(([k, label]) => `<kbd>${label}</kbd><span>${esc(MOVES[c.sp[k]].n)}</span>`).join('')}</div>`;
}
function selectChar(i) {
  if (i === myChar) return; myChar = i; LS.set('fight_char', CHARS[i].id); buildChars($('charGrid')); renderInfo(); sfx.coin();
  if (screenName === 'lobby' && net.ws) { send({ t: 'char', char: i }); }
  if (prof && prof.account) call('char', { char: i }).then((p) => { prof = p; }).catch(() => {});
}
function renderProfile() {
  const ok = !!(prof && prof.account); $('prof').hidden = !ok; $('nameField').hidden = ok;
  if (ok) {
    const f = prof.fight; $('pName').textContent = prof.name || 'Hráč'; $('pRec').textContent = `${f.wins} výher z ${f.games} zápasů`; $('pCoins').querySelector('b').textContent = f.coins;
    if (K.charIdx(f.char) >= 0 && !LS.get('fight_char')) myChar = f.char;
    $('shopSub').textContent = f.coins + ' coinů';
  } else { $('nameField').hidden = false; $('shopSub').textContent = 'skiny bojovníků'; const n = $('name'); if (!n.value) n.value = LS.get('fight_name') || ''; }
  buildChars($('charGrid')); renderInfo();
}
async function loadProfile() { try { prof = await call('me', {}); if (prof && prof.account && prof.fight && K.charIdx(prof.fight.char) >= 0 && LS.get('fight_char') == null) { myChar = prof.fight.char; } } catch (e) { prof = null; } renderProfile(); }
$('name').addEventListener('input', () => LS.set('fight_name', $('name').value.trim()));

// ------------------------------------------------------------------ obchod
let shopTab = 0;
function renderShop() {
  const ok = !!(prof && prof.account); const f = ok ? prof.fight : null;
  $('shopCoins').textContent = ok ? f.coins : '–'; $('shopMsg').textContent = ok ? '' : 'Do obchodu se musíš přihlásit v portálu (Google), aby ti skiny a coiny zůstaly v účtu.';
  const tabs = $('shopTabs'); tabs.innerHTML = '';
  CHARS.forEach((c, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = c.name; b.className = i === shopTab ? 'on' : ''; b.onclick = () => { shopTab = i; renderShop(); }; tabs.append(b); });
  const grid = $('shopGrid'); grid.innerHTML = '';
  const ch = CHARS[shopTab];
  for (const sk of SKINS[ch.id]) {
    const own = sk.price === 0 || (ok && f.own.includes(sk.id)); const eq = ok ? f.eq[ch.id] === sk.id : sk.price === 0;
    const d = document.createElement('div'); d.className = 'skin' + (eq ? ' eq' : '');
    const cv = document.createElement('canvas'); drawPortrait(cv, ch.id, sk.id, 130, 174);
    const nm = document.createElement('b'); nm.textContent = sk.n;
    const bt = document.createElement('button'); bt.type = 'button'; bt.className = 'btn small' + (eq ? ' ok' : ''); const bb = document.createElement('b'); bt.append(bb);
    if (eq) { bb.textContent = 'Nasazeno'; bt.disabled = true; } else if (own) { bb.textContent = 'Nasadit'; bt.onclick = () => act('equip', sk); } else { bb.innerHTML = `Koupit ${sk.price} <i class="coin" style="width:14px;height:14px;vertical-align:-2px"></i>`; bt.disabled = !ok || f.coins < sk.price; bt.onclick = () => act('buy', sk); }
    d.append(cv, nm, bt); grid.append(d);
  }
}
async function act(kind, sk) {
  try { prof = await call(kind, { id: sk.id }); sfx.coin(); renderProfile(); renderShop(); } catch (e) { toast(e.message); }
}
$('bShop').onclick = async () => { if (!prof) await loadProfile(); shopTab = myChar; renderShop(); modal('shopModal', true); };
$('bHow').onclick = () => modal('howModal', true);

// ------------------------------------------------------------------ boj proti botovi / trénink
let botLevel = 2, botFoe = -1, botMode = 'bot';
function renderBotModal() {
  $('botTitle').textContent = botMode === 'train' ? 'Trénink' : 'Proti botovi';
  const lv = $('botLevels'); lv.innerHTML = '';
  K.BOT_LEVELS.forEach((l, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = i + 1 === botLevel ? 'on' : ''; b.innerHTML = `<span class="lvn">${i + 1}</span><span><b>${esc(l.n)}</b><small>${esc(l.d)}</small></span>`; b.onclick = () => { botLevel = i + 1; renderBotModal(); }; lv.append(b); });
  const fo = $('botFoes'); fo.innerHTML = '';
  [['Náhodný', -1], ...CHARS.map((c, i) => [c.name, i])].forEach(([n, v]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.className = botFoe === v ? 'on' : ''; b.onclick = () => { botFoe = v; renderBotModal(); }; fo.append(b); });
  $('botNote').textContent = botMode === 'train' ? 'Trénink běží ve tvém prohlížeči, bez čekání na server. Coiny se nepočítají.' : `Za výhru nad botem ${K.COINS.botWin[botLevel - 1]} coinů + ${K.COINS.botPlay} za odehraný zápas + ${K.COINS.round} za každé vyhrané kolo. Coiny dostaneš jen když opravdu bojuješ.`;
}
$('bBot').onclick = () => { botMode = 'bot'; renderBotModal(); modal('botModal', true); };
$('bTrain').onclick = () => { botMode = 'train'; renderBotModal(); modal('botModal', true); };
$('botGo').onclick = () => {
  modal('botModal', false); tryFullscreen(); audio();
  const foe = botFoe >= 0 ? botFoe : Math.floor(Math.random() * CHARS.length);
  if (botMode === 'train') startLocal(botLevel, foe); else connect({ t: 'bot', level: botLevel, foe: CHARS[foe].id, char: myChar });
};

// ------------------------------------------------------------------ síť a místnosti
const net = { ws: null, code: null, token: null, you: -1, tries: 0, first: null, joined: false, closing: false };
let room = null;
function send(o) { if (net.ws && net.ws.readyState === 1) net.ws.send(JSON.stringify(o)); }
function setStatus(t) { $('menuStatus').textContent = t || ''; }
function ids() { return { ...ident(), name: myName() }; }
function connect(first) {
  closeWs(); net.first = first; net.joined = false; net.closing = false; net.tries = 0;
  setStatus('Připojuju se k serveru… (první spojení může trvat až minutu, server se probouzí)');
  open();
}
function open() {
  let w; try { w = new WebSocket(CFG.SERVER_URL); } catch (e) { setStatus('Server se nepodařilo spojit.'); return; }
  net.ws = w; const to = setTimeout(() => { if (w.readyState !== 1) { try { w.close(); } catch (e) { /* nic */ } } }, 70000);
  w.onopen = () => { clearTimeout(to); net.tries = 0; send(net.joined && net.code ? { t: 'resume', code: net.code, token: net.token } : { ...net.first, ...ids() }); net.ping = setInterval(() => send({ t: 'ping' }), 20000); };
  w.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } onMsg(m); };
  w.onclose = () => {
    clearTimeout(to); clearInterval(net.ping); if (net.ws !== w) return; net.ws = null;
    if (net.closing) return;
    if (net.joined && net.token) {   // uprostřed zápasu: zkus se vrátit
      if (net.tries++ < 20) { $('conn').hidden = screenName !== 'game'; $('connMsg').textContent = 'Spojení se přerušilo, připojuju znovu…'; setTimeout(() => { if (!net.closing && !net.ws) open(); }, 1500); return; }
    }
    if (!net.joined) { setStatus('Server neodpovídá. Zkus to prosím za chvilku.'); }
    toMenu(true);
  };
  w.onerror = () => {};
}
function closeWs() { net.closing = true; clearInterval(net.ping); if (net.ws) { try { net.ws.close(); } catch (e) { /* nic */ } } net.ws = null; }
function leaveRoom() { send({ t: 'leave' }); closeWs(); net.joined = false; net.code = null; net.token = null; LS.del('fight_resume'); room = null; }
function toMenu(keepStatus) {
  game = null; room = null; if (!keepStatus) setStatus(''); net.joined = false; net.code = null; net.token = null; LS.del('fight_resume'); closeWs(); show('menu'); loadProfile();
}
function onMsg(m) {
  switch (m.t) {
    case 'joined': net.joined = true; net.code = m.code; net.token = m.token; net.you = m.you; LS.set('fight_resume', JSON.stringify({ code: m.code, token: m.token, at: Date.now() })); setStatus(''); $('conn').hidden = true; break;
    case 'state': onState(m); break;
    case 'tk': onSnap(m); break;
    case 'err': if (m.fatal) { LS.del('fight_resume'); setStatus(m.gone ? '' : m.msg || ''); toMenu(true); } else toast(m.msg || 'Chyba'); break;
    default:
  }
}
function onState(m) {
  room = m; net.you = m.you;
  if (m.phase === 'lobby') { if (screenName !== 'lobby') show('lobby'); renderLobby(m); return; }
  if (!game || game.matchId !== m.matchId) beginGame(m);
  game.players.forEach((p, i) => { const q = m.players[i]; if (q) { p.name = q.name; } });
  updateNames();
  const dropped = m.drop && m.drop.idx !== m.you;
  $('conn').hidden = !(dropped || (m.drop && m.drop.idx === m.you)); if (m.drop) $('connMsg').textContent = dropped ? `Soupeř se odpojil. Čekám na něj ještě ${m.drop.left} s…` : 'Spojení se přerušilo…';
  if (m.phase === 'over' && m.result) showResult(m);
  else if (m.phase === 'play') { $('result').hidden = true; }
}
// čekárna
function renderLobby(m) {
  $('roomCode').textContent = m.code; $('lobbyTitle').textContent = m.quick ? 'Online souboj' : 'Souboj s kamarádem';
  $('slots').innerHTML = [0, 1].map((i) => { const p = m.players[i]; if (!p) return `<div class="slot"><small>Čeká se na soupeře…</small></div>`; return `<div class="slot${i === m.you ? ' me' : ''}"><b>${esc(p.name)}</b><small>${esc(CHARS[p.char].name)}${i === m.host ? ' · zakladatel' : ''}${p.connected ? '' : ' · odpojen'}</small></div>`; }).join('');
  const mine = m.players[m.you]; if (mine && mine.char !== myChar && Date.now() - (renderLobby.t || 0) > 800) { myChar = mine.char; }
  buildChars($('lobbyChars')); $('lobbyChars').querySelectorAll('.cc').forEach((b, i) => b.classList.toggle('on', mine && mine.char === i));
  const host = m.host === m.you; const two = m.players.length >= 2;
  $('startBtn').hidden = !(host && two);
  $('lobbyHint').textContent = !two ? (m.quick ? 'Hledám soupeře… Kdo se připojí, ten s tebou začne.' : 'Pošli kamarádovi kód nebo odkaz. Souboj může začít, jakmile se připojí.') : m.quick ? (m.auto != null ? `Souboj začne za ${m.auto} s…` : 'Soupeř je tady!') : host ? 'Soupeř je tady. Začni souboj.' : 'Čekáme, až zakladatel začne souboj.';
  $('copyLink').hidden = m.quick;
}
$('startBtn').onclick = () => { tryFullscreen(); send({ t: 'start' }); };
$('leaveLobby').onclick = () => { leaveRoom(); toMenu(); };
$('copyLink').onclick = async () => { const url = location.origin + location.pathname + '?kod=' + (room ? room.code : ''); try { await navigator.clipboard.writeText(url); toast('Odkaz je zkopírovaný.'); } catch (e) { toast(url, 6000); } };
$('bQuick').onclick = () => { tryFullscreen(); audio(); connect({ t: 'quick', char: myChar }); };
$('bCreate').onclick = () => { tryFullscreen(); audio(); connect({ t: 'create', char: myChar }); };
$('joinForm').onsubmit = (e) => { e.preventDefault(); const c = $('code').value.trim().toUpperCase(); if (c.length !== 4) { setStatus('Kód má čtyři písmena.'); return; } tryFullscreen(); audio(); connect({ t: 'join', code: c, char: myChar }); };
$('code').addEventListener('input', () => { $('code').value = $('code').value.toUpperCase().replace(/[^A-Z]/g, ''); });

// ------------------------------------------------------------------ souboj: stav a snímky
let game = null;
const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
function mkPlayers(list) {
  const ps = list.map((p) => ({ name: p.name, char: p.char, skin: p.skin || K.defaultSkin(CHARS[p.char].id), bot: p.bot || 0 }));
  ps.forEach((p) => { p.id = CHARS[p.char].id; p.c = skinColors(p.skin); });
  ps[1].alt = ps[0].char === ps[1].char && ps[0].skin === ps[1].skin;
  return ps;
}
function beginGame(m) {
  game = { local: false, matchId: m.matchId, players: mkPlayers(m.players), snaps: [], fx: [], shake: 0, latest: null, stage: hash(m.code) % A.STAGES.length, over: false, banner: null, cmb: [0, 0], hpGhost: [1, 1] };
  resetHud(); show('game'); $('result').hidden = true; $('pause').hidden = true; $('touch').hidden = !TOUCH; buildStage(); updateNames();
}
function startLocal(level, foe) {
  const mine = K.CHARS[myChar].id;
  const sim = S.newSim([myChar, foe]);
  game = { local: true, level, sim, bot: new Bot(level - 1, 1, (Math.random() * 2 ** 31) | 0), acc: 0, last: performance.now(), players: mkPlayers([{ name: myName() || 'Ty', char: myChar, skin: eqSkin(mine) }, { name: 'Bot ' + K.BOT_LEVELS[level - 1].n, char: foe, skin: SKINS[CHARS[foe].id][Math.floor(Math.random() * 4)].id, bot: level }]), snaps: [], fx: [], shake: 0, latest: null, stage: Math.floor(Math.random() * A.STAGES.length), over: false, paused: false, cmb: [0, 0], hpGhost: [1, 1] };
  resetHud(); tryFullscreen(); show('game'); $('result').hidden = true; $('pause').hidden = true; $('touch').hidden = !TOUCH; buildStage(); updateNames();
  const sn = S.snap(sim); sn.at = performance.now(); game.snaps = [sn]; game.latest = sn; handleEvents(sn.ev || []); S.clearEvents(sim);
}
function updateNames() {
  if (!game) return;
  game.players.forEach((p, i) => { $('hn' + i).textContent = p.name; $('hc' + i).textContent = CHARS[p.char].name; });
}
function resetHud() { for (let i = 0; i < 2; i++) { $('hf' + i).style.width = '100%'; $('hg' + i).style.width = '100%'; $('hm' + i).style.width = '0'; $('hm' + i).parentNode.classList.remove('full'); $('cmb' + i).hidden = true; } $('banner').hidden = true; $('tm').textContent = '60'; game && (game.cmb = [0, 0]); }
function onSnap(m) {
  if (!game || game.local) return;
  m.at = performance.now(); game.snaps.push(m); if (game.snaps.length > 10) game.snaps.shift(); game.latest = m;
  if (m.ev) handleEvents(m.ev);
}
function setBanner(txt, cls, ms) { const b = $('banner'); b.textContent = txt; b.className = 'banner' + (cls ? ' ' + cls : ''); b.hidden = false; b.style.animation = 'none'; void b.offsetWidth; b.style.animation = ''; clearTimeout(setBanner.h); if (ms) setBanner.h = setTimeout(() => { b.hidden = true; }, ms); }
function handleEvents(evs) {
  if (!game) return;
  for (const e of evs) {
    switch (e[0]) {
      case 'round': resetHudRound(e[1]); setBanner('KOLO ' + e[1], '', 1300); sfx.bell(); game.fx.length = 0; break;
      case 'fight': setBanner('BOJUJ!', '', 900); sfx.fight(); break;
      case 'hit': { const heavy = e[6]; game.fx.push({ type: 'hit', x: e[2], y: e[3], t0: performance.now(), life: heavy ? 260 : 190, size: heavy ? 70 : 46, rot: Math.random() * 3, color: e[7] === 4 ? '#ffb02e' : e[7] === 1 || e[7] === 2 || e[7] === 3 ? '#bfeaff' : '#fff4c2' }); game.shake = Math.max(game.shake, heavy ? 9 : 4); sfx.hit(heavy); break; }
      case 'blk': game.fx.push({ type: 'block', x: e[2], y: e[3], t0: performance.now(), life: 220, size: 60, rot: 0 }); game.shake = Math.max(game.shake, 2); sfx.block(); break;
      case 'mv': { const id = S.MOVE_IDS[e[2]]; if (id && !MOVES[id].proj) sfx.whoosh(); break; }
      case 'proj': sfx.proj(e[2]); break;
      case 'jump': sfx.jump(); break;
      case 'land': { const f = game.latest && game.latest.f[e[1]]; if (f) game.fx.push({ type: 'dust', x: f[0], y: 0, t0: performance.now(), life: 360, size: 30, rot: 0 }); sfx.land(); break; }
      case 'down': game.fx.push({ type: 'dust', x: e[2], y: 0, t0: performance.now(), life: 460, size: 50, rot: 0 }); game.shake = Math.max(game.shake, 6); sfx.down(); break;
      case 'ko': setBanner('K.O.', 'ko'); game.shake = 14; sfx.ko(); break;
      case 'time': setBanner('ČAS', '', 1500); sfx.bell(); break;
      case 'over': break;
      case 'clash': game.fx.push({ type: 'hit', x: e[1], y: e[2], t0: performance.now(), life: 200, size: 50, rot: 1, color: '#ffffff' }); sfx.block(); break;
      default:
    }
  }
}
function resetHudRound() { for (let i = 0; i < 2; i++) { $('cmb' + i).hidden = true; } }

// ------------------------------------------------------------------ výsledek
function showResult(m) {
  if (game.over) return; game.over = true;
  const r = m.result, you = m.you, w = r.winner; const win = w === you, draw = w < 0;
  setTimeout(() => {
    if (!game || game.matchId !== m.matchId) return;
    $('rTitle').textContent = draw ? 'Remíza' : win ? 'Výhra' : 'Prohra'; $('rTitle').className = win ? '' : 'lose';
    $('rSub').textContent = `Kola ${r.wins[you]} : ${r.wins[1 - you]}` + (draw ? '' : win ? ' – skvělý souboj!' : ' – příště to vyjde.');
    const cn = r.coins && r.coins[you]; $('rCoins').innerHTML = cn ? (cn.gain > 0 ? `+${cn.gain} <i class="coin"></i>` : '') : '';
    $('rWait').textContent = cn && cn.gain === 0 && cn.why === 'short' ? 'Coiny se počítají jen ze zápasu, kde oba hráči opravdu bojují (aspoň 8 útoků).' : '';
    $('rAgain').hidden = false; $('rAgain').querySelector('b').textContent = 'Odveta';
    $('result').hidden = false; if (win) sfx.win(); else if (!draw) sfx.lose(); if (cn && cn.gain > 0) setTimeout(sfx.coin, 400);
    loadProfile();
  }, 1200);
}
function showLocalResult() {
  const sim = game.sim; const w = sim.over.winner, win = w === 0, draw = w < 0; game.over = true;
  setTimeout(() => { if (!game || !game.local) return; $('rTitle').textContent = draw ? 'Remíza' : win ? 'Výhra' : 'Prohra'; $('rTitle').className = win ? '' : 'lose'; $('rSub').textContent = `Kola ${sim.wins[0]} : ${sim.wins[1]} – trénink`; $('rCoins').textContent = ''; $('rWait').textContent = 'Trénink coiny nepočítá. Pro coiny hraj proti botovi nebo online.'; $('result').hidden = false; if (win) sfx.win(); else if (!draw) sfx.lose(); }, 1200);
}
$('rAgain').onclick = () => {
  if (game && game.local) { const lv = game.level, foe = game.players[1].char; startLocal(lv, foe); return; }
  send({ t: 'rematch' }); $('rWait').textContent = room && room.solo ? '' : 'Čekám, až bude chtít odvetu i soupeř…'; if (room && !room.solo) $('rAgain').querySelector('b').textContent = 'Čekám…';
};
$('rMenu').onclick = () => { if (game && game.local) { toMenu(); return; } leaveRoom(); toMenu(); };
$('pauseBtn').onclick = () => { if (!game) return; $('pause').hidden = false; if (game.local) game.paused = true; const online = !game.local; $('pLeaveT').textContent = 'Odejít do menu'; $('pLeaveS').textContent = online && room && !room.solo && !game.over ? 'prohraješ, soupeř vyhrává' : ''; };
$('pResume').onclick = () => { $('pause').hidden = true; if (game && game.local) { game.paused = false; game.last = performance.now(); } };
$('pLeave').onclick = () => { $('pause').hidden = true; if (game && !game.local) leaveRoom(); toMenu(); };

// ------------------------------------------------------------------ vstup (klávesnice a dotyk)
const KEYMAP = { ArrowLeft: 'L', KeyA: 'L', ArrowRight: 'R', KeyD: 'R', ArrowUp: 'U', KeyW: 'U', Space: 'U', ArrowDown: 'D', KeyS: 'D', KeyJ: 'P', KeyZ: 'P', KeyK: 'K', KeyX: 'K', KeyL: 'B', KeyC: 'B', ShiftLeft: 'B', ShiftRight: 'B', KeyI: 'S', KeyV: 'S' };
const held = new Set(); const touchHeld = new Map();
function releaseInputs() { held.clear(); touchHeld.clear(); document.querySelectorAll('.touch button.down').forEach((b) => b.classList.remove('down')); }
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && screenName === 'game') { if ($('pause').hidden) $('pauseBtn').click(); else $('pResume').click(); return; }
  const k = KEYMAP[e.code]; if (!k || screenName !== 'game' || /INPUT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName)) return; e.preventDefault(); held.add(k);
});
addEventListener('keyup', (e) => { const k = KEYMAP[e.code]; if (k) held.delete(k); });
addEventListener('blur', releaseInputs);
document.querySelectorAll('.touch button').forEach((b) => {
  const k = b.dataset.b;
  const down = (e) => { e.preventDefault(); touchHeld.set(e.pointerId, k); b.classList.add('down'); try { b.setPointerCapture(e.pointerId); } catch (er) { /* nic */ } audio(); };
  const up = (e) => { touchHeld.delete(e.pointerId); b.classList.remove('down'); };
  b.addEventListener('pointerdown', down); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up); b.addEventListener('contextmenu', (e) => e.preventDefault());
});
function curMask() {
  if (!game || ($('pause') && !$('pause').hidden && game.local)) return 0;
  const s = new Set(held); for (const k of touchHeld.values()) s.add(k);
  let m = 0; for (const k of s) m |= BTN[k]; return m;
}
let lastSent = -1, lastSentAt = 0;

// ------------------------------------------------------------------ vykreslování
const cv = $('cv'), ctx = cv.getContext('2d');
let L = { w: 1, h: 1, sc: 1, ox: 0, gy: 0, dpr: 1 }; let stageCv = null, stageKey = '';
function layout() {
  if (screenName !== 'game') { resizeMenuBg(); return; }
  const dpr = Math.min(2, window.devicePixelRatio || 1); const w = Math.max(2, Math.round(innerWidth * dpr)), h = Math.max(2, Math.round(innerHeight * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const sc = Math.min(w / 1000, h / VIEW_H); L = { w, h, dpr, sc, ox: (w - 1000 * sc) / 2, gy: (h - VIEW_H * sc) / 2 + GROUND * sc };
  buildStage();
}
function buildStage() {
  if (!game) return; const key = `${L.w}x${L.h}:${game.stage}`; if (key === stageKey && stageCv) return; stageKey = key;
  const c = document.createElement('canvas'); c.width = Math.round(1000 * L.sc); c.height = L.h; const g = c.getContext('2d');
  A.drawStage(g, c.width, c.height, game.stage, L.gy);
  const v = g.createRadialGradient(c.width / 2, c.height * 0.55, c.height * 0.3, c.width / 2, c.height * 0.55, c.width * 0.75); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.55)'); g.fillStyle = v; g.fillRect(0, 0, c.width, c.height);
  stageCv = c;
}
addEventListener('resize', () => { layout(); updateRotate(); }); addEventListener('orientationchange', () => setTimeout(() => { layout(); updateRotate(); }, 200));

function pickSnap(now) {
  const s = game.snaps; if (!s.length) return null; const last = s[s.length - 1];
  if (game.local || s.length < 2) return { a: last, b: last, k: 0 };
  const t = now - DELAY; if (t >= last.at) return { a: last, b: last, k: 0 }; if (t <= s[0].at) return { a: s[0], b: s[0], k: 0 };
  for (let i = s.length - 1; i > 0; i--) if (s[i - 1].at <= t) { const a = s[i - 1], b = s[i]; return { a, b, k: clamp((t - a.at) / Math.max(1, b.at - a.at), 0, 1) }; }
  return { a: last, b: last, k: 0 };
}
function fighterView(p, i, pk) {
  const fa = pk.a.f[i], fb = pk.b.f[i], k = pk.k; const f = k >= 0.5 ? fb : fa;
  const near = Math.abs(fb[0] - fa[0]) < 160;
  const mvId = f[5] >= 0 ? S.MOVE_IDS[f[5]] : null; let st = f[3]; let mv = mvId ? MOVES[mvId] : null; if (st === ST.ATK && !mv) st = ST.IDLE;
  return { char: p.id, c: p.c, alt: p.alt && i === 1, face: f[2], st, t: f[4], mv, y: near ? lerp(fa[1], fb[1], k) : fb[1], x: near ? lerp(fa[0], fb[0], k) : fb[0], cr: !!f[9], dirx: f[11], seed: i * 3 };
}
let lastFrame = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (screenName === 'menu') { drawMenuBg(now); return; }
  if (screenName !== 'game' || !game) return;
  const dt = Math.min(100, now - (lastFrame || now)); lastFrame = now;
  // vstup
  const mask = curMask();
  if (game.local) {
    if (!game.paused) {
      game.acc += now - game.last; game.last = now; let n = 0; const sim = game.sim;
      while (game.acc >= 1000 / TPS && n < 5) {
        game.acc -= 1000 / TPS; n++; S.setInput(sim, 0, mask); S.setInput(sim, 1, game.bot.step(sim)); S.tick(sim);
        const sn = S.snap(sim); sn.at = now; game.snaps = [sn]; game.latest = sn; if (sn.ev) handleEvents(sn.ev); S.clearEvents(sim);
        if (sim.over && !game.over) showLocalResult();
      }
      if (game.acc > 100) game.acc = 0;
    } else game.last = now;
  } else if (mask !== lastSent || (mask && now - lastSentAt > 500)) { send({ t: 'in', m: mask }); lastSent = mask; lastSentAt = now; }
  const pk = pickSnap(now); if (!pk) return;
  updateHud(game.latest);
  // plátno
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, L.w, L.h);
  if (game.shake > 0.3) { ctx.translate((Math.random() - 0.5) * game.shake * L.dpr, (Math.random() - 0.5) * game.shake * L.dpr); game.shake *= 0.86; }
  if (stageCv) {   // pozadí uprostřed; na širokých displejích se okraje doplní zrcadlovou kopií
    const w = stageCv.width; ctx.drawImage(stageCv, L.ox, 0);
    if (L.ox > 0.5) { ctx.save(); ctx.translate(L.ox, 0); ctx.scale(-1, 1); ctx.drawImage(stageCv, 0, 0); ctx.restore(); ctx.save(); ctx.translate(L.ox + 2 * w, 0); ctx.scale(-1, 1); ctx.drawImage(stageCv, 0, 0); ctx.restore(); }
  }
  ctx.save(); ctx.translate(L.ox, 0); A.drawStageFx(ctx, 1000 * L.sc, L.h, game.stage, L.gy, now); ctx.restore();
  ctx.save(); ctx.translate(L.ox, L.gy); ctx.scale(L.sc, L.sc);
  const views = game.players.map((p, i) => fighterView(p, i, pk));
  const order = views[0].st === ST.ATK && views[1].st !== ST.ATK ? [1, 0] : [0, 1];   // kdo právě útočí, je vpředu
  for (const i of order) { const v = views[i]; ctx.save(); ctx.translate(v.x, 0); A.drawFighter(ctx, v, now); ctx.restore(); }
  for (const p of pk.b.p) A.drawProjectile(ctx, p, now);
  game.fx = game.fx.filter((e) => now - e.t0 < e.life);
  for (const e of game.fx) { const k = (now - e.t0) / e.life; if (e.type === 'dust') { ctx.save(); ctx.globalAlpha = 0.5 * (1 - k); ctx.fillStyle = '#d8cbb8'; for (let j = -1; j <= 1; j += 2) { ctx.beginPath(); ctx.ellipse(e.x + j * (10 + k * e.size), -6 - k * 8, 8 + k * 14, 5 + k * 6, 0, 0, 6.3); ctx.fill(); } ctx.restore(); } else A.drawSpark(ctx, e, k); }
  ctx.restore();
}

// ------------------------------------------------------------------ HUD
function updateHud(m) {
  if (!m || !game) return;
  for (let i = 0; i < 2; i++) {
    const f = m.f[i]; const p = game.players[i]; const mx = CHARS[p.char].hp; const r = clamp(f[6] / mx, 0, 1);
    const fill = $('hf' + i); fill.style.width = (r * 100).toFixed(1) + '%'; fill.classList.toggle('low', r < 0.28); $('hg' + i).style.width = (r * 100).toFixed(1) + '%';
    $('hm' + i).style.width = clamp(f[7], 0, 100) + '%'; $('hm' + i).parentNode.classList.toggle('full', f[7] >= K.SUPER_COST);
    const pips = $('hp' + i); if (pips.dataset.w !== String(m.w[i])) { pips.dataset.w = m.w[i]; pips.innerHTML = [0, 1].map((j) => `<i class="${j < m.w[i] ? 'on' : ''}"></i>`).join(''); }
    // počítadlo komba: kolik zásahů dostal soupeř
    const hits = m.f[1 - i][8]; const c = $('cmb' + i);
    if (hits >= 2) { if (game.cmb[i] !== hits) { c.innerHTML = `${hits}<small>ZÁSAHŮ</small>`; c.hidden = false; c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); game.cmb[i] = hits; } } else if (game.cmb[i]) { game.cmb[i] = 0; setTimeout(() => { if (!game || game.cmb[i] === 0) c.hidden = true; }, 700); }
  }
  const tm = $('tm'); tm.textContent = String(Math.max(0, m.tm)); tm.classList.toggle('low', m.tm <= 10 && m.ph === 1); $('rd').textContent = 'KOLO ' + m.rd;
}

// ------------------------------------------------------------------ pozadí menu
const mbg = $('mbg'), mctx = mbg.getContext('2d'); let mW = 0, mH = 0; const embers = Array.from({ length: 36 }, (_, i) => ({ x: (i * 97) % 1000 / 1000, y: (i * 53) % 1000 / 1000, s: 0.4 + (i % 5) * 0.25, v: 0.00004 + (i % 7) * 0.00002 }));
function resizeMenuBg() { const dpr = Math.min(2, window.devicePixelRatio || 1); mW = Math.round(innerWidth * dpr); mH = Math.round(innerHeight * dpr); if (mbg.width !== mW || mbg.height !== mH) { mbg.width = mW; mbg.height = mH; } }
let mbgT = 0;
function drawMenuBg(now) {
  if (now - mbgT < 33) return; mbgT = now; if (!mW) resizeMenuBg(); const c = mctx;
  const g = c.createLinearGradient(0, 0, 0, mH); g.addColorStop(0, '#0d0507'); g.addColorStop(0.6, '#2a0a12'); g.addColorStop(1, '#4a0f1a'); c.fillStyle = g; c.fillRect(0, 0, mW, mH);
  c.save(); c.globalAlpha = 0.12; c.fillStyle = '#e63946'; for (let i = -4; i < 14; i++) { c.beginPath(); const x = (i * 0.16 + ((now * 0.00003) % 0.16)) * mW; c.moveTo(x, 0); c.lineTo(x + mW * 0.07, 0); c.lineTo(x - mW * 0.3 + mW * 0.07, mH); c.lineTo(x - mW * 0.3, mH); c.fill(); } c.restore();
  for (const e of embers) { e.y -= e.v * 16; if (e.y < -0.05) { e.y = 1.05; } c.fillStyle = `rgba(255,${150 + e.s * 40},60,${0.25 + e.s * 0.3})`; c.fillRect(e.x * mW + Math.sin(now * 0.001 + e.x * 9) * 12, e.y * mH, 2 + e.s * 2, 2 + e.s * 2); }
  // dva bojovníci v pozadí
  const s = Math.min(mH / 380, mW / 700) * 1.1; const a = CHARS[myChar].id, bI = (myChar + 1) % CHARS.length, b = CHARS[bI].id;
  c.save(); c.globalAlpha = 0.5; c.translate(mW * 0.2, mH * 0.93); c.scale(s, s); A.drawFighter(c, { char: a, c: skinColors(eqSkin(a)), face: 1, st: ST.IDLE, t: 0, mv: null, y: 0, cr: false, dirx: 0, seed: 1 }, now); c.restore();
  c.save(); c.globalAlpha = 0.5; c.translate(mW * 0.8, mH * 0.93); c.scale(s, s); A.drawFighter(c, { char: b, c: skinColors(SKINS[b][1].id), face: -1, st: ST.IDLE, t: 0, mv: null, y: 0, cr: false, dirx: 0, seed: 4 }, now); c.restore();
}

// ------------------------------------------------------------------ start
function init() {
  refreshAudioBtns(); renderProfile(); layout(); requestAnimationFrame(frame); loadProfile();
  const q = new URLSearchParams(location.search).get('kod');
  if (q && /^[A-Za-z]{4}$/.test(q)) { history.replaceState(null, '', location.pathname); connect({ t: 'join', code: q.toUpperCase(), char: myChar }); return; }
  let rs = null; try { rs = JSON.parse(LS.get('fight_resume')); } catch (e) { /* nic */ }
  if (rs && rs.code && rs.token && Date.now() - (rs.at || 0) < 5 * 60_000) { closeWs(); net.joined = true; net.code = rs.code; net.token = rs.token; net.closing = false; setStatus('Vracím tě do zápasu…'); open(); }
}
window.__fight = { get game() { return game; }, startLocal, S, K, A, get room() { return room; }, get mask() { return curMask(); }, held, show };
init();
