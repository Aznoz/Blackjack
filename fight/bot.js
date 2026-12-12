// ŽELEZNÉ PĚSTI – bot (4 obtížnosti). Bot dostává jen to, co by viděl hráč: soupeře se zpožděním reakce, střely a vzdálenost.
// Vrací masku tlačítek pro každý tik. Slabší boti blokují málo, nespojují komba a váhají; Mistr trestá chyby, čte skoky a umí celé kombo.
import { BTN, ST, MOVES, HW, SUPER_COST } from './shared.js';
import { isActionable } from './sim.js';

export const BOT_NAMES = ['Začátečník', 'Bojovník', 'Veterán', 'Mistr'];
const LV = [
  { react: 26, block: 0.10, anti: 0.0, combo: 1, aggr: 0.45, think: 24, pun: 0.0, spec: 0.20, jump: 0.05 },
  { react: 17, block: 0.38, anti: 0.25, combo: 2, aggr: 0.58, think: 15, pun: 0.30, spec: 0.35, jump: 0.12 },
  { react: 10, block: 0.66, anti: 0.60, combo: 3, aggr: 0.68, think: 9, pun: 0.70, spec: 0.45, jump: 0.15 },
  { react: 4, block: 0.88, anti: 0.92, combo: 4, aggr: 0.78, think: 4, pun: 0.96, spec: 0.55, jump: 0.15 },
];
const reachOf = (id) => { const m = MOVES[id]; return m.box ? m.box[1] + HW : 0; };
const R = { p1: reachOf('p1'), k1: reachOf('k1'), knee: reachOf('knee'), heavy: reachOf('heavy'), sweep: reachOf('sweep'), upper: reachOf('upper') };

export class Bot {
  constructor(level, idx, seed) {
    this.lv = Math.max(0, Math.min(3, Math.floor(level) || 0)); this.L = LV[this.lv]; this.idx = idx;
    this.seed = (seed >>> 0) || 12345; this.q = []; this.hist = []; this.think = 0; this.blkUntil = 0; this.blkLow = false; this.seenAtk = -1; this.seenProj = new Set(); this.pending = null;
  }
  rnd() { let t = (this.seed += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  W(n) { for (let i = 0; i < n; i++) this.q.push(0); }
  T(mask, n = 2) { this.q.push(0); for (let i = 0; i < n; i++) this.q.push(mask); }   // nula před stiskem zajistí, že tlačítko je "nově stisknuté"
  hold(mask, n) { for (let i = 0; i < n; i++) this.q.push(mask); }

  step(s) {
    const me = s.f[this.idx], op = s.f[1 - this.idx];
    this.hist.push({ x: op.x, y: op.y, st: op.st, mv: op.mv, fr: op.fr, t: op.t, face: op.face, air: op.air });
    if (this.hist.length > 40) this.hist.shift();
    if (s.phase !== 1) { this.q = []; return 0; }
    const fwd = me.face > 0 ? BTN.R : BTN.L, back = me.face > 0 ? BTN.L : BTN.R;
    const dist = Math.abs(op.x - me.x);
    // v šoku nebo na zemi: fronta se zahodí; při zablokovaném útoku bot dál drží blok
    if (me.st === ST.BSTUN) { this.q = []; return BTN.B | (me.cr ? BTN.D : 0); }
    if (me.st === ST.HIT || me.st === ST.AIRHIT || me.st === ST.DOWN || me.st === ST.GETUP) { this.q = []; return 0; }
    const dl = this.hist[Math.max(0, this.hist.length - 1 - this.L.react)];   // co soupeř dělal před chvilkou
    // --- reakce na útok soupeře (blok)
    const canReact = me.st !== ST.ATK && me.st !== ST.PREJUMP && !me.air;
    if (canReact) {
      if (dl.st === ST.ATK && dl.mv) {
        const m = MOVES[dl.mv]; const key = s.tick - dl.t;
        if (this.seenAtk !== key) {
          this.seenAtk = key;
          const reach = (m.box ? m.box[1] : 0) + HW + (m.mv ? 80 : 0) + 55;
          if (!m.proj && Math.abs(dl.x - me.x) < reach && this.rnd() < this.L.block) {
            this.q = []; this.blkLow = m.ty === 'low' || (this.lv >= 2 && m.ty !== 'ovh' && this.rnd() < 0.3 && false);
            this.blkUntil = s.tick + Math.max(10, (m.air ? 22 : m.total - dl.fr)) + 4;
          }
        }
      }
      for (const p of s.pr) {   // střela míří na bota: blok (nebo skok u lepších botů)
        if (p.ow === this.idx || this.seenProj.has(p.id)) continue;
        const dx = (me.x - p.x) * Math.sign(p.vx || p.face);
        if (dx > 0 && dx < 230) {
          this.seenProj.add(p.id);
          if (this.rnd() < this.L.block) { this.q = []; this.blkLow = p.kind === 'spike' ? false : false; this.blkUntil = s.tick + Math.ceil(dx / Math.max(3, Math.abs(p.vx) || 6)) + 14; }
          else if (this.lv >= 2 && this.rnd() < 0.5 && p.kind !== 'beam') { this.q = []; this.hold(BTN.U | fwd, 1); }
        }
      }
      if (s.tick < this.blkUntil) return BTN.B | (this.blkLow ? BTN.D : 0);
    }
    if (this.q.length) return this.q.shift();
    if (me.st === ST.ATK || me.air || !isActionable(me)) return 0;
    if (--this.think > 0) { return 0; }
    this.think = Math.max(2, this.L.think + Math.floor(this.rnd() * this.L.think * 0.6));
    return this.decide(s, me, op, dist, fwd, back);
  }

  // --------------------------------------------------------------- řetězce útoků
  string(me, n) {
    const L = this.L; n = Math.min(n, L.combo);
    const spec = me.c.sp.S, opts = [];
    opts.push('P', 'K');
    if (L.combo >= 3) opts.push('knee');
    const pick = opts[Math.floor(this.rnd() * opts.length)];
    const gap = (id) => MOVES[id].s + MOVES[id].a + 1;
    if (pick === 'P') {
      this.T(BTN.P); if (n > 1) { this.W(gap('p1') - 3); this.T(BTN.P); } if (n > 2) { this.W(gap('p2') - 3); this.T(BTN.P); }
      if (n > 3 && this.rnd() < 0.8) { this.W(gap('p3') - 3); this.T(me.meter >= SUPER_COST && this.rnd() < 0.7 ? this.fwdBit(me) | BTN.S : BTN.S); }
    } else if (pick === 'K') {
      this.T(BTN.K); if (n > 1) { this.W(gap('k1') - 3); this.T(BTN.K); } if (n > 2) { this.W(gap('k2') - 3); this.T(BTN.K); }
      if (n > 3 && this.rnd() < 0.5) { this.W(gap('k2') - 3); this.T(BTN.S); }
    } else {
      this.T(this.fwdBit(me) | BTN.K); if (n > 1) { this.W(gap('knee') - 3); this.T(BTN.P); } if (n > 2) { this.W(gap('p1') - 3); this.T(BTN.P); }
      if (n > 3) { this.W(gap('p2') - 3); this.T(BTN.P); this.W(gap('p2') - 3); this.T(BTN.P); }
    }
  }
  fwdBit(me) { return me.face > 0 ? BTN.R : BTN.L; }

  decide(s, me, op, dist, fwd, back) {
    const L = this.L, c = me.c; const r = this.rnd();
    const dl = this.hist[Math.max(0, this.hist.length - 1 - L.react)];
    const hasProj = !!MOVES[c.sp.S].proj; const myProj = s.pr.some((p) => p.ow === this.idx);
    const oppAir = dl.y > 40 || dl.air;
    // 1) skáče na nás: anti-air
    if (oppAir && dist < 230 && dist > 40 && r < L.anti) {
      if ((c.id === 'bru' || c.id === 'zed') && this.rnd() < 0.6) this.T(BTN.D | BTN.S, 2); else this.T(BTN.D | BTN.P, 2);
      return 0;
    }
    // 2) soupeř je po útoku v dohrání: potrestání
    const orec = op.st === ST.ATK && op.mv && MOVES[op.mv] && op.fr >= MOVES[op.mv].acts[MOVES[op.mv].acts.length - 1][1] + 2 && !MOVES[op.mv].air;
    if (orec && r < L.pun && dist < 200) {
      if (dist < R.p1 - 10) this.string(me, L.combo);
      else if (dist < R.knee - 5) this.T(fwd | BTN.K, 2);
      else if (dist < R.sweep - 5) this.T(BTN.D | BTN.K, 2);
      else if (hasProj && L.combo >= 3 && !myProj) this.T(BTN.S, 2);
      return 0;
    }
    // 3) super, když je plný metr
    if (me.meter >= SUPER_COST && L.combo >= 3 && this.rnd() < 0.35) {
      const sup = c.sp.fS;
      if (sup === 'bru_fs' ? dist < 90 : sup === 'mira_fs' ? dist > 120 && dist < 600 : dist < 220 && dist > 90) { this.T(fwd | BTN.S, 2); return 0; }
    }
    const opBlocking = op.st === ST.BLOCK || op.st === ST.BSTUN;
    // 4) podle vzdálenosti
    if (dist > 360) {
      if (hasProj && !myProj && r < L.spec + 0.2) { this.T(BTN.S, 2); return 0; }
      if (L.combo >= 2 && r < L.jump + 0.1 && c.id !== 'mira') { this.hold(BTN.U | fwd, 1); this.W(14); this.q.push(BTN.K, BTN.K); return 0; }
      if (c.id === 'mira' && this.rnd() < 0.45) { if (dist > 480) this.hold(fwd, 10 + Math.floor(this.rnd() * 14)); else this.W(8); return 0; }
      this.hold(fwd, 14 + Math.floor(this.rnd() * 28)); return 0;
    }
    if (dist > R.heavy + 40) {   // střední dálka
      if (c.id === 'kai' && r < L.spec) { this.T(BTN.D | BTN.S, 2); return 0; }
      if (c.id === 'bru' && r < L.spec && dist < 300) { this.T(BTN.S, 2); return 0; }
      if (c.id === 'mira' && r < 0.5) { if (!myProj) this.T(BTN.S, 2); else if (r < 0.2 && L.combo >= 2) this.T(BTN.D | BTN.S, 2); else this.hold(back, 8); return 0; }
      if (hasProj && !myProj && r < L.spec) { this.T(BTN.S, 2); return 0; }
      if (r < L.aggr) this.hold(fwd, 8 + Math.floor(this.rnd() * 16)); else this.W(6);
      return 0;
    }
    if (dist > R.knee) {   // na dosah těžké rány / kolena
      if (c.id === 'mira' && this.rnd() < 0.5) { this.hold(back, 10); this.T(BTN.S, 2); return 0; }
      if (r < L.aggr * 0.6) { if (opBlocking && L.combo >= 3 && this.rnd() < 0.5) this.T(BTN.D | BTN.K, 2); else this.T(fwd | BTN.P, 2); return 0; }
      if (r < L.aggr) { this.T(BTN.D | BTN.K, 2); return 0; }
      this.hold(fwd, 5); return 0;
    }
    // zblízka
    if (L.combo === 1) { const q = this.rnd(); if (q < 0.4) this.T(BTN.P, 2); else if (q < 0.7) this.T(BTN.K, 2); else if (q < 0.85) this.hold(back, 12); else this.W(10); return 0; }
    if (opBlocking && L.combo >= 3 && r < 0.4) { this.T(r < 0.2 ? BTN.D | BTN.K : fwd | BTN.P, 2); return 0; }   // míchání: nízko / vysoko proti bloku
    if (r < L.aggr) { this.string(me, L.combo); return 0; }
    if (r < L.aggr + 0.1) { this.T(fwd | BTN.K, 2); return 0; }
    if (this.lv >= 1 && r < 0.9) { this.hold(back, 10); return 0; }
    this.W(6); return 0;
  }
}
