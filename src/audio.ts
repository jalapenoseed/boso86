// WebAudio synth: 4-cylinder engine, kaito rev calls, sirens, hits, UI blips
// and a small chiptune sequencer. Everything is synthesised — no samples.

type Tr = 'title' | 'race' | 'results' | 'none';
const NOTE = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export class AudioSys {
  ctx: AudioContext | null = null;
  master!: GainNode; sfx!: GainNode; music!: GainNode;
  noise!: AudioBuffer;
  pulse25!: PeriodicWave; pulse12!: PeriodicWave;
  eng: { o1: OscillatorNode; o2: OscillatorNode; f: BiquadFilterNode; g: GainNode; ng: GainNode; nf: BiquadFilterNode } | null = null;
  pack: { o: OscillatorNode; g: GainNode; f: BiquadFilterNode } | null = null;
  siren: { o: OscillatorNode; g: GainNode } | null = null;
  musicOn = true; sfxVol = 0.8;
  track: Tr = 'none';
  private step = 0; private nextT = 0; private timer = 0;

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain(); this.master.gain.value = 0.8; this.master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    comp.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.gain.value = this.sfxVol; this.sfx.connect(comp);
    this.music = ctx.createGain(); this.music.gain.value = this.musicOn ? 0.32 : 0; this.music.connect(comp);
    const len = ctx.sampleRate * 1.5;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const mk = (duty: number) => {
      const n = 32, re = new Float32Array(n), im = new Float32Array(n);
      for (let k = 1; k < n; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
      return ctx.createPeriodicWave(re, im);
    };
    this.pulse25 = mk(0.25); this.pulse12 = mk(0.125);
    this.timer = window.setInterval(() => this.schedule(), 25);
  }
  setSfxVol(v: number) { this.sfxVol = v; if (this.ctx) this.sfx.gain.value = v; }
  setMusic(on: boolean) { this.musicOn = on; if (this.ctx) this.music.gain.setTargetAtTime(on ? 0.32 : 0, this.ctx.currentTime, 0.1); }

  // ---------------------------------------------------------- primitives
  tone(freq: number, dur: number, type: OscillatorType | 'p25' | 'p12' = 'square', vol = 0.2, slide = 0, delay = 0, dest?: AudioNode) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    if (type === 'p25') o.setPeriodicWave(this.pulse25); else if (type === 'p12') o.setPeriodicWave(this.pulse12); else o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(dest ?? this.sfx);
    o.start(t); o.stop(t + dur + 0.02);
  }
  burst(dur: number, vol: number, type: BiquadFilterType, f0: number, f1 = f0, delay = 0, q = 1, dest?: AudioNode) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f); f.connect(g); g.connect(dest ?? this.sfx);
    s.start(t, Math.random() * 0.8); s.stop(t + dur + 0.02);
  }

  // ---------------------------------------------------------- engine
  startEngine() {
    const c = this.ctx; if (!c || this.eng) return;
    const o1 = c.createOscillator(), o2 = c.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'square';
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 3;
    const g = c.createGain(); g.gain.value = 0;
    const ns = c.createBufferSource(); ns.buffer = this.noise; ns.loop = true;
    const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.Q.value = 2;
    const ng = c.createGain(); ng.gain.value = 0;
    o1.connect(f); o2.connect(f); f.connect(g); g.connect(this.sfx);
    ns.connect(nf); nf.connect(ng); ng.connect(this.sfx);
    o1.start(); o2.start(); ns.start();
    this.eng = { o1, o2, f, g, ng, nf };
    const po = c.createOscillator(); po.type = 'sawtooth';
    const pf = c.createBiquadFilter(); pf.type = 'lowpass'; pf.frequency.value = 700;
    const pg = c.createGain(); pg.gain.value = 0;
    po.connect(pf); pf.connect(pg); pg.connect(this.sfx); po.start();
    this.pack = { o: po, g: pg, f: pf };
    const so = c.createOscillator(); so.type = 'square';
    const lfo = c.createOscillator(); lfo.frequency.value = 1.1;
    const lg = c.createGain(); lg.gain.value = 170;
    lfo.connect(lg); lg.connect(so.frequency); so.frequency.value = 760;
    const sf = c.createBiquadFilter(); sf.type = 'lowpass'; sf.frequency.value = 2200;
    const sg = c.createGain(); sg.gain.value = 0;
    so.connect(sf); sf.connect(sg); sg.connect(this.sfx); so.start(); lfo.start();
    this.siren = { o: so, g: sg };
  }
  engine(rpm: number, load: number, on: boolean, packVol: number, packRpm: number, sirenVol: number) {
    const c = this.ctx; if (!c || !this.eng) return;
    const t = c.currentTime, e = this.eng;
    const f = 34 + rpm * 190;
    e.o1.frequency.setTargetAtTime(f, t, 0.03);
    e.o2.frequency.setTargetAtTime(f * 0.5 + 1.5, t, 0.03);
    e.f.frequency.setTargetAtTime(300 + rpm * 2600 * (0.5 + load * 0.5), t, 0.04);
    e.g.gain.setTargetAtTime(on ? 0.05 + load * 0.07 + rpm * 0.04 : 0, t, 0.05);
    e.nf.frequency.setTargetAtTime(f * 6, t, 0.05);
    e.ng.gain.setTargetAtTime(on ? 0.02 + rpm * 0.05 * load : 0, t, 0.05);
    if (this.pack) {
      this.pack.o.frequency.setTargetAtTime(40 + packRpm * 160, t, 0.08);
      this.pack.g.gain.setTargetAtTime(on ? packVol * 0.06 : 0, t, 0.1);
    }
    if (this.siren) this.siren.g.gain.setTargetAtTime(on ? sirenVol * 0.05 : 0, t, 0.1);
  }
  silenceEngine() { this.engine(0, 0, false, 0, 0, 0); }

  // ---------------------------------------------------------- sfx
  punch() { this.burst(0.09, 0.5, 'lowpass', 1800, 200); this.tone(160, 0.1, 'square', 0.25, 50); }
  kick() { this.burst(0.16, 0.6, 'lowpass', 1200, 120); this.tone(110, 0.18, 'square', 0.3, 40); this.tone(900, 0.04, 'square', 0.1); }
  bat() { this.tone(1300, 0.06, 'square', 0.15, 2400); this.burst(0.2, 0.6, 'bandpass', 900, 300, 0, 2); this.tone(90, 0.2, 'triangle', 0.4, 40); }
  whiff() { this.burst(0.12, 0.18, 'bandpass', 2200, 700, 0, 1.5); }
  crash() {
    this.burst(0.7, 0.7, 'lowpass', 2600, 160);
    for (let k = 0; k < 6; k++) this.tone(300 + Math.random() * 1400, 0.12 + Math.random() * 0.2, 'square', 0.08, 120, k * 0.06);
    this.tone(70, 0.5, 'sine', 0.5, 30);
  }
  splash() { this.burst(0.8, 0.5, 'bandpass', 1500, 400, 0, 0.7); this.burst(0.4, 0.3, 'highpass', 3000, 1500, 0.1); }
  nearMiss() { this.burst(0.35, 0.35, 'bandpass', 600, 3200, 0, 3); }
  scrape() { this.burst(0.15, 0.12, 'highpass', 3500, 2000, 0, 4); }
  alert() { this.tone(1046, 0.25, 'square', 0.22); this.tone(1568, 0.25, 'square', 0.16); this.tone(523, 0.3, 'p25', 0.18, 0, 0.02); this.burst(0.15, 0.2, 'highpass', 4000, 2000); }
  caution() { this.tone(660, 0.12, 'p25', 0.12); this.tone(440, 0.18, 'p25', 0.12, 0, 0.13); }
  trick() { this.tone(1318, 0.06, 'p12', 0.1); this.tone(1760, 0.08, 'p12', 0.1, 0, 0.05); }
  land(big: boolean) {
    const n = big ? [72, 76, 79, 84, 88] : [76, 79, 84];
    n.forEach((m, k) => this.tone(NOTE(m), 0.14, 'p25', 0.12, 0, k * 0.055));
  }
  bail() { this.tone(220, 0.35, 'square', 0.2, 55); this.tone(233, 0.35, 'square', 0.15, 58); }
  letter() { [79, 83, 86, 91].forEach((m, k) => this.tone(NOTE(m), 0.12, 'p12', 0.14, 0, k * 0.05)); }
  special() { [60, 64, 67, 72, 76, 79, 84].forEach((m, k) => this.tone(NOTE(m), 0.16, 'p25', 0.11, 0, k * 0.04)); }
  ko() { this.tone(NOTE(84), 0.5, 'p25', 0.16, NOTE(60)); this.burst(0.5, 0.4, 'lowpass', 3000, 200); }
  boost() { this.burst(0.5, 0.4, 'bandpass', 300, 2500, 0, 2); }
  menuMove() { this.tone(1760, 0.04, 'p25', 0.1); }
  menuOk() { this.tone(988, 0.06, 'p25', 0.12); this.tone(1319, 0.1, 'p25', 0.12, 0, 0.06); }
  menuBack() { this.tone(660, 0.06, 'p25', 0.1); this.tone(440, 0.08, 'p25', 0.1, 0, 0.05); }
  blip() { this.tone(1200 + Math.random() * 300, 0.025, 'square', 0.05); }
  codecRing() { for (let k = 0; k < 4; k++) { this.tone(1400, 0.08, 'square', 0.1, 0, k * 0.16); this.tone(1800, 0.08, 'square', 0.08, 0, k * 0.16 + 0.08); } }
  count(go: boolean) { this.tone(go ? 1568 : 784, go ? 0.5 : 0.18, 'p25', 0.2); if (go) this.tone(784, 0.5, 'p25', 0.12); }
  lap() { [72, 79, 84].forEach((m, k) => this.tone(NOTE(m), 0.15, 'p25', 0.14, 0, k * 0.08)); }
  hurt() { this.tone(300, 0.15, 'square', 0.2, 90); this.burst(0.1, 0.3, 'lowpass', 1500, 300); }
  copRam() { this.tone(70, 0.3, 'sine', 0.5, 30); this.burst(0.3, 0.5, 'lowpass', 2000, 200); }
  ident() {
    [60, 64, 67, 72, 76, 79].forEach((m, k) => this.tone(NOTE(m), 0.5 - k * 0.04, 'p25', 0.13, 0, k * 0.07));
    this.tone(NOTE(48), 0.9, 'triangle', 0.3, 0, 0.05);
    this.burst(1.6, 0.18, 'highpass', 6000, 3000, 0.45, 0.5);
    this.tone(NOTE(96), 0.4, 'sine', 0.06, 0, 0.6);
  }
  thump() { this.tone(80, 0.25, 'sine', 0.45, 35); this.burst(0.08, 0.2, 'lowpass', 900, 200); }
  gameOver() { [64, 63, 62, 61].forEach((m, k) => this.tone(NOTE(m - 12), 0.45, 'p25', 0.16, 0, k * 0.42)); }
  // bosozoku "koru" rev-call: pa-pa-paaan
  kaito() {
    const c = this.ctx; if (!c) return;
    const seq: [number, number, number][] = [[0, 0.1, 1], [0.16, 0.1, 1], [0.32, 0.42, 1.25]];
    for (const [d, dur, p] of seq) {
      this.tone(80 * p, dur, 'sawtooth', 0.22, 210 * p, d);
      this.tone(40 * p, dur, 'square', 0.18, 105 * p, d);
      this.burst(dur, 0.14, 'bandpass', 900, 2600, d, 2);
    }
  }

  // ---------------------------------------------------------- music
  play(tr: Tr) {
    if (this.track === tr) return;
    this.track = tr; this.step = 0;
    if (this.ctx) this.nextT = this.ctx.currentTime + 0.08;
  }
  private schedule() {
    const c = this.ctx; if (!c || this.track === 'none') return;
    const bpm = this.track === 'race' ? 142 : this.track === 'results' ? 120 : 104;
    const st = 60 / bpm / 4;
    while (this.nextT < c.currentTime + 0.12) {
      this.note(this.step, this.nextT, st);
      this.nextT += st; this.step = (this.step + 1) % 128;
    }
  }
  // Original chip composition in A minor — I-VI-VII-v vibe.
  private note(s: number, t: number, st: number) {
    const c = this.ctx!; const tr = this.track;
    const bar = (s >> 4) & 7, i = s & 15;
    const roots = [45, 41, 43, 40, 45, 41, 43, 44];
    const root = roots[bar];
    const dest = this.music;
    const play = (freq: number, dur: number, type: OscillatorType | 'p25' | 'p12', vol: number) => {
      const o = c.createOscillator(), g = c.createGain();
      if (type === 'p25') o.setPeriodicWave(this.pulse25); else if (type === 'p12') o.setPeriodicWave(this.pulse12); else o.type = type;
      o.frequency.value = freq;
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.02);
    };
    const drum = (dur: number, vol: number, type: BiquadFilterType, f: number) => {
      const sN = c.createBufferSource(); sN.buffer = this.noise;
      const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f;
      const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      sN.connect(fl); fl.connect(g); g.connect(dest); sN.start(t, Math.random()); sN.stop(t + dur + 0.02);
    };
    // bass (triangle, octave bounce)
    if (tr !== 'title' || i % 2 === 0) {
      const oct = i % 4 === 2 ? 12 : 0;
      if (i % 2 === 0 || tr === 'race') play(NOTE(root + oct), st * 0.9, 'triangle', 0.5);
    }
    // drums
    if (tr === 'race' || tr === 'results') {
      if (i === 0 || i === 8 || i === 10) { const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12); g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.14); o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.16); }
      if (i === 4 || i === 12) drum(0.14, 0.35, 'bandpass', 1800);
      if (i % 2 === 1) drum(0.03, 0.12, 'highpass', 7000);
    } else if (i === 0 || i === 8) drum(0.06, 0.08, 'highpass', 6000);
    // lead
    const scale = [0, 2, 3, 5, 7, 8, 10, 12, 14, 15];
    const motifA = [7, -1, 9, 7, 5, -1, 4, 5, 7, -1, 4, -1, 2, 3, 4, -1];
    const motifB = [9, 8, 7, -1, 4, -1, 5, 4, 2, -1, 0, 2, 4, -1, -1, -1];
    const mot = (bar & 1) ? motifB : motifA;
    const n = mot[i];
    if (n >= 0 && (tr === 'race' || (tr === 'title' && bar >= 2) || tr === 'results')) {
      const base = 57 + (bar >= 4 ? 12 : 0) - (tr === 'title' ? 12 : 0);
      play(NOTE(base + scale[n] + (root - 45 >= 0 ? 0 : 0)), st * 1.6, tr === 'title' ? 'p25' : 'p12', tr === 'title' ? 0.09 : 0.11);
    }
    // arp pad
    if (tr === 'title' && i % 2 === 0) {
      const arp = [0, 7, 12, 15, 12, 7, 3, 7][(i >> 1) & 7];
      play(NOTE(root + 24 + arp), st * 1.4, 'p25', 0.04);
    }
  }
}
