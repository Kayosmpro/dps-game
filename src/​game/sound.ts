import { clamp } from "./util";

/** Everything except the police loudspeaker: engine, tyres, rain, crashes and radio. */
export class Sound {
  ctx?: AudioContext;
  master?: GainNode;
  noise?: AudioBuffer;
  muted = false;
  private engine: OscillatorNode[] = [];
  private engineFilter?: BiquadFilterNode;
  private engineGain?: GainNode;
  private wind?: GainNode;
  private skid?: GainNode;
  private rain?: GainNode;

  /** Browsers only start audio from a user gesture. */
  unlock() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    try {
      const c = (this.ctx = new AudioContext());
      this.master = c.createGain();
      this.master.gain.value = this.muted ? 0 : 0.7;
      this.master.connect(c.destination);
      this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

      this.engineGain = c.createGain();
      this.engineGain.gain.value = 0;
      this.engineFilter = c.createBiquadFilter();
      this.engineFilter.type = "lowpass";
      this.engineFilter.Q.value = 2;
      this.engineFilter.connect(this.engineGain).connect(this.master);
      for (const [type, level] of [["sawtooth", 0.55], ["square", 0.4], ["triangle", 0.8]] as const) {
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = type;
        g.gain.value = level;
        o.connect(g).connect(this.engineFilter);
        o.start();
        this.engine.push(o);
      }
      const loop = (filter: BiquadFilterType, freq: number, q: number) => {
        const s = c.createBufferSource();
        s.buffer = this.noise!;
        s.loop = true;
        const f = c.createBiquadFilter();
        f.type = filter;
        f.frequency.value = freq;
        f.Q.value = q;
        const g = c.createGain();
        g.gain.value = 0;
        s.connect(f).connect(g).connect(this.master!);
        s.start(0, Math.random());
        return g;
      };
      this.wind = loop("lowpass", 520, 0.5);
      this.skid = loop("bandpass", 2300, 7);
      this.rain = loop("highpass", 1700, 0.4);
    } catch {
      this.ctx = undefined;
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.7;
    if (m) window.speechSynthesis?.cancel();
  }

  update(running: boolean, speed: number, throttle: number, skid: number, raining: boolean, duck: boolean) {
    const c = this.ctx;
    if (!c || !this.engineGain) return;
    const now = c.currentTime;
    const gears = [0, 9, 16, 24, 33, 43, 70];
    const v = Math.abs(speed);
    const g = Math.max(0, gears.findIndex((top) => v < top) - 1);
    const rpm = 900 + clamp((v - gears[g]) / (gears[g + 1] - gears[g]), 0, 1) * (g ? 3300 : 4300) + (g ? 1500 : 0) + throttle * 450;
    const f = rpm / 36;
    this.engine[0].frequency.setTargetAtTime(f, now, 0.06);
    this.engine[1].frequency.setTargetAtTime(f * 0.501, now, 0.06);
    this.engine[2].frequency.setTargetAtTime(f * 1.5, now, 0.06);
    this.engineFilter!.frequency.setTargetAtTime(180 + rpm * 0.09 + throttle * 420, now, 0.08);
    const quiet = duck ? 0.3 : 1;
    this.engineGain.gain.setTargetAtTime(running ? (0.055 + throttle * 0.06) * quiet : 0, now, 0.1);
    this.wind!.gain.setTargetAtTime(running ? Math.min(0.2, (v / 50) ** 2 * 0.25) * quiet : 0, now, 0.2);
    this.skid!.gain.setTargetAtTime(running ? Math.min(0.2, skid * 0.025) : 0, now, 0.05);
    this.rain!.gain.setTargetAtTime(running && raining ? 0.085 * quiet : 0, now, 0.4);
  }

  crash(force: number) {
    const c = this.ctx;
    if (!c) return;
    const now = c.currentTime;
    const s = c.createBufferSource();
    s.buffer = this.noise!;
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(3200, now);
    f.frequency.exponentialRampToValueAtTime(180, now + 0.45);
    const g = c.createGain();
    g.gain.setValueAtTime(clamp(force / 14, 0.12, 0.9), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    s.connect(f).connect(g).connect(this.master!);
    s.start(now, Math.random());
    s.stop(now + 0.55);
  }

  chime(notes: number[], type: OscillatorType = "triangle", level = 0.2) {
    const c = this.ctx;
    if (!c) return;
    notes.forEach((n, i) => {
      const t = c.currentTime + i * 0.085;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type;
      o.frequency.value = n;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(level, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g).connect(this.master!);
      o.start(t);
      o.stop(t + 0.35);
    });
  }

  /** Two-way radio blip followed by the dispatcher's voice, when the browser has a Russian one. */
  dispatch(text: string) {
    this.chime([1250, 1650], "square", 0.06);
    this.say(text.replace(/[А-Я]\d{3}[А-Я]{2}/g, (p) => p.split("").join(" ")), 1.12, 0.9);
  }

  say(text: string, rate = 1, pitch = 1) {
    const synth = window.speechSynthesis;
    if (!synth || this.muted || typeof SpeechSynthesisUtterance === "undefined") return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "ru-RU";
    u.voice = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith("ru")) ?? null;
    u.rate = rate;
    u.pitch = pitch;
    u.volume = 0.95;
    synth.speak(u);
  }

  suspend() {
    void this.ctx?.suspend();
    window.speechSynthesis?.cancel();
  }

  resume() {
    void this.ctx?.resume();
  }

  dispose() {
    window.speechSynthesis?.cancel();
    void this.ctx?.close();
    this.ctx = undefined;
  }
}
