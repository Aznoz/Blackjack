// TMA – klient: menu, obchod, čekárna a hra. Online hru počítá server (sim.js); prohlížeč posílá příkazy (pohyb, míření, střelba) a kreslí, co dostane.
// Vlastní pohyb se předpovídá hned (aby hra nebyla zpožděná o ping) a podle serveru se průběžně opravuje. Trénink běží celý v prohlížeči se stejnou simulací i boty.
import * as K from './shared.js?v=2';
import * as S from './sim.js?v=2';
import { Bot } from './bot.js?v=2';
import * as A from './art.js?v=2';
import { createMusic } from './music.js?v=2';

const CFG = window.DARK_CONFIG || {};
const $ = (id) => document.getElementById(id);
const LS = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* nic */ } }, del(k) { try { localStorage.removeItem(k); } catch (e) { /* nic */ } } };
const clamp = K.clamp, lerp = (a, b, t) => a + (b - a) * t;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const API = String(CFG.SERVER_URL || '').replace(/^wss:/, 'https:').replace(/^ws:/, 'http:').replace(/\/dark\/?$/, '');
const TOUCH = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;
const VIEW_H = 620, TICK_MS = 1000 / K.TPS;
const ICON = {
  speaker: (off) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9.5h4l5-4v13l-5-4H3z" fill="currentColor"/>${off ? '<path d="M15.5 9l6 6m0-6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' : '<path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>'}</svg>`,
  note: (off) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l10-2v12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><circle cx="6.5" cy="18" r="3" fill="currentColor"/><circle cx="16.5" cy="16" r="3" fill="currentColor"/>${off ? '<path d="M3 3l18 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>' : ''}</svg>`,
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>',
  full: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

// ------------------------------------------------------------------ identita a účet
let memToken = null;
function getToken() {
  let t = null; try { t = JSON.parse(LS.get('bj_token')); } catch (e) { t = LS.get('bj_token'); }
  t = t || memToken;
  if (!t || !/^[A-Za-z0-9_-]{20,64}$/.test(t)) { const b = new Uint8Array(24); crypto.getRandomValues(b); t = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); LS.set('bj_token', JSON.stringify(t)); memToken = t; }
  return t;
}
function getSession() { let x = LS.get('portal_session'); try { x = JSON.parse(x); } catch (e) { /* surový řetězec */ } return typeof x === 'string' ? x : undefined; }
const ident = () => ({ token: getToken(), session: getSession() });
let prof = null;
const myName = () => { const el = $('name'); const v = el && !$('nameField').hidden ? el.value.trim() : ''; return v || (prof && prof.name) || LS.get('dark_name') || undefined; };
async function call(action, body) {
  const r = await fetch(API + '/api/dark/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...ident(), ...body }), signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Chyba ' + r.status); return j;
}
function toast(msg, ms = 3200) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, ms); }
const mySkin = () => (prof && prof.account ? prof.dark.eq : K.DEFAULT_SKIN);

// ------------------------------------------------------------------ zvuk (syntetický)
let ac = null, noiseBuf = null, muted = LS.get('dark_mute') === '1';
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
let gunAt = 0;
const sfx = {
  gun(w, v = 1, far = false) {
    const nowT = performance.now(); if (w >= 8 && nowT - gunAt < 90) return; if (w === 5 && nowT - gunAt < 60) return; gunAt = nowT;
    const lp = far ? 700 : 5000;
    if (w === 0) { noise(0.09, 0.2 * v, lp, 400); tone(240, 0.1, 'square', 0.07 * v, -150); }
    else if (w === 1) { noise(0.07, 0.17 * v, lp, 500); tone(300, 0.06, 'square', 0.05 * v, -160); }
    else if (w === 2) { noise(0.22, 0.34 * v, lp * 0.7, 200); tone(110, 0.22, 'sawtooth', 0.12 * v, -60); }
    else if (w === 3) { noise(0.35, 0.28 * v, lp, 250); tone(520, 0.28, 'sawtooth', 0.08 * v, -420); tone(70, 0.3, 'sine', 0.18 * v, -30); }
    else if (w === 4) { noise(0.16, 0.3 * v, lp, 300); tone(180, 0.16, 'square', 0.1 * v, -110); }
    else if (w === 5) { noise(0.06, 0.15 * v, lp, 650); tone(260, 0.05, 'square', 0.04 * v, -140); }
    else if (w === 6) { noise(0.3, 0.42 * v, lp * 0.6, 160); tone(90, 0.3, 'sawtooth', 0.16 * v, -50); }
    else if (w === 7) { noise(0.5, 0.34 * v, lp, 200); tone(640, 0.4, 'sawtooth', 0.09 * v, -560); tone(60, 0.45, 'sine', 0.22 * v, -25); }
    else if (w === 8) { noise(0.04, 0.12 * v, lp, 800); tone(200, 0.04, 'square', 0.04 * v, -90); }
    else { noise(0.1, 0.16 * v, lp * 0.5, 900); tone(110, 0.1, 'sawtooth', 0.05 * v, -40); }
  },
  hit() { tone(1400, 0.05, 'square', 0.05); }, hurt() { noise(0.18, 0.25, 900, 120); tone(140, 0.2, 'sawtooth', 0.1, -80); },
  pick() { tone(660, 0.08, 'square', 0.05); tone(990, 0.14, 'square', 0.05, 0, 0.07); }, click() { tone(1200, 0.025, 'square', 0.05); },
  reload() { tone(500, 0.04, 'square', 0.05); tone(380, 0.05, 'square', 0.05, 0, 0.35); }, light() { tone(900, 0.03, 'square', 0.04); tone(600, 0.04, 'square', 0.03, 0, 0.04); },
  die() { noise(0.6, 0.3, 700, 60); tone(90, 0.7, 'sine', 0.25, -50); }, tick() { tone(880, 0.07, 'sine', 0.06); }, go() { tone(440, 0.3, 'sawtooth', 0.09); tone(660, 0.4, 'sawtooth', 0.08, 0, 0.12); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.26, 'square', 0.06, 0, i * 0.12)); }, lose() { [330, 262, 196].forEach((f, i) => tone(f, 0.34, 'triangle', 0.08, 0, i * 0.18)); }, coin() { tone(988, 0.08, 'square', 0.05); tone(1319, 0.2, 'square', 0.05, 0, 0.07); },
};
const music = createMusic(); let musicOn = LS.get('dark_music') !== '0';
function refreshAudioBtns() { $('muteBtn').innerHTML = ICON.speaker(muted); $('musicBtn').innerHTML = ICON.note(!musicOn); $('pauseBtn').innerHTML = ICON.pause; $('fsBtn').innerHTML = ICON.full; $('muteBtn').setAttribute('aria-pressed', String(!muted)); $('musicBtn').setAttribute('aria-pressed', String(musicOn)); }
function applyMusic() { if (musicOn && !document.hidden) { music.start(screenName === 'game' ? 'game' : 'menu'); music.setMode(screenName === 'game' ? 'game' : 'menu'); } else music.stop(); }
$('muteBtn').onclick = () => { muted = !muted; LS.set('dark_mute', muted ? '1' : '0'); refreshAudioBtns(); if (!muted) sfx.coin(); };
$('musicBtn').onclick = () => { musicOn = !musicOn; LS.set('dark_music', musicOn ? '1' : '0'); refreshAudioBtns(); applyMusic(); };
addEventListener('pointerdown', () => { audio(); if (musicOn && !music.playing && !document.hidden) applyMusic(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { music.stop(); releaseInputs(); } else if (musicOn) applyMusic(); });

// ------------------------------------------------------------------ obrazovky
let screenName = 'menu';
function show(name) {
  screenName = name; for (const id of ['menu', 'lobby', 'game']) $(id).hidden = id !== name;
  if (name !== 'game') for (const id of ['result', 'pause', 'conn', 'rotate']) $(id).hidden = true;
  $('touch').hidden = !(name === 'game' && TOUCH); applyMusic(); layout(); updateRotate();
}
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => { b.closest('.modal').hidden = true; }; });
document.querySelectorAll('.modal').forEach((m) => { m.addEventListener('pointerdown', (e) => { if (e.target === m) m.hidden = true; }); });
function tryFullscreen() {
  if (!TOUCH) return;
  try { const el = document.documentElement; if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); } catch (e) { /* nic */ }
  try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* nic */ }
}
function toggleFs() { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else tryFullscreen(); }
if (TOUCH && document.fullscreenEnabled) { $('fsBtn').hidden = false; $('fsBtn').onclick = toggleFs; }   // celá obrazovka jen na mobilu
$('tbFs').addEventListener('pointerdown', (e) => { e.preventDefault(); toggleFs(); }); if (!document.fullscreenEnabled) $('tbFs').hidden = true;
$('rotFs').onclick = () => { tryFullscreen(); setTimeout(updateRotate, 400); };
document.addEventListener('fullscreenchange', () => { setTimeout(() => { layout(); updateRotate(); }, 150); });
function updateRotate() { $('rotate').hidden = !(screenName === 'game' && TOUCH && innerHeight > innerWidth); }

// ------------------------------------------------------------------ profil a obchod
function previewSkin(cv, id, size = 96) {
  cv.width = size * 2; cv.height = size * 2; const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height);
  g.save(); g.translate(cv.width / 2, cv.height / 2); const s = cv.width / 70; g.scale(s, s);
  const c = A.SKIN_COLORS(id); g.save(); g.rotate(-0.35); g.globalCompositeOperation = 'lighter'; const gr = g.createRadialGradient(0, 0, 4, 0, 0, 60); gr.addColorStop(0, A.hexA(c[2], 0.3)); gr.addColorStop(1, A.hexA(c[2], 0)); g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 60, -0.5, 0.5); g.fill(); g.restore();
  g.globalCompositeOperation = 'source-over'; A.drawPlayer(g, { x: 0, y: 0, aim: -0.35, c, w: 1, light: 1, walk: 0 }); g.restore();
}
function renderProfile() {
  const ok = !!(prof && prof.account); $('prof').hidden = !ok; $('nameField').hidden = ok;
  if (ok) { const d = prof.dark; $('pName').textContent = prof.name || 'Hráč'; $('pRec').textContent = `${d.wins} výher, ${d.kills} zabití`; $('pCoins').querySelector('b').textContent = d.coins; $('shopSub').textContent = d.coins + ' coinů'; }
  else { $('shopSub').textContent = 'skiny'; const n = $('name'); if (!n.value) n.value = LS.get('dark_name') || ''; }
}
async function loadProfile() { try { prof = await call('me', {}); } catch (e) { prof = null; } renderProfile(); }
$('name').addEventListener('input', () => LS.set('dark_name', $('name').value.trim()));
function renderShop() {
  const ok = !!(prof && prof.account); const d = ok ? prof.dark : null;
  $('shopCoins').textContent = ok ? d.coins : '–'; $('shopMsg').textContent = ok ? 'Skin mění barvu oblečení a světla svítilny. Ostatní hráči ti ho uvidí.' : 'Do obchodu se musíš přihlásit v portálu (Google), aby ti skiny a coiny zůstaly v účtu.';
  const grid = $('shopGrid'); grid.innerHTML = ''; grid.hidden = shopTab !== 'skins'; $('upList').hidden = shopTab !== 'ups'; document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === shopTab));
  if (shopTab === 'ups') $('shopMsg').textContent = ok ? 'Vylepšení platí ve všech hrách. Každé má 10 úrovní. Zbraně na mapě vidíš jen ty, pokud je soupeř nemá odemčené taky.' : 'Do obchodu se musíš přihlásit v portálu (Google), aby ti vylepšení zůstala v účtu.';
  renderUps(ok, d);
  for (const sk of (shopTab === 'skins' ? K.SKINS : [])) {
    const own = sk.price === 0 || (ok && d.own.includes(sk.id)); const eq = ok ? d.eq === sk.id : sk.price === 0;
    const el = document.createElement('div'); el.className = 'skin' + (eq ? ' eq' : '');
    const cv = document.createElement('canvas'); previewSkin(cv, sk.id); const nm = document.createElement('b'); nm.textContent = sk.n;
    const bt = document.createElement('button'); bt.type = 'button'; bt.className = 'btn' + (eq ? ' ok' : '');
    if (eq) { bt.textContent = 'Nasazeno'; bt.disabled = true; } else if (own) { bt.textContent = 'Nasadit'; bt.onclick = () => act('equip', sk); } else { bt.innerHTML = `Koupit ${sk.price} <i class="coin" style="width:13px;height:13px;vertical-align:-2px"></i>`; bt.disabled = !ok || d.coins < sk.price; bt.onclick = () => act('buy', sk); }
    el.append(cv, nm, bt); grid.append(el);
  }
}
let shopTab = 'skins';
function renderUps(ok, d) {
  const box = $('upList'); box.innerHTML = ''; if (shopTab !== 'ups') return;
  K.UPS.forEach((u, i) => {
    const lv = ok ? d.up[i] : 0, max = lv >= K.UP_MAX; const el = document.createElement('div'); el.className = 'up';
    const pips = Array.from({ length: K.UP_MAX }, (_, n) => `<i class="${n < lv ? 'on' : ''}"></i>`).join('');
    el.innerHTML = `<b>${u.n} <small>úroveň ${lv}/${K.UP_MAX}</small></b><p>${u.d}</p><div class="pips">${pips}</div><div class="val">Teď: ${K.upInfo(u.id, lv)}</div><div class="gain">${max ? 'Maximum' : 'Další: ' + K.upInfo(u.id, lv + 1) + (K.upGain(u.id, lv + 1) ? ' · ' + K.upGain(u.id, lv + 1) : '')}</div>`;
    const bt = document.createElement('button'); bt.type = 'button'; bt.className = 'btn';
    if (max) { bt.textContent = 'Plná úroveň'; bt.disabled = true; } else { const cost = K.upCost(lv + 1); bt.innerHTML = `Vylepšit ${cost} <i class="coin" style="width:13px;height:13px;vertical-align:-2px"></i>`; bt.disabled = !ok || d.coins < cost; bt.onclick = () => act('upgrade', { id: u.id }); }
    el.append(bt); box.append(el);
  });
}
document.querySelectorAll('.tab').forEach((t) => { t.onclick = () => { shopTab = t.dataset.tab; renderShop(); }; });
async function act(kind, sk) { try { prof = await call(kind, { id: sk.id }); sfx.coin(); renderProfile(); renderShop(); } catch (e) { toast(e.message); } }
$('bShop').onclick = async () => { if (!prof) await loadProfile(); renderShop(); $('shopModal').hidden = false; };
$('bHow').onclick = () => { $('howModal').hidden = false; };

// ------------------------------------------------------------------ nastavení hry (boti, kamarádi, trénink)
const setup = { mode: 'bots', slots: 4, level: 2, goal: 15 };
const savedSet = (() => { try { return JSON.parse(LS.get('dark_set')) || {}; } catch (e) { return {}; } })();
if ([2, 3, 4].includes(savedSet.slots)) setup.slots = savedSet.slots; if ([1, 2, 3].includes(savedSet.level)) setup.level = savedSet.level; if (K.GOALS.includes(savedSet.goal)) setup.goal = savedSet.goal;
function seg(el, items, cur, on) { el.innerHTML = ''; for (const [v, label, sub] of items) { const b = document.createElement('button'); b.type = 'button'; b.className = v === cur ? 'on' : ''; b.innerHTML = sub ? `<b>${label}</b><small>${esc(sub)}</small>` : label; b.onclick = () => { on(v); renderSetup(); }; el.append(b); } }
function renderSetup() {
  const m = setup.mode; $('setupTitle').textContent = m === 'train' ? 'Trénink' : m === 'create' ? 'Hra s kamarády' : 'Proti botům';
  seg($('slotsSeg'), [[2, '2'], [3, '3'], [4, '4']], setup.slots, (v) => { setup.slots = v; });
  $('slotsHint').textContent = m === 'create' ? `Až ${setup.slots} hráčů. Místa, která zůstanou prázdná, doplní boti.` : `Ty a ${setup.slots - 1} ${setup.slots === 2 ? 'bot' : setup.slots === 3 ? 'boti' : 'boti'}.`;
  seg($('levelSeg'), K.BOT_LEVELS.map((l, i) => [i + 1, `${i + 1}. ${l.n}`, l.d]), setup.level, (v) => { setup.level = v; });
  seg($('goalSeg'), K.GOALS.map((g) => [g, g + ' zabití']), setup.goal, (v) => { setup.goal = v; });
  $('setupNote').textContent = m === 'train' ? 'Trénink běží v tvém prohlížeči, bez čekání na server. Coiny se nepočítají.' : `Coiny dostaneš za zápas, kde opravdu bojuješ. Za boty 1. úrovně je jich míň (${Math.round(K.COINS.botFactor[0] * 100)} %), za 3. úroveň naplno.`;
  $('setupGo').firstChild.textContent = m === 'create' ? 'Založit místnost' : 'Začít';
}
$('bBots').onclick = () => { setup.mode = 'bots'; renderSetup(); $('setupModal').hidden = false; };
$('bTrain').onclick = () => { setup.mode = 'train'; renderSetup(); $('setupModal').hidden = false; };
$('bCreate').onclick = () => { setup.mode = 'create'; renderSetup(); $('setupModal').hidden = false; };
$('setupGo').onclick = () => {
  $('setupModal').hidden = true; LS.set('dark_set', JSON.stringify({ slots: setup.slots, level: setup.level, goal: setup.goal })); tryFullscreen(); audio();
  const s = { slots: setup.slots, level: setup.level, goal: setup.goal };
  if (setup.mode === 'train') startLocal(s); else connect({ t: setup.mode === 'create' ? 'create' : 'bot', ...s });
};

// ------------------------------------------------------------------ síť a místnosti
const net = { ws: null, code: null, token: null, you: -1, tries: 0, first: null, joined: false, closing: false, ping: 0 };
let room = null;
function send(o) { if (net.ws && net.ws.readyState === 1) net.ws.send(JSON.stringify(o)); }
function setStatus(t) { $('menuStatus').textContent = t || ''; }
const ids = () => ({ ...ident(), name: myName() });
function connect(first) { closeWs(); net.first = first; net.joined = false; net.closing = false; net.tries = 0; setStatus('Připojuju se k serveru… (první spojení může trvat až minutu, server se probouzí)'); open(); }
function open() {
  let w; try { w = new WebSocket(CFG.SERVER_URL); } catch (e) { setStatus('Server se nepodařilo spojit.'); return; }
  net.ws = w; const to = setTimeout(() => { if (w.readyState !== 1) { try { w.close(); } catch (e) { /* nic */ } } }, 70000);
  w.onopen = () => { clearTimeout(to); net.tries = 0; send(net.joined && net.code ? { t: 'resume', code: net.code, token: net.token } : { ...net.first, ...ids() }); net.ping = setInterval(() => send({ t: 'ping' }), 20000); };
  w.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } onMsg(m); };
  w.onclose = () => {
    clearTimeout(to); clearInterval(net.ping); if (net.ws !== w) return; net.ws = null; if (net.closing) return;
    if (net.joined && net.token && net.tries++ < 20) { $('conn').hidden = screenName !== 'game'; $('connMsg').textContent = 'Spojení se přerušilo, připojuju znovu…'; setTimeout(() => { if (!net.closing && !net.ws) open(); }, 1500); return; }
    if (!net.joined) setStatus('Server neodpovídá. Zkus to prosím za chvilku.');
    toMenu(true);
  };
  w.onerror = () => {};
}
function closeWs() { net.closing = true; clearInterval(net.ping); if (net.ws) { try { net.ws.close(); } catch (e) { /* nic */ } } net.ws = null; }
function leaveRoom() { send({ t: 'leave' }); closeWs(); net.joined = false; net.code = null; net.token = null; LS.del('dark_resume'); room = null; }
function toMenu(keepStatus) { G = null; room = null; if (!keepStatus) setStatus(''); net.joined = false; net.code = null; net.token = null; LS.del('dark_resume'); closeWs(); show('menu'); loadProfile(); }
function onMsg(m) {
  switch (m.t) {
    case 'joined': net.joined = true; net.code = m.code; net.token = m.token; net.you = m.you; LS.set('dark_resume', JSON.stringify({ code: m.code, token: m.token, at: Date.now() })); setStatus(''); $('conn').hidden = true; break;
    case 'state': onState(m); break;
    case 'tk': onSnap(m); break;
    case 'err': if (m.fatal) { LS.del('dark_resume'); setStatus(m.gone ? '' : m.msg || ''); toMenu(true); } else toast(m.msg || 'Chyba'); break;
    default:
  }
}
function onState(m) {
  room = m; net.you = m.you;
  if (m.phase === 'lobby') { if (screenName !== 'lobby') show('lobby'); renderLobby(m); return; }
  if (!G || G.matchId !== m.matchId) beginGame(m);
  G.players.forEach((p, i) => { const q = m.players[i]; if (q) { p.name = q.name; if (q.skin !== p.skin) { p.skin = q.skin; p.c = A.SKIN_COLORS(q.skin); } p.bot = q.bot; } });
  G.pHint = m.solo ? '' : 'Hra běží dál, i když otevřeš menu.';
  if (m.phase === 'over' && m.result) showResult(m); else $('result').hidden = true;
}
function renderLobby(m) {
  $('roomCode').textContent = m.code; $('lobbyTitle').textContent = m.quick ? 'Rychlá online hra' : 'Hra s kamarády';
  $('lobbySet').textContent = `${m.set.slots} hráči celkem · boti: ${K.BOT_NAMES[m.set.level - 1]} · do ${m.set.goal} zabití`;
  let html = ''; for (let i = 0; i < m.set.slots; i++) { const p = m.players[i]; if (p) { const c = A.SKIN_COLORS(p.skin || 'd0'); html += `<div class="slot${i === m.you ? ' me' : ''}"><i class="dot" style="border-color:${c[1]};background:${c[0]}"></i><b>${esc(p.name)}</b><small>${i === m.host ? 'zakladatel' : ''}${p.connected ? '' : ' · odpojen'}</small></div>`; } else html += `<div class="slot empty"><i class="dot" style="border-color:#33424d"></i>Volné místo (doplní bot)</div>`; }
  $('slots').innerHTML = html;
  const host = m.host === m.you; $('startBtn').hidden = !host;
  $('lobbyHint').textContent = m.quick ? (m.auto != null ? `Hra začne za ${m.auto} s. Chybějící hráče doplní boti.` : 'Hledám spoluhráče…') : host ? 'Pošli kamarádům kód nebo odkaz. Hru můžeš začít kdykoli, prázdná místa doplní boti.' : 'Čekáme, až zakladatel začne hru.';
  $('copyLink').hidden = m.quick;
}
$('startBtn').onclick = () => { tryFullscreen(); send({ t: 'start' }); };
$('leaveLobby').onclick = () => { leaveRoom(); toMenu(); };
$('copyLink').onclick = async () => { const url = location.origin + location.pathname + '?kod=' + (room ? room.code : ''); try { await navigator.clipboard.writeText(url); toast('Odkaz je zkopírovaný.'); } catch (e) { toast(url, 6000); } };
$('bQuick').onclick = () => { tryFullscreen(); audio(); connect({ t: 'quick' }); };
$('joinForm').onsubmit = (e) => { e.preventDefault(); const c = $('code').value.trim().toUpperCase(); if (c.length !== 4) { setStatus('Kód má čtyři písmena.'); return; } tryFullscreen(); audio(); connect({ t: 'join', code: c }); };
$('code').addEventListener('input', () => { $('code').value = $('code').value.toUpperCase().replace(/[^A-Z]/g, ''); });

// ------------------------------------------------------------------ hra: stav
let G = null;
function mkPlayers(list) {
  return list.map((p) => { const up = K.cleanUp(p.up), c = K.coneOf(up[1]); return { name: p.name, skin: p.skin, c: A.SKIN_COLORS(p.skin), bot: p.bot || 0, walk: 0, last: null, up, half: c.half, range: c.range, amb: c.amb, hpMax: K.hpOf(up[2]), spd: K.speedOf(up[0]) }; });
}
function newGame(over) {
  const g = { local: false, matchId: 0, players: [], me: 0, map: null, mapCv: null, mm: null, seed: 0, snaps: [], latest: null, pred: { x: 0, y: 0 }, off: { x: 0, y: 0 }, prev: null, cur: null, tickT: 0, pend: [], seq: 0, acc: 0, last: 0,
    aim: 0, light: 1, wantW: 0, srvW: 0, rq: false, tracers: [], sparks: [], flashes: [], corpses: [], hears: [], feed: [], hurt: 0, shake: 0, msgT: 0, over: false, paused: false, scoreKey: '', goal: 15, pHint: '', lastTm: -1, deadSeen: false };
  return Object.assign(g, over);
}
function beginGame(m) {
  const map = K.genMap(m.seed);
  G = newGame({ matchId: m.matchId, players: mkPlayers(m.players), me: m.you, map, mapCv: A.buildMapCanvas(map, m.seed), seed: m.seed, goal: m.set.goal, solo: m.solo });
  prepGame(); show('game'); $('result').hidden = true; $('pause').hidden = true; setMsg('');
}
function startLocal(set) {
  const seed = (Math.random() * 2 ** 31) | 0 || 1; const map = K.genMap(seed); const used = new Set([mySkin()]);
  const pl = [{ name: myName() || 'Ty', skin: mySkin(), bot: 0, up: prof && prof.account ? prof.dark.up : [0, 0, 0, 0] }];
  for (let i = 1; i < set.slots; i++) { const free = K.SKINS.filter((s) => !used.has(s.id)); const s = free[Math.floor(Math.random() * free.length)]; used.add(s.id); pl.push({ name: 'Bot ' + K.BOT_NAMES[set.level - 1] + (i > 1 ? ' ' + i : ''), skin: s.id, bot: set.level, up: new Array(4).fill(K.BOT_UP[set.level - 1]) }); }
  const sim = S.newSim({ seed, n: set.slots, goal: set.goal, ups: pl.map((p) => p.up) });
  G = newGame({ local: true, players: mkPlayers(pl), me: 0, map, mapCv: A.buildMapCanvas(map, seed), seed, goal: set.goal, sim, bots: pl.map((p, i) => (p.bot ? new Bot(p.bot - 1, i, (Math.random() * 2 ** 31) | 0) : null)), set, last: performance.now() });
  prepGame(); show('game'); $('result').hidden = true; $('pause').hidden = true; setMsg('');
  const sn = S.snapFor(sim, 0); sn.at = performance.now(); sn.pm = new Map(sn.p.map((x) => [x[0], x])); G.latest = sn; G.snaps = [sn]; const m = sn.me; G.pred = { x: m[0], y: m[1] }; G.cur = { x: m[0], y: m[1] }; G.prev = { x: m[0], y: m[1] }; G.aim = m[2]; S.clearEvents(sim);
}
function prepGame() {
  // minimapa: zdi se předkreslí jednou
  const mm = document.createElement('canvas'); mm.width = K.MW * 3; mm.height = K.MH * 3; const g = mm.getContext('2d'); g.fillStyle = 'rgba(6,10,13,.75)'; g.fillRect(0, 0, mm.width, mm.height); g.fillStyle = '#4a5964';
  for (let y = 0; y < K.MH; y++) for (let x = 0; x < K.MW; x++) if (G.map.g[y * K.MW + x]) g.fillRect(x * 3, y * 3, 3, 3); G.mm = mm;
  G.items = G.sim ? G.sim.items : K.buildItems(G.map, G.players.map((p) => p.up[3]));   // předměty a jejich majitelé (stejně jako na serveru)
  G.light = 1; G.wantW = 0; G.srvW = 0; releaseInputs(); $('wslots').innerHTML = Array.from({ length: K.NW }, (_, i) => `<span data-i="${i}" title="${K.WEAPONS[i].n}">${(i + 1) % 10}</span>`).join('');
  const pk = $('pauseBtn'); pk.hidden = false;
}

// ------------------------------------------------------------------ hra: snímky a události
function onSnap(m) {
  if (!G || G.local) return;
  m.at = performance.now(); m.pm = new Map(m.p.map((a) => [a[0], a])); G.snaps.push(m); if (G.snaps.length > 14) G.snaps.shift(); G.latest = m;
  const me = m.me;
  if (me[4]) {   // oprava předpovědi podle serveru: přehraj příkazy, které server ještě nepotvrdil
    const old = { x: G.pred.x, y: G.pred.y }; G.pred.x = me[0]; G.pred.y = me[1]; G.pend = G.pend.filter((c) => c.q > m.ack);
    if (m.ph === 1) for (const c of G.pend) K.moveP(G.map, G.pred, c.mx, c.my, G.players[G.me].spd);
    const err = Math.hypot(old.x - G.pred.x, old.y - G.pred.y);
    if (err < 2.5) { G.pred.x = old.x; G.pred.y = old.y; } else if (err < 140) { G.off.x += old.x - G.pred.x; G.off.y += old.y - G.pred.y; } else { G.off.x = 0; G.off.y = 0; G.prev = null; }
    G.cur = { x: G.pred.x, y: G.pred.y }; if (!G.prev) G.prev = { ...G.cur };
  } else { G.pred.x = me[0]; G.pred.y = me[1]; G.pend = []; G.cur = { ...G.pred }; G.prev = { ...G.cur }; G.off.x = G.off.y = 0; }
  if (me[6] !== G.srvW) { G.srvW = me[6]; G.wantW = me[6]; }
  handleEvents(m.ev || [], m);
}
const colorOf = (i) => (G.players[i] ? G.players[i].c : K.SKINS[0].c);
function dist2me(x, y) { const p = myPos(); return Math.hypot(x - p.x, y - p.y); }
function handleEvents(evs, snap) {
  const now = performance.now(), me = G.me;
  for (const e of evs) {
    switch (e[0]) {
      case 'sh': { const sh = e[1]; G.tracers.push({ p: [e[2], e[3], e[4], e[5]], t0: now, c: colorOf(sh)[2] }); G.flashes.push({ x: e[2], y: e[3], t0: now, r: 130 }); if (e[7]) G.sparks.push({ x: e[4], y: e[5], t0: now, blood: 1 }); else G.sparks.push({ x: e[4], y: e[5], t0: now, blood: 0 });
        const d = sh === me ? 0 : dist2me(e[2], e[3]); if (sh !== me || true) sfx.gun(e[6], sh === me ? 0.9 : clamp(1 - d / 1100, 0.15, 1)); if (sh === me) G.shake = Math.max(G.shake, [1.8, 1.4, 5, 4, 3.4, 1.4, 5.5, 5, 1.3, 1][e[6]] || 1.8); break; }
      case 'hr': { G.hears.push({ a: e[1], v: e[2], t0: now }); sfx.gun(e[3], 0.4 * e[2] + 0.1, true); break; }
      case 'ht': { if (e[1] === me) { G.hurt = 1; sfx.hurt(); G.shake = Math.max(G.shake, 6); } else if (e[5] === me) sfx.hit(); break; }
      case 'kl': { G.corpses.push({ x: e[4], y: e[5], t0: now, c: colorOf(e[1]) }); addFeed(e[2], e[1]); if (e[1] === me) { sfx.die(); G.deadSeen = true; } if (e[2] === me && e[1] !== me) sfx.coin(); break; }
      case 'pk': if (e[2] === me) { sfx.pick(); const k = G.items[e[1]]; if (k) flashMsg(k.k === 0 ? '+ zdraví' : K.WEAPONS[k.k].n); } break;
      case 'go': sfx.go(); flashMsg('START', 900); break;
      default:
    }
  }
}
function addFeed(by, v) {
  const f = $('feed'); const d = document.createElement('div'); const a = G.players[by], b = G.players[v]; d.style.setProperty('--c', (a ? a.c[1] : '#fff'));
  d.textContent = by === v ? `${b ? b.name : '?'} se zničil` : `${a ? a.name : '?'} zničil ${b ? b.name : '?'}`; f.append(d); setTimeout(() => d.remove(), 5000); while (f.children.length > 4) f.firstChild.remove();
}
function setMsg(html) { const m = $('msg'); if (!html) { m.hidden = true; return; } m.innerHTML = html; m.hidden = false; }
function flashMsg(t, ms = 1200) { setMsg(esc(t)); G.msgT = performance.now() + ms; }

// ------------------------------------------------------------------ hra: vstup
const keys = new Set(); let mouse = { x: 0, y: 0, down: false, has: false };
const KEYMAP = { KeyW: 'U', ArrowUp: 'U', KeyS: 'D', ArrowDown: 'D', KeyA: 'L', ArrowLeft: 'L', KeyD: 'R', ArrowRight: 'R' };
const stickV = { L: { id: -1, x: 0, y: 0, ox: 0, oy: 0 }, R: { id: -1, x: 0, y: 0, ox: 0, oy: 0 } };
function releaseInputs() { keys.clear(); mouse.down = false; for (const s of Object.values(stickV)) { s.id = -1; s.x = s.y = 0; } document.querySelectorAll('.stick').forEach((e) => e.classList.remove('on')); }
addEventListener('keydown', (e) => {
  if (screenName !== 'game' || /INPUT|TEXTAREA/.test((document.activeElement || {}).tagName || '')) return;
  if (e.code === 'Escape') { if ($('pause').hidden) $('pauseBtn').click(); else $('pResume').click(); return; }
  if (KEYMAP[e.code]) { keys.add(KEYMAP[e.code]); e.preventDefault(); }
  if (e.repeat) return;
  if (e.code === 'KeyF') toggleLight(); else if (e.code === 'KeyR') { if (G) G.rq = true; } else if (e.code === 'KeyQ') cycleWeapon(); else if (/^Digit[0-9]$/.test(e.code)) pickWeapon((Number(e.code.slice(5)) + 9) % 10);
});
addEventListener('keyup', (e) => { if (KEYMAP[e.code]) keys.delete(KEYMAP[e.code]); });
addEventListener('blur', releaseInputs);
const cvEl = $('cv');
cvEl.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { mouse.x = e.clientX; mouse.y = e.clientY; mouse.has = true; } });
cvEl.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') return; mouse.x = e.clientX; mouse.y = e.clientY; mouse.has = true; if (e.button === 0) mouse.down = true; else if (e.button === 2) toggleLight(); audio(); });
addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse' && e.button === 0) mouse.down = false; });
cvEl.addEventListener('contextmenu', (e) => e.preventDefault());
cvEl.addEventListener('wheel', (e) => { e.preventDefault(); cycleWeapon(e.deltaY > 0 ? 1 : -1); }, { passive: false });
function toggleLight() { if (!G) return; G.light = G.light ? 0 : 1; sfx.light(); }
function haveBit(w) { return G && G.latest && ((G.latest.me[9] >> w) & 1); }
function pickWeapon(w) { if (G && haveBit(w)) { G.wantW = w; sfx.click(); } }
function cycleWeapon(dir = 1) { if (!G) return; for (let i = 1; i <= K.NW; i++) { const w = (G.wantW + dir * i + K.NW * 2) % K.NW; if (haveBit(w)) { G.wantW = w; sfx.click(); return; } } }
function bindZone(side) {
  const zone = $(side === 'L' ? 'zoneL' : 'zoneR'), st = $(side === 'L' ? 'stickL' : 'stickR'), s = stickV[side], knob = st.firstElementChild, R = 52;
  zone.addEventListener('pointerdown', (e) => { if (s.id >= 0) return; e.preventDefault(); s.id = e.pointerId; s.ox = e.clientX; s.oy = e.clientY; s.x = s.y = 0; try { zone.setPointerCapture(e.pointerId); } catch (er) { /* nic */ } const r = zone.getBoundingClientRect(); st.style.left = e.clientX - r.left + 'px'; st.style.top = e.clientY - r.top + 'px'; knob.style.transform = ''; st.classList.add('on'); audio(); });
  zone.addEventListener('pointermove', (e) => { if (e.pointerId !== s.id) return; let dx = e.clientX - s.ox, dy = e.clientY - s.oy; const l = Math.hypot(dx, dy); if (l > R) { dx = (dx / l) * R; dy = (dy / l) * R; } s.x = dx / R; s.y = dy / R; knob.style.transform = `translate(${dx}px,${dy}px)`; });
  const end = (e) => { if (e.pointerId !== s.id) return; s.id = -1; s.x = s.y = 0; st.classList.remove('on'); };
  zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end); zone.addEventListener('lostpointercapture', end);
}
bindZone('L'); bindZone('R');
function tbtn(id, on) { const b = $(id); b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.classList.add('down'); on(); audio(); }); const up = () => b.classList.remove('down'); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up); }
tbtn('tbR', () => { if (G) G.rq = true; }); tbtn('tbF', toggleLight); tbtn('tbW', () => cycleWeapon(1));
const shoot = { down: false };
{ const b = $('tbS'); const dn = (e) => { e.preventDefault(); shoot.down = true; b.classList.add('down'); audio(); try { b.setPointerCapture(e.pointerId); } catch (er) { /* nic */ } }; const up = () => { shoot.down = false; b.classList.remove('down'); };
  b.addEventListener('pointerdown', dn); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up); }
function readMove() {
  let mx = 0, my = 0;
  if (keys.has('L')) mx -= 1; if (keys.has('R')) mx += 1; if (keys.has('U')) my -= 1; if (keys.has('D')) my += 1;
  const l = stickV.L; if (l.id >= 0) { if (Math.abs(l.x) > 0.3) mx = Math.sign(l.x); if (Math.abs(l.y) > 0.3) my = Math.sign(l.y); }
  return [mx, my];
}

// ------------------------------------------------------------------ hra: tik (30× za sekundu)
function myPos() { if (!G) return { x: 0, y: 0 }; const k = clamp((performance.now() - G.tickT) / TICK_MS, 0, 1); const a = G.prev || G.cur || G.pred, b = G.cur || G.pred; return { x: lerp(a.x, b.x, k) + G.off.x, y: lerp(a.y, b.y, k) + G.off.y }; }
let L = { w: 1, h: 1, sc: 1, dpr: 1, camX: 0, camY: 0 };
function screenOfMe() { const p = myPos(); return [(p.x - L.camX) * L.sc / L.dpr, (p.y - L.camY) * L.sc / L.dpr]; }
function inputTick(now) {
  const paused = !$('pause').hidden; const lat = G.latest; const alive = lat ? lat.me[4] : 1;
  let [mx, my] = paused ? [0, 0] : readMove(); let fire = 0;
  if (!paused) {
    const r = stickV.R;
    if (r.id >= 0 && Math.hypot(r.x, r.y) > 0.2) { G.aim = Math.atan2(r.y, r.x); if (Math.hypot(r.x, r.y) > 0.6) fire = 1; }
    else if (mouse.has && !TOUCH) { const [sx, sy] = screenOfMe(); G.aim = Math.atan2(mouse.y - sy, mouse.x - sx); }
    if (mouse.down || shoot.down) fire = 1;
    if (fire && TOUCH && !mouse.down && lat && !K.WEAPONS[lat.me[6]].auto) { G.semi = !G.semi; fire = G.semi ? 1 : 0; }   // na dotyku drží prst = opakované střílení i u poloautomatů
  }
  const cmd = { q: ++G.seq, mx, my, a: Math.round(G.aim * 100) / 100, f: fire, l: G.light, r: G.rq ? 1 : 0, w: G.wantW };
  if (G.rq && lat && lat.me[10] === 0) sfx.reload(); G.rq = false;
  G.prev = G.cur || { x: G.pred.x, y: G.pred.y };
  if (G.local) {
    const cmds = G.sim.p.map((_, i) => (i === 0 ? cmd : G.bots[i].step(G.sim)));
    S.step(G.sim, cmds); const sn = S.snapFor(G.sim, 0); sn.at = now; sn.pm = new Map(sn.p.map((a) => [a[0], a])); G.latest = sn; G.snaps.push(sn); if (G.snaps.length > 8) G.snaps.shift();
    G.pred = { x: sn.me[0], y: sn.me[1] }; G.cur = { x: sn.me[0], y: sn.me[1] }; if (sn.me[6] !== G.srvW) { G.srvW = sn.me[6]; G.wantW = sn.me[6]; }
    handleEvents(sn.ev, sn); S.clearEvents(G.sim);
    if (G.sim.over && !G.over) showLocalResult();
  } else {
    if (alive && lat && lat.ph === 1) K.moveP(G.map, G.pred, mx, my, G.players[G.me].spd);
    G.cur = { x: G.pred.x, y: G.pred.y }; G.pend.push(cmd); if (G.pend.length > 120) G.pend.shift(); send({ t: 'in', c: cmd });
  }
  G.tickT = now; G.off.x *= 0.82; G.off.y *= 0.82; if (Math.abs(G.off.x) < 0.1) G.off.x = 0; if (Math.abs(G.off.y) < 0.1) G.off.y = 0;
}

// ------------------------------------------------------------------ výsledek
function rankHtml(rank, names, youIdx) { return '<tr><th>#</th><th>Hráč</th><th>Zabití</th><th>Smrti</th></tr>' + rank.map((r, i) => { const p = names[r.idx]; return `<tr class="${r.idx === youIdx ? 'me' : ''}"><td>${i + 1}</td><td><i class="dot" style="display:inline-block;width:12px;height:12px;vertical-align:-1px;margin-right:6px;border-color:${p.c[1]};background:${p.c[0]}"></i>${esc(p.name)}</td><td>${r.kills}</td><td>${r.deaths}</td></tr>`; }).join(''); }
function showResult(m) {
  if (G.over) return; G.over = true; const r = m.result, you = m.you, win = r.winner === you, draw = r.winner < 0;
  setTimeout(() => {
    if (!G || G.matchId !== m.matchId) return; const cn = r.coins && r.coins[you];
    $('rTitle').textContent = draw ? 'Remíza' : win ? 'Vítězství' : 'Konec hry'; $('rTitle').className = win || draw ? '' : 'lose';
    $('rSub').textContent = draw ? 'Nikdo nevyhrál.' : win ? 'Ve tmě jsi byl nejlepší.' : `Vyhrál ${G.players[r.winner] ? G.players[r.winner].name : '?'}.`;
    $('rRank').innerHTML = rankHtml(r.rank, G.players, you);
    $('rCoins').innerHTML = cn && cn.gain > 0 ? `+${cn.gain} <i class="coin"></i>` : '';
    $('rWait').textContent = cn && cn.why === 'short' ? 'Coiny se počítají jen ze zápasu, kde opravdu bojuješ (aspoň 12 výstřelů a 40 s hry).' : cn && cn.why === 'left' ? 'Odešel jsi z rozehrané hry, coiny nejsou.' : '';
    $('rAgain').querySelector('b').textContent = 'Odveta'; $('rAgain').hidden = false; $('result').hidden = false; $('pause').hidden = true;
    if (win) sfx.win(); else if (!draw) sfx.lose(); if (cn && cn.gain > 0) setTimeout(sfx.coin, 400); loadProfile();
  }, 1500);
}
function showLocalResult() {
  const s = G.sim; G.over = true; const o = s.over; const win = o.winner === 0, draw = o.winner < 0;
  setTimeout(() => {
    if (!G || !G.local) return; $('rTitle').textContent = draw ? 'Remíza' : win ? 'Vítězství' : 'Konec hry'; $('rTitle').className = win || draw ? '' : 'lose'; $('rSub').textContent = 'Trénink';
    $('rRank').innerHTML = rankHtml(o.rank.map((i) => ({ idx: i, kills: s.p[i].kills, deaths: s.p[i].deaths })), G.players, 0); $('rCoins').textContent = ''; $('rWait').textContent = 'Trénink coiny nepočítá. Pro coiny hraj proti botům nebo online.';
    $('rAgain').querySelector('b').textContent = 'Znovu'; $('result').hidden = false; if (win) sfx.win(); else if (!draw) sfx.lose();
  }, 1500);
}
$('rAgain').onclick = () => { if (G && G.local) { startLocal(G.set); return; } send({ t: 'rematch' }); if (room && !room.solo) { $('rWait').textContent = 'Čekám, až budou chtít odvetu i ostatní…'; $('rAgain').querySelector('b').textContent = 'Čekám…'; } };
$('rMenu').onclick = () => { if (G && G.local) { toMenu(); return; } leaveRoom(); toMenu(); };
$('pauseBtn').onclick = () => { if (!G) return; $('pause').hidden = false; if (G.local) G.paused = true; $('pHint').textContent = G.local ? '' : G.pHint; $('pLeaveS').textContent = G.local || G.over ? '' : 'místo tebe dohraje bot'; };
$('pResume').onclick = () => { $('pause').hidden = true; if (G && G.local) { G.paused = false; G.last = performance.now(); } };
$('pLeave').onclick = () => { $('pause').hidden = true; if (G && !G.local) leaveRoom(); toMenu(); };

// ------------------------------------------------------------------ kreslení
const cv = $('cv'), ctx = cv.getContext('2d'); const dk = document.createElement('canvas'), dctx = dk.getContext('2d'); const DKS = 0.5;
let mmEl = null;
function layout() {
  if (screenName !== 'game') { resizeMenuBg(); return; }
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75); const w = Math.max(2, Math.round(innerWidth * dpr)), h = Math.max(2, Math.round(innerHeight * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; dk.width = Math.round(w * DKS); dk.height = Math.round(h * DKS); }
  L.w = w; L.h = h; L.dpr = dpr; L.sc = Math.max(0.35, h / VIEW_H);
  if (!mmEl) { mmEl = document.createElement('canvas'); mmEl.id = 'mm'; mmEl.width = K.MW * 3; mmEl.height = K.MH * 3;  $('hud').append(mmEl); }
}
addEventListener('resize', () => { layout(); updateRotate(); }); addEventListener('orientationchange', () => setTimeout(() => { layout(); updateRotate(); }, 200));
const DELAY = 100;
function pickSnap(now) {
  const s = G.snaps; if (!s.length) return null; const last = s[s.length - 1]; const delay = G.local ? 34 : DELAY;
  if (s.length < 2) return { a: last, b: last, k: 0 }; const t = now - delay; if (t >= last.at) return { a: last, b: last, k: 0 }; if (t <= s[0].at) return { a: s[0], b: s[0], k: 0 };
  for (let i = s.length - 1; i > 0; i--) if (s[i - 1].at <= t) { const a = s[i - 1], b = s[i]; return { a, b, k: clamp((t - a.at) / Math.max(1, b.at - a.at), 0, 1) }; }
  return { a: last, b: last, k: 0 };
}
const angL = (a, b, t) => { let d = b - a; d = ((d + Math.PI * 3) % (Math.PI * 2)) - Math.PI; return a + d * t; };
function render(now) {
  const W = L.w, H = L.h, sc = L.sc; const lat = G.latest; if (!lat) return;
  const pk = pickSnap(now); const my = myPos(); const me = lat.me; const alive = me[4];
  const aimx = Math.cos(G.aim) * 45, aimy = Math.sin(G.aim) * 45; const vw = W / sc, vh = H / sc;
  let cx = my.x + (alive ? aimx : 0), cy = my.y + (alive ? aimy : 0);
  cx = K.WW <= vw ? K.WW / 2 : clamp(cx, vw / 2, K.WW - vw / 2); cy = K.WH <= vh ? K.WH / 2 : clamp(cy, vh / 2, K.WH - vh / 2);
  const shx = G.shake > 0.2 ? (Math.random() - 0.5) * G.shake : 0, shy = G.shake > 0.2 ? (Math.random() - 0.5) * G.shake : 0; G.shake *= 0.85;
  L.camX = cx - vw / 2 + shx; L.camY = cy - vh / 2 + shy;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.setTransform(sc, 0, 0, sc, -L.camX * sc, -L.camY * sc); ctx.imageSmoothingEnabled = true;
  ctx.drawImage(G.mapCv, 0, 0);
  // věci na zemi
  G.corpses = G.corpses.filter((c) => now - c.t0 < 9000); for (const c of G.corpses) A.drawCorpse(ctx, c.x, c.y, c.c, now - c.t0);
  G.items.forEach((d, k) => { if (!((d.own >> G.me) & 1)) return; ctx.save(); ctx.translate(d.x, d.y); A.drawPickup(ctx, d.k, now, (lat.pk >> k) & 1, false); ctx.restore(); });   // jen to, co vidím já
  // ostatní hráči (jen ti, které server poslal)
  const vis = [];
  const idxs = new Set([...pk.b.pm.keys()]);
  for (const i of idxs) {
    const b = pk.b.pm.get(i), a = pk.a.pm ? pk.a.pm.get(i) : null; if (!G.players[i]) continue;
    let x = b[1], y = b[2], aim = b[3];
    if (a && pk.a !== pk.b) { x = lerp(a[1], b[1], pk.k); y = lerp(a[2], b[2], pk.k); aim = angL(a[3], b[3], pk.k); }
    const P = G.players[i]; if (P.last) P.walk += Math.hypot(x - P.last.x, y - P.last.y) * 0.13; P.last = { x, y };
    vis.push({ i, x, y, aim, hp: b[4], light: b[5], flash: b[6], inv: b[7], w: b[8] });
    A.drawPlayer(ctx, { x, y, aim, c: P.c, w: b[8], light: b[5], walk: P.walk, inv: b[7], t: now / 1000 });
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(x - 16, y - 30, 32, 5); const hr = clamp(b[4] / P.hpMax, 0, 1); ctx.fillStyle = hr > 0.5 ? '#7dff7d' : '#ff6a4a'; ctx.fillRect(x - 15, y - 29, 30 * hr, 3);
    ctx.font = '11px ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillText(P.name, x, y - 35);
  }
  for (const i of [...G.players.keys()]) if (!idxs.has(i) && G.players[i]) G.players[i].last = null;
  const myP = G.players[G.me];
  if (alive) { if (G.mlast) myP.walk += Math.hypot(my.x - G.mlast.x, my.y - G.mlast.y) * 0.13; G.mlast = { x: my.x, y: my.y }; A.drawPlayer(ctx, { x: my.x, y: my.y, aim: G.aim, c: myP.c, w: me[6], light: G.light, walk: myP.walk, inv: me[12], t: now / 1000 }); } else G.mlast = null;
  // světla a tma
  const lights = [];
  if (alive) { lights.push({ x: my.x, y: my.y, aim: G.aim, cone: !!G.light, half: myP.half, range: myP.range, amb: myP.amb + 24, ambA: 1, tint: myP.c[2] }); } else lights.push({ x: my.x, y: my.y, amb: 70, ambA: 0.8 });
  for (const v of vis) { const Pv = G.players[v.i], c = Pv.c; if (v.light) lights.push({ x: v.x, y: v.y, aim: v.aim, cone: true, half: Pv.half, range: Pv.range, amb: 46, ambA: 0.75, tint: c[2] }); else lights.push({ x: v.x, y: v.y, amb: 34, ambA: 0.55 }); }
  G.flashes = G.flashes.filter((f) => now - f.t0 < 90); for (const f of G.flashes) lights.push({ x: f.x, y: f.y, amb: f.r, ambA: 0.9 * (1 - (now - f.t0) / 90) });
  G.sparks = G.sparks.filter((s) => now - s.t0 < 320); for (const s of G.sparks) lights.push({ x: s.x, y: s.y, amb: 44, ambA: 0.8 * (1 - (now - s.t0) / 320) });
  dctx.setTransform(1, 0, 0, 1, 0, 0); dctx.globalCompositeOperation = 'source-over'; dctx.clearRect(0, 0, dk.width, dk.height); dctx.fillStyle = 'rgba(2,4,7,0.955)'; dctx.fillRect(0, 0, dk.width, dk.height);
  dctx.setTransform(sc * DKS, 0, 0, sc * DKS, -L.camX * sc * DKS, -L.camY * sc * DKS); A.cutLights(dctx, G.map, lights);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(dk, 0, 0, W, H);
  ctx.setTransform(sc, 0, 0, sc, -L.camX * sc, -L.camY * sc); A.tintLights(ctx, G.map, lights);
  // nad tmou: značky předmětů, stopy kulek, jiskry
  G.items.forEach((d, k) => { if (!((lat.pk >> k) & 1) || !((d.own >> G.me) & 1)) return; ctx.save(); ctx.translate(d.x, d.y); ctx.globalCompositeOperation = 'lighter'; const gr = ctx.createRadialGradient(0, 0, 1, 0, 0, 22); const col = d.k === 0 ? '#ff4a5a' : '#ffd24a'; gr.addColorStop(0, A.hexA(col, 0.4 + Math.sin(now * 0.005 + k) * 0.12)); gr.addColorStop(1, A.hexA(col, 0)); ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, 22, 0, 6.3); ctx.fill(); ctx.restore(); });
  G.tracers = G.tracers.filter((t) => now - t.t0 < 160); for (const t of G.tracers) A.drawTracer(ctx, t.p, (now - t.t0) / 160, t.c);
  for (const s of G.sparks) A.drawSpark(ctx, s.x, s.y, (now - s.t0) / 320, s.blood);
  // šipky ke slyšeným výstřelům
  ctx.setTransform(1, 0, 0, 1, 0, 0); G.hears = G.hears.filter((h) => now - h.t0 < 1400);
  for (const h of G.hears) { const k = (now - h.t0) / 1400, R = Math.min(W, H) / 2 - 36 * L.dpr; const sx = W / 2 + Math.cos(h.a) * R, sy = H / 2 + Math.sin(h.a) * R; ctx.save(); ctx.translate(sx, sy); ctx.rotate(h.a); ctx.globalAlpha = (1 - k) * (0.35 + h.v * 0.65); ctx.fillStyle = '#ffd98a'; const z = 10 * L.dpr; ctx.beginPath(); ctx.moveTo(z, 0); ctx.lineTo(-z * 0.7, z * 0.8); ctx.lineTo(-z * 0.7, -z * 0.8); ctx.closePath(); ctx.fill(); ctx.restore(); }
  // zásah: červený okraj
  if (G.hurt > 0.02) { const gr = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.65); gr.addColorStop(0, 'rgba(160,0,0,0)'); gr.addColorStop(1, `rgba(190,10,10,${0.65 * G.hurt})`); ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H); G.hurt *= 0.93; }
  if (alive && me[3] < G.players[G.me].hpMax * 0.3) { const k = 0.18 + 0.12 * Math.sin(now * 0.012); const gr = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.7); gr.addColorStop(0, 'rgba(120,0,0,0)'); gr.addColorStop(1, `rgba(120,0,0,${k})`); ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H); }
  // zaměřovač
  if (!TOUCH && mouse.has && alive) { ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.5 * L.dpr; const mx = mouse.x * L.dpr, my2 = mouse.y * L.dpr, r = 8 * L.dpr; ctx.beginPath(); ctx.arc(mx, my2, r, 0, 6.3); ctx.moveTo(mx - r * 1.8, my2); ctx.lineTo(mx - r * 0.5, my2); ctx.moveTo(mx + r * 0.5, my2); ctx.lineTo(mx + r * 1.8, my2); ctx.moveTo(mx, my2 - r * 1.8); ctx.lineTo(mx, my2 - r * 0.5); ctx.moveTo(mx, my2 + r * 0.5); ctx.lineTo(mx, my2 + r * 1.8); ctx.stroke(); }
  drawMinimap(my, vis);
  updateHud(lat, pk);
}
function drawMinimap(my, vis) {
  const g = mmEl.getContext('2d'); g.clearRect(0, 0, mmEl.width, mmEl.height); g.drawImage(G.mm, 0, 0); const k = 3 / K.TILE;
  const lat = G.latest; G.items.forEach((d, i) => { if (((lat.pk >> i) & 1) && ((d.own >> G.me) & 1)) { g.fillStyle = d.k === 0 ? '#ff4a5a' : '#ffd24a'; g.fillRect(d.x * k - 1, d.y * k - 1, 3, 3); } });
  for (const v of vis) { g.fillStyle = G.players[v.i].c[1]; g.beginPath(); g.arc(v.x * k, v.y * k, 2.2, 0, 6.3); g.fill(); }
  g.fillStyle = '#fff'; g.beginPath(); g.arc(my.x * k, my.y * k, 2.6, 0, 6.3); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1; g.beginPath(); g.moveTo(my.x * k, my.y * k); g.lineTo(my.x * k + Math.cos(G.aim) * 7, my.y * k + Math.sin(G.aim) * 7); g.stroke();
}
// ------------------------------------------------------------------ HUD
function updateHud(lat) {
  const me = lat.me; const hp = $('hpFill'); const hm = G.players[G.me].hpMax; hp.style.width = clamp((me[3] / hm) * 100, 0, 100) + '%'; hp.parentNode.classList.toggle('hi', me[3] > hm * 0.5); $('hpNum').textContent = Math.round(me[3]);
  const w = K.WEAPONS[me[6]]; $('wName').textContent = w.n; $('wAmmo').textContent = me[7]; $('wRes').textContent = w.res < 0 ? '/ ∞' : '/ ' + me[8];
  $('rl').classList.toggle('on', me[10] > 0); $('rlFill').style.width = Math.round(me[10] * 100) + '%';
  document.querySelectorAll('#wslots span').forEach((s) => { const i = Number(s.dataset.i); s.classList.toggle('has', !!((me[9] >> i) & 1)); s.classList.toggle('cur', i === me[6]); });
  const lc = $('lightChip'); lc.classList.toggle('off', !G.light); lc.textContent = G.light ? 'Svítilna zapnutá' : 'Svítilna vypnutá';
  const key = lat.sc.map((s) => s.join(',')).join('|') + '/' + G.goal + '/' + G.me + G.players.map((p) => p.name + p.skin).join(); const sc = $('score');
  if (key !== G.scoreKey) { G.scoreKey = key; sc.innerHTML = lat.sc.map((s, i) => { const p = G.players[i]; return p ? `<div class="sc${i === G.me ? ' me' : ''}" style="--c:${p.c[1]}"><span>${esc(p.name)}</span><b>${s[0]}</b></div>` : ''; }).join(''); }
  const t = lat.tm; if (t !== G.lastTm) { if (lat.ph === 0 && t > 0 && t <= 3) sfx.tick(); G.lastTm = t; } $('tm').textContent = lat.ph === 0 ? 'Příprava' : Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0') + ' · do ' + G.goal;
  const now = performance.now();
  if (lat.ph === 0) setMsg(`${lat.tm}<small>Najdi zbraně a lékárničky. Světlo tě prozradí.</small>`);
  else if (!me[4] && !G.over) setMsg(`ZNIČEN<small>Návrat za ${Math.max(1, Math.ceil(me[5] / K.TPS))} s</small>`);
  else if (G.msgT && now > G.msgT) { G.msgT = 0; setMsg(''); } else if (!G.msgT && !$('msg').hidden) setMsg('');
}

// ------------------------------------------------------------------ hlavní smyčka
let lastFrame = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (screenName === 'menu') { drawMenuBg(now); return; }
  if (screenName !== 'game' || !G) return;
  lastFrame = now;
  if (G.local) { if (!G.paused) { G.acc += now - G.last; G.last = now; let n = 0; while (G.acc >= TICK_MS && n < 4) { G.acc -= TICK_MS; n++; inputTick(now); } if (G.acc > 150) G.acc = 0; } else G.last = now; }
  else { G.acc += now - (G.last || now); G.last = now; let n = 0; while (G.acc >= TICK_MS && n < 3) { G.acc -= TICK_MS; n++; inputTick(now); } if (G.acc > 120) G.acc = 0; }
  render(now);
}

// ------------------------------------------------------------------ pozadí menu: světlo se potulující tmou
const mbg = $('mbg'), mctx = mbg.getContext('2d'); let mW = 0, mH = 0; const bgDk = document.createElement('canvas'), bgd = bgDk.getContext('2d'); let bgFloor = null;
const dust = Array.from({ length: 50 }, (_, i) => ({ x: ((i * 97) % 1000) / 1000, y: ((i * 53) % 1000) / 1000, s: 0.5 + (i % 4) * 0.4, v: 0.00002 + (i % 5) * 0.00001 }));
function resizeMenuBg() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5); mW = Math.round(innerWidth * dpr); mH = Math.round(innerHeight * dpr);
  if (mbg.width !== mW || mbg.height !== mH) { mbg.width = mW; mbg.height = mH; bgDk.width = mW >> 1; bgDk.height = mH >> 1; bgFloor = document.createElement('canvas'); bgFloor.width = mW; bgFloor.height = mH; const g = bgFloor.getContext('2d'); g.fillStyle = '#141b21'; g.fillRect(0, 0, mW, mH); const T = 48 * dpr; g.strokeStyle = '#0c1115'; g.lineWidth = 2; for (let x = 0; x < mW; x += T) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, mH); g.stroke(); } for (let y = 0; y < mH; y += T) { g.beginPath(); g.moveTo(0, y); g.lineTo(mW, y); g.stroke(); } g.fillStyle = '#34424d'; for (const [fx, fy, fw, fh] of [[.08, .2, .1, .16], [.78, .6, .14, .12], [.62, .12, .08, .2], [.18, .66, .12, .1], [.46, .78, .1, .14]]) { g.fillRect(fx * mW, fy * mH, fw * mW, fh * mH); g.fillStyle = '#45565f'; g.fillRect(fx * mW, fy * mH, fw * mW, fh * mH * 0.8); g.fillStyle = '#34424d'; } }
}
let mbgT = 0;
function drawMenuBg(now) {
  if (now - mbgT < 33) return; mbgT = now; if (!mW) resizeMenuBg(); const c = mctx;
  c.drawImage(bgFloor, 0, 0);
  bgd.setTransform(1, 0, 0, 1, 0, 0); bgd.globalCompositeOperation = 'source-over'; bgd.fillStyle = 'rgba(2,4,7,.965)'; bgd.fillRect(0, 0, bgDk.width, bgDk.height);
  const t = now * 0.00035, ox = (0.5 + Math.sin(t * 1.3) * 0.32) * bgDk.width, oy = (0.55 + Math.cos(t * 0.9) * 0.25) * bgDk.height, a = Math.sin(t * 2.1) * 1.2 + (ox > bgDk.width / 2 ? Math.PI : 0) - 0.3;
  bgd.globalCompositeOperation = 'destination-out'; const R = Math.max(bgDk.width, bgDk.height) * 0.55; const gr = bgd.createRadialGradient(ox, oy, 5, ox, oy, R); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.6, 'rgba(0,0,0,.85)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  bgd.fillStyle = gr; bgd.beginPath(); bgd.moveTo(ox, oy); bgd.arc(ox, oy, R, a - 0.45, a + 0.45); bgd.closePath(); bgd.fill();
  const g2 = bgd.createRadialGradient(ox, oy, 2, ox, oy, 90); g2.addColorStop(0, 'rgba(0,0,0,.9)'); g2.addColorStop(1, 'rgba(0,0,0,0)'); bgd.fillStyle = g2; bgd.beginPath(); bgd.arc(ox, oy, 90, 0, 6.3); bgd.fill();
  c.drawImage(bgDk, 0, 0, mW, mH);
  c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = 'rgba(255,217,138,.05)'; c.beginPath(); c.moveTo(ox * 2, oy * 2); c.arc(ox * 2, oy * 2, R * 2, a - 0.45, a + 0.45); c.closePath(); c.fill();
  for (const d of dust) { d.y -= d.v * 16; if (d.y < -0.05) d.y = 1.05; const px = d.x * mW + Math.sin(now * 0.0006 + d.x * 9) * 14, py = d.y * mH; const dx = px - ox * 2, dy = py - oy * 2; const da = Math.atan2(dy, dx) - a; const inCone = Math.abs(((da + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.45 && Math.hypot(dx, dy) < R * 2; c.fillStyle = inCone ? 'rgba(255,230,170,.7)' : 'rgba(255,230,170,.05)'; c.fillRect(px, py, 1 + d.s, 1 + d.s); }
  c.restore();
}

// ------------------------------------------------------------------ start
function init() {
  refreshAudioBtns(); renderProfile(); layout(); requestAnimationFrame(frame); loadProfile();
  const q = new URLSearchParams(location.search).get('kod');
  if (q && /^[A-Za-z]{4}$/.test(q)) { history.replaceState(null, '', location.pathname); connect({ t: 'join', code: q.toUpperCase() }); return; }
  let rs = null; try { rs = JSON.parse(LS.get('dark_resume')); } catch (e) { /* nic */ }
  if (rs && rs.code && rs.token && Date.now() - (rs.at || 0) < 5 * 60_000) { closeWs(); net.joined = true; net.code = rs.code; net.token = rs.token; net.closing = false; setStatus('Vracím tě do hry…'); open(); }
}
window.__dark = { get G() { return G; }, startLocal, K, S, A, get room() { return room; }, get prof() { return prof; }, keys, show, mouse, stickV };
init();
