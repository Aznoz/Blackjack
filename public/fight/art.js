// ŽELEZNÉ PĚSTI – kreslení: bojovníci (kostra se dvěma kloubovými končetinami, poloha podle stavu a snímku útoku), střely, pozadí arén a efekty.
// Všechno je nakreslené kódem (žádné obrázky ani emoji). Souřadnice postavy: x dopředu (směrem k soupeři), y nahoru od země; vykresluje se s převrácením podle `face`.
import { ST, MOVES } from './shared.js?v=1';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const lerp2 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); const r = clamp(Math.round(((n >> 16) & 255) * k), 0, 255), g = clamp(Math.round(((n >> 8) & 255) * k), 0, 255), b = clamp(Math.round((n & 255) * k), 0, 255); return `rgb(${r},${g},${b})`; };

// stavba těla jednotlivých postav
const BODY = {
  kai: { tw: 26, lw: 12, aw: 10, hr: 15, armsSkin: false, torsoSuit: true, glove: false, thigh: 50, shin: 50 },
  bru: { tw: 40, lw: 19, aw: 17, hr: 17, armsSkin: true, torsoSuit: false, glove: true, thigh: 48, shin: 50 },
  mira: { tw: 24, lw: 11, aw: 9, hr: 14, armsSkin: true, torsoSuit: true, glove: false, thigh: 52, shin: 50 },
  zed: { tw: 29, lw: 13, aw: 12, hr: 15, armsSkin: true, torsoSuit: true, glove: true, thigh: 50, shin: 50 },
};
const TORSO = 62, UARM = 33, FARM = 33;

// pozice útoků: končetina, kam se natáhne, náklon těla, výška pánve a další končetiny
const POSES = {
  jab: { l: 'hF', ex: [108, 140], lean: 0.12 },
  cross: { l: 'hB', ex: [120, 138], lean: 0.3 },
  hook: { l: 'hB', ex: [102, 128], lean: 0.42, arc: 22 },
  kick: { l: 'fF', ex: [102, 78], lean: -0.1 },
  mid: { l: 'fF', ex: [114, 116], lean: -0.2 },
  round: { l: 'fF', ex: [120, 160], lean: -0.5, hip: 106 },
  upper: { l: 'hF', ex: [60, 208], lean: -0.05, hip: 72 },
  sweep: { l: 'fF', ex: [138, 12], lean: 0.25, hip: 44 },
  knee: { l: 'fF', ex: [58, 96], lean: 0.05, extra: { hF: [98, 150], hB: [86, 146] } },
  heavy: { l: 'hF', ex: [130, 150], lean: 0.42, extra: { hB: [64, 140] } },
  ap: { l: 'hF', ex: [100, 122], lean: 0.2 },
  ak: { l: 'fF', ex: [106, 38], lean: -0.35, extra: { hF: [30, 150], hB: [-20, 140] } },
  cast: { l: 'hF', ex: [98, 126], lean: 0.12, extra: { hB: [84, 132] } },
  ground: { l: 'hF', ex: [62, 40], lean: 0.55, hip: 62, extra: { hB: [52, 46] } },
  slide: { l: 'fF', ex: [128, 24], lean: -1.15, hip: 42, extra: { hB: [-45, 44] } },
  dp: { l: 'hF', ex: [56, 226], lean: -0.1 },
  charge: { l: 'hF', ex: [92, 132], lean: 0.7, hip: 90, extra: { hB: [58, 112] } },
  grab: { l: 'hF', ex: [112, 134], lean: 0.32, extra: { hB: [102, 122] } },
  super: { l: 'hF', ex: [128, 142], lean: 0.6, hip: 88, extra: { hB: [-30, 150] } },
};

function ik(root, tgt, l1, l2, wantFwd) {   // dvoukloubová končetina; wantFwd: kloub má být vpřed (koleno) nebo vzad (loket)
  const dx = tgt[0] - root[0], dy = tgt[1] - root[1];
  let d = Math.hypot(dx, dy); const max = l1 + l2 - 0.5, min = Math.abs(l1 - l2) + 0.5;
  let t = tgt;
  if (d > max) { const k = max / d; t = [root[0] + dx * k, root[1] + dy * k]; d = max; } else if (d < min) d = min;
  const base = Math.atan2(t[1] - root[1], t[0] - root[0]);
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1); const A = Math.acos(cosA);
  const j1 = [root[0] + Math.cos(base + A) * l1, root[1] + Math.sin(base + A) * l1], j2 = [root[0] + Math.cos(base - A) * l1, root[1] + Math.sin(base - A) * l1];
  const joint = wantFwd ? (j1[0] > j2[0] ? j1 : j2) : (j1[1] < j2[1] ? j1 : j2);   // loket míří dolů / vzad
  return { joint, end: t };
}

/** Vypočítá polohu částí těla pro daný stav. Vrací souřadnice (x dopředu, y nahoru). */
export function poseOf(F, time) {
  const rest = { hip: 100, lean: 0.12, fF: [26, 0], fB: [-26, 0], hF: [46, 138], hB: [26, 128], tilt: 0, rot: 0, face: 'n', trail: null };
  const P = { ...rest }; const st = F.st; const t = F.t || 0;
  const bob = Math.sin(time * 0.006 + (F.seed || 0)) * 2;
  switch (st) {
    case ST.IDLE: P.hip = 98 + bob; P.hF = [46, 138 + bob]; P.hB = [26, 128 + bob]; break;
    case ST.WALK: {
      const ph = time * 0.016 * (F.dirx * F.face >= 0 ? 1 : -1); const sw = Math.sin(ph) * 28, lift = Math.max(0, Math.cos(ph)) * 14, lift2 = Math.max(0, -Math.cos(ph)) * 14;
      P.hip = 96 + Math.abs(Math.sin(ph)) * 3; P.fF = [26 + sw, lift]; P.fB = [-26 - sw, lift2]; P.lean = 0.16; break;
    }
    case ST.CROUCH: P.hip = 62; P.lean = 0.3; P.fF = [40, 0]; P.fB = [-34, 0]; P.hF = [50, 104]; P.hB = [30, 98]; break;
    case ST.BLOCK: case ST.BSTUN: {
      const c = F.cr; const jolt = st === ST.BSTUN ? Math.max(0, 1 - t / 8) * -8 : 0;
      P.hip = c ? 62 : 96; P.lean = c ? 0.38 : 0.22; P.fF = c ? [40, 0] : [28, 0]; P.fB = c ? [-34, 0] : [-28, 0];
      P.hF = [38 + jolt, c ? 108 : 168]; P.hB = [28 + jolt, c ? 98 : 154]; P.tilt = 0.1; P.face = 'b'; break;
    }
    case ST.PREJUMP: P.hip = 70; P.lean = 0.3; P.fF = [34, 0]; P.fB = [-30, 0]; break;
    case ST.AIR: P.hip = 92; P.lean = 0.1; P.fF = [30, -8 + 40]; P.fB = [-14, 26]; P.hF = [50, 150]; P.hB = [30, 140]; P.face = 'n'; break;
    case ST.HIT: P.hip = 92; P.lean = -0.4; P.tilt = -0.35; P.hF = [20, 100]; P.hB = [-5, 110]; P.fF = [30, 0]; P.fB = [-30, 0]; P.face = 'h'; break;
    case ST.AIRHIT: { P.rot = -Math.min(2.6, t * 0.16) * (F.vxs || 1); P.hip = 96; P.lean = -0.3; P.hF = [10, 90]; P.hB = [-30, 100]; P.fF = [20, 20]; P.fB = [-24, 6]; P.face = 'h'; break; }
    case ST.DOWN: case ST.KO: P.lie = 1; P.face = st === ST.KO ? 'k' : 'h'; break;
    case ST.GETUP: P.lie = Math.max(0, 1 - t / 14); P.hip = lerp(30, 98, 1 - P.lie); break;
    case ST.WIN: P.hip = 100; P.hF = [34, 218 + Math.sin(time * 0.012) * 6]; P.hB = [-6, 210 + Math.cos(time * 0.012) * 6]; P.lean = -0.05; P.face = 'w'; break;
    case ST.ATK: {
      const m = F.mv; const pose = POSES[m.pose] || POSES.jab; const s = m.s, aEnd = m.acts[m.acts.length - 1][1]; const tot = m.air ? aEnd + 8 : m.total;
      let e;
      if (t < s * 0.6) e = lerp(0, -0.3, t / (s * 0.6)); else if (t < s) e = lerp(-0.3, 1, (t - s * 0.6) / (s * 0.4)); else if (t < aEnd) e = 1; else e = Math.max(0, 1 - (t - aEnd) / Math.max(4, tot - aEnd));
      const ee = Math.max(0, e);
      if (m.air) { P.hip = 92; P.fF = [30, 38]; P.fB = [-14, 26]; }
      P.lean = lerp(0.12, pose.lean, ee); if (pose.hip) P.hip = lerp(m.air ? 92 : 98, pose.hip, ee);
      if (pose.extra) for (const k of Object.keys(pose.extra)) P[k] = lerp2(P[k], pose.extra[k], ee);
      const base = P[pose.l]; let tgt = lerp2(base, pose.ex, e);
      if (pose.arc) tgt = [tgt[0], tgt[1] + Math.sin(ee * Math.PI) * pose.arc];
      P[pose.l] = tgt; P.face = 'a';
      if (t >= s - 1 && t < aEnd + 2) P.trail = { limb: pose.l, from: base, k: ee };
      if (m.pose === 'slide' || m.pose === 'charge' || m.pose === 'super') P.fF = lerp2(P.fF, [20 + Math.sin(time * 0.05) * 18, 8], 0.8);
      if (m.pose === 'upper' || m.pose === 'dp') { P.fB = [-20, 0]; P.fF = [24, ee * 20 > 8 ? 4 : 0]; }
      break;
    }
    default:
  }
  return P;
}

/** Nakreslí bojovníka. ctx je už posunutý do bodu na zemi pod postavou a přeškálovaný (jednotka = jednotka světa). F: { char, c:[5 barev], face, st, t, mv, y, cr, dirx, hp, seed, alt } */
export function drawFighter(ctx, F, time, opts = {}) {
  const B = BODY[F.char]; const face = F.face || 1; const P = poseOf(F, time);
  let c = F.c; if (F.alt) c = [c[0], c[2], c[1], c[3], c[4]];   // zrcadlový zápas: druhému hráči se prohodí barvy
  const skin = c[0], suit = c[1], trim = c[2], hair = c[3], aura = c[4];
  const X = (x) => x * face, Y = (y) => -y;
  ctx.save();
  // stín na zemi
  const sh = 1 - clamp((F.y || 0) / 200, 0, 0.8);
  ctx.save(); ctx.scale(1, 0.22); ctx.fillStyle = `rgba(0,0,0,${0.35 * sh})`; ctx.beginPath(); ctx.ellipse(0, 0, 44 * sh + 8, 44 * sh + 8, 0, 0, TAU); ctx.fill(); ctx.restore();
  ctx.translate(0, -(F.y || 0));
  if (aura) {   // aura prémiového skinu
    const g = ctx.createRadialGradient(0, -100, 10, 0, -100, 150); const a = 0.28 + Math.sin(time * 0.006) * 0.08;
    g.addColorStop(0, aura + Math.round(a * 255).toString(16).padStart(2, '0')); g.addColorStop(1, aura + '00'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, -100, 150, 0, TAU); ctx.fill();
  }
  let hip = [0, P.hip];
  if (P.lie) {   // leží na zemi
    const k = P.lie; const lieHip = [12, 17];
    hip = [lerp(0, lieHip[0], k), lerp(P.hip, lieHip[1], k)];
    P.lean = lerp(P.lean, -Math.PI / 2 - 0.05, k); P.fF = lerp2(P.fF, [106, 13], k); P.fB = lerp2(P.fB, [96, 20], k); P.hF = lerp2(P.hF, [-24, 30], k); P.hB = lerp2(P.hB, [-46, 14], k); P.tilt = 0;
  }
  const lean = P.lean; const sho = [hip[0] + Math.sin(lean) * TORSO, hip[1] + Math.cos(lean) * TORSO];
  let rotCx = 0, rotCy = -(hip[1] + 20);
  if (P.rot) { ctx.translate(rotCx, rotCy); ctx.rotate(P.rot * face); ctx.translate(-rotCx, -rotCy); }
  // pomocné kreslení
  const seg = (pts, w, col, outline = true) => {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const path = () => { ctx.beginPath(); ctx.moveTo(X(pts[0][0]), Y(pts[0][1])); for (let i = 1; i < pts.length; i++) ctx.lineTo(X(pts[i][0]), Y(pts[i][1])); };
    if (outline) { path(); ctx.strokeStyle = 'rgba(8,8,14,.85)'; ctx.lineWidth = w + 4.5; ctx.stroke(); }
    path(); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
  };
  const dot = (p, r, col) => { ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), r, 0, TAU); ctx.fillStyle = 'rgba(8,8,14,.85)'; ctx.fill(); ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), r - 2, 0, TAU); ctx.fillStyle = col; ctx.fill(); };
  const legCol = shade(suit, 0.82), armCol = B.armsSkin ? skin : suit;
  const hipF = [hip[0] + 8, hip[1]], hipB = [hip[0] - 6, hip[1]];
  const legF = ik(hipF, P.fF, B.thigh, B.shin, true), legB = ik(hipB, P.fB, B.thigh, B.shin, true);
  const shoF = [sho[0] + 3, sho[1] - 4], shoB = [sho[0] - 3, sho[1] - 4];
  const armF = ik(shoF, P.hF, UARM, FARM, false), armB = ik(shoB, P.hB, UARM, FARM, false);
  const foot = (leg) => { seg([leg.end, [leg.end[0] + 15, leg.end[1] + 2]], B.lw * 0.8, trim); };
  const hand = (arm) => dot(arm.end, B.glove ? 10 : 8, B.glove ? trim : skin);
  // zadní končetiny
  seg([hipB, legB.joint, legB.end], B.lw, shade(suit, 0.66)); foot(legB);
  seg([shoB, armB.joint, armB.end], B.aw, B.armsSkin ? shade(skin, 0.82) : shade(suit, 0.7)); hand(armB);
  // trup
  seg([hip, sho], B.tw, B.torsoSuit ? suit : skin);
  if (F.char === 'bru') { seg([hip, [hip[0] + (sho[0] - hip[0]) * 0.4, hip[1] + (sho[1] - hip[1]) * 0.4]], B.tw + 4, suit); }
  seg([hip, [hip[0] + (sho[0] - hip[0]) * 0.1, hip[1] + (sho[1] - hip[1]) * 0.1]], B.tw - 2, trim, false);   // opasek
  if (F.char === 'mira' || F.char === 'zed') { ctx.globalAlpha = 0.5; seg([[hip[0] + (sho[0] - hip[0]) * 0.55, hip[1] + (sho[1] - hip[1]) * 0.55], sho], B.tw - 8, trim, false); ctx.globalAlpha = 1; }
  // hlava
  const nk = [sho[0] + Math.sin(lean) * 8, sho[1] + Math.cos(lean) * 8]; const hd = [nk[0] + Math.sin(lean + P.tilt) * 6, nk[1] + Math.cos(lean + P.tilt) * 6 + B.hr - 4];
  drawHead(ctx, F.char, hd, B.hr, face, { skin, hair, trim, suit }, P, time);
  // přední končetiny
  seg([hipF, legF.joint, legF.end], B.lw, legCol); foot(legF);
  seg([shoF, armF.joint, armF.end], B.aw, armCol); hand(armF);
  if (B.glove) { /* rukavice už jsou na dlani */ }
  // stopa po úderu
  if (P.trail) {
    const tip = P.trail.limb === 'fF' ? legF.end : P.trail.limb === 'hB' ? armB.end : armF.end; const from = P.trail.from;
    ctx.save(); ctx.globalAlpha = 0.55 * P.trail.k; ctx.strokeStyle = aura || '#ffffff'; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(X(from[0] + 4), Y(from[1])); ctx.quadraticCurveTo(X((from[0] + tip[0]) / 2), Y((from[1] + tip[1]) / 2 + 14), X(tip[0]), Y(tip[1])); ctx.stroke(); ctx.restore();
  }
  ctx.restore();
}

function drawHead(ctx, ch, p, r, face, col, P, time) {
  const X = (x) => x * face;
  const cx = X(p[0]), cy = -p[1];
  const o = (fn, fill) => { ctx.beginPath(); fn(); ctx.fillStyle = fill; ctx.fill(); };
  ctx.save(); ctx.translate(cx, cy);
  const f = face; const dirx = (v) => v * f;   // už jsme v převráceném světě: kladné x = vpřed (pokud f>0)
  // vlasy vzadu / šátek
  if (ch === 'mira') { ctx.beginPath(); ctx.moveTo(dirx(-r * 0.2), -r * 0.9); ctx.bezierCurveTo(dirx(-r * 2.2), -r * 0.4, dirx(-r * 2.6 - Math.sin(time * 0.01) * 4), r * 2.2, dirx(-r * 1.2), r * 3.2); ctx.lineTo(dirx(-r * 0.5), r * 0.8); ctx.closePath(); ctx.fillStyle = col.hair; ctx.fill(); ctx.strokeStyle = 'rgba(8,8,14,.8)'; ctx.lineWidth = 2; ctx.stroke(); }
  if (ch === 'kai') { const w = Math.sin(time * 0.012) * 4; for (const k of [0, 1]) { ctx.beginPath(); ctx.moveTo(dirx(-r * 0.7), -r * 0.2 + k * 3); ctx.quadraticCurveTo(dirx(-r * 2 - w), -r * 0.1 + k * 6 + w, dirx(-r * 3 - w * 2), r * 0.7 + k * 9); ctx.strokeStyle = col.trim; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke(); } }
  // hlava
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fillStyle = ch === 'kai' ? col.hair : col.skin; ctx.fill(); ctx.strokeStyle = 'rgba(8,8,14,.9)'; ctx.lineWidth = 3; ctx.stroke();
  if (ch === 'kai') { ctx.fillStyle = col.skin; ctx.beginPath(); ctx.roundRect(dirx(0) - (f > 0 ? 0 : r * 1.25), -r * 0.45, r * 1.25, r * 0.7, 3); ctx.fill(); ctx.fillStyle = col.trim; ctx.fillRect(-r, -r * 0.55, r * 2, 4); }
  if (ch === 'bru') { o(() => { ctx.arc(0, 0, r + 0.5, Math.PI * 1.05, Math.PI * 1.95); }, col.hair); ctx.fillStyle = col.hair; ctx.fillRect(dirx(r * 0.1) - (f > 0 ? 0 : r * 0.8), r * 0.3, r * 0.8, r * 0.5); }
  if (ch === 'mira') { ctx.beginPath(); ctx.arc(0, 0, r + 1, Math.PI * 0.95, Math.PI * 2.05); ctx.fillStyle = col.hair; ctx.fill(); ctx.beginPath(); ctx.moveTo(dirx(r * 0.9), -r * 0.2); ctx.lineTo(dirx(r * 0.2), -r * 0.95); ctx.lineTo(dirx(-r * 0.4), -r * 0.2); ctx.fillStyle = col.hair; ctx.fill(); }
  if (ch === 'zed') { for (let i = 0; i < 5; i++) { const a = Math.PI * (1.1 + i * 0.2); ctx.beginPath(); ctx.moveTo(Math.cos(a - 0.25) * r, Math.sin(a - 0.25) * r); ctx.lineTo(dirx(Math.cos(a) * r * 1.9) * 1, Math.sin(a) * r * 1.9 - 3); ctx.lineTo(Math.cos(a + 0.25) * r, Math.sin(a + 0.25) * r); ctx.closePath(); ctx.fillStyle = col.hair; ctx.fill(); ctx.strokeStyle = 'rgba(8,8,14,.8)'; ctx.lineWidth = 2; ctx.stroke(); } ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fillStyle = col.skin; ctx.fill(); ctx.strokeStyle = 'rgba(8,8,14,.9)'; ctx.lineWidth = 3; ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, r + 1, Math.PI * 1.02, Math.PI * 1.98); ctx.fillStyle = col.hair; ctx.fill(); }
  // obličej
  const ex = dirx(r * 0.45), ey = -r * 0.1;
  if (P.face === 'h' || P.face === 'k') { ctx.strokeStyle = '#111'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(ex - 3, ey - 2); ctx.lineTo(ex + 3, ey + 2); ctx.moveTo(ex - 3, ey + 2); ctx.lineTo(ex + 3, ey - 2); ctx.stroke(); ctx.beginPath(); ctx.ellipse(dirx(r * 0.55), r * 0.5, 3, P.face === 'k' ? 4 : 3, 0, 0, TAU); ctx.fillStyle = '#400'; ctx.fill(); }
  else {
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(ex, ey, 4.2, ch === 'kai' ? 2.6 : 4.4, 0, 0, TAU); ctx.fill(); ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(ex + dirx(1.4), ey + (P.face === 'w' ? -1 : 0.5), 2.1, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#111'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(ex - dirx(4) + dirx(0), ey - 6 + (P.face === 'a' ? 2 : 0)); ctx.lineTo(ex + dirx(5), ey - 4 - (P.face === 'a' ? 0 : 1)); ctx.stroke();
    ctx.lineWidth = 2; ctx.beginPath(); if (P.face === 'a' || P.face === 'w') { ctx.ellipse(dirx(r * 0.55), r * 0.5, 4, P.face === 'w' ? 3 : 2.4, 0, 0, TAU); ctx.fillStyle = '#511'; ctx.fill(); } else { ctx.moveTo(dirx(r * 0.2), r * 0.52); ctx.lineTo(dirx(r * 0.8), r * 0.5); ctx.stroke(); }
  }
  ctx.restore();
}

// ------------------------------------------------------------------ střely
export function drawProjectile(ctx, p, time) {
  const [, kind, x, y, face, w, h, delay] = p; const cy = -(y + h / 2);
  ctx.save(); ctx.translate(x, cy);
  if (kind === 2) {   // krápník: nejdřív praskliny na zemi, pak rostoucí led
    ctx.translate(0, h / 2);
    if (delay > 0) { ctx.strokeStyle = 'rgba(160,230,255,.85)'; ctx.lineWidth = 3; ctx.beginPath(); for (let i = -2; i <= 2; i++) { ctx.moveTo(i * 12, 0); ctx.lineTo(i * 14 + 5, -6 - (i & 1) * 4); } ctx.stroke(); const pulse = 1 - delay / 10; ctx.fillStyle = `rgba(160,230,255,${0.25 + pulse * 0.4})`; ctx.fillRect(-w / 2, -4, w, 4); }
    else { const k = Math.min(1, (10 - Math.max(0, 10 - 1)) / 10 + 0.6); for (const [dx, hh, ww] of [[-16, 0.6, 12], [0, 1, 18], [16, 0.7, 12]]) { const H = h * hh * k; const g = ctx.createLinearGradient(0, 0, 0, -H); g.addColorStop(0, '#6fd0ff'); g.addColorStop(1, '#eafcff'); ctx.beginPath(); ctx.moveTo(dx - ww, 0); ctx.lineTo(dx, -H); ctx.lineTo(dx + ww, 0); ctx.closePath(); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#0b3550'; ctx.lineWidth = 2.5; ctx.stroke(); } }
  } else if (kind === 0) {   // shuriken
    ctx.rotate(time * 0.04 * face); ctx.fillStyle = '#d6dde6'; ctx.strokeStyle = '#0b0f18'; ctx.lineWidth = 2.5; ctx.beginPath();
    for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a - 0.3) * 6, Math.sin(a - 0.3) * 6); ctx.lineTo(Math.cos(a) * 17, Math.sin(a) * 17); ctx.lineTo(Math.cos(a + 0.3) * 6, Math.sin(a + 0.3) * 6); ctx.closePath(); }
    ctx.fill(); ctx.stroke(); ctx.fillStyle = '#c0392b'; ctx.beginPath(); ctx.arc(0, 0, 3, 0, TAU); ctx.fill();
  } else if (kind === 1) {   // ledová střela
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, w); g.addColorStop(0, 'rgba(235,252,255,1)'); g.addColorStop(0.5, 'rgba(110,200,255,.7)'); g.addColorStop(1, 'rgba(110,200,255,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, w, 0, TAU); ctx.fill();
    ctx.rotate(time * 0.01); ctx.fillStyle = '#dff6ff'; ctx.strokeStyle = '#0b3550'; ctx.lineWidth = 2.5; for (let i = 0; i < 6; i++) { ctx.rotate(Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(8, -4); ctx.lineTo(24, 0); ctx.lineTo(8, 4); ctx.closePath(); ctx.fill(); ctx.stroke(); }
  } else if (kind === 3) {   // paprsek
    const len = w * 2.2; ctx.scale(face, 1); const g = ctx.createLinearGradient(-len, 0, len * 0.4, 0); g.addColorStop(0, 'rgba(120,210,255,0)'); g.addColorStop(0.7, 'rgba(160,230,255,.85)'); g.addColorStop(1, 'rgba(255,255,255,1)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(-len * 0.15, 0, len * 0.65, h * 0.42 + Math.sin(time * 0.05) * 4, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(len * 0.2, 0, len * 0.3, h * 0.16, 0, 0, TAU); ctx.fill();
  } else {   // ohnivá koule
    ctx.scale(face, 1); const fl = Math.sin(time * 0.05) * 3;
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, w * 0.9); g.addColorStop(0, '#fff7b0'); g.addColorStop(0.4, '#ffb02e'); g.addColorStop(1, 'rgba(255,80,20,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, w * 0.9, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-w * 1.6 - fl, 0); ctx.quadraticCurveTo(-w * 0.5, -w * 0.5, w * 0.2, -w * 0.28); ctx.lineTo(w * 0.2, w * 0.28); ctx.quadraticCurveTo(-w * 0.5, w * 0.5, -w * 1.6 - fl, 0); ctx.fillStyle = 'rgba(255,110,30,.65)'; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, w * 0.32, 0, TAU); ctx.fillStyle = '#fffbe0'; ctx.fill();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ pozadí arén (kreslí se jednou do plátna a pak se jen kopíruje)
export const STAGES = [
  { n: 'Dojo za soumraku' }, { n: 'Neonová střecha' }, { n: 'Sopečná jeskyně' },
];
export function drawStage(ctx, w, h, idx, groundY) {
  const u = w / 1000;
  const grad = (stops, y0, y1) => { const g = ctx.createLinearGradient(0, y0, 0, y1); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
  if (idx === 0) {   // dojo: soumrak, hory, lucerny, dřevěná podlaha
    ctx.fillStyle = grad([[0, '#2a1230'], [0.45, '#8a2f3c'], [1, '#f2a45c']], 0, groundY); ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffe9b8'; ctx.beginPath(); ctx.arc(w * 0.72, groundY * 0.38, 62 * u, 0, TAU); ctx.fill();
    for (const [k, col, hh] of [[0, '#3a1a3a', 0.5], [1, '#2a1230', 0.38]]) { ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, groundY); for (let x = 0; x <= 1000; x += 50) { const y = groundY - (80 + 90 * hh * (0.5 + 0.5 * Math.sin(x * 0.011 + k * 2) * Math.cos(x * 0.004 + k))) * u * (k ? 1 : 1.5); ctx.lineTo(x * u, y); } ctx.lineTo(w, groundY); ctx.fill(); }
    ctx.fillStyle = '#1a0b1d'; ctx.fillRect(0, groundY - 130 * u, w, 130 * u);   // zeď dojo
    ctx.fillStyle = '#2b1230'; for (let i = 0; i < 8; i++) ctx.fillRect((60 + i * 130) * u, groundY - 130 * u, 14 * u, 130 * u);
    for (const lx of [150, 500, 850]) { ctx.strokeStyle = '#3a2418'; ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.moveTo(lx * u, groundY - 130 * u); ctx.lineTo(lx * u, groundY - 100 * u); ctx.stroke(); const g = ctx.createRadialGradient(lx * u, groundY - 80 * u, 2, lx * u, groundY - 80 * u, 70 * u); g.addColorStop(0, 'rgba(255,200,90,.65)'); g.addColorStop(1, 'rgba(255,120,40,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx * u, groundY - 80 * u, 70 * u, 0, TAU); ctx.fill(); ctx.fillStyle = '#d8402a'; ctx.beginPath(); ctx.ellipse(lx * u, groundY - 80 * u, 18 * u, 24 * u, 0, 0, TAU); ctx.fill(); ctx.strokeStyle = '#3a0f0a'; ctx.lineWidth = 2 * u; ctx.stroke(); }
    ctx.fillStyle = grad([[0, '#6b4226'], [1, '#2e1a0e']], groundY, h); ctx.fillRect(0, groundY, w, h - groundY);
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 2; for (let i = 0; i < 12; i++) { ctx.beginPath(); ctx.moveTo(0, groundY + i * 14 * u + 6); ctx.lineTo(w, groundY + i * 14 * u + 6); ctx.stroke(); }
  } else if (idx === 1) {   // neonová střecha: noční město, billboardy
    ctx.fillStyle = grad([[0, '#05061a'], [0.6, '#2a0f4a'], [1, '#ff4fa3']], 0, groundY); ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) { ctx.fillStyle = `rgba(255,255,255,${0.2 + ((i * 37) % 10) / 20})`; ctx.fillRect(((i * 197) % 1000) * u, ((i * 83) % 260) * u, 2, 2); }
    let x = 0, k = 0; while (x < 1000) { const bw = 70 + ((k * 53) % 70), bh = 120 + ((k * 91) % 190); ctx.fillStyle = k % 2 ? '#150a30' : '#0d0722'; ctx.fillRect(x * u, groundY - bh * u, bw * u, bh * u); ctx.fillStyle = 'rgba(255,220,120,.7)'; for (let wy = 0; wy < bh - 16; wy += 22) for (let wx = 8; wx < bw - 10; wx += 18) if (((wx * 7 + wy * 3 + k) % 5) > 1) ctx.fillRect((x + wx) * u, (groundY - bh + wy + 8) * u, 8 * u, 10 * u); x += bw + 6; k++; }
    ctx.fillStyle = '#0a0418'; ctx.fillRect(0, groundY - 40 * u, w, 40 * u);
    for (const [bx, col, t] of [[170, '#19e6ff', 'FIGHT'], [800, '#ff3b8d', 'KO']]) { ctx.fillStyle = '#0a0418'; ctx.fillRect((bx - 80) * u, groundY - 230 * u, 160 * u, 70 * u); ctx.shadowColor = col; ctx.shadowBlur = 24; ctx.strokeStyle = col; ctx.lineWidth = 4 * u; ctx.strokeRect((bx - 80) * u, groundY - 230 * u, 160 * u, 70 * u); ctx.fillStyle = col; ctx.font = `900 ${40 * u}px Impact, Arial Black, sans-serif`; ctx.textAlign = 'center'; ctx.fillText(t, bx * u, groundY - 178 * u); ctx.shadowBlur = 0; }
    ctx.fillStyle = grad([[0, '#2a2a3a'], [1, '#101018']], groundY, h); ctx.fillRect(0, groundY, w, h - groundY);
    ctx.strokeStyle = '#19e6ff'; ctx.shadowColor = '#19e6ff'; ctx.shadowBlur = 14; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, groundY + 2); ctx.lineTo(w, groundY + 2); ctx.stroke(); ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,.1)'; ctx.lineWidth = 2; for (let i = -6; i < 16; i++) { ctx.beginPath(); ctx.moveTo((i * 90 + 40) * u, groundY); ctx.lineTo((i * 130 - 200) * u, h); ctx.stroke(); }
  } else {   // sopečná jeskyně: láva, skály
    ctx.fillStyle = grad([[0, '#150808'], [0.6, '#3b0f0a'], [1, '#c2410c']], 0, groundY); ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0d0505'; ctx.beginPath(); ctx.moveTo(0, 0); for (let x = 0; x <= 1000; x += 40) ctx.lineTo(x * u, (40 + 60 * Math.abs(Math.sin(x * 0.02) * Math.cos(x * 0.007 + 1))) * u); ctx.lineTo(w, 0); ctx.fill();
    ctx.fillStyle = '#2a0c08'; ctx.beginPath(); ctx.moveTo(0, groundY); for (let x = 0; x <= 1000; x += 40) ctx.lineTo(x * u, groundY - (110 + 80 * Math.abs(Math.sin(x * 0.013 + 2))) * u); ctx.lineTo(w, groundY); ctx.fill();
    const lg = ctx.createLinearGradient(0, groundY - 60 * u, 0, groundY); lg.addColorStop(0, 'rgba(255,120,30,0)'); lg.addColorStop(1, 'rgba(255,140,40,.55)'); ctx.fillStyle = lg; ctx.fillRect(0, groundY - 60 * u, w, 60 * u);
    ctx.fillStyle = grad([[0, '#3a2a28'], [1, '#150c0b']], groundY, h); ctx.fillRect(0, groundY, w, h - groundY);
    ctx.strokeStyle = '#ff7a1a'; ctx.shadowColor = '#ff7a1a'; ctx.shadowBlur = 12; ctx.lineWidth = 2.5; for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.moveTo((i * 120 + 20) * u, groundY + 8 * u); ctx.lineTo((i * 120 + 50) * u, groundY + 22 * u); ctx.lineTo((i * 120 + 35) * u, groundY + 40 * u); ctx.stroke(); } ctx.shadowBlur = 0;
  }
}
/** Pohyblé prvky pozadí (jiskry, déšť, lucerny) – kreslí se každý snímek. */
export function drawStageFx(ctx, w, h, idx, groundY, time) {
  const u = w / 1000;
  if (idx === 1) { ctx.strokeStyle = 'rgba(180,200,255,.28)'; ctx.lineWidth = 1.5; for (let i = 0; i < 70; i++) { const x = ((i * 53 + time * 0.25) % 1100) - 50, y = ((i * 97 + time * 0.9) % (groundY + 60)); ctx.beginPath(); ctx.moveTo(x * u, y); ctx.lineTo((x - 5) * u, y + 22 * u); ctx.stroke(); } }
  else if (idx === 2) { for (let i = 0; i < 26; i++) { const x = (i * 83) % 1000, y = groundY - ((time * 0.04 * (1 + (i % 4) * 0.4) + i * 61) % (groundY + 40)); ctx.fillStyle = `rgba(255,${120 + (i % 5) * 20},40,${0.35 + (i % 3) * 0.2})`; ctx.fillRect((x + Math.sin(time * 0.002 + i) * 14) * u, y, 3, 3); } }
  else { for (let i = 0; i < 14; i++) { const x = (i * 131 + Math.sin(time * 0.0008 + i) * 20) % 1000, y = ((i * 71 + time * 0.03) % (groundY - 40)); ctx.fillStyle = 'rgba(255,190,200,.55)'; ctx.beginPath(); ctx.ellipse(x * u, y, 5 * u, 3 * u, i, 0, TAU); ctx.fill(); } }
}

// ------------------------------------------------------------------ efekty
export function drawSpark(ctx, e, k) {   // zásah: hvězda, blok: oblouk štítu
  ctx.save(); ctx.translate(e.x, -e.y); const r = e.size * (0.5 + k * 0.9); ctx.globalAlpha = 1 - k;
  if (e.type === 'block') { ctx.strokeStyle = '#9fd8ff'; ctx.lineWidth = 6 * (1 - k) + 1; ctx.beginPath(); ctx.arc(0, 0, r * 0.8, -1.2, 1.2); ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, r * 0.55, -1, 1); ctx.stroke(); }
  else {
    ctx.fillStyle = e.color || '#fff4c2'; ctx.beginPath(); const n = 8; for (let i = 0; i < n * 2; i++) { const a = (i * Math.PI) / n + e.rot; const rr = i % 2 ? r * 0.35 : r; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, r * 0.28, 0, TAU); ctx.fill();
  }
  ctx.restore();
}
export const FIGHTER_BODY = BODY;
export { MOVES };
