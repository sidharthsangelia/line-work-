// Generative sound: everything is synthesized at runtime. No audio files.
//
// Music: slow ambient pads over a 4-chord loop. Layers join as the network
// grows (bass, arpeggio, shimmer), and network pressure opens the filter and
// adds a soft pulse. Deliveries play plucks from the current chord, quantized
// to the beat grid, so the city "plays" the music.

const BPM = 68;
const BEAT = 60 / BPM;
const EIGHTH = BEAT / 2;
const CHORD_BEATS = 8;

// D major colour: Dadd9 → Bm7(add11) → Gmaj9 → Asus2/E (MIDI note numbers)
const PROGRESSION: number[][] = [
  [50, 57, 62, 64, 69],
  [47, 54, 57, 62, 64],
  [43, 50, 54, 57, 62],
  [45, 52, 57, 59, 64],
];

/** One voice per line, so a busy network sounds like an ensemble. */
const VOICES: { type: OscillatorType; octave: number; ring: number }[] = [
  { type: 'triangle', octave: 12, ring: 1.1 },
  { type: 'sine', octave: 12, ring: 1.4 },
  { type: 'triangle', octave: 24, ring: 0.7 },
  { type: 'square', octave: 0, ring: 0.5 },
  { type: 'sine', octave: 24, ring: 1.8 },
  { type: 'sawtooth', octave: 0, ring: 0.6 },
  { type: 'triangle', octave: 0, ring: 1.6 },
];

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

interface MusicState {
  lines: number;
  pressure: number;
  active: boolean;
}

class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private reverb!: ConvolverNode;
  private wet!: GainNode;
  private delay!: DelayNode;
  private padFilter!: BiquadFilterNode;
  private noise!: AudioBuffer;

  muted = false;
  musicOn = true;
  private state: MusicState = { lines: 0, pressure: 0, active: false };
  private nextTime = 0;
  private step = 0;
  private chordIdx = 0;
  private lastPluck = 0;

  constructor() {
    try {
      this.muted = localStorage.getItem('lw.muted') === '1';
      this.musicOn = localStorage.getItem('lw.music') !== '0';
    } catch {
      /* storage unavailable */
    }
  }

  /** Must be called from a user gesture. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') void this.ctx.resume();
      return;
    }
    try {
      const ctx = new AudioContext();
      this.ctx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.ratio.value = 3;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.6;
      this.master.connect(comp).connect(ctx.destination);

      // Procedural reverb impulse (stereo noise with exponential decay).
      this.reverb = ctx.createConvolver();
      const len = Math.floor(ctx.sampleRate * 3.2);
      const ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
      }
      this.reverb.buffer = ir;
      this.wet = ctx.createGain();
      this.wet.gain.value = 0.55;
      this.reverb.connect(this.wet).connect(this.master);

      // Dotted-eighth echo for plucks.
      this.delay = ctx.createDelay(2);
      this.delay.delayTime.value = EIGHTH * 1.5;
      const fb = ctx.createGain();
      fb.gain.value = 0.32;
      const dl = ctx.createBiquadFilter();
      dl.type = 'lowpass';
      dl.frequency.value = 2200;
      this.delay.connect(dl).connect(fb).connect(this.delay);
      dl.connect(this.reverb);
      const dOut = ctx.createGain();
      dOut.gain.value = 0.4;
      dl.connect(dOut).connect(this.master);

      this.sfx = ctx.createGain();
      this.sfx.gain.value = 0.9;
      this.sfx.connect(this.master);
      this.sfx.connect(this.reverb);

      this.music = ctx.createGain();
      this.music.gain.value = this.musicOn ? 0.8 : 0;
      this.music.connect(this.master);
      this.music.connect(this.reverb);

      this.padFilter = ctx.createBiquadFilter();
      this.padFilter.type = 'lowpass';
      this.padFilter.frequency.value = 700;
      this.padFilter.Q.value = 0.6;
      this.padFilter.connect(this.music);

      this.noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate);
      const nd = this.noise.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

      this.nextTime = ctx.currentTime + 0.2;
      window.setInterval(() => this.schedule(), 60);
    } catch {
      this.ctx = null;
    }
  }

  /** Stop the audio hardware while the page is in the background. */
  sleep() {
    void this.ctx?.suspend();
  }

  toggleMute() {
    this.muted = !this.muted;
    this.persist('lw.muted', this.muted ? '1' : '0');
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.6, this.ctx.currentTime, 0.08);
    return this.muted;
  }

  toggleMusic() {
    this.musicOn = !this.musicOn;
    this.persist('lw.music', this.musicOn ? '1' : '0');
    if (this.ctx) this.music.gain.setTargetAtTime(this.musicOn ? 0.8 : 0, this.ctx.currentTime, 0.4);
    return this.musicOn;
  }

  /** Feed the music engine the network state (called every frame; cheap). */
  setMusic(s: Partial<MusicState>) {
    Object.assign(this.state, s);
  }

  private persist(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ignore */
    }
  }

  // ---- Music scheduler -------------------------------------------------------

  private schedule() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (this.nextTime < ctx.currentTime - 0.5) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + 0.25) {
      this.playStep(this.nextTime, this.step);
      this.nextTime += EIGHTH;
      this.step++;
    }
  }

  private playStep(t: number, step: number) {
    const s = this.state;
    const eighthsPerChord = CHORD_BEATS * 2;
    const pos = step % eighthsPerChord;
    if (pos === 0) this.chordIdx = Math.floor(step / eighthsPerChord) % PROGRESSION.length;
    const chord = PROGRESSION[this.chordIdx];
    const p = s.pressure;

    // Pressure opens the pad filter: calm = muffled, busy = brighter.
    const cutoff = 520 + p * 1700 + Math.min(s.lines, 7) * 70;
    this.padFilter.frequency.setTargetAtTime(cutoff, t, 1.5);

    if (pos === 0) {
      const dur = CHORD_BEATS * BEAT;
      const padVol = s.active ? 0.05 : 0.04;
      chord.slice(1).forEach((n, i) => this.pad(midi(n), t + i * 0.04, dur + 2.5, padVol));
      if (s.lines >= 2 || !s.active) this.bass(midi(chord[0] - 12), t, dur * 0.95, 0.12);
    }
    if (!s.active) return;

    // Arpeggio: density follows the number of lines and the pressure.
    if (s.lines >= 3) {
      const density = Math.min(0.75, 0.12 + 0.06 * s.lines + 0.35 * p);
      if (Math.random() < density) {
        const tones = chord.slice(1);
        const n = tones[(step * 3 + (Math.random() * 2 | 0)) % tones.length] + 12;
        this.pluck(midi(n), t, 0.022 + 0.01 * p, 'triangle', 0.9);
      }
    }
    // High shimmer for large networks.
    if (s.lines >= 5 && pos % 8 === 4 && Math.random() < 0.5) {
      this.bell(midi(chord[2 + (step % 3)] + 24), t, 0.012);
    }
    // A soft pulse that appears as the network strains.
    if (p > 0.45 && step % 2 === 0) {
      this.tick(t, Math.min(1, (p - 0.45) / 0.4) * 0.05, pos % 4 === 0);
    }
  }

  private pad(freq: number, t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 2.2);
    g.gain.setValueAtTime(vol, t + dur - 2.5);
    g.gain.linearRampToValueAtTime(0, t + dur);
    g.connect(this.padFilter);
    for (const [type, det] of [
      ['sine', -6],
      ['triangle', 5],
    ] as [OscillatorType, number][]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = det;
      o.connect(g);
      o.start(t);
      o.stop(t + dur + 0.1);
    }
  }

  private bass(freq: number, t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.music);
    o.start(t);
    o.stop(t + dur + 0.1);
  }

  private pluck(freq: number, t: number, vol: number, type: OscillatorType, dur: number, dest?: AudioNode) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(freq * 6, t);
    f.frequency.exponentialRampToValueAtTime(freq * 1.2, t + dur * 0.6);
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g);
    g.connect(dest ?? this.music);
    g.connect(this.delay);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private bell(freq: number, t: number, vol: number) {
    const ctx = this.ctx!;
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const mg = ctx.createGain();
    const g = ctx.createGain();
    car.frequency.value = freq;
    mod.frequency.value = freq * 3.5;
    mg.gain.setValueAtTime(freq * 0.8, t);
    mg.gain.exponentialRampToValueAtTime(1, t + 1.5);
    mod.connect(mg).connect(car.frequency);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.5);
    car.connect(g).connect(this.music);
    car.start(t);
    mod.start(t);
    car.stop(t + 2.6);
    mod.stop(t + 2.6);
  }

  private tick(t: number, vol: number, accent: boolean) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = accent ? 3200 : 5200;
    f.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol * (accent ? 1.4 : 1), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    src.connect(f).connect(g).connect(this.music);
    src.start(t);
    src.stop(t + 0.08);
  }

  /** Next point on the sixteenth-note grid, so effects land in time. */
  private quantize() {
    const ctx = this.ctx!;
    const grid = EIGHTH / 2;
    const since = ctx.currentTime - (this.nextTime - EIGHTH * 2);
    return ctx.currentTime + (grid - (since % grid)) % grid;
  }

  // ---- Sound effects -----------------------------------------------------------

  private tone(freq: number, dur: number, vol: number, type: OscillatorType = 'sine', delay = 0) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 2400;
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** A delivery: a pluck from the current chord in the line's voice. Quick runs of them climb the chord. */
  deliver(slot: number, combo = 0) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const now = performance.now();
    if (now - this.lastPluck < 90) return;
    this.lastPluck = now;
    const chord = PROGRESSION[this.chordIdx];
    const tones = chord.slice(1);
    const voice = VOICES[slot % VOICES.length];
    const step = combo > 2 ? combo : slot + (Math.random() * 3 | 0);
    const n = tones[step % tones.length] + voice.octave + (combo > 6 ? 12 : 0);
    const soft = voice.type === 'square' || voice.type === 'sawtooth' ? 0.4 : 1;
    this.pluck(midi(n), this.quantize(), 0.05 * soft, voice.type, voice.ring, this.sfx);
  }

  /** A VIP delivered on time. */
  vip() {
    [74, 78, 81, 86].forEach((n, i) => this.tone(midi(n), 0.9, 0.04, 'sine', i * 0.06));
  }

  station() {
    const chord = PROGRESSION[this.chordIdx];
    this.tone(midi(chord[2] + 24), 1.2, 0.045, 'sine');
    this.tone(midi(chord[4] + 24), 1.4, 0.03, 'sine', 0.12);
  }

  connect(slot: number) {
    const chord = PROGRESSION[this.chordIdx];
    const a = chord[1 + (slot % 4)] + 12;
    this.tone(midi(a), 0.4, 0.06, 'triangle');
    this.tone(midi(a + 7), 0.5, 0.045, 'triangle', 0.07);
  }

  click() {
    this.tone(1400, 0.05, 0.02, 'sine');
  }

  week() {
    [62, 66, 69, 74, 78].forEach((n, i) => this.tone(midi(n), 1.8, 0.045, 'sine', i * 0.09));
  }

  warn() {
    this.tone(midi(45), 0.3, 0.07, 'triangle');
    this.tone(midi(44), 0.35, 0.05, 'triangle', 0.1);
  }

  gameOver() {
    [62, 57, 54, 50, 38].forEach((n, i) => this.tone(midi(n), 2.4, 0.06, 'triangle', i * 0.28));
    this.setMusic({ active: false, pressure: 0 });
  }
}

export const audio = new Audio();
