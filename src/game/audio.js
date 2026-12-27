// Sound effects, made in code with the Web Audio API (no audio files, so nothing to license).
// Every sound is a short synth "recipe". Volume is capped by a master gain + compressor, the same sound
// can't restart within `gap` ms, and at most MAX_VOICES sounds play at once, so four players firing
// items at the same time stays a mix rather than a wall of noise.
const MAX_VOICES = 14;
export const SOUND_ENABLED = true;
// Only these effects play (the rest of RECIPES stays available but silent). Kept to the ones that tell
// you something happened, so four players don't make a wall of noise.
const ENABLED = new Set(['box', 'got', 'boost', 'miniturbo', 'rocket', 'explosion', 'pop', 'spin', 'slip', 'shieldOn', 'shieldPop', 'star', 'coin', 'countdown', 'go', 'finish',
  'use', 'throw', 'drop', 'magnet', 'driftSwitch', 'freeze', 'charge1', 'charge2', 'charge3', 'lastLap', 'tick']);

export class Sfx {
  constructor() {
    this.ctx = null;
    this.volume = 0.6;
    this.muted = false;
    this.last = new Map();
    this.voices = 0;
    this.noiseBuf = null;
    try { this.muted = localStorage.getItem('kp_mute') === '1'; } catch {}
    this.unlock = () => this.ensure();
    addEventListener('pointerdown', this.unlock);
    addEventListener('keydown', this.unlock);
  }

  /** Browsers only allow audio after a click/key press; call from one (the Start button does). */
  ensure() {
    if (!SOUND_ENABLED) return null;
    if (!this.ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.comp = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14; this.comp.ratio.value = 6;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.comp).connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    try { localStorage.setItem('kp_mute', this.muted ? '1' : '0'); } catch {}
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    return this.muted;
  }

  // ---- building blocks ----
  tone(type, f0, f1, t0, dur, vol, out) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.02, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(out);
    o.start(t0); o.stop(t0 + dur + 0.02);
    return o;
  }

  noise(t0, dur, vol, out, { type = 'lowpass', f0 = 2000, f1 = 300, q = 0.8 } = {}) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; s.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f).connect(g).connect(out);
    s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.02);
    return s;
  }

  /** Play a named effect. `gain` scales it (e.g. quieter for CPU cars). */
  play(name, gain = 1) {
    const recipe = RECIPES[name];
    if (!SOUND_ENABLED || !recipe || this.muted || !ENABLED.has(name)) return;
    const c = this.ensure();
    if (!c || c.state !== 'running') return;
    const now = performance.now();
    if (now - (this.last.get(name) || 0) < (recipe.gap ?? 70)) return;
    if (this.voices >= MAX_VOICES) return;
    this.last.set(name, now);
    const out = c.createGain();
    out.gain.value = (recipe.vol ?? 0.5) * gain;
    out.connect(this.master);
    this.voices++;
    const dur = recipe.play(this, c.currentTime + 0.005, out);
    setTimeout(() => { this.voices--; out.disconnect(); }, (dur + 0.1) * 1000);
  }

  /**
   * Engine hum for one car: two detuned sawtooth oscillators through a low-pass filter. Pitch and
   * brightness follow the speed (0..1). `gas` opens it up when accelerating; `drift` (0..1) adds a soft tyre
   * squeal. Call every frame with on = false to fade it out.
   */
  engine(i, speed01, on, vol = 1, gas = true, drift = 0) {
    if (!SOUND_ENABLED) return;
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    this.engines ||= [];
    let e = this.engines[i];
    if (!e) {
      if (!on) return;
      const g = c.createGain(); g.gain.value = 0;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2;
      const o1 = c.createOscillator(), o2 = c.createOscillator();
      o1.type = o2.type = 'sawtooth';
      o1.connect(f); o2.connect(f); f.connect(g).connect(this.master);
      o1.start(); o2.start();
      const sq = c.createBufferSource(), sf = c.createBiquadFilter(), sg = c.createGain();
      sq.buffer = this.noiseBuf; sq.loop = true; sf.type = 'bandpass'; sf.frequency.value = 1500 + i * 130; sf.Q.value = 5; sg.gain.value = 0;
      sq.connect(sf).connect(sg).connect(this.master); sq.start();
      e = this.engines[i] = { g, f, o1, o2, sq, sg };
    }
    const t = c.currentTime;
    const s = Math.max(0, Math.min(1.3, speed01));
    const f0 = 55 + s * 95;                      // ~55 Hz idle → ~180 Hz flat out
    e.o1.frequency.setTargetAtTime(f0, t, 0.05);
    e.o2.frequency.setTargetAtTime(f0 * 1.505, t, 0.05); // a fifth above, slightly detuned
    e.f.frequency.setTargetAtTime((gas ? 330 : 220) + s * (gas ? 950 : 550), t, 0.06);
    e.g.gain.setTargetAtTime(on && !this.muted ? 0.035 * vol * (0.6 + 0.4 * s) * (gas ? 1 : 0.7) : 0, t, 0.08);
    e.sg.gain.setTargetAtTime(on && !this.muted ? 0.07 * vol * drift : 0, t, 0.05);
  }

  stopEngines() {
    for (const e of this.engines || []) {
      if (!e) continue;
      try { e.o1.stop(); e.o2.stop(); e.sq.stop(); e.g.disconnect(); e.sg.disconnect(); } catch {}
    }
    this.engines = [];
  }

  dispose() {
    removeEventListener('pointerdown', this.unlock);
    removeEventListener('keydown', this.unlock);
    this.ctx?.close().catch(() => {});
  }
}

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);

// Each recipe schedules its nodes and returns its length in seconds. All original, made for this game.
const RECIPES = {
  box: { vol: 0.35, play(s, t, o) { [76, 79, 84].forEach((n, i) => s.tone('triangle', NOTE(n), NOTE(n), t + i * 0.05, 0.12, 0.5, o)); return 0.25; } },
  roll: { vol: 0.12, gap: 60, play(s, t, o) { s.tone('square', 1400, 1100, t, 0.03, 0.4, o); return 0.05; } },
  got: { vol: 0.35, play(s, t, o) { s.tone('triangle', NOTE(84), NOTE(84), t, 0.1, 0.5, o); s.tone('triangle', NOTE(91), NOTE(91), t + 0.08, 0.22, 0.5, o); return 0.32; } },
  use: { vol: 0.3, play(s, t, o) { s.noise(t, 0.18, 0.4, o, { type: 'bandpass', f0: 600, f1: 3000, q: 2 }); return 0.2; } },
  boost: { vol: 0.4, play(s, t, o) {
    s.tone('sawtooth', 180, 720, t, 0.5, 0.25, o);
    s.noise(t, 0.6, 0.35, o, { type: 'bandpass', f0: 400, f1: 2400, q: 1.5 });
    return 0.6;
  } },
  miniturbo: { vol: 0.3, play(s, t, o) { s.tone('sawtooth', 220, 520, t, 0.3, 0.2, o); s.noise(t, 0.3, 0.25, o, { type: 'bandpass', f0: 800, f1: 2000 }); return 0.3; } },
  rocket: { vol: 0.45, play(s, t, o) {
    s.noise(t, 0.9, 0.5, o, { type: 'lowpass', f0: 4000, f1: 600 });
    s.tone('sawtooth', 900, 260, t, 0.7, 0.12, o);
    return 0.9;
  } },
  throw: { vol: 0.3, play(s, t, o) { s.tone('sine', 300, 700, t, 0.18, 0.4, o); return 0.2; } },
  drop: { vol: 0.3, play(s, t, o) { s.tone('sine', 260, 120, t, 0.14, 0.5, o); s.noise(t, 0.08, 0.2, o, { f0: 1200, f1: 400 }); return 0.16; } },
  explosion: { vol: 0.7, gap: 120, play(s, t, o) {
    s.noise(t, 1.2, 0.9, o, { type: 'lowpass', f0: 3000, f1: 80, q: 0.5 });
    s.tone('sine', 110, 35, t, 0.7, 0.9, o);
    return 1.2;
  } },
  pop: { vol: 0.35, play(s, t, o) { s.noise(t, 0.25, 0.5, o, { type: 'lowpass', f0: 2500, f1: 300 }); s.tone('sine', 160, 60, t, 0.25, 0.5, o); return 0.3; } },
  slip: { vol: 0.4, play(s, t, o) {
    s.tone('sine', 700, 120, t, 0.45, 0.4, o);
    s.noise(t, 0.35, 0.25, o, { type: 'bandpass', f0: 1800, f1: 500, q: 3 });
    return 0.5;
  } },
  spin: { vol: 0.35, play(s, t, o) { for (let i = 0; i < 4; i++) s.tone('triangle', NOTE(79 - i * 3), NOTE(76 - i * 3), t + i * 0.09, 0.1, 0.4, o); return 0.45; } },
  shieldOn: { vol: 0.3, play(s, t, o) { [72, 76, 79, 84].forEach((n, i) => s.tone('sine', NOTE(n), NOTE(n) * 1.01, t + i * 0.04, 0.5, 0.25, o)); return 0.7; } },
  shieldPop: { vol: 0.4, play(s, t, o) {
    s.tone('sine', NOTE(96), NOTE(84), t, 0.35, 0.4, o);
    s.noise(t, 0.2, 0.3, o, { type: 'highpass', f0: 3000, f1: 6000 });
    return 0.4;
  } },
  star: { vol: 0.32, play(s, t, o) {
    const seq = [72, 76, 79, 81, 84, 81, 79, 84, 88];
    seq.forEach((n, i) => s.tone('square', NOTE(n), NOTE(n), t + i * 0.075, 0.07, 0.25, o));
    return seq.length * 0.075 + 0.1;
  } },
  magnet: { vol: 0.28, play(s, t, o) { s.tone('sine', 220, 440, t, 0.4, 0.3, o); s.tone('sine', 223, 445, t, 0.4, 0.3, o); return 0.45; } },
  coin: { vol: 0.22, gap: 50, play(s, t, o) { s.tone('square', NOTE(88), NOTE(88), t, 0.05, 0.3, o); s.tone('square', NOTE(95), NOTE(95), t + 0.05, 0.14, 0.3, o); return 0.2; } },
  countdown: { vol: 0.35, play(s, t, o) { s.tone('square', NOTE(69), NOTE(69), t, 0.18, 0.4, o); return 0.2; } },
  go: { vol: 0.4, play(s, t, o) { s.tone('square', NOTE(81), NOTE(81), t, 0.45, 0.4, o); return 0.5; } },
  finish: { vol: 0.35, play(s, t, o) { [72, 76, 79, 84].forEach((n, i) => s.tone('triangle', NOTE(n), NOTE(n), t + i * 0.1, 0.3, 0.45, o)); return 0.7; } },
  driftSwitch: { vol: 0.18, play(s, t, o) { s.noise(t, 0.12, 0.4, o, { type: 'bandpass', f0: 2500, f1: 1500, q: 4 }); return 0.14; } },
  freeze: { vol: 0.32, play(s, t, o) { [96, 91, 98].forEach((n, i) => s.tone('sine', NOTE(n), NOTE(n) * 0.99, t + i * 0.05, 0.35, 0.3, o)); s.noise(t, 0.3, 0.3, o, { type: 'highpass', f0: 5000, f1: 2500 }); return 0.5; } },
  charge1: { vol: 0.16, play(s, t, o) { s.tone('triangle', NOTE(76), NOTE(79), t, 0.09, 0.4, o); return 0.1; } },
  charge2: { vol: 0.18, play(s, t, o) { s.tone('triangle', NOTE(81), NOTE(84), t, 0.09, 0.4, o); return 0.1; } },
  charge3: { vol: 0.2, play(s, t, o) { s.tone('triangle', NOTE(86), NOTE(91), t, 0.14, 0.4, o); return 0.16; } },
  tick: { vol: 0.3, play(s, t, o) { s.tone('square', NOTE(76), NOTE(76), t, 0.07, 0.4, o); return 0.1; } },
  lastLap: { vol: 0.32, play(s, t, o) { [79, 79, 84].forEach((n, i) => s.tone('triangle', NOTE(n), NOTE(n), t + i * 0.12, 0.14, 0.45, o)); return 0.5; } },
};
