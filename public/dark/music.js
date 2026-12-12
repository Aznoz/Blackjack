// TMA – hudba syntetizovaná za běhu (WebAudio): temný dron a řídké ťukání v menu, ve hře navíc pulzující bas.
export function createMusic() {
  let ac = null, master = null, timer = null, mode = 'menu', playing = false, nodes = [], step = 0, delay = null;
  function ctx() { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } } if (ac.state === 'suspended') ac.resume(); return ac; }
  function build() {
    const a = ctx(); if (!a) return false;
    master = a.createGain(); master.gain.value = 0; master.connect(a.destination); master.gain.linearRampToValueAtTime(0.5, a.currentTime + 2);
    delay = a.createDelay(1.5); delay.delayTime.value = 0.42; const fb = a.createGain(); fb.gain.value = 0.42; const dl = a.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 1600; delay.connect(dl); dl.connect(fb); fb.connect(delay); dl.connect(master);
    const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380; lp.Q.value = 3; lp.connect(master);
    const lfo = a.createOscillator(), lg = a.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 220; lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
    for (const [f, t, v] of [[55, 'sawtooth', 0.09], [82.4, 'sawtooth', 0.05], [110.4, 'triangle', 0.05], [41.2, 'sine', 0.12]]) { const o = a.createOscillator(), g = a.createGain(); o.type = t; o.frequency.value = f; o.detune.value = (Math.random() - 0.5) * 10; g.gain.value = v; o.connect(g); g.connect(lp); o.start(); nodes.push(o); }
    nodes.push(lfo); return true;
  }
  function ping(f, vol = 0.05) { const a = ac, o = a.createOscillator(), g = a.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, a.currentTime); g.gain.linearRampToValueAtTime(vol, a.currentTime + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 1.2); o.connect(g); g.connect(delay); g.connect(master); o.start(); o.stop(a.currentTime + 1.3); }
  function thump(vol) { const a = ac, o = a.createOscillator(), g = a.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(90, a.currentTime); o.frequency.exponentialRampToValueAtTime(38, a.currentTime + 0.25); g.gain.setValueAtTime(vol, a.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 0.4); o.connect(g); g.connect(master); o.start(); o.stop(a.currentTime + 0.45); }
  const SC = [220, 261.6, 293.7, 329.6, 392, 440, 523.3];
  function tick() {
    if (!ac) return; step++;
    if (mode === 'game') { if (step % 4 === 0) thump(0.5); if (step % 4 === 2) thump(0.22); if (step % 8 === 5 && Math.random() < 0.7) ping(SC[Math.floor(Math.random() * SC.length)] * (Math.random() < 0.4 ? 2 : 1), 0.035); }
    else if (step % 6 === 0 && Math.random() < 0.7) ping(SC[Math.floor(Math.random() * SC.length)], 0.045);
  }
  return {
    start(m) { if (m) mode = m; if (playing) return; if (!ac || !master) { if (!build()) return; } else { master.gain.cancelScheduledValues(ac.currentTime); master.gain.linearRampToValueAtTime(0.5, ac.currentTime + 1); } playing = true; clearInterval(timer); timer = setInterval(tick, 430); },
    stop() { if (!playing) return; playing = false; clearInterval(timer); if (master && ac) { master.gain.cancelScheduledValues(ac.currentTime); master.gain.linearRampToValueAtTime(0, ac.currentTime + 0.5); } },
    setMode(m) { mode = m; }, get playing() { return playing; },
  };
}
