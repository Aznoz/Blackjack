// ŽELEZNÉ PĚSTI – syntetická hudba (WebAudio, bez souborů): basová linka, bicí a ostrý lead. Spustí se po prvním kliknutí a jde vypnout.
export function createMusic() {
  let ac = null, timer = null, step = 0, next = 0, on = false, master = null, mode = 'menu';
  const NOTES = { menu: [0, 0, 3, 0, 5, 0, 3, 7], fight: [0, 0, 7, 0, 3, 3, 5, 7, 0, 0, 10, 0, 8, 7, 5, 3] };
  const hz = (semi) => 55 * Math.pow(2, semi / 12);
  function ctx() { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = 0.22; master.connect(ac.destination); } catch (e) { return null; } } if (ac.state === 'suspended') ac.resume(); return ac; }
  function note(t, f, dur, type, vol, f2) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.03);
  }
  let nb = null;
  function hat(t, vol) {
    if (!nb) { nb = ac.createBuffer(1, ac.sampleRate / 2, ac.sampleRate); const d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const s = ac.createBufferSource(); s.buffer = nb; const f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 6500; const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + 0.06);
  }
  function tick() {
    if (!on || !ac) return;
    const bpm = mode === 'fight' ? 132 : 96, sp = 60 / bpm / 2;
    while (next < ac.currentTime + 0.2) {
      const seq = NOTES[mode], n = seq[step % seq.length], bar = Math.floor(step / seq.length);
      if (step % 2 === 0) note(next, hz(n + (bar % 4 === 3 ? -2 : 0)), sp * 1.7, 'sawtooth', 0.16);
      if (step % 4 === 0) note(next, 120, 0.16, 'sine', 0.5, 42);
      if (mode === 'fight' && step % 8 === 4) note(next, 190, 0.12, 'triangle', 0.3, 80);
      if (step % 2 === 1 || mode === 'fight') hat(next, step % 4 === 3 ? 0.14 : 0.07);
      if (mode === 'fight' && step % 16 >= 8 && step % 2 === 0) note(next, hz(n + 24), sp * 0.9, 'square', 0.05);
      next += sp; step++;
    }
  }
  return {
    start(m) { if (m) mode = m; if (on) return; if (!ctx()) return; on = true; next = ac.currentTime + 0.05; step = 0; timer = setInterval(tick, 60); },
    stop() { on = false; if (timer) clearInterval(timer); timer = null; },
    setMode(m) { if (m !== mode) { mode = m; step = 0; } },
    get playing() { return on; },
  };
}
