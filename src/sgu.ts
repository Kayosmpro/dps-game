import type { Sound } from "./sound";

export const SIRENS = ["Выкл", "Вой", "Яп", "Фазер", "Двухтон"];

/** [centre Hz, sweep Hz, sweeps per second, sweep shape] */
export const TONES: ([number, number, number, OscillatorType] | null)[] = [
  null,
  [1000, 420, 0.23, "triangle"],
  [1050, 420, 3.3, "triangle"],
  [1150, 430, 11, "sawtooth"],
  [700, 120, 0.85, "square"],
];

/**
 * Siren amplifier with loudspeaker. A real СГУ is an electronic generator driving a horn,
 * so it is modelled the same way: square waves through horn resonances and a street echo.
 */
export class SGU {
  private input?: AudioNode;
  private running: { stop: () => void } | null = null;
  private horned: { stop: () => void } | null = null;
  private hand: { freq: AudioParam[]; level: GainNode; oscs: OscillatorNode[] } | null = null;
  private sirenLevel: GainNode | null = null;
  private mode = 0;

  constructor(private sound: Sound) {}

  private chain() {
    const c = this.sound.ctx;
    if (!c || !this.sound.master) return null;
    if (this.input) return this.input;
    const drive = c.createWaveShaper();
    drive.curve = Float32Array.from({ length: 512 }, (_, i) => Math.tanh((i / 255.5 - 1) * 2.4));
    const filter = (type: BiquadFilterType, f: number, q: number, gain = 0) => {
      const n = c.createBiquadFilter();
      n.type = type;
      n.frequency.value = f;
      n.Q.value = q;
      n.gain.value = gain;
      return n;
    };
    const out = c.createGain();
    out.gain.value = 0.2;
    const echo = c.createDelay(0.5);
    echo.delayTime.value = 0.13;
    const feedback = c.createGain();
    feedback.gain.value = 0.22;
    drive.connect(filter("highpass", 430, 0.7)).connect(filter("peaking", 1250, 1.1, 9)).connect(filter("peaking", 2650, 2, 6)).connect(filter("lowpass", 5200, 0.6)).connect(out);
    out.connect(this.sound.master);
    out.connect(echo).connect(feedback).connect(echo);
    feedback.connect(this.sound.master);
    return (this.input = drive);
  }

  private osc(type: OscillatorType, freq: number, to: AudioNode | AudioParam, level = 1) {
    const c = this.sound.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.value = level;
    o.connect(g);
    if (to instanceof AudioParam) g.connect(to);
    else g.connect(to);
    o.start();
    return o;
  }

  siren(mode: number) {
    if (mode === this.mode && (this.running || !mode)) return;
    this.running?.stop();
    this.running = null;
    this.mode = mode;
    const input = this.chain(), tone = TONES[mode];
    if (!input || !tone) return;
    const c = this.sound.ctx!;
    const [centre, sweep, rate, shape] = tone;
    const gain = (this.sirenLevel = c.createGain());
    gain.gain.setValueAtTime(0, c.currentTime);
    gain.gain.linearRampToValueAtTime(0.6, c.currentTime + 0.05);
    gain.connect(input);
    const a = this.osc("square", centre, gain, 0.7);
    const b = this.osc("sawtooth", centre * 1.004, gain, 0.45);
    const lfo = c.createOscillator();
    lfo.type = shape;
    lfo.frequency.value = rate;
    const depth = c.createGain();
    depth.gain.value = sweep;
    lfo.connect(depth);
    depth.connect(a.frequency);
    depth.connect(b.frequency);
    lfo.start();
    this.running = {
      stop: () => {
        const t = c.currentTime;
        gain.gain.setTargetAtTime(0, t, 0.03);
        [a, b, lfo].forEach((o) => o.stop(t + 0.2));
      },
    };
  }

  /** A quack or the manual tone takes over from the running siren, as on the real unit. */
  private duck(seconds?: number) {
    const c = this.sound.ctx, level = this.sirenLevel?.gain;
    if (!c || !level || !this.running) return;
    level.setTargetAtTime(0, c.currentTime, 0.01);
    if (seconds) level.setTargetAtTime(0.6, c.currentTime + seconds, 0.03);
  }

  private unduck() {
    const c = this.sound.ctx;
    if (c && this.running) this.sirenLevel?.gain.setTargetAtTime(0.6, c.currentTime + 0.05, 0.03);
  }

  /** Manual siren: the pitch climbs while the button is held and winds down when let go. */
  manual(on: boolean) {
    const input = this.chain(), c = this.sound.ctx;
    if (!input || !c) return;
    const t = c.currentTime;
    if (on) {
      if (!this.hand) {
        const level = c.createGain();
        level.gain.value = 0;
        level.connect(input);
        const oscs = [this.osc("square", 420, level, 0.7), this.osc("sawtooth", 422, level, 0.45)];
        this.hand = { level, oscs, freq: oscs.map((o) => o.frequency) };
      }
      this.duck();
      this.hand.level.gain.cancelScheduledValues(t);
      this.hand.level.gain.setTargetAtTime(0.65, t, 0.02);
      for (const f of this.hand.freq) {
        const from = Math.max(200, f.value);
        f.cancelScheduledValues(t);
        f.setValueAtTime(from, t);
        f.exponentialRampToValueAtTime(1450, t + 1.4);
      }
      return;
    }
    const hand = this.hand;
    if (!hand) return;
    for (const f of hand.freq) {
      const from = Math.max(200, f.value);
      f.cancelScheduledValues(t);
      f.setValueAtTime(from, t);
      f.exponentialRampToValueAtTime(330, t + 1.3);
    }
    hand.level.gain.setTargetAtTime(0, t + 0.9, 0.12);
    window.setTimeout(() => {
      // pressed again in the meantime?
      if (this.hand !== hand || hand.level.gain.value > 0.2) return;
      hand.oscs.forEach((o) => o.stop());
      this.hand = null;
      this.unduck();
    }, 1500);
  }

  /** «Кря-кря»: two short bursts whose resonance opens and closes like a duck's bill. */
  quack() {
    const input = this.chain();
    if (!input) return;
    const c = this.sound.ctx!;
    this.duck(0.48);
    for (const delay of [0, 0.23]) {
      const t = c.currentTime + delay;
      const env = c.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(1.7, t + 0.012);
      env.gain.setValueAtTime(1.7, t + 0.13);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.185);
      const formant = c.createBiquadFilter();
      formant.type = "bandpass";
      formant.Q.value = 2.6;
      formant.frequency.setValueAtTime(520, t);
      formant.frequency.exponentialRampToValueAtTime(1750, t + 0.06);
      formant.frequency.exponentialRampToValueAtTime(720, t + 0.17);
      const croak = c.createGain();
      croak.gain.value = 0.75;
      formant.connect(croak).connect(env).connect(input);
      const am = this.osc("square", 74, croak.gain, 0.45);
      for (const [type, mult] of [["sawtooth", 1], ["square", 1.51]] as const) {
        const o = this.osc(type, 290 * mult, formant, 1.2);
        o.frequency.setValueAtTime(290 * mult, t);
        o.frequency.exponentialRampToValueAtTime(590 * mult, t + 0.05);
        o.frequency.exponentialRampToValueAtTime(520 * mult, t + 0.11);
        o.frequency.exponentialRampToValueAtTime(320 * mult, t + 0.18);
        o.stop(t + 0.2);
      }
      am.stop(t + 0.2);
    }
  }

  /** The low growling «горн», held for as long as the button. */
  horn(on: boolean) {
    if (!on) {
      if (!this.horned) return;
      this.horned.stop();
      this.horned = null;
      this.unduck();
      return;
    }
    const input = this.chain();
    if (!input || this.horned) return;
    const c = this.sound.ctx!;
    this.duck();
    const env = c.createGain();
    env.gain.setValueAtTime(0, c.currentTime);
    env.gain.linearRampToValueAtTime(0.9, c.currentTime + 0.03);
    env.connect(input);
    const growl = c.createGain();
    growl.gain.value = 0.7;
    growl.connect(env);
    const nodes = [this.osc("sawtooth", 370, growl), this.osc("sawtooth", 466, growl, 0.8), this.osc("square", 185, growl, 0.5), this.osc("square", 68, growl.gain, 0.45)];
    this.horned = {
      stop: () => {
        env.gain.setTargetAtTime(0, c.currentTime, 0.03);
        nodes.forEach((o) => o.stop(c.currentTime + 0.2));
      },
    };
  }

  silence() {
    this.siren(0);
    this.horn(false);
    this.hand?.oscs.forEach((o) => o.stop());
    this.hand = null;
  }
}
