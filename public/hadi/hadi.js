// HADÍ ARÉNA – klient: menu, online arény, sólo proti botům, vykreslení hadů a ovládání (myš, klávesnice, dotyk).
import * as K from './shared.js?v=1';
import * as S from './sim.js?v=1';
import { botThink } from './bot.js?v=1';

const $ = (id) => document.getElementById(id);
const CFG = window.HADI_CONFIG || {};
const LS = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* nic */ } } };
const clamp = K.clamp, lerp = (a, b, t) => a + (b - a) * t;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const API = String(CFG.SERVER_URL || '').replace(/^wss:/, 'https:').replace(/^ws:/, 'http:').replace(/\/hadi\/?$/, '');
const TOUCH = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;
const ICON = {
  speaker: (off) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9.5h4l5-4v13l-5-4H3z" fill="currentColor"/>${off ? '<path d="M15.5 9l6 6m0-6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' : '<path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>'}</svg>`,
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>',
  full: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

// ------------------------------------------------------------------ identita
let memToken = null;
function getToken() {
  let t = null; try { t = JSON.parse(LS.get('bj_token')); } catch (e) { t = LS.get('bj_token'); }
  t = t || memToken;
  if (!t || !/^[A-Za-z0-9_-]{20,64}$/.test(t)) { const b = new Uint8Array(24); crypto.getRandomValues(b); t = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); LS.set('bj_token', JSON.stringify(t)); memToken = t; }
  return t;
}
function getSession() { let x = LS.get('portal_session'); try { x = JSON.parse(x); } catch (e) { /* surový řetězec */ } return typeof x === 'string' ? x : undefined; }
const ident = () => ({ token: getToken(), session: getSession() });
let me = null;
async function loadMe() {
  try { const r = await fetch(API + '/api/hadi/me', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ident()) }); me = await r.json(); } catch (e) { me = null; }
  $('who').innerHTML = me && me.account ? `Hraješ jako <b>${esc(me.name)}</b>` : 'Hraješ jako host. Přihlášené jméno z portálu se ukáže tady.';
}
const myName = () => (me && me.account ? me.name : 'Ty');

// ------------------------------------------------------------------ zvuk
let ac = null, muted = LS.get('hadi_mute') === '1';
function audio() { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; } } if (ac && ac.state === 'suspended') ac.resume(); return ac; }
function tone(f, d, type = 'sine', v = 0.06, slide = 0, delay = 0) {
  if (muted || !audio()) return; const t0 = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t0 + d);
  g.gain.setValueAtTime(v, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d); o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + d + 0.02);
}
let lastEat = 0, lastBoost = 0;
const sfx = {
  eat() { const t = performance.now(); if (t - lastEat < 70) return; lastEat = t; tone(620 + Math.random() * 260, 0.05, 'sine', 0.03); },
  boost() { const t = performance.now(); if (t - lastBoost < 170) return; lastBoost = t; tone(150, 0.12, 'sawtooth', 0.022, 90); },
  die() { tone(260, 0.5, 'sawtooth', 0.1, -200); tone(120, 0.6, 'sine', 0.12, -60, 0.05); },
  kill() { tone(420, 0.1, 'triangle', 0.07, 300); tone(640, 0.14, 'triangle', 0.06, 300, 0.08); },
  click() { tone(900, 0.03, 'square', 0.04); },
};
function setMute(v) { muted = v; LS.set('hadi_mute', v ? '1' : '0'); $('muteBtn').innerHTML = ICON.speaker(muted); $('muteBtn').setAttribute('aria-pressed', String(!muted)); }
$('muteBtn').onclick = () => { setMute(!muted); audio(); };
$('fsBtn').innerHTML = ICON.full; $('tbFs').innerHTML = ICON.full; $('menuBtn').innerHTML = ICON.pause; setMute(muted);

// ------------------------------------------------------------------ barvy, vzhledy a obrázky (všechno kreslené kódem)
const hex2 = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const toHex = (a) => '#' + a.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
function hsl2hex(h, s, l) { s /= 100; l /= 100; const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); return toHex([f(0) * 255, f(8) * 255, f(4) * 255]); }
const SK = K.SKINS.map((sk) => {
  let cols = [], idx;
  if (sk.k === 'grad') { const a = hex2(sk.c[0]), b = hex2(sk.c[1]); for (let i = 0; i < 16; i++) cols.push(toHex(mixc(a, b, i / 15))); idx = (i, n) => Math.min(15, Math.floor((i / Math.max(1, n - 1)) * 16)); }
  else if (sk.k === 'stripe') { cols = sk.c.slice(); idx = (i) => Math.floor(i / sk.per) % 2; }
  else if (sk.k === 'dots') { cols = sk.c.slice(); idx = (i) => (i % sk.every === sk.every - 1 ? 1 : 0); }
  else { for (let i = 0; i < 24; i++) cols.push(hsl2hex((i / 24) * 360, 90, 58)); idx = (i) => i % 24; }
  return { cols, idx, glow: sk.k === 'rainbow' ? '#ffffff' : sk.c[0], name: sk.n };
});
const PCOL = K.PEL_HUES.map((h) => hsl2hex(h, 95, 62));
const sprCache = new Map();
function sphere(col) {
  let c = sprCache.get(col); if (c) return c; c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), rgb = hex2(col);
  const gr = g.createRadialGradient(24, 21, 3, 32, 32, 31); gr.addColorStop(0, toHex(mixc(rgb, [255, 255, 255], 0.6))); gr.addColorStop(0.45, col); gr.addColorStop(1, toHex(mixc(rgb, [0, 0, 0], 0.55)));
  g.fillStyle = gr; g.beginPath(); g.arc(32, 32, 31, 0, 6.2832); g.fill(); sprCache.set(col, c); return c;
}
function glowSpr(col, key = 'g') {
  const k = key + col; let c = sprCache.get(k); if (c) return c; c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), rgb = hex2(col);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},.7)`); gr.addColorStop(0.5, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},.22)`); gr.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); sprCache.set(k, c); return c;
}
function pelSpr(ci) {
  const k = 'p' + ci; let c = sprCache.get(k); if (c) return c; c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), rgb = hex2(PCOL[ci]);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, '#fff'); gr.addColorStop(0.2, PCOL[ci]); gr.addColorStop(0.45, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},.45)`); gr.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); sprCache.set(k, c); return c;
}
const PEL_R = [4.6, 6.4, 8.6, 11.2];
let hexPat = null;
function hexPattern(g) {
  if (hexPat) return hexPat; const w = 121, h = 70, s = 40.41, t = document.createElement('canvas'); t.width = w * 2; t.height = h * 2; const c = t.getContext('2d'); c.scale(2, 2); c.fillStyle = '#0b1226'; c.fillRect(0, 0, w, h);
  const hx = (cx, cy) => { c.beginPath(); for (let i = 0; i < 6; i++) { const a = (Math.PI / 3) * i; c.lineTo(cx + Math.cos(a) * (s - 1.6), cy + Math.sin(a) * (s - 1.6)); } c.closePath(); c.fillStyle = '#0e1730'; c.fill(); c.strokeStyle = '#18264a'; c.lineWidth = 1.6; c.stroke(); };
  for (const [cx, cy] of [[0, 0], [w / 2, h / 2], [w, 0], [0, h], [w, h]]) hx(cx, cy); hexPat = g.createPattern(t, 'repeat'); return hexPat;
}

/** Nakreslí hada: vzorky od hlavy k ocasu (obrazovkové souřadnice), r = poloměr hlavy na obrazovce. */
function drawSnake(g, SX, SY, n, r, skin, o) {
  const sk = SK[skin % SK.length], boost = o && o.boost, blink = o && o.blink; if (n < 1) return;
  if (blink) g.globalAlpha = 0.5 + 0.35 * Math.sin(o.now / 70);
  if (boost) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = (blink ? g.globalAlpha : 1) * 0.5; const gs = glowSpr(sk.glow); for (let i = n - 1; i >= 0; i -= 3) { const tp = i > n * 0.8 ? 0.6 : 1; g.drawImage(gs, SX[i] - r * 2.4 * tp, SY[i] - r * 2.4 * tp, r * 4.8 * tp, r * 4.8 * tp); } g.globalCompositeOperation = 'source-over'; g.globalAlpha = blink ? 0.5 + 0.35 * Math.sin(o.now / 70) : 1; }
  for (let i = n - 1; i >= 0; i--) {
    const f = i / n, taper = f > 0.8 ? 1 - ((f - 0.8) / 0.2) * 0.55 : 1, rad = r * taper * (i === 0 ? 1.08 : 1);
    g.drawImage(sphere(sk.cols[sk.idx(i, n)]), SX[i] - rad, SY[i] - rad, rad * 2, rad * 2);
  }
  g.globalAlpha = 1;
}
function drawHead(g, x, y, r, ang, look, now, id) {
  const ca = Math.cos(ang), sa = Math.sin(ang), cl = Math.cos(look), sl = Math.sin(look);
  const flick = Math.sin(now / 160 + id * 1.7); if (flick > 0.55 && r > 4) {   // jazýček
    const len = r * (0.9 + 0.55 * Math.sin(now / 38)); g.strokeStyle = '#ff4d6a'; g.lineWidth = Math.max(1.2, r * 0.13); g.lineCap = 'round'; g.beginPath(); g.moveTo(x + ca * r * 0.9, y + sa * r * 0.9); const ex = x + ca * (r + len), ey = y + sa * (r + len); g.lineTo(ex, ey); g.lineTo(ex + Math.cos(ang + 0.5) * r * 0.35, ey + Math.sin(ang + 0.5) * r * 0.35); g.moveTo(ex, ey); g.lineTo(ex + Math.cos(ang - 0.5) * r * 0.35, ey + Math.sin(ang - 0.5) * r * 0.35); g.stroke();
  }
  for (const side of [-1, 1]) {
    const ex = x + ca * r * 0.42 - sa * r * 0.58 * side, ey = y + sa * r * 0.42 + ca * r * 0.58 * side, er = r * 0.44;
    g.fillStyle = '#fff'; g.beginPath(); g.arc(ex, ey, er, 0, 6.2832); g.fill(); g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = Math.max(1, r * 0.06); g.stroke();
    g.fillStyle = '#10131c'; g.beginPath(); g.arc(ex + cl * er * 0.38, ey + sl * er * 0.38, er * 0.55, 0, 6.2832); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(ex + cl * er * 0.38 - er * 0.18, ey + sl * er * 0.38 - er * 0.2, er * 0.16, 0, 6.2832); g.fill();
  }
}

// ------------------------------------------------------------------ výběr vzhledu a menu
let skin = clamp(Number(LS.get('hadi_skin')) || 0, 0, K.SKINS.length - 1), level = Number(LS.get('hadi_lvl')) || 2;
function previewSnake(cv, i) {
  const g = cv.getContext('2d'), w = cv.width, h = cv.height; g.clearRect(0, 0, w, h); const n = 17, r = h * 0.16, SX = new Float32Array(n), SY = new Float32Array(n);
  for (let k = 0; k < n; k++) { const t = k / (n - 1); SX[k] = w * (0.86 - t * 0.76); SY[k] = h * (0.5 + Math.sin(t * 6.3 + 0.6) * 0.24); }
  drawSnake(g, SX, SY, n, r, i, null); drawHead(g, SX[0], SY[0], r * 1.08, Math.atan2(SY[0] - SY[1], SX[0] - SX[1]), 0, 0, 0);
}
function renderSkins(box, small) {
  box.innerHTML = '';
  K.SKINS.forEach((s, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'sk' + (i === skin ? ' on' : ''); b.style.setProperty('--c', SK[i].glow); b.setAttribute('aria-label', s.n);
    const cv = document.createElement('canvas'); cv.width = 200; cv.height = 100; previewSnake(cv, i); b.append(cv); if (!small) { const n = document.createElement('b'); n.textContent = s.n; b.append(n); }
    b.onclick = () => { skin = i; LS.set('hadi_skin', String(i)); sfx.click(); renderSkins($('skins'), false); renderSkins($('skins2'), true); describeSkin(); }; box.append(b);
  });
}
function describeSkin() { $('tdesc').innerHTML = `<b>${esc(K.SKINS[skin].n)}</b> Barvu ti na tebe nikdo nezapočítá, je jen na parádu. Z mrtvého hada zbude jídlo v jeho barvě.`; }
renderSkins($('skins'), false); renderSkins($('skins2'), true); describeSkin();
document.querySelectorAll('#lvl button').forEach((b) => { b.classList.toggle('on', Number(b.dataset.l) === level); b.onclick = () => { level = Number(b.dataset.l); LS.set('hadi_lvl', String(level)); document.querySelectorAll('#lvl button').forEach((x) => x.classList.toggle('on', x === b)); }; });
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => { b.closest('.modal').hidden = true; }; });
document.querySelectorAll('.modal').forEach((m) => m.addEventListener('pointerdown', (e) => { if (e.target === m) m.hidden = true; }));
$('bHow').onclick = () => { $('howModal').hidden = false; };
function toast(t, ms = 2800) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, ms); }
const setStatus = (t) => { $('status').textContent = t || ''; };

// pozadí menu: pomalu plující hadi
{
  const cv = $('mbg'), g = cv.getContext('2d'); let w = 0, h = 0, d = 1, ss = [];
  const fit = () => { d = Math.min(devicePixelRatio || 1, 2); w = cv.width = innerWidth * d; h = cv.height = innerHeight * d; ss = Array.from({ length: 6 }, (_, i) => ({ skin: (i * 3 + 1) % K.SKINS.length, y: ((i + 0.5) / 6) * h, A: (30 + Math.random() * 60) * d, om: 0.8 + Math.random() * 1.2, v: (28 + Math.random() * 40) * d * (i % 2 ? 1 : -1), x0: Math.random() * w, r: (7 + Math.random() * 8) * d, ph: Math.random() * 6 })); };
  addEventListener('resize', fit); fit(); const SX = new Float32Array(90), SY = new Float32Array(90);
  (function loop(tm) { requestAnimationFrame(loop); if ($('menu').hidden) return; g.clearRect(0, 0, w, h); const t = tm / 1000; g.globalAlpha = 0.17;
    for (const s of ss) { const n = 60, sp = s.r * 0.5, span = n * sp; const px = (u) => { const tt = t - u / s.v; return [(((s.x0 + s.v * t - u * Math.sign(s.v)) % (w + span * 2)) + (w + span * 2)) % (w + span * 2) - span, s.y + Math.sin(tt * s.om + s.ph + u / (60 * d)) * s.A]; };
      for (let i = 0; i < n; i++) { const [x, y] = px(i * sp); SX[i] = x; SY[i] = y; } drawSnake(g, SX, SY, n, s.r, s.skin, null); }
    g.globalAlpha = 1; })();
}

// ------------------------------------------------------------------ obrazovky, celá obrazovka
let screen = 'menu';
function show(name) { screen = name; $('menu').hidden = name !== 'menu'; $('game').hidden = name !== 'game'; if (name !== 'game') for (const id of ['dead', 'pause', 'conn', 'rotate']) $(id).hidden = true; $('touch').hidden = !(name === 'game' && TOUCH); layout(); updateRotate(); }
function tryFullscreen() {
  if (!TOUCH) return;
  try { const el = document.documentElement; if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); } catch (e) { /* nic */ }
  try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* nic */ }
}
function toggleFs() { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else tryFullscreen(); }
if (TOUCH && document.fullscreenEnabled) { $('fsBtn').hidden = false; $('fsBtn').onclick = toggleFs; }
$('tbFs').addEventListener('pointerdown', (e) => { e.preventDefault(); toggleFs(); }); if (!document.fullscreenEnabled) $('tbFs').hidden = true;
$('rotFs').onclick = () => { tryFullscreen(); setTimeout(updateRotate, 400); };
function updateRotate() { $('rotate').hidden = !(screen === 'game' && TOUCH && innerHeight > innerWidth); }
document.addEventListener('fullscreenchange', () => setTimeout(() => { layout(); updateRotate(); }, 150));

// ------------------------------------------------------------------ stav hry
const cv = $('cv'), ctx = cv.getContext('2d'), mm = $('mm'), mctx = mm.getContext('2d');
let G = null;
let ws = null, wantLeave = false;
const L = { w: 1, h: 1, dpr: 1 };
function layout() { const d = Math.min(devicePixelRatio || 1, 2); L.dpr = d; L.w = cv.width = Math.round(innerWidth * d); L.h = cv.height = Math.round(innerHeight * d); }
addEventListener('resize', () => { layout(); updateRotate(); }); layout();

function newGame(mode, you) {
  return { mode, you, players: new Map(), sn: new Map(), ghosts: [], fx: [], parts: [], floats: [], pel: [], pelKeys: new Map(), lb: [], mmDots: [], snap: null, camX: K.R, camY: K.R, zoom: 0.9, alive: 0, deadShown: false, hello: null, sim: null, me: null, lastSend: 0, lastPing: 0, rtt: 0, aimH: [], lastIn: '', acc: 0, step: 0, paused: false, code: '', prevM: 0, bornAt: performance.now(), vw: 900, vh: 500, boostPaid: 0, lastFloat: 0, rankKey: '', netKey: -1, hintT: performance.now() };
}
function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }

function connect(joinMsg) {
  closeNet(); setStatus('Připojuju…'); audio(); tryFullscreen();
  let done = false; const url = CFG.SERVER_URL; if (!url) { setStatus('Chybí adresa serveru (config.js).'); return; }
  try { ws = new WebSocket(url); } catch (e) { setStatus('Nejde se připojit.'); return; }
  const sock = ws; const to = setTimeout(() => { if (!done) { setStatus('Server se probouzí, zkus to za chvilku.'); try { sock.close(); } catch (e) { /* nic */ } } }, 25000);
  sock.onopen = () => sock.send(JSON.stringify({ t: 'join', ...ident(), skin, ...joinMsg }));
  sock.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.t === 'hello') { done = true; clearTimeout(to); startGame('online', m); } else if (m.t === 's') onSnap(m); else if (m.t === 'pong') { const r = (performance.now() - m.n) / 1000; if (G && r > 0 && r < 3) G.rtt = G.rtt ? G.rtt * 0.85 + r * 0.15 : r; } else if (m.t === 'err') { done = true; clearTimeout(to); setStatus(m.msg); toast(m.msg); if (G) { toMenu(); setStatus(m.msg); } } };
  sock.onclose = () => { clearTimeout(to); if (sock !== ws) return; ws = null; if (G && G.mode === 'online' && !wantLeave) { $('connMsg').textContent = 'Spojení se přerušilo…'; $('conn').hidden = false; } else if (!done) setStatus('Spojení se nepovedlo. Zkus to znovu.'); };
  sock.onerror = () => {};
}
function closeNet() { if (ws) { const s = ws; ws = null; try { s.onclose = null; s.close(); } catch (e) { /* nic */ } } }
function startGame(mode, hello) {
  G = newGame(mode, hello ? hello.you : 0); G.hello = hello; wantLeave = false; setStatus('');
  if (mode === 'online') { G.code = hello.code; $('codeChip').hidden = !hello.priv; $('codeChip').innerHTML = hello.priv ? `Kód arény <b>${hello.code}</b>` : ''; } else $('codeChip').hidden = true;
  $('feed').innerHTML = ''; $('dead').hidden = true; $('pause').hidden = true; $('conn').hidden = true; $('bhint').classList.remove('off'); show('game'); loopStart();
}
function startSolo() {
  closeNet(); audio(); tryFullscreen();
  const W = S.createWorld({ botFn: botThink, target: K.TARGET_POP, level }); const p = S.addPlayer(W, { name: myName(), skin }); S.fillBots(W);
  startGame('solo', { you: p.id, name: p.name }); G.sim = W; G.me = p; S.setInput(p, p.ha, 0);
}
function toMenu() { wantLeave = true; if (ws) { send({ t: 'leave' }); closeNet(); } G = null; show('menu'); setStatus(''); }
$('bOnline').onclick = () => connect({});
$('bPriv').onclick = () => connect({ priv: 1 });
$('bSolo').onclick = startSolo;
$('joinForm').onsubmit = (e) => { e.preventDefault(); const c = $('code').value.trim().toUpperCase(); if (c.length !== 4) { setStatus('Kód má čtyři písmena.'); return; } connect({ code: c }); };
$('code').addEventListener('input', () => { $('code').value = $('code').value.toUpperCase().replace(/[^A-Z]/g, ''); });
$('bConnMenu').onclick = toMenu; $('bToMenu').onclick = toMenu; $('bLeave').onclick = toMenu;
$('menuBtn').onclick = () => openPause(); $('bResume').onclick = () => closePause();
function openPause() { if (!G) return; $('pauseInfo').textContent = G.mode === 'solo' ? 'Hra je zastavená.' : 'V online aréně hra běží dál.'; $('pause').hidden = false; G.paused = G.mode === 'solo'; }
function closePause() { $('pause').hidden = true; if (G) G.paused = false; }
$('bAgain').onclick = () => respawn();
function respawn() { if (!G) return; $('dead').hidden = true; G.deadShown = false; G.deadBy = undefined; if (G.mode === 'online') send({ t: 'respawn', skin }); else S.spawn(G.sim, G.me, skin); G.bornAt = performance.now(); G.hintT = performance.now(); audio(); }

// ------------------------------------------------------------------ snímky: skládání hadů ze stopy
const feedName = (id) => { const p = G.players.get(id); return p ? p.name : '?'; };
function addFeed(html) { const d = document.createElement('div'); d.innerHTML = html; const f = $('feed'); f.append(d); while (f.children.length > 5) f.firstChild.remove(); setTimeout(() => d.remove(), 6000); }
function trim(s) {
  const target = K.lengthOf(s.m) + 90;
  while (s.x.length - s.t0 > 3) { const d = Math.hypot(s.x[s.t0 + 1] - s.x[s.t0], s.y[s.t0 + 1] - s.y[s.t0]); if (s.tl - d < target) break; s.tl -= d; s.t0++; }
  if (s.t0 > 400) { s.x.splice(0, s.t0); s.y.splice(0, s.t0); s.t0 = 0; }
}
function setBody(s, d) { s.x = d.x; s.y = d.y; s.t0 = 0; let tl = 0; for (let i = 1; i < s.x.length; i++) tl += Math.hypot(s.x[i] - s.x[i - 1], s.y[i] - s.y[i - 1]); s.tl = tl; }
function onSnap(m) {
  if (!G || (G.mode === 'online' && m.you !== G.you)) return; const now = performance.now(); G.snap = m;
  for (const [id, name, sk, bot] of m.pl) G.players.set(id, { id, name, skin: sk, bot });
  for (const e of m.ev) {
    if (e[0] === 'die') { const [, id, x, y, sk, r] = e; deathFx(x, y, r, sk, id, now); if (id === G.you) sfx.die(); }
    else if (e[0] === 'kill') {
      const [, killer, victim, vid, kid] = e;
      if (vid === G.you) G.deadBy = killer || '';
      if (kid === G.you) { sfx.kill(); toastKill(victim); }
      if (killer) { if (vid !== G.you) addFeed(`<b>${esc(killer)}</b> sestřelil hada ${esc(victim)}`); } else if (vid !== G.you) addFeed(`${esc(victim)} narazil do okraje`);
    }
  }
  const seen = new Set();
  for (const [id, hx, hy, ha, fl, mass, lf, body, sk] of m.sn) {
    seen.add(id); let s = G.sn.get(id);
    if (!s || s.lf !== lf) { s = { id, lf, skin: sk, x: [], y: [], t0: 0, tl: 0, hx, hy, ang: ha, om: 0, fl, m: mass, dm: mass, ts: now, tk: m.tk, dx: hx, dy: hy, init: false, SX: new Float32Array(900), SY: new Float32Array(900), n: 0, r: 10 }; G.sn.set(id, s); if (!body) { s.x.push(hx); s.y.push(hy); } }
    if (body) setBody(s, K.decodeBody(body)); else if (s.x.length) { const px = s.x[s.x.length - 1], py = s.y[s.y.length - 1]; s.x.push(hx); s.y.push(hy); s.tl += Math.hypot(hx - px, hy - py); }
    const dtk = m.tk - s.tk; if (dtk > 0 && s.tk) { const w = K.angDiff(s.ang, ha) / (dtk / K.TPS); s.om = lerp(s.om, clamp(w, -K.turnRate(mass) * 1.2, K.turnRate(mass) * 1.2), 0.4); }
    s.hx = hx; s.hy = hy; s.ang = ha; s.fl = fl; s.m = mass; s.ts = now; s.tk = m.tk; s.skin = sk; trim(s);
  }
  for (const [id, s] of G.sn) if (!seen.has(id)) { if (s.n > 1) G.ghosts.push({ SX: s.SX.slice(0, s.n), SY: s.SY.slice(0, s.n), n: s.n, r: s.r, skin: s.skin, t0: now }); G.sn.delete(id); }
  // jídlo: když zmizí u hlavy, doletí do ní
  if (m.pel) {
    const nk = new Map(); for (let i = 0; i < m.pel.length; i += 3) nk.set(m.pel[i] * 8192 + m.pel[i + 1], i);
    if (G.pelKeys.size) { let c = 0; for (const [key, i] of G.pelKeys) { if (nk.has(key) || c > 70) continue; const x = G.pel[i], y = G.pel[i + 1]; let best = null, bd = 1e9; for (const s of G.sn.values()) { const d = Math.hypot((s.init ? s.dx : s.hx) - x, (s.init ? s.dy : s.hy) - y); if (d < bd) { bd = d; best = s; } } if (best && bd < K.radiusOf(best.m) + 130) { G.fx.push({ x, y, ci: G.pel[i + 2] >> 2, to: best.id, t0: now }); c++; } } }
    G.pel = m.pel; G.pelKeys = new Map(); for (let i = 0; i < m.pel.length; i += 3) G.pelKeys.set(m.pel[i] * 8192 + m.pel[i + 1], i);
  }
  G.lb = m.lb; G.alive = m.alive; if (m.mm) G.mmDots = m.mm;
  if (m.alive && m.m > G.prevM + 0.4) sfx.eat(); G.prevM = m.m;
  if (!m.alive && !G.deadShown && now - G.bornAt > 800) { G.deadShown = true; setTimeout(() => { if (G && G.deadShown) showDead(m); }, 700); }
}
function toastKill(name) { toast(`Sestřelil jsi hada ${name}`, 1800); }
function deathFx(x, y, r, sk, id, now) {
  const c = SK[sk % SK.length]; for (let i = 0; i < 34; i++) { const a = Math.random() * 6.2832, v = 80 + Math.random() * 300; G.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t0: now, life: 450 + Math.random() * 450, col: c.cols[Math.floor(Math.random() * c.cols.length)], sz: 4 + Math.random() * 7 }); }
  G.fx.push({ x, y, ring: 1, r, col: c.glow, t0: now }); if (G.parts.length > 400) G.parts.splice(0, G.parts.length - 400);
}
function showDead(m) {
  const by = G.deadBy; const why = by === undefined ? '' : by ? `Narazil jsi do hada ${by}. ` : 'Narazil jsi do okraje arény. ';
  $('deadInfo').textContent = `${why}Nejdelší jsi byl ${m.peak}, sestřelil jsi ${m.kills}.`; renderSkins($('skins2'), true); $('dead').hidden = false;
}

// ------------------------------------------------------------------ ovládání
const keys = new Set(); const mouse = { x: 0, y: 0, has: false, down: false }; const stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 }; let tbBoost = false;
addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.has = true; });
addEventListener('mousedown', (e) => { if (e.button === 0 && screen === 'game' && e.target === cv) { mouse.down = true; audio(); } });
addEventListener('mouseup', (e) => { if (e.button === 0) mouse.down = false; });
addEventListener('keydown', (e) => {
  if (!G || screen !== 'game' || e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); keys.add('B'); } else if (e.code === 'Escape') { if ($('pause').hidden) openPause(); else closePause(); }
});
addEventListener('keyup', (e) => { if (e.code === 'Space') keys.delete('B'); });
addEventListener('blur', () => { keys.clear(); mouse.down = false; });
addEventListener('contextmenu', (e) => { if (screen === 'game') e.preventDefault(); });
let curAng = 0, curBoost = 0;
function readAim() {
  curBoost = (keys.has('B') || mouse.down || tbBoost) && G && G.alive && !G.paused ? 1 : 0;
  if (stick.id >= 0) { const l = Math.hypot(stick.x, stick.y); if (l > 0.12) curAng = Math.atan2(stick.y, stick.x); return; }
  if (TOUCH || !mouse.has) return;
  const dx = mouse.x - innerWidth / 2, dy = mouse.y - innerHeight / 2; if (Math.hypot(dx, dy) > 6) curAng = Math.atan2(dy, dx);
}
function bindStick() {
  const zone = $('zoneL'), st = $('stickL'), knob = st.firstElementChild, R = 56;
  zone.addEventListener('pointerdown', (e) => { if (stick.id >= 0) return; e.preventDefault(); stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; stick.x = stick.y = 0; try { zone.setPointerCapture(e.pointerId); } catch (er) { /* nic */ } const r = zone.getBoundingClientRect(); st.style.left = e.clientX - r.left + 'px'; st.style.top = e.clientY - r.top + 'px'; knob.style.transform = ''; st.classList.add('on'); audio(); });
  zone.addEventListener('pointermove', (e) => { if (e.pointerId !== stick.id) return; let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy; const l = Math.hypot(dx, dy); if (l > R) { dx = (dx / l) * R; dy = (dy / l) * R; } stick.x = dx / R; stick.y = dy / R; knob.style.transform = `translate(${dx}px,${dy}px)`; });
  const end = (e) => { if (e.pointerId !== stick.id) return; stick.id = -1; stick.x = stick.y = 0; st.classList.remove('on'); };
  zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end); zone.addEventListener('lostpointercapture', end);
}
bindStick();
{ const b = $('tbB'); const up = () => { b.classList.remove('down'); tbBoost = false; }; b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.classList.add('down'); tbBoost = true; audio(); try { b.setPointerCapture(e.pointerId); } catch (er) { /* nic */ } }); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up); }

// ------------------------------------------------------------------ hlavní smyčka
let raf = 0, lastT = 0;
function loopStart() { cancelAnimationFrame(raf); lastT = performance.now(); raf = requestAnimationFrame(frame); }
function frame(t) {
  raf = requestAnimationFrame(frame); if (!G || screen !== 'game') return;
  const dt = Math.min(0.1, (t - lastT) / 1000); lastT = t; readAim(); const now = performance.now();
  if (G.mode === 'solo' && !G.paused) {
    G.acc += dt; while (G.acc >= 1 / K.TPS) { G.acc -= 1 / K.TPS; S.setInput(G.me, curAng, curBoost); const W = G.sim; G.me.view = [G.vw, G.vh]; S.step(W); G.step++; const v = S.viewFor(W, G.me, G.step % K.FULL_EVERY === 0); S.clearEvents(W); onSnap(v); }
  } else if (G.mode === 'online' && now - G.lastSend > 33) {
    G.lastSend = now; if (now - G.lastPing > 2000) { G.lastPing = now; send({ t: 'ping', n: now }); }
    const key = curAng.toFixed(2) + curBoost; if (key !== G.lastIn || now - (G.lastKeep || 0) > 400) { G.lastIn = key; G.lastKeep = now; send({ t: 'in', a: Math.round(curAng * 100) / 100, b: curBoost, vw: Math.round(G.vw), vh: Math.round(G.vh) }); }
  }
  if (Number.isFinite(curAng)) G.aimH.push([now, curAng, curBoost]); while (G.aimH.length > 2 && now - G.aimH[1][0] > 500) G.aimH.shift();
  updateSnakes(dt, now); camera(dt); draw(now, dt); hud(now);
}

// ------------------------------------------------------------------ pohyb hadů: dopočítání mezi snímky a predikce vlastního hada
const SXs = new Float32Array(900), SYs = new Float32Array(900), EX = new Float32Array(64), EY = new Float32Array(64), VX = new Float32Array(4096), VY = new Float32Array(4096);
function aimAt(H, t) { let a = H[0]; for (let i = 0; i < H.length; i++) { if (H[i][0] <= t) a = H[i]; else break; } return a; }
function updateSnakes(dt, now) {
  const online = G.mode === 'online', lead = online ? clamp((G.rtt || 0.08) + 0.017, 0.03, 0.28) : 0, H = G.aimH;
  for (const s of G.sn.values()) {
    const own = s.id === G.you, age = Math.min((now - s.ts) / 1000, 0.25); let a = s.ang, px = s.hx, py = s.hy, k = 0; const spt = K.SPEED * ((s.fl & 1) ? K.BOOST_MUL : 1); if (s.vs === undefined) s.vs = spt; s.vs += (spt - s.vs) * (1 - Math.exp(-dt / 0.1)); let spd = own ? spt : s.vs;
    if (own && H.length) {
      const Lw = lead + age; k = Math.min(Math.ceil(Lw * 60), 40); if (k > 0) { const ds = Lw / k, w = K.turnRate(s.m) * ds, t0 = now - Lw * 1000;
        for (let i = 0; i < k; i++) { const A = aimAt(H, t0 + (i + 0.5) * ds * 1000); a += clamp(K.angDiff(a, A[1]), -w, w); const v = K.SPEED * (A[2] && s.m > K.BOOST_MIN ? K.BOOST_MUL : 1) * ds; px += Math.cos(a) * v; py += Math.sin(a) * v; EX[i] = px; EY[i] = py; spd = v / ds; } }
    } else {
      // cizí hadi se dopočítají do stejného okamžiku jako moje hlava (jinak by byli o dobu odezvy pozadu a kolize by na obrazovce vypadaly jinak než na serveru)
      const Lw = lead + age; if (Lw > 0.001) { k = Math.min(Math.ceil(Lw * K.TPS), 20); const ds = Lw / k, om = clamp(s.om, -1.1 / Lw, 1.1 / Lw); for (let i = 0; i < k; i++) { a += om * ds; px += Math.cos(a) * spd * ds; py += Math.sin(a) * spd * ds; EX[i] = px; EY[i] = py; } }
    }
    // zobrazená hlava dohání předpověď (lehké vyhlazení), celé tělo se posune stejně
    const tau = own ? 0.03 : (online ? 0.07 : 0.05), tx = px + Math.cos(a) * spd * tau, ty = py + Math.sin(a) * spd * tau;
    if (!s.init || Math.hypot(tx - s.dx, ty - s.dy) > 400) { s.dx = tx; s.dy = ty; s.init = true; } else { const kk = 1 - Math.exp(-dt / tau); s.dx += (tx - s.dx) * kk; s.dy += (ty - s.dy) * kk; }
    const ox = s.dx - px, oy = s.dy - py; s.dm = lerp(s.dm, s.m, 1 - Math.exp(-dt / 0.12));
    // vrcholy: hlava, předpověď zpět, stopa od nejnovějšího bodu
    let vn = 0; VX[vn] = px + ox; VY[vn++] = py + oy;
    for (let i = k - 2; i >= 0; i--) { VX[vn] = EX[i] + ox; VY[vn++] = EY[i] + oy; }
    for (let i = s.x.length - 1; i >= s.t0 && vn < 4090; i--) { VX[vn] = s.x[i] + ox; VY[vn++] = s.y[i] + oy; }
    const r = K.radiusOf(s.dm), total = K.lengthOf(s.dm), sp = Math.max(3, r * 0.5); let acc = 0, next = sp, cnt = 1; s.SX[0] = VX[0]; s.SY[0] = VY[0];
    for (let v = 1; v < vn && cnt < 899; v++) {
      const dx = VX[v] - VX[v - 1], dy = VY[v] - VY[v - 1], d = Math.hypot(dx, dy); if (d < 1e-6) continue;
      while (acc + d >= next && next <= total && cnt < 899) { const f = (next - acc) / d; s.SX[cnt] = VX[v - 1] + dx * f; s.SY[cnt] = VY[v - 1] + dy * f; cnt++; next += sp; }
      acc += d; if (acc >= total) break;
    }
    s.n = cnt; s.r = r; s.da = cnt > 2 ? Math.atan2(s.SY[0] - s.SY[2], s.SX[0] - s.SX[2]) : a;
  }
  G.ghosts = G.ghosts.filter((g) => now - g.t0 < 380); G.fx = G.fx.filter((f) => now - f.t0 < (f.ring ? 700 : 170)); G.parts = G.parts.filter((p) => now - p.t0 < p.life); G.floats = G.floats.filter((f) => now - f.t0 < 1100);
  // cena zrychlení: plovoucí čísla u hlavy
  const my = G.sn.get(G.you);
  if (my && G.snap && G.snap.alive && (my.fl & 1) && my.m > K.BOOST_MIN) { G.boostPaid += K.boostCost(my.m) * dt; if (now - G.lastFloat > 450 && G.boostPaid >= 0.2) { G.floats.push({ x: my.dx + (Math.random() - 0.5) * 30, y: my.dy - my.r * 1.6, txt: '−' + G.boostPaid.toFixed(1), t0: now }); G.boostPaid = 0; G.lastFloat = now; sfx.boost(); } } else G.boostPaid = 0;
}
function camera(dt) {
  const my = G.sn.get(G.you), m = G.snap; let tx = G.camX, ty = G.camY, mass = 10;
  if (my && m && m.alive) { tx = my.dx; ty = my.dy; mass = my.dm; } else if (m) { tx = m.cam[0]; ty = m.cam[1]; mass = 40; }
  if (my && m && m.alive) { G.camX = tx; G.camY = ty; } else { const k = 1 - Math.exp(-dt / 0.25); G.camX = lerp(G.camX, tx, k); G.camY = lerp(G.camY, ty, k); }
  const bs = clamp(Math.min(innerWidth, innerHeight) / 560, 0.8, 1.5), z = K.scaleOf(mass) * bs; G.zoom = lerp(G.zoom, z, 1 - Math.exp(-dt / 0.3));
  G.vw = innerWidth / 2 / G.zoom; G.vh = innerHeight / 2 / G.zoom;
}

// ------------------------------------------------------------------ vykreslení
function draw(now, dt) {
  const d = L.dpr, sc = G.zoom * d, W = L.w, Hh = L.h, cx = G.camX, cy = G.camY, hw = W / 2, hh = Hh / 2;
  const X = (x) => (x - cx) * sc + hw, Y = (y) => (y - cy) * sc + hh;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0b1226'; ctx.fillRect(0, 0, W, Hh);
  // pozadí: šestiúhelníky, mimo arénu ztmavené, červený okraj
  ctx.setTransform(sc, 0, 0, sc, hw - cx * sc, hh - cy * sc); ctx.fillStyle = hexPattern(ctx); ctx.fillRect(cx - hw / sc, cy - hh / sc, W / sc, Hh / sc);
  ctx.beginPath(); ctx.rect(cx - hw / sc - 50, cy - hh / sc - 50, W / sc + 100, Hh / sc + 100); ctx.moveTo(K.R * 2, K.R); ctx.arc(K.R, K.R, K.R, 0, 6.2832, true); ctx.fillStyle = 'rgba(32,4,10,.82)'; ctx.fill();
  ctx.lineWidth = 46; ctx.strokeStyle = 'rgba(255,60,90,.12)'; ctx.beginPath(); ctx.arc(K.R, K.R, K.R, 0, 6.2832); ctx.stroke(); ctx.lineWidth = 20; ctx.strokeStyle = 'rgba(255,60,90,.28)'; ctx.stroke(); ctx.lineWidth = 6; ctx.strokeStyle = '#ff4d66'; ctx.stroke();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // jídlo
  const pel = G.pel, t = now / 1000;
  for (let i = 0; i < pel.length; i += 3) {
    const x = X(pel[i]), y = Y(pel[i + 1]); if (x < -40 || y < -40 || x > W + 40 || y > Hh + 40) continue; const cs = pel[i + 2], r = PEL_R[cs & 3] * (1 + 0.12 * Math.sin(t * 3 + pel[i] * 0.07)) * sc * 2.1;
    ctx.drawImage(pelSpr(cs >> 2), x - r, y - r, r * 2, r * 2);
  }
  for (const f of G.fx) {
    const k = clamp((now - f.t0) / (f.ring ? 700 : 170), 0, 1);
    if (f.ring) { ctx.globalAlpha = (1 - k) * 0.8; ctx.strokeStyle = f.col; ctx.lineWidth = Math.max(2, 7 * (1 - k) * sc); ctx.beginPath(); ctx.arc(X(f.x), Y(f.y), (f.r * 1.4 + 160 * k) * sc, 0, 6.2832); ctx.stroke(); ctx.globalAlpha = 1; continue; }
    const to = G.sn.get(f.to); if (!to) continue; const e = k * k, x = lerp(X(f.x), X(to.dx), e), y = lerp(Y(f.y), Y(to.dy), e), r = PEL_R[1] * (1 - k * 0.6) * sc * 2.1; ctx.drawImage(pelSpr(f.ci), x - r, y - r, r * 2, r * 2);
  }
  // hadi: podle velikosti, vlastní nahoře
  const list = [...G.sn.values()].sort((a, b) => (a.id === G.you) - (b.id === G.you) || a.m - b.m);
  for (const g of G.ghosts) { const k = (now - g.t0) / 380; ctx.globalAlpha = (1 - k) * 0.55; drawSnake(ctx, g.SX.map((v) => X(v)), g.SY.map((v) => Y(v)), g.n, g.r * sc * (1 + k * 0.25), g.skin, null); ctx.globalAlpha = 1; }
  for (const s of list) {
    if (s.n < 1) continue; let any = false; for (let i = 0; i < s.n; i += 4) { const x = X(s.SX[i]), y = Y(s.SY[i]); if (x > -80 && x < W + 80 && y > -80 && y < Hh + 80) { any = true; break; } } if (!any) continue;
    for (let i = 0; i < s.n; i++) { SXs[i] = X(s.SX[i]); SYs[i] = Y(s.SY[i]); }
    const r = s.r * sc; drawSnake(ctx, SXs, SYs, s.n, r, s.skin, { boost: s.fl & 1, blink: s.fl & 2, now });
    const own = s.id === G.you, look = own ? curAng : s.da; if (s.fl & 2) ctx.globalAlpha = 0.6 + 0.3 * Math.sin(now / 70); drawHead(ctx, SXs[0], SYs[0], r * 1.08, s.da, look, now, s.id); ctx.globalAlpha = 1;
    const p = G.players.get(s.id); if (!own && p) { const fs = clamp(12 * d + r * 0.28, 11 * d, 24 * d); ctx.font = `700 ${fs}px "Trebuchet MS", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.lineWidth = fs * 0.2; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.strokeText(p.name, SXs[0], SYs[0] - r * 1.5 - 4); ctx.fillText(p.name, SXs[0], SYs[0] - r * 1.5 - 4); }
  }
  for (const p of G.parts) { const k = (now - p.t0) / p.life, tt = (now - p.t0) / 1000, x = X(p.x + p.vx * tt * (1 - k * 0.5)), y = Y(p.y + p.vy * tt * (1 - k * 0.5)), r = p.sz * (1 - k) * sc * 1.2; if (r < 0.4) continue; ctx.drawImage(sphere(p.col), x - r, y - r, r * 2, r * 2); }
  for (const f of G.floats) { const k = (now - f.t0) / 1100; ctx.globalAlpha = 1 - k; ctx.font = `800 ${16 * d + 6 * d * (1 - k)}px "Trebuchet MS", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 4 * d; ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.fillStyle = '#ff9a7a'; const x = X(f.x), y = Y(f.y) - k * 46 * d; ctx.strokeText(f.txt, x, y); ctx.fillText(f.txt, x, y); ctx.globalAlpha = 1; }
  // varování u okraje
  const my = G.sn.get(G.you); if (my && G.snap && G.snap.alive) { const dc = Math.hypot(my.dx - K.R, my.dy - K.R), gap = K.R - dc; if (gap < 420) { const a = clamp(1 - gap / 420, 0, 1) * 0.5; const gr = ctx.createRadialGradient(hw, hh, Math.min(hw, hh) * 0.55, hw, hh, Math.max(hw, hh) * 1.05); gr.addColorStop(0, 'rgba(255,40,70,0)'); gr.addColorStop(1, `rgba(255,40,70,${a})`); ctx.fillStyle = gr; ctx.fillRect(0, 0, W, Hh); } }
  drawMinimap();
}
function drawMinimap() {
  const s = mm.width, c = s / 2, k = (s / 2 - 2) / K.R, dots = G.mmDots; mctx.clearRect(0, 0, s, s); mctx.save(); mctx.beginPath(); mctx.arc(c, c, s / 2 - 1, 0, 6.2832); mctx.clip();
  mctx.fillStyle = 'rgba(40,60,120,.35)'; mctx.fillRect(0, 0, s, s);
  const lead = G.lb && G.lb[0] ? G.lb[0][0] : 0;
  for (let i = 0; i < dots.length; i += 3) { const id = dots[i]; if (id === G.you) continue; mctx.fillStyle = id === lead ? '#ffd24a' : 'rgba(255,255,255,.55)'; mctx.beginPath(); mctx.arc(c + (dots[i + 1] * 16 - K.R) * k, c + (dots[i + 2] * 16 - K.R) * k, id === lead ? 3 : 2, 0, 6.2832); mctx.fill(); }
  const my = G.sn.get(G.you); if (my && G.snap && G.snap.alive) { mctx.fillStyle = '#57f0a0'; mctx.beginPath(); mctx.arc(c + (my.dx - K.R) * k, c + (my.dy - K.R) * k, 3.6, 0, 6.2832); mctx.fill(); }
  mctx.restore(); mctx.strokeStyle = 'rgba(255,77,102,.8)'; mctx.lineWidth = 2; mctx.beginPath(); mctx.arc(c, c, s / 2 - 1, 0, 6.2832); mctx.stroke();
}

// ------------------------------------------------------------------ HUD
let hudKey = '';
function hud(now) {
  const m = G.snap; if (!m) return; $('massNum').textContent = Math.floor(m.m); $('massBox').classList.toggle('boost', !!(G.sn.get(G.you) && (G.sn.get(G.you).fl & 1)));
  const rk = m.alive ? `${m.rank} / ${m.n}` : '-'; if (rk !== G.rankKey) { G.rankKey = rk; $('rankNum').textContent = rk; }
  { const ms = G.mode === 'online' && G.rtt ? Math.round(G.rtt * 1000) : 0, key = ms ? Math.round(ms / 5) : 0; if (key !== G.netKey) { G.netKey = key; const e = $('net'); e.textContent = ms ? 'Odezva ' + ms + ' ms' : ''; e.className = 'net' + (ms > 220 ? ' worse' : ms > 110 ? ' bad' : ''); } }
  const lbk = JSON.stringify(m.lb) + G.you; if (lbk !== hudKey) { hudKey = lbk; $('lb').innerHTML = '<h3>Žebříček</h3>' + m.lb.map((r, i) => `<div class="${r[0] === G.you ? 'me' : ''}"><span>${i + 1}. ${esc(r[1])}</span><em>${r[2]}</em></div>`).join(''); }
  if (now - G.hintT > 9000) $('bhint').classList.add('off');
}
document.body.classList.toggle('istouch', TOUCH);
window.__hadi = { get G() { return G; }, K, S, startSolo, connect, show };

loadMe(); show('menu'); if (new URLSearchParams(location.search).get('kod')) { const c = new URLSearchParams(location.search).get('kod').toUpperCase().slice(0, 4); $('code').value = c; }
