// ŽRAVÉ KOULE – klient: menu, online arény, sólo proti botům, vykreslení a ovládání (myš, klávesnice, dotyk).
import * as K from './shared.js?v=3';
import * as S from './sim.js?v=3';
import { botThink } from './bot.js?v=3';

const $ = (id) => document.getElementById(id);
const CFG = window.KOULE_CONFIG || {};
const LS = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* nic */ } } };
const clamp = K.clamp, lerp = (a, b, t) => a + (b - a) * t;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const API = String(CFG.SERVER_URL || '').replace(/^wss:/, 'https:').replace(/^ws:/, 'http:').replace(/\/koule\/?$/, '');
const TOUCH = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;
const ICON = {
  speaker: (off) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9.5h4l5-4v13l-5-4H3z" fill="currentColor"/>${off ? '<path d="M15.5 9l6 6m0-6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' : '<path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>'}</svg>`,
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>',
  full: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
const hueCol = (h, l = 55, s = 72) => `hsl(${K.HUES[h % 12]},${s}%,${l}%)`;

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
  try { const r = await fetch(API + '/api/koule/me', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ident()) }); me = await r.json(); } catch (e) { me = null; }
  $('who').innerHTML = me && me.account ? `Hraješ jako <b>${esc(me.name)}</b>` : 'Hraješ jako host. Přihlášené jméno z portálu se ukáže tady.';
}
const myName = () => (me && me.account ? me.name : 'Ty');

// ------------------------------------------------------------------ zvuk
let ac = null, muted = LS.get('koule_mute') === '1';
function audio() { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; } } if (ac && ac.state === 'suspended') ac.resume(); return ac; }
function tone(f, d, type = 'sine', v = 0.06, slide = 0, delay = 0) {
  if (muted || !audio()) return; const t0 = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t0 + d);
  g.gain.setValueAtTime(v, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d); o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + d + 0.02);
}
let lastEat = 0;
const sfx = {
  eat(big) { const t = performance.now(); if (t - lastEat < 60) return; lastEat = t; tone(big ? 220 : 520, 0.09, 'sine', big ? 0.1 : 0.04, big ? 200 : 250); },
  pel() { const t = performance.now(); if (t - lastEat < 90) return; lastEat = t; tone(700 + Math.random() * 200, 0.04, 'sine', 0.025); },
  split() { tone(300, 0.12, 'triangle', 0.08, 300); }, eject() { tone(450, 0.07, 'square', 0.04, -200); },
  ab() { tone(260, 0.25, 'sawtooth', 0.07, 500); tone(520, 0.2, 'triangle', 0.05, 300, 0.05); },
  die() { tone(220, 0.5, 'sawtooth', 0.1, -170); tone(110, 0.6, 'sine', 0.12, -60, 0.05); }, pop() { tone(160, 0.2, 'square', 0.07, -100); tone(90, 0.3, 'sine', 0.1, -40); },
  click() { tone(900, 0.03, 'square', 0.04); }, poison() { tone(140, 0.2, 'sawtooth', 0.06, -80); },
};
function setMute(v) { muted = v; LS.set('koule_mute', v ? '1' : '0'); $('muteBtn').innerHTML = ICON.speaker(muted); $('muteBtn').setAttribute('aria-pressed', String(!muted)); }
$('muteBtn').onclick = () => { setMute(!muted); audio(); };
$('fsBtn').innerHTML = ICON.full; $('menuBtn').innerHTML = ICON.pause; setMute(muted);

// ------------------------------------------------------------------ obrázky schopností (vlastní kresba)
export function drawEmblem(g, id, r, color = '#fff') {
  g.save(); g.strokeStyle = color; g.fillStyle = color; g.lineWidth = Math.max(1.5, r * 0.13); g.lineCap = 'round'; g.lineJoin = 'round';
  const P = (pts, close) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x * r, y * r) : g.moveTo(x * r, y * r))); if (close) g.closePath(); };
  switch (id) {
    case 'dash': P([[-0.6, -0.55], [-0.05, 0], [-0.6, 0.55]]); g.stroke(); P([[0.05, -0.55], [0.6, 0], [0.05, 0.55]]); g.stroke(); break;
    case 'tank': P([[0, -0.7], [0.62, -0.35], [0.62, 0.15], [0, 0.72], [-0.62, 0.15], [-0.62, -0.35]], 1); g.stroke(); break;
    case 'toxic': g.beginPath(); g.moveTo(0, -0.72); g.bezierCurveTo(0.7, 0.05, 0.55, 0.7, 0, 0.7); g.bezierCurveTo(-0.55, 0.7, -0.7, 0.05, 0, -0.72); g.stroke(); g.beginPath(); g.arc(0, 0.18, r * 0.17, 0, 6.3); g.fill(); break;
    case 'magnet': g.beginPath(); g.arc(0, 0.05 * r, r * 0.5, Math.PI, 0); g.lineTo(r * 0.5, r * 0.6); g.moveTo(-r * 0.5, r * 0.05); g.lineTo(-r * 0.5, r * 0.6); g.stroke(); g.fillRect(-r * 0.7, r * 0.45, r * 0.4, r * 0.25); g.fillRect(r * 0.3, r * 0.45, r * 0.4, r * 0.25); break;
    case 'ghost': g.beginPath(); g.moveTo(-r * 0.55, r * 0.65); g.lineTo(-r * 0.55, -r * 0.1); g.arc(0, -r * 0.1, r * 0.55, Math.PI, 0); g.lineTo(r * 0.55, r * 0.65); g.lineTo(r * 0.28, r * 0.45); g.lineTo(0, r * 0.65); g.lineTo(-r * 0.28, r * 0.45); g.closePath(); g.stroke(); g.beginPath(); g.arc(-r * 0.2, -r * 0.1, r * 0.08, 0, 6.3); g.arc(r * 0.2, -r * 0.1, r * 0.08, 0, 6.3); g.fill(); break;
    case 'frost': for (let i = 0; i < 3; i++) { const a = (i * Math.PI) / 3; g.beginPath(); g.moveTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7); g.lineTo(-Math.cos(a) * r * 0.7, -Math.sin(a) * r * 0.7); g.stroke(); } break;
    case 'vamp': P([[-0.5, -0.45], [-0.15, -0.45], [-0.3, 0.55]], 1); g.fill(); P([[0.5, -0.45], [0.15, -0.45], [0.3, 0.55]], 1); g.fill(); g.beginPath(); g.moveTo(-0.62 * r, -0.5 * r); g.lineTo(0.62 * r, -0.5 * r); g.stroke(); break;
    case 'burst': { g.beginPath(); for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, rr = i % 2 ? 0.32 : 0.72; g.lineTo(Math.cos(a) * rr * r, Math.sin(a) * rr * r); } g.closePath(); g.stroke(); break; }
  }
  g.restore();
}
function emblemCanvas(cv, id, color, bg) {
  const s = cv.width; const g = cv.getContext('2d'); g.clearRect(0, 0, s, s); g.save(); g.translate(s / 2, s / 2);
  g.fillStyle = bg || 'rgba(255,255,255,.08)'; g.beginPath(); g.arc(0, 0, s * 0.46, 0, 6.3); g.fill(); g.strokeStyle = color; g.lineWidth = s * 0.05; g.stroke(); drawEmblem(g, id, s * 0.28, color); g.restore();
}

// ------------------------------------------------------------------ výběr schopnosti
let trait = Math.max(0, Math.min(K.TRAITS.length - 1, Number(LS.get('koule_trait')) || 0)), level = Number(LS.get('koule_lvl')) || 2;
function renderTraits(box, small) {
  box.innerHTML = '';
  K.TRAITS.forEach((t, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'tr' + (i === trait ? ' on' : ''); b.style.setProperty('--c', t.c); b.setAttribute('aria-label', t.n);
    const cv = document.createElement('canvas'); cv.width = cv.height = 104; emblemCanvas(cv, t.id, t.c); b.append(cv); if (!small) { const n = document.createElement('b'); n.textContent = t.n; b.append(n); }
    b.onclick = () => { trait = i; LS.set('koule_trait', String(i)); sfx.click(); renderTraits($('traits'), false); renderTraits($('traits2'), true); describeTrait(); }; box.append(b);
  });
}
function describeTrait() { const t = K.TRAITS[trait]; const d = $('tdesc'); d.style.setProperty('--c', t.c); d.innerHTML = `<b>${t.n}</b><p>Pasivně: ${t.p}</p><p>Schopnost (Q): ${t.a}</p><i>Čekání ${t.cd} s</i>`; }
renderTraits($('traits'), false); renderTraits($('traits2'), true); describeTrait();
document.querySelectorAll('#lvl button').forEach((b) => { b.classList.toggle('on', Number(b.dataset.l) === level); b.onclick = () => { level = Number(b.dataset.l); LS.set('koule_lvl', String(level)); document.querySelectorAll('#lvl button').forEach((x) => x.classList.toggle('on', x === b)); }; });
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => { b.closest('.modal').hidden = true; }; });
document.querySelectorAll('.modal').forEach((m) => m.addEventListener('pointerdown', (e) => { if (e.target === m) m.hidden = true; }));
$('bHow').onclick = () => { $('howModal').hidden = false; };
function toast(t, ms = 2800) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, ms); }
const setStatus = (t) => { $('status').textContent = t || ''; };

// pozadí menu: pomalu plovoucí koule
{
  const cv = $('mbg'), g = cv.getContext('2d'); let bs = [], w = 0, h = 0;
  const fit = () => { const d = Math.min(devicePixelRatio || 1, 2); w = cv.width = innerWidth * d; h = cv.height = innerHeight * d; bs = Array.from({ length: 22 }, (_, i) => ({ x: Math.random() * w, y: Math.random() * h, r: (14 + Math.random() * 70) * d, vx: (Math.random() - 0.5) * 12 * d, vy: (Math.random() - 0.5) * 12 * d, h: i % 12 })); };
  addEventListener('resize', fit); fit();
  (function loop(t0) { requestAnimationFrame(loop); if ($('menu').hidden) return; g.clearRect(0, 0, w, h); for (const b of bs) { b.x = (b.x + b.vx / 60 + w) % w; b.y = (b.y + b.vy / 60 + h) % h; const gr = g.createRadialGradient(b.x - b.r * 0.3, b.y - b.r * 0.3, 2, b.x, b.y, b.r); gr.addColorStop(0, hueCol(b.h, 62, 70)); gr.addColorStop(1, hueCol(b.h, 38, 70)); g.globalAlpha = 0.22; g.fillStyle = gr; g.beginPath(); g.arc(b.x, b.y, b.r, 0, 6.3); g.fill(); } g.globalAlpha = 1; })();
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
let G = null;   // { mode:'online'|'solo', you, players:Map, cells:Map, ... }
let ws = null, wantLeave = false;
const L = { w: 1, h: 1, dpr: 1 };
function layout() { const d = Math.min(devicePixelRatio || 1, 2); L.dpr = d; L.w = cv.width = Math.round(innerWidth * d); L.h = cv.height = Math.round(innerHeight * d); }
addEventListener('resize', () => { layout(); updateRotate(); }); layout();

function newGame(mode, you) {
  return { mode, you, players: new Map(), cells: new Map(), dying: [], vir: new Map(), ej: new Map(), pel: [], fx: [], parts: [], lb: [], feed: [], snap: null, camX: 2500, camY: 2500, zoom: 0.8, mass: 0, alive: 0, deadShown: false, hello: null, sim: null, me: null, lastSend: 0, lastPing: 0, rtt: 0, aimH: [], lastIn: '', acc: 0, step: 0, paused: false, code: '', t0: performance.now(), prevMass: 0, bornAt: performance.now() };
}
function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }

// ---- online
function connect(joinMsg) {
  closeNet(); setStatus('Připojuju…'); audio(); tryFullscreen();
  let done = false; const url = CFG.SERVER_URL; if (!url) { setStatus('Chybí adresa serveru (config.js).'); return; }
  try { ws = new WebSocket(url); } catch (e) { setStatus('Nejde se připojit.'); return; }
  const sock = ws; const to = setTimeout(() => { if (!done) { setStatus('Server se probouzí, zkus to za chvilku.'); try { sock.close(); } catch (e) { /* nic */ } } }, 25000);
  sock.onopen = () => sock.send(JSON.stringify({ t: 'join', ...ident(), trait, ...joinMsg }));
  sock.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.t === 'hello') { done = true; clearTimeout(to); startGame('online', m); } else if (m.t === 's') onSnap(m); else if (m.t === 'pong') { const r = (performance.now() - m.n) / 1000; if (G && r > 0 && r < 3) G.rtt = G.rtt ? G.rtt * 0.85 + r * 0.15 : r; } else if (m.t === 'err') { done = true; clearTimeout(to); setStatus(m.msg); toast(m.msg); if (G) { toMenu(); setStatus(m.msg); } } else if (m.t === 'left') { /* odešli jsme */ } };
  sock.onclose = () => { clearTimeout(to); if (sock !== ws) return; ws = null; if (G && G.mode === 'online' && !wantLeave) { $('connMsg').textContent = 'Spojení se přerušilo…'; $('conn').hidden = false; } else if (!done) setStatus('Spojení se nepovedlo. Zkus to znovu.'); };
  sock.onerror = () => {};
}
function closeNet() { if (ws) { const s = ws; ws = null; try { s.onclose = null; s.close(); } catch (e) { /* nic */ } } }
function startGame(mode, hello) {
  G = newGame(mode, hello ? hello.you : 0); G.hello = hello; wantLeave = false; setStatus('');
  if (mode === 'online') { G.code = hello.code; $('codeChip').hidden = !hello.priv; $('codeChip').innerHTML = hello.priv ? `Kód arény <b>${hello.code}</b>` : ''; }
  else $('codeChip').hidden = true;
  $('feed').innerHTML = ''; $('dead').hidden = true; $('pause').hidden = true; $('conn').hidden = true; show('game'); loopStart();
}
function startSolo() {
  closeNet(); audio(); tryFullscreen();
  const W = S.createWorld({ botFn: botThink, target: K.TARGET_POP, level }); const p = S.addPlayer(W, { name: myName(), trait }); S.fillBots(W);
  startGame('solo', { you: p.id, name: p.name }); G.sim = W; G.me = p; S.setInput(p, 0, 0);
}
function toMenu() {
  wantLeave = true; if (ws) { send({ t: 'leave' }); closeNet(); } G = null; show('menu'); setStatus('');
}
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
function respawn() { if (!G) return; $('dead').hidden = true; G.deadShown = false; if (G.mode === 'online') send({ t: 'respawn', trait }); else { S.spawn(G.sim, G.me, trait); G.cells.clear(); } G.bornAt = performance.now(); audio(); }

// ------------------------------------------------------------------ snímky
const feedName = (id) => { const p = G.players.get(id); return p ? p.name : '?'; };
function addFeed(html) { const d = document.createElement('div'); d.innerHTML = html; const f = $('feed'); f.append(d); while (f.children.length > 5) f.firstChild.remove(); setTimeout(() => d.remove(), 6000); }
function onSnap(m) {
  if (!G || (G.mode === 'online' && m.you !== G.you)) return; const now = performance.now(); G.snap = m;
  for (const [id, name, tr, hue, bot] of m.pl) G.players.set(id, { id, name, trait: tr, hue, bot });
  // události (nejdřív: kdo koho sežral)
  const eatenBy = new Map();
  for (const e of m.ev) {
    if (e[0] === 'eat') { eatenBy.set(e[1], e[2]); if (e[6] === G.you) { const big = (G.cells.get(e[1]) || {}).m > 60; sfx.eat(big); } burst(e[3], e[4], 6, G.players.get(e[5]) ? G.players.get(e[5]).hue : 0); }
    else if (e[0] === 'kill') { if (e[1] && e[2] !== G.you) addFeed(`<b>${esc(feedName(e[1]))}</b> sežral hráče ${esc(feedName(e[2]))}`); else if (e[2] === G.you) { G.deadBy = e[1]; sfx.die(); } }
    else if (e[0] === 'pop') { sfx.pop(); burst(e[1], e[2], 18, 3); }
    else if (e[0] === 'poison') { burst(e[1], e[2], 8, 9); if (nearMe(e[1], e[2])) sfx.poison(); }
    else if (e[0] === 'fx') { G.fx.push({ kind: e[1], x: e[2], y: e[3], pid: e[4], r: e[5], t0: now }); if (e[4] === G.you) sfx.ab(); }
  }
  // buňky
  const seen = new Set();
  for (const [id, o, x, y, mass, fl] of m.cells) {
    seen.add(id); let c = G.cells.get(id);
    if (!c) { c = { id, x, y, m: mass, o, fl, tx: x, ty: y, tm: mass, sx: x, sy: y, vx: 0, vy: 0, tk: m.tk, ts: now }; G.cells.set(id, c); }
    else {
      const dtk = m.tk - c.tk; if (dtk > 0) { const dtS = dtk / K.TPS, vx = (x - c.sx) / dtS, vy = (y - c.sy) / dtS, vl = Math.hypot(vx, vy); if (vl > 2600) { c.vx = c.vy = 0; c.x = x; c.y = y; } else { c.vx = vx; c.vy = vy; } }
      c.sx = x; c.sy = y; c.tk = m.tk; c.ts = now; c.tm = mass; c.fl = fl;
    }
  }
  for (const [id, c] of G.cells) if (!seen.has(id)) { G.cells.delete(id); const by = eatenBy.get(id); const eater = by ? G.cells.get(by) : null; G.dying.push({ c, t0: now, to: eater || null, fade: !eater }); }
  if (m.vir) syncMap(G.vir, m.vir, (a) => ({ id: a[0], x: a[1], y: a[2], m: a[3], feed: a[4] })); syncMap(G.ej, m.ej, (a) => ({ id: a[0], x: a[1], y: a[2], k: a[3], o: a[4] }));
  if (m.pel) G.pel = m.pel; G.lb = m.lb; G.alive = m.alive; G.mass = m.tm;
  if (m.alive && m.tm > G.prevMass + 0.5 && !m.ev.some((e) => e[0] === 'eat' && e[6] === G.you)) sfx.pel(); G.prevMass = m.tm;
  if (!m.alive && !G.deadShown && now - G.bornAt > 800) { G.deadShown = true; setTimeout(() => { if (G && G.deadShown) showDead(m); }, 700); }
}
function syncMap(map, arr, mk) {
  const seen = new Set();
  for (const a of arr) { const n = mk(a); seen.add(n.id); const o = map.get(n.id); if (o) { o.tx = n.x; o.ty = n.y; o.m = n.m; o.feed = n.feed; } else { n.tx = n.x; n.ty = n.y; map.set(n.id, n); } }
  for (const id of map.keys()) if (!seen.has(id)) map.delete(id);
}
const nearMe = (x, y) => { for (const c of G.cells.values()) if (c.o === G.you && Math.hypot(c.x - x, c.y - y) < 600) return true; return false; };
function burst(x, y, n, hue) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = 60 + Math.random() * 160; G.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t0: performance.now(), life: 350 + Math.random() * 300, h: hue }); } if (G.parts.length > 300) G.parts.splice(0, G.parts.length - 300); }
function showDead(m) {
  const by = G.deadBy ? feedName(G.deadBy) : ''; $('deadInfo').textContent = `${by ? 'Sežral tě ' + by + '. ' : ''}Největší hmota ${m.peak}, sežraní hráči ${m.kills}.`; renderTraits($('traits2'), true); $('dead').hidden = false;
}

// ------------------------------------------------------------------ ovládání
const keys = new Set(); const mouse = { x: 0, y: 0, has: false }; const stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 };
addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.has = true; });
addEventListener('keydown', (e) => {
  if (!G || screen !== 'game' || e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) doSplit(); } else if (e.code === 'KeyW') { e.preventDefault(); keys.add('W'); } else if (e.code === 'KeyQ') { if (!e.repeat) doAbility(); } else if (e.code === 'Escape') { if ($('pause').hidden) openPause(); else closePause(); }
});
addEventListener('keyup', (e) => { if (e.code === 'KeyW') keys.delete('W'); });
addEventListener('blur', () => keys.clear());
function doSplit() { if (!G || !G.alive || G.paused) return; sfx.split(); const a = curAngle(); if (G.mode === 'online') send({ t: 'sp', a }); else S.split(G.sim, G.me, a); }
let lastEj = 0;
function doEject() { if (!G || !G.alive || G.paused) return; const t = performance.now(); if (t - lastEj < 110) return; lastEj = t; sfx.eject(); const a = curAngle(); if (G.mode === 'online') send({ t: 'ej', a }); else S.eject(G.sim, G.me, a); }
function doAbility() { if (!G || !G.alive || G.paused) return; if (G.mode === 'online') send({ t: 'ab' }); else S.ability(G.sim, G.me); }
let curAng = 0, curPow = 0;
const curAngle = () => curAng;
function readAim() {
  if (stick.id >= 0) { const l = Math.hypot(stick.x, stick.y); if (l > 0.12) { curAng = Math.atan2(stick.y, stick.x); curPow = clamp((l - 0.12) / 0.7, 0, 1); } else curPow = 0; return; }
  if (TOUCH) { curPow = 0; return; }
  if (!mouse.has) return;
  const dx = mouse.x - innerWidth / 2, dy = mouse.y - innerHeight / 2, d = Math.hypot(dx, dy); if (d > 3) curAng = Math.atan2(dy, dx);
  const bigR = G && G.zoom ? Math.max(40, G.bigR * G.zoom / L.dpr) : 60; curPow = clamp((d - 6) / (bigR * 0.9 + 30), 0, 1);
}
function bindStick() {
  const zone = $('zoneL'), st = $('stickL'), knob = st.firstElementChild, R = 56;
  zone.addEventListener('pointerdown', (e) => { if (stick.id >= 0) return; e.preventDefault(); stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; stick.x = stick.y = 0; try { zone.setPointerCapture(e.pointerId); } catch (er) { /* nic */ } const r = zone.getBoundingClientRect(); st.style.left = e.clientX - r.left + 'px'; st.style.top = e.clientY - r.top + 'px'; knob.style.transform = ''; st.classList.add('on'); audio(); });
  zone.addEventListener('pointermove', (e) => { if (e.pointerId !== stick.id) return; let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy; const l = Math.hypot(dx, dy); if (l > R) { dx = (dx / l) * R; dy = (dy / l) * R; } stick.x = dx / R; stick.y = dy / R; knob.style.transform = `translate(${dx}px,${dy}px)`; });
  const end = (e) => { if (e.pointerId !== stick.id) return; stick.id = -1; stick.x = stick.y = 0; st.classList.remove('on'); };
  zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end); zone.addEventListener('lostpointercapture', end);
}
bindStick();
function tbtn(id, on, hold) { const b = $(id); let iv = 0; const up = () => { b.classList.remove('down'); clearInterval(iv); }; b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.classList.add('down'); on(); audio(); if (hold) { clearInterval(iv); iv = setInterval(on, 120); } try { b.setPointerCapture(e.pointerId); } catch (er) { /* nic */ } }); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up); }
tbtn('tbS', doSplit); tbtn('tbE', doEject, true); tbtn('tbA', doAbility);
$('abil').addEventListener('pointerdown', (e) => { if (TOUCH) return; e.preventDefault(); doAbility(); });
addEventListener('contextmenu', (e) => { if (screen === 'game') e.preventDefault(); });

// ------------------------------------------------------------------ hlavní smyčka
let raf = 0, lastT = 0;
function loopStart() { cancelAnimationFrame(raf); lastT = performance.now(); raf = requestAnimationFrame(frame); }
function frame(t) {
  raf = requestAnimationFrame(frame); if (!G || screen !== 'game') return;
  const dt = Math.min(0.1, (t - lastT) / 1000); lastT = t;
  readAim(); if (keys.has('W')) doEject();
  if (G.mode === 'solo' && !G.paused) {
    G.acc += dt; while (G.acc >= 1 / K.TPS) { G.acc -= 1 / K.TPS; S.setInput(G.me, curAng, curPow); const W = G.sim; G.me.view = [G.vw || 900, G.vh || 500]; S.step(W); G.step++; const v = S.viewFor(W, G.me, G.step % 2 === 0); S.clearEvents(W); onSnap(v); }
  } else if (G.mode === 'online' && t - G.lastSend > 33) { G.lastSend = t; if (t - G.lastPing > 2000) { G.lastPing = t; send({ t: 'ping', n: t }); } const key = curAng.toFixed(2) + curPow.toFixed(2); if (key !== G.lastIn || t - (G.lastKeep || 0) > 400) { G.lastIn = key; G.lastKeep = t; send({ t: 'in', a: Math.round(curAng * 100) / 100, p: Math.round(curPow * 100) / 100, vw: Math.round(G.vw || 900), vh: Math.round(G.vh || 500) }); } }
  smooth(dt); draw(performance.now()); hud();
}
// Pohyb: dopočítávání mezi snímky ze serveru. Cizí buňky jedou naměřenou rychlostí. Vlastní se navíc posunou o to,
// kam by se dostaly podle tvého zaměřování za dobu odezvy, takže reagují hned a server je jen dorovnává.
function ownCtx() {
  const own = []; for (const c of G.cells.values()) if (c.o === G.you) own.push(c); if (!own.length) return null;
  const pl = G.players.get(G.you), tr = pl ? pl.trait : trait, fl = own[0].fl, dash = (fl & 16) ? 1 : 0;
  const mul = (tr === K.TR.dash ? 1.08 : tr === K.TR.tank ? 0.92 : 1) * ((fl & 1) ? 0.7 : 1) * ((fl & 4) ? 0.45 : 1);
  let ctr = null; if (own.length > 1) { let sx = 0, sy = 0, sm = 0; for (const c of own) { sx += c.sx * c.tm; sy += c.sy * c.tm; sm += c.tm; } ctr = [sx / sm, sy / sm]; }
  return { own, mul, dash, ctr };
}
function pvOf(c, X, ang, pow) {   // rychlost buňky podle pravidel serveru pro dané zaměření
  const ca = Math.cos(ang), sa = Math.sin(ang); let dx = ca, dy = sa;
  if (X.ctr) { const ex = X.ctr[0] + ca * 700 - c.sx, ey = X.ctr[1] + sa * 700 - c.sy, el = Math.hypot(ex, ey) || 1; dx = ex / el; dy = ey / el; }
  const sp = K.speedOf(c.tm) * X.mul * (X.dash ? 3.4 : 1) * (X.dash ? 1 : pow); c.pvx = dx * sp; c.pvy = dy * sp; return c;
}
function smooth(dt) {
  const now = performance.now(), kOth = 1 - Math.exp(-dt / 0.06), kOwn = 1 - Math.exp(-dt / 0.035), wr = K.WORLD;
  const lead = G.mode === 'online' ? clamp((G.rtt || 0.08) + 0.017, 0.03, 0.28) : 0;   // o kolik je server pozadu za tvým vstupem
  if (Number.isFinite(curAng + curPow)) G.aimH.push([now, curAng, curPow]); else if (!G.aimH.length) G.aimH.push([now, 0, 0]); while (G.aimH.length > 2 && now - G.aimH[1][0] > 450) G.aimH.shift();
  const X = ownCtx(), H = G.aimH;
  for (const c of G.cells.values()) {
    const age = Math.min((now - c.ts) / 1000, 0.25); let tx, ty, k;
    if (X && c.o === G.you) {
      const L = lead + age, w0 = now - L * 1000; let ix = 0, iy = 0;
      for (let i = 0; i < H.length; i++) {
        const t0 = Math.max(H[i][0], w0), t1 = i + 1 < H.length ? H[i + 1][0] : now; if (t1 <= t0) continue;
        pvOf(c, X, H[i][1], H[i][2]); const sec = (t1 - t0) / 1000; ix += c.pvx * sec; iy += c.pvy * sec;
      }
      const first = H[0][0]; if (w0 < first) { pvOf(c, X, H[0][1], H[0][2]); ix += c.pvx * (first - w0) / 1000; iy += c.pvy * (first - w0) / 1000; }
      pvOf(c, X, curAng, curPow); tx = c.sx + ix + c.pvx * 0.035; ty = c.sy + iy + c.pvy * 0.035; k = kOwn;
    } else { tx = c.sx + c.vx * (age + 0.06); ty = c.sy + c.vy * (age + 0.06); k = kOth; }
    if (!Number.isFinite(tx + ty)) { tx = c.sx; ty = c.sy; }
    const rr = K.radius(c.tm) * 0.5; tx = clamp(tx, rr, wr - rr); ty = clamp(ty, rr, wr - rr);
    if (!Number.isFinite(c.x + c.y) || Math.hypot(tx - c.x, ty - c.y) > 700) { c.x = tx; c.y = ty; } else { c.x = lerp(c.x, tx, k); c.y = lerp(c.y, ty, k); }
    c.m = lerp(c.m, c.tm, kOth);
  }
  for (const v of G.vir.values()) { v.x = lerp(v.x, v.tx, kOth); v.y = lerp(v.y, v.ty, kOth); } for (const e of G.ej.values()) { e.x = lerp(e.x, e.tx, kOth); e.y = lerp(e.y, e.ty, kOth); }
  G.dying = G.dying.filter((d) => now - d.t0 < 160); G.fx = G.fx.filter((f) => now - f.t0 < 900); G.parts = G.parts.filter((p) => now - p.t0 < p.life);
}

// ------------------------------------------------------------------ vykreslení
function myCenter() { let sx = 0, sy = 0, sm = 0, big = 0; for (const c of G.cells.values()) if (c.o === G.you) { sx += c.x * c.m; sy += c.y * c.m; sm += c.m; big = Math.max(big, K.radius(c.m)); } return sm ? [sx / sm, sy / sm, sm, big] : null; }
function draw(now) {
  const W = L.w, H = L.h, d = L.dpr; const mc = myCenter(); let tx, ty;
  if (mc) { tx = mc[0]; ty = mc[1]; G.bigR = mc[3]; } else if (G.snap) { tx = G.snap.cam[0]; ty = G.snap.cam[1]; G.bigR = 60; } else { tx = G.camX; ty = G.camY; }
  const mass = mc ? mc[2] : 40; const bs = clamp(Math.min(innerWidth, innerHeight) / 560, 0.8, 1.7), target = K.scaleOf(mass) * bs * d;
  G.zoom = G.zoom ? lerp(G.zoom, target, 0.06) : target; const sc = G.zoom; G.camX = mc ? tx : lerp(G.camX, tx, 0.08); G.camY = mc ? ty : lerp(G.camY, ty, 0.08); G.vw = W / 2 / sc; G.vh = H / 2 / sc;
  const cx = G.camX, cy = G.camY; const X = (x) => (x - cx) * sc + W / 2, Y = (y) => (y - cy) * sc + H / 2;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#04141b'; ctx.fillRect(0, 0, W, H);
  // hrací plocha a mřížka
  const x0 = X(0), y0 = Y(0), x1 = X(K.WORLD), y1 = Y(K.WORLD); ctx.fillStyle = '#0a2a36'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  const step = 100 * sc; if (step > 14) { ctx.strokeStyle = 'rgba(120,200,220,.08)'; ctx.lineWidth = 1; ctx.beginPath(); const gx0 = Math.max(0, Math.floor((cx - G.vw) / 100)), gx1 = Math.min(50, Math.ceil((cx + G.vw) / 100)), gy0 = Math.max(0, Math.floor((cy - G.vh) / 100)), gy1 = Math.min(50, Math.ceil((cy + G.vh) / 100)); for (let i = gx0; i <= gx1; i++) { const x = Math.round(X(i * 100)) + 0.5; ctx.moveTo(x, Math.max(0, y0)); ctx.lineTo(x, Math.min(H, y1)); } for (let j = gy0; j <= gy1; j++) { const y = Math.round(Y(j * 100)) + 0.5; ctx.moveTo(Math.max(0, x0), y); ctx.lineTo(Math.min(W, x1), y); } ctx.stroke(); }
  ctx.strokeStyle = 'rgba(255,90,106,.75)'; ctx.lineWidth = 4 * d; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  // jídlo
  const pel = G.pel, pr = Math.max(2.2 * d, 7 * sc);
  for (let i = 0; i < pel.length; i += 3) { ctx.fillStyle = hueCol(pel[i + 2], 62, 80); ctx.beginPath(); ctx.arc(X(pel[i]), Y(pel[i + 1]), pr, 0, 6.3); ctx.fill(); }
  // vystřelená hmota a jedovaté spory
  for (const e of G.ej.values()) { const x = X(e.x), y = Y(e.y); if (e.k) { spiky(ctx, x, y, 15 * sc, 9, '#b45cff', '#5a1f90'); } else { const p = G.players.get(e.o); ctx.fillStyle = hueCol(p ? p.hue : 4, 58); ctx.beginPath(); ctx.arc(x, y, 14 * sc, 0, 6.3); ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 2 * d; ctx.stroke(); } }
  // buňky od nejmenší po největší (viry mezi nimi podle hmoty)
  const list = []; for (const c of G.cells.values()) list.push({ c, m: c.m }); for (const v of G.vir.values()) list.push({ v, m: v.m - 0.01 });
  for (const dd of G.dying) { const k = clamp((now - dd.t0) / 160, 0, 1), c = dd.c; if (dd.to) { c.x = lerp(c.x, dd.to.x, k * 0.6); c.y = lerp(c.y, dd.to.y, k * 0.6); } list.push({ c, m: c.m, k }); }
  list.sort((a, b) => a.m - b.m);
  for (const it of list) { if (it.v) drawVirus(it.v, X(it.v.x), Y(it.v.y), sc, now); else drawCell(it.c, X(it.c.x), Y(it.c.y), sc, now, it.k); }
  // efekty schopností a částice
  for (const f of G.fx) drawFx(f, X, Y, sc, now);
  for (const p of G.parts) { const k = clamp((now - p.t0) / p.life, 0, 1), tt = Math.max(0, now - p.t0) / 1000; ctx.globalAlpha = 1 - k; ctx.fillStyle = hueCol(p.h, 62); ctx.beginPath(); ctx.arc(X(p.x + p.vx * tt), Y(p.y + p.vy * tt), 4 * sc + 1, 0, 6.3); ctx.fill(); } ctx.globalAlpha = 1;
  drawMinimap(mc);
}
function spiky(g, x, y, r, n, fill, edge) { g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * 6.2832, rr = i % 2 ? r * 0.82 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.closePath(); g.fillStyle = fill; g.fill(); g.strokeStyle = edge; g.lineWidth = Math.max(1.5, r * 0.06); g.stroke(); }
function drawVirus(v, x, y, sc, now) { const r = K.radius(v.m) * sc; if (x < -r || y < -r || x > L.w + r || y > L.h + r) return; spiky(ctx, x, y, r * 1.06, 22, '#3fcf5a', '#1b7a2f'); ctx.fillStyle = 'rgba(20,110,40,.55)'; ctx.beginPath(); ctx.arc(x, y, r * 0.78, 0, 6.3); ctx.fill(); if (v.feed) { ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 3 * L.dpr; ctx.beginPath(); ctx.arc(x, y, r * 0.55, -1.57, -1.57 + (v.feed / 7) * 6.28); ctx.stroke(); } }
function drawCell(c, x, y, sc, now, dieK) {
  const r = K.radius(c.m) * sc; if (r < 0.5 || x < -r || y < -r || x > L.w + r || y > L.h + r) return; const p = G.players.get(c.o) || { name: '', trait: 0, hue: 4 }, mine = c.o === G.you, fl = c.fl | 0, d = L.dpr; const T = K.TRAITS[p.trait];
  ctx.save(); let alpha = 1; if (dieK !== undefined) alpha = 1 - dieK; if (fl & 2) alpha *= mine ? 0.45 : 0.3; ctx.globalAlpha = alpha;
  const rr = dieK !== undefined ? r * (1 - dieK * 0.5) : r;
  if (fl & 16) { ctx.fillStyle = hueCol(p.hue, 60, 70); ctx.globalAlpha = alpha * 0.25; for (let i = 1; i <= 3; i++) { ctx.beginPath(); ctx.arc(x - Math.cos(curAng) * rr * 0.5 * i, y - Math.sin(curAng) * rr * 0.5 * i, rr * (1 - i * 0.12), 0, 6.3); ctx.fill(); } ctx.globalAlpha = alpha; }
  const gr = ctx.createRadialGradient(x - rr * 0.3, y - rr * 0.35, rr * 0.1, x, y, rr); gr.addColorStop(0, hueCol(p.hue, 68, 72)); gr.addColorStop(1, hueCol(p.hue, 42, 70)); ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, rr, 0, 6.3); ctx.fill();
  if (fl & 4) { ctx.fillStyle = 'rgba(120,220,255,.35)'; ctx.fill(); }
  ctx.strokeStyle = T.c; ctx.lineWidth = Math.max(2 * d, rr * 0.07); ctx.stroke();
  if (rr > 26 * d) { ctx.globalAlpha = alpha * 0.75; drawEmblem(ctx.translate(x, y) || ctx, T.id, rr * 0.5, 'rgba(255,255,255,.9)'); ctx.translate(-x, -y); ctx.globalAlpha = alpha; }
  if (fl & 1) { ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 4 * d; ctx.setLineDash([rr * 0.35, rr * 0.2]); ctx.beginPath(); ctx.arc(x, y, rr + 6 * d, now / 400, now / 400 + 6.28); ctx.stroke(); ctx.setLineDash([]); }
  if (fl & 8) { ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 2 * d; ctx.setLineDash([6 * d, 6 * d]); ctx.beginPath(); ctx.arc(x, y, rr + 5 * d, 0, 6.3); ctx.stroke(); ctx.setLineDash([]); }
  if (fl & 32) { ctx.strokeStyle = 'rgba(255,90,90,.5)'; ctx.lineWidth = 3 * d; ctx.beginPath(); ctx.arc(x, y, rr + (8 + Math.sin(now / 90) * 4) * d, 0, 6.3); ctx.stroke(); }
  if (rr > 20 * d && dieK === undefined && p.name) { const fs = clamp(rr * 0.32, 11 * d, 34 * d); ctx.font = `700 ${fs}px "Trebuchet MS", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = fs * 0.16; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.fillStyle = '#fff'; const ny = rr > 44 * d ? y + rr * 0.55 : y; ctx.strokeText(p.name, x, ny); ctx.fillText(p.name, x, ny); if (mine && rr > 44 * d) { ctx.font = `700 ${fs * 0.7}px sans-serif`; ctx.strokeText(Math.round(c.m), x, ny + fs); ctx.fillText(Math.round(c.m), x, ny + fs); } }
  ctx.restore();
}
function drawFx(f, X, Y, sc, now) {
  const k = clamp((now - f.t0) / 900, 0, 1), T = K.TRAITS[K.TR[f.kind]] || K.TRAITS[0], x = X(f.x), y = Y(f.y), d = L.dpr; ctx.save(); ctx.globalAlpha = (1 - k) * 0.8; ctx.strokeStyle = T.c || '#fff'; ctx.lineWidth = 5 * d * (1 - k) + 1;
  const R = (f.r || 220) * sc; if (f.kind === 'frost' || f.kind === 'vamp' || f.kind === 'magnet') { ctx.beginPath(); ctx.arc(x, y, R * Math.min(1, k * 2.2), 0, 6.3); ctx.stroke(); if (f.kind === 'frost') { ctx.fillStyle = 'rgba(120,220,255,.12)'; ctx.fill(); } }
  else { ctx.beginPath(); ctx.arc(x, y, (40 + 150 * k) * sc, 0, 6.3); ctx.stroke(); }
  ctx.restore();
}
function drawMinimap(mc) {
  const s = mm.width; mctx.clearRect(0, 0, s, s); const k = s / K.WORLD;
  mctx.fillStyle = 'rgba(95,240,176,.12)'; mctx.fillRect(0, 0, s, s);
  for (const c of G.cells.values()) { const p = G.players.get(c.o); mctx.fillStyle = c.o === G.you ? '#fff' : hueCol(p ? p.hue : 4, 60); mctx.beginPath(); mctx.arc(c.x * k, c.y * k, c.o === G.you ? 3 : Math.max(1.5, K.radius(c.m) * k), 0, 6.3); mctx.fill(); }
  mctx.strokeStyle = 'rgba(255,255,255,.5)'; mctx.lineWidth = 1; mctx.strokeRect((G.camX - G.vw) * k, (G.camY - G.vh) * k, G.vw * 2 * k, G.vh * 2 * k);
}
// ------------------------------------------------------------------ HUD
let hudKey = '';
function hud() {
  const m = G.snap; if (!m) return; $('massNum').textContent = Math.round(m.tm);
  { const ms = G.mode === 'online' && G.rtt ? Math.round(G.rtt * 1000) : 0, key = ms ? Math.round(ms / 5) : 0; if (key !== G.netKey) { G.netKey = key; const e = $('net'); e.textContent = ms ? 'Odezva ' + ms + ' ms' : ''; e.className = 'net' + (ms > 220 ? ' worse' : ms > 110 ? ' bad' : ''); } }
  const lbk = JSON.stringify(m.lb) + G.you; if (lbk !== hudKey) { hudKey = lbk; $('lb').innerHTML = '<h3>Žebříček</h3>' + m.lb.map((r, i) => `<div class="${r[0] === G.you ? 'me' : ''}"><span>${i + 1}. ${esc(r[1])}</span><em>${r[2]}</em></div>`).join(''); }
  const T = K.TRAITS[G.mode === 'solo' ? G.me.trait : trait]; const ab = $('abil'); const ready = m.cd <= 0 && m.alive; ab.style.setProperty('--c', T.c); ab.classList.toggle('ready', !!ready); ab.classList.toggle('run', m.act > 0);
  $('abRing').style.setProperty('--p', (m.cdMax ? clamp(m.cd / m.cdMax, 0, 1) * 100 : 0) + '%'); if (G.abTrait !== T.id) { G.abTrait = T.id; emblemCanvas($('abIc'), T.id, T.c); const b = $('tbA'); b.innerHTML = ''; const c2 = document.createElement('canvas'); c2.width = c2.height = 96; c2.style.cssText = 'width:44px;height:44px'; emblemCanvas(c2, T.id, T.c); b.append(c2); }
  $('tbA').style.opacity = ready ? 1 : 0.5; $('abKey').hidden = TOUCH;
}
document.body.classList.toggle('istouch', TOUCH);
window.__koule = { get G() { return G; }, K, S, startSolo, connect, show };

loadMe(); show('menu'); if (new URLSearchParams(location.search).get('kod')) { const c = new URLSearchParams(location.search).get('kod').toUpperCase().slice(0, 4); $('code').value = c; }
