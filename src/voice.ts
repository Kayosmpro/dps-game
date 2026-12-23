import type { Sound } from "./sound";

export type Command = "stop" | "yield" | "go" | "exit";
export type MicState = "ready" | "listening" | "denied" | "missing";

export function parseCommand(text: string): Command | null {
  const s = text.toLowerCase().replace(/ё/g, "е");
  const halt = /обочин|прижм|прижать|останов|стой|стоять|стоп|паркуй|припарк|тормоз|заглуш/.test(s);
  if (!halt && /уступ|пропуст|освободи|дорогу/.test(s)) return "yield";
  if (!halt && /выйд|выйт|выход|из машины|из автомобиля|из салона/.test(s)) return "exit";
  if (!halt && /проезжа|свободн|счастлив|езжай|поезжай|продолжа|до свидан/.test(s)) return "go";
  return halt || /вправо|правее|к краю|бордюр/.test(s) ? "stop" : null;
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

/**
 * Push-to-talk microphone of the loudspeaker. Words are recognised by the browser, and
 * afterwards the officer's own voice is played back through the horn.
 */
export class Microphone {
  state: MicState = "ready";
  held = false;
  transcript = "";
  level = 0;
  /** False when the browser can't turn speech into text; loudness is used instead. */
  recognises: boolean;
  private Ctor?: RecognitionCtor;
  private rec?: Recognition;
  private stream?: MediaStream;
  private analyser?: AnalyserNode;
  private recorder?: MediaRecorder;
  private session = 0;
  private settled = 0;
  private voiced = 0;
  private dead = false;

  constructor(private sound: Sound, private changed: () => void, private heard: (text: string, loud: boolean) => void) {
    const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
    this.Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    this.recognises = !!this.Ctor;
  }

  press() {
    if (this.held) return;
    this.held = true;
    const id = ++this.session;
    this.transcript = "";
    this.voiced = 0;
    this.state = "listening";
    this.sound.chime([900], "square", 0.05);
    this.changed();

    if (this.Ctor && this.recognises) {
      this.rec?.abort();
      const rec = (this.rec = new this.Ctor());
      rec.lang = "ru-RU";
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (e) => {
        if (id !== this.session) return;
        this.transcript = Array.from(e.results, (r) => r[0].transcript).join(" ").trim();
        this.changed();
      };
      rec.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") this.state = "denied";
        if (["network", "service-not-allowed", "language-not-supported"].includes(e.error)) this.recognises = false;
      };
      rec.onend = () => !this.held && this.settle(id);
      try {
        rec.start();
      } catch {
        this.recognises = false;
      }
    }
    // Phones can't feed the recogniser and a recorder from one microphone
    if (!(this.recognises && window.matchMedia("(pointer: coarse)").matches)) void this.record(id);
  }

  private async record(id: number) {
    try {
      this.stream ??= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      this.state = (e as DOMException)?.name === "NotFoundError" || !navigator.mediaDevices ? "missing" : "denied";
      this.changed();
      return;
    }
    if (this.dead) return this.stopStream();
    const c = this.sound.ctx;
    if (!c || id !== this.session || !this.held) return;
    if (!this.analyser) {
      this.analyser = c.createAnalyser();
      this.analyser.fftSize = 512;
      c.createMediaStreamSource(this.stream).connect(this.analyser);
    }
    if (typeof MediaRecorder === "undefined") return;
    const chunks: Blob[] = [];
    const recorder = (this.recorder = new MediaRecorder(this.stream));
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = () => void this.playback(new Blob(chunks, { type: recorder.mimeType }));
    recorder.start();
  }

  release() {
    if (!this.held) return;
    this.held = false;
    const id = this.session;
    if (this.state === "listening") this.state = "ready";
    if (this.recorder?.state === "recording") this.recorder.stop();
    if (this.rec && this.recognises) {
      try {
        this.rec.stop();
      } catch {
        this.settle(id);
      }
      window.setTimeout(() => this.settle(id), 2200);
    } else window.setTimeout(() => this.settle(id), 60);
    this.changed();
  }

  private settle(id: number) {
    if (this.dead || id !== this.session || this.settled === id || this.held) return;
    this.settled = id;
    this.level = 0;
    this.heard(this.transcript, this.voiced > 0.35);
    this.changed();
  }

  /** Read the level meter; called every frame while talking. */
  update(dt: number) {
    if (!this.held || !this.analyser) return;
    const data = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(data);
    this.level = Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length);
    if (this.level > 0.035) this.voiced += dt;
  }

  private async playback(blob: Blob) {
    const c = this.sound.ctx;
    if (!c || this.dead || this.voiced < 0.3) return;
    try {
      const buffer = await c.decodeAudioData(await blob.arrayBuffer());
      const src = c.createBufferSource();
      src.buffer = buffer;
      const filter = (type: BiquadFilterType, f: number, gain = 0) => {
        const n = c.createBiquadFilter();
        n.type = type;
        n.frequency.value = f;
        n.gain.value = gain;
        return n;
      };
      const drive = c.createWaveShaper();
      drive.curve = Float32Array.from({ length: 512 }, (_, i) => Math.tanh((i / 255.5 - 1) * 3.2));
      const out = c.createGain();
      out.gain.value = 0.75;
      const echo = c.createDelay(0.5);
      echo.delayTime.value = 0.14;
      const feedback = c.createGain();
      feedback.gain.value = 0.25;
      src.connect(filter("highpass", 420)).connect(filter("peaking", 1500, 10)).connect(drive).connect(filter("lowpass", 3300)).connect(out);
      out.connect(this.sound.master!);
      out.connect(echo).connect(feedback).connect(echo);
      feedback.connect(this.sound.master!);
      src.start();
    } catch {
      /* some browsers can't decode their own recording */
    }
  }

  private stopStream() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = undefined;
    this.analyser = undefined;
  }

  /** Release the device so the browser's recording indicator goes out. */
  close() {
    this.held = false;
    this.session++;
    this.rec?.abort();
    if (this.recorder?.state === "recording") {
      this.recorder.onstop = null;
      this.recorder.stop();
    }
    this.stopStream();
    if (this.state === "listening") this.state = "ready";
  }

  dispose() {
    this.dead = true;
    this.close();
  }
}
