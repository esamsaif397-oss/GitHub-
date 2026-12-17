'use strict';

/* procedural horror audio — Web Audio API only */
const AudioSys = (() => {
  let ctx = null, master = null, ambNodes = [];

  function init() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.8;
    master.connect(ctx.destination);
  }
  function resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); }

  function startAmbient() {
    init();
    stopAmbient();
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(master);
    g.gain.linearRampToValueAtTime(0.09, ctx.currentTime + 3);

    [42, 42.7, 85.3].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const og = ctx.createGain();
      og.gain.value = i === 2 ? 0.12 : 0.3;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 160;
      o.connect(og).connect(lp).connect(g);
      o.start();
      ambNodes.push(o);
    });

    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 320;
    bp.Q.value = 0.6;
    const ng = ctx.createGain();
    ng.gain.value = 0.04;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0.025;
    lfo.connect(lfoG).connect(ng.gain);
    noise.connect(bp).connect(ng).connect(master);
    noise.start();
    lfo.start();
    ambNodes.push(noise, lfo);
  }

  function stopAmbient() {
    ambNodes.forEach(n => { try { n.stop(); } catch (e) {} });
    ambNodes = [];
  }

  function noiseBurst(dur, freq, vol) {
    init();
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(master);
    src.start(t);
  }

  function tone(freq, dur, vol, type = 'sine', slide = 1) {
    init();
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  return {
    init, resume, startAmbient, stopAmbient,
    stinger(intensity = 1) {
      init();
      const t = ctx.currentTime;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5 * intensity, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
      g.connect(master);
      [180, 185, 367, 523].forEach(f => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, t);
        o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 1.4);
        const og = ctx.createGain();
        og.gain.value = 0.22;
        o.connect(og).connect(g);
        o.start(t);
        o.stop(t + 1.6);
      });
      noiseBurst(0.4, 900, 0.3 * intensity);
    },
    footstep(sprint) { noiseBurst(0.07, sprint ? 500 : 340, sprint ? 0.14 : 0.08); tone(70, 0.06, 0.06, 'sine', 0.6); },
    pickup() { tone(392, 0.2, 0.16, 'triangle', 1.4); tone(523, 0.25, 0.12, 'triangle', 1.2); },
    page() { tone(523, 0.15, 0.15, 'sine', 1.5); noiseBurst(0.2, 1500, 0.1); },
    hurt() { tone(110, 0.25, 0.3, 'sawtooth', 0.4); },
    door() { tone(90, 0.6, 0.3, 'sawtooth', 0.5); noiseBurst(0.5, 180, 0.25); },
    toggle() { tone(900, 0.08, 0.1, 'square', 0.5); },
    bang() { noiseBurst(0.16, 1300, 0.55); tone(150, 0.14, 0.32, 'square', 0.25); },
    beam() { tone(200, 0.7, 0.3, 'sawtooth', 3.8); noiseBurst(0.5, 2200, 0.35); },
    roar() { tone(48, 1.5, 0.5, 'sawtooth', 0.55); noiseBurst(1.1, 200, 0.45); },
    zap() { tone(1400, 0.25, 0.2, 'square', 0.15); noiseBurst(0.2, 2600, 0.25); },
    growl(distNorm) {
      init();
      const t = ctx.currentTime;
      const vol = 0.4 * (1 - distNorm) + 0.06;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(62, t);
      o.frequency.linearRampToValueAtTime(45, t + 0.9);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.15);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      o.connect(lp).connect(g).connect(master);
      o.start(t);
      o.stop(t + 1.1);
    },
    heartbeat(dt, danger) {
      if (danger <= 0.05) { this._hb = 0; return; }
      this._hb = (this._hb || 0) - dt;
      if (this._hb <= 0) {
        this._hb = 1.05 - danger * 0.75;
        const v = 0.1 + danger * 0.3;
        tone(85, 0.4, v, 'sine', 0.3);
        setTimeout(() => tone(85, 0.3, v * 0.6, 'sine', 0.3), 160);
      }
    },
  };
})();
