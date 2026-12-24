// HADÍ ARÉNA – umělá inteligence botů (3 úrovně: Nováček, Lovec, Stín). Volá se z kroku světa každé 2 až 3 tiky.
import * as K from './shared.js?v=1';
import { R, SPEED, clamp, radiusOf, angDiff } from './shared.js?v=1';
import { rnd, danger, PG, PW } from './sim.js?v=1';

const OFFS = [-1.4, -1.0, -0.65, -0.35, 0, 0.35, 0.65, 1.0, 1.4];
export function botThink(W, p) {
  if (!p.alive) return; const lv = p.level || 1, rh = radiusOf(p.m), hx = p.hx, hy = p.hy, ha = p.ha;
  // 1) cíl: nejlepší jídlo v okolí
  let want = null, wantW = 0.6, attack = null, ad = 1e9;
  { const Rp = 200 + lv * 90, x0 = Math.floor(Math.max(0, hx - Rp) / PG), x1 = Math.floor(Math.min(K.WORLD - 1, hx + Rp) / PG), y0 = Math.floor(Math.max(0, hy - Rp) / PG), y1 = Math.floor(Math.min(K.WORLD - 1, hy + Rp) / PG);
    let best = 0, bx = 0, by = 0;
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) { const a = W.pg.get(gx + gy * PW); if (!a) continue; for (const q of a) { const dx = q.x - hx, dy = q.y - hy, d = Math.hypot(dx, dy); if (d > Rp) continue; const behind = Math.cos(angDiff(ha, Math.atan2(dy, dx))) < -0.2 && d < rh * 5 + 60; if (behind) continue; const sc = q.v * (q.s >= 2 ? 1.6 : 1) / (d + 40); if (sc > best) { best = sc; bx = q.x; by = q.y; } } }
    if (best > 0) want = Math.atan2(by - hy, bx - hx);
  }
  // 2) kořist: menší had, kterému se dá zkřížit cesta
  if (lv >= 2) for (const q of W.players) {
    if (q === p || !q.alive || q.sp > 0 || q.m > p.m * 0.85) continue; const d = Math.hypot(q.hx - hx, q.hy - hy); if (d > 520 + lv * 120 || d < rh * 2.2) continue;
    if (d < ad) { ad = d; attack = q; }
  }
  if (attack) { const q = attack, lead = Math.min(ad * 0.6, 260) + radiusOf(q.m) * 2; want = Math.atan2(q.hy + Math.sin(q.ha) * lead - hy, q.hx + Math.cos(q.ha) * lead - hx); wantW = 1.1; }
  // 3) zeď: blízko okraje míří ke středu
  const dc = Math.hypot(hx - R, hy - R); if (dc > R - 380) { want = Math.atan2(R - hy, R - hx); wantW = 1.6; }
  if (want === null) { if (!p.wander || W.tk % 40 === 0) p.wander = ha + (rnd(W) - 0.5) * 1.6; want = p.wander; wantW = 0.4; }
  if (lv === 1 && W.tk % 24 === 0) want += (rnd(W) - 0.5) * 1.2;
  // 4) vyber směr: nejblíž k cíli, ale nenarazit
  const spd = SPEED * (lv === 1 ? 0.55 : 0.7), ds = [rh * 1.4 + 18, rh * 2.8 + 46 + spd * 0.12, rh * 4.4 + 80 + spd * 0.3], wt = [1, 0.8, 0.55]; let bestS = -1e9, bestOff = 0, bestDanger = 0;
  for (const off of OFFS) {
    const a = ha + off, ca = Math.cos(a), sa = Math.sin(a); let dg = 0;
    for (let k = 0; k < 3; k++) { const v = danger(W, hx + ca * ds[k], hy + sa * ds[k], rh, p.id) * wt[k]; if (v > dg) dg = v; }
    const sc = Math.cos(angDiff(a, want)) * wantW - dg * 4 - Math.abs(off) * 0.04;
    if (sc > bestS) { bestS = sc; bestOff = off; bestDanger = dg; }
  }
  p.ang = ha + bestOff;
  // 5) zrychlení: jen při útoku a když je volno
  p.boost = lv >= 2 && attack && p.m >= (lv === 3 ? 28 : 40) && ad < 430 && bestDanger < 0.15 && Math.abs(angDiff(ha, want)) < 0.6 ? 1 : 0;
}
