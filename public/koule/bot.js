// ŽRAVÉ KOULE – umělá inteligence botů (3 úrovně: Nováček, Lovec, Stín). Volá se z kroku světa každé 3 tiky.
import * as K from './shared.js?v=3';
import { radius, clamp, TR } from './shared.js?v=3';
import { center, rnd, split, ability } from './sim.js?v=3';

const ratioOf = (p) => (p.trait === TR.tank ? 1.45 : K.EAT_RATIO);
export function botThink(W, p) {
  const ct = center(p); if (!ct || !p.cells.length) return; const [x, y] = ct, lv = p.level || 1;
  let big = p.cells[0]; for (const c of p.cells) if (c.m > big.m) big = c; const bm = big.m, br = radius(bm);
  const vision = (lv === 1 ? 330 : lv === 2 ? 520 : 700) + br * 2.5;
  let fx = 0, fy = 0, threat = null, td = 1e9, prey = null, pd = 1e9, many = 0;
  for (const o of W.cells) {
    if (o.o === p.id) continue; const q = W.byId.get(o.o); if (!q) continue; const dx = o.x - x, dy = o.y - y, d = Math.hypot(dx, dy) - radius(o.m);
    if (d > vision) continue; if (q.ghost > 0 && d > 150) continue;
    if (o.m > bm * ratioOf(p) * 0.95 && q.ghost <= 0) { const w = 1 / Math.max(40, d); fx -= (dx / (d + br)) * w * 260; fy -= (dy / (d + br)) * w * 260; if (d < td) { td = d; threat = o; } }
    else if (bm > o.m * ratioOf(q) * 1.08 && q.shield <= 0 && q.sp <= 0 && p.ghost <= 0) { if (o.m > 12 && d < pd) { pd = d; prey = o; } }
    if (d < 260) many++;
  }
  for (const v of W.vir) { if (bm > v.m * 1.33) { const d = Math.hypot(v.x - x, v.y - y); if (d < br + 220) { fx -= ((v.x - x) / d) * 1.2; fy -= ((v.y - y) / d) * 1.2; } } }
  let ang, pow = 1, mode = 'food';
  if (threat && td < vision * 0.8) {
    mode = 'flee'; ang = Math.atan2(fy, fx);
    if (lv >= 2 && td < 340) { const t = p.trait; if (t === TR.dash || t === TR.ghost || t === TR.frost || t === TR.toxic || (t === TR.tank && td < 220)) ability(W, p); }
    if (lv >= 3 && td < 200 && p.cells.length < 3 && bm > K.SPLIT_MIN * 2 && rnd(W) < 0.15) split(W, p, ang);
  } else if (prey && (lv > 1 || bm > 40)) {
    mode = 'chase'; ang = Math.atan2(prey.y - y, prey.x - x); const t = p.trait;
    if (lv >= 2 && pd < 330) {
      if (t === TR.dash && pd < 300) ability(W, p);
      else if (t === TR.vamp && pd < 200) ability(W, p);
      else if (t === TR.burst && bm / 4 > prey.m * 1.35 && pd < 240) ability(W, p);
      else if (t === TR.frost && pd < 300) ability(W, p);
    }
    if (lv >= 2 && pd < 300 && bm / 2 > prey.m * 1.35 && bm >= 60 && p.cells.length < (lv === 3 ? 6 : 3) && rnd(W) < 0.25) split(W, p, ang);
  } else {
    // jídlo: nejbližší kousek, jinak bloudění
    let best = null, bd = 1e9; const R = lv === 1 ? 320 : 520; const bt = p.bt;
    for (const q of W.pel) { const dx = q.x - x, dy = q.y - y; if (Math.abs(dx) > R || Math.abs(dy) > R) continue; const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = q; } }
    if (best) { ang = Math.atan2(best.y - y, best.x - x); if (p.trait === TR.magnet && lv >= 2 && bd < 90000) ability(W, p); }
    else { if (!bt || W.tk > bt.until || Math.hypot(bt.x - x, bt.y - y) < 120) p.bt = { x: rnd(W) * K.WORLD, y: rnd(W) * K.WORLD, until: W.tk + 240 }; ang = Math.atan2(p.bt.y - y, p.bt.x - x); }
    if (fx || fy) { const wx = Math.cos(ang) + fx, wy = Math.sin(ang) + fy; ang = Math.atan2(wy, wx); }
    pow = 1;
  }
  // zdi světa: nezůstávat u okraje
  const m = 140; if (x < m) fx += 1; if (x > K.WORLD - m) fx -= 1; if (y < m) fy += 1; if (y > K.WORLD - m) fy -= 1;
  if (mode !== 'flee' && (x < m || x > K.WORLD - m || y < m || y > K.WORLD - m)) ang = Math.atan2(K.WORLD / 2 - y, K.WORLD / 2 - x);
  if (lv === 1 && rnd(W) < 0.08) ang += (rnd(W) - 0.5) * 1.6;
  p.ang = ang; p.pow = pow;
}
