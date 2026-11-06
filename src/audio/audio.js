// Generative audio, all synthesised. An ambient bed opens up as suspicion rises; a heartbeat
// comes in when someone is nearly caught; footsteps, alarms and cues are short noise and tone
// shapes. Nothing plays until a user gesture creates the context.
const TENSION_CUTOFF = [180, 1400];
const HEART_MIN = 0.45;

export class Audio {
  constructor() {
    this.ctx = null;
    this.volume = 0.7;
    this.tension = 0;
    this.heart = 0;
    this.nextBeat = 0;
    this.alarmOn = false;
  }

  // Safe to call repeatedly. Must run from a user gesture the first time.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
    } catch {
      this.ctx = null;
      return;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    // Noise texture only: no sim outcome depends on this, so Math.random is fine here.
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.startAmbient();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  startAmbient() {
    const ctx = this.ctx;
    this.ambFilter = ctx.createBiquadFilter();
    this.ambFilter.type = 'lowpass';
    this.ambFilter.frequency.value = TENSION_CUTOFF[0];
    this.ambGain = ctx.createGain();
    this.ambGain.gain.value = 0;
    this.ambFilter.connect(this.ambGain);
    this.ambGain.connect(this.master);
    for (const [freq, type, level] of [
      [55, 'sine', 0.3],
      [82.4, 'triangle', 0.14],
      [110.3, 'sawtooth', 0.05],
    ]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = level;
      o.connect(g);
      g.connect(this.ambFilter);
      o.start();
    }
  }

  setAmbient(on) {
    if (!this.ctx) return;
    this.ambGain.gain.setTargetAtTime(on ? 0.22 : 0, this.ctx.currentTime, 0.8);
  }

  // Called each frame during a run: suspicion 0..1, danger 0..1 for the heartbeat.
  update(tension, danger) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.ambFilter.frequency.setTargetAtTime(
      TENSION_CUTOFF[0] + (TENSION_CUTOFF[1] - TENSION_CUTOFF[0]) * tension,
      t,
      0.6,
    );
    if (danger >= HEART_MIN && t >= this.nextBeat) {
      this.beat(danger);
      this.nextBeat = t + (1.1 - danger * 0.6);
    }
  }

  tone(freq, dur, type = 'sine', level = 0.2, when = 0, slideTo = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  burst(dur, cutoff, level = 0.15, type = 'lowpass') {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = cutoff;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.master);
    s.start(t, (this.ctx.currentTime * 7) % 0.9);
    s.stop(t + dur + 0.02);
  }

  beat(danger) {
    const level = 0.25 + danger * 0.3;
    this.tone(62, 0.14, 'sine', level, 0, 44);
    this.tone(55, 0.16, 'sine', level * 0.7, 0.2, 40);
  }

  footstep(surface, loud) {
    const cutoff = [900, 380, 1500, 700, 2400, 500][surface] ?? 900;
    this.burst(0.06, cutoff, loud ? 0.09 : 0.035);
  }

  alarm() {
    if (!this.ctx) return;
    for (let i = 0; i < 6; i++) {
      this.tone(880, 0.22, 'square', 0.07, i * 0.5);
      this.tone(660, 0.22, 'square', 0.07, i * 0.5 + 0.25);
    }
  }

  click() {
    this.tone(1400, 0.04, 'square', 0.04);
  }

  error() {
    this.tone(180, 0.18, 'sawtooth', 0.08);
  }

  spotted() {
    this.tone(320, 0.4, 'sawtooth', 0.12, 0, 900);
  }

  // The plan clicks: a soft rising figure.
  success() {
    [392, 523.25, 659.25, 783.99].forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.13, i * 0.14));
  }

  failure() {
    [311, 233, 174].forEach((f, i) => this.tone(f, 0.6, 'triangle', 0.13, i * 0.22));
  }

  work(kind) {
    if (kind === 'drill') this.burst(0.5, 3200, 0.05, 'bandpass');
    else if (kind === 'thermite') this.burst(0.6, 5000, 0.05, 'highpass');
    else if (kind === 'smash') this.burst(0.3, 6000, 0.2, 'highpass');
    else this.tone(2000, 0.02, 'square', 0.015);
  }
}
