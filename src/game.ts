import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { City, LIMIT, NX, NZ, PITCH, ROAD, roadX, roadZ, streetName, X0, Z0, type Box } from "./city";
import { Environment, PRESETS } from "./environment";
import { Input } from "./input";
import { drawRadar, type Blip, type StreetMap } from "./minimap";
import { civilian, OFFICER, Person } from "./person";
import { carLabel, Police, RANKS, VIOLATIONS, type Verdict } from "./police";
import { SGU } from "./sgu";
import { Sound } from "./sound";
import { Traffic, type AiCar, type Obstacle } from "./traffic";
import { clamp, damp, dampAngle, lerp, pick, rand } from "./util";
import { bakeParked, Car, COLOR_NAMES, FLASH_STYLES, randomPlate, SPECS, type CarType } from "./vehicle";
import { Microphone, parseCommand, type Command, type MicState } from "./voice";

export type Screen = "loading" | "menu" | "play" | "pause" | "summary" | "fail";
export type Action = "lights" | "style" | "siren" | "siren1" | "siren2" | "siren3" | "siren4" | "quack" | "context" | "door" | "camera" | "map" | "time" | "pause" | "say1" | "say2" | "say3";
export type DialogAction = "alcotest" | "exit" | "close" | Verdict;

export interface Toast { id: number; text: string; kind: "good" | "bad" | "info"; until: number }
export interface DialogState {
  officer: string; excuse: string; driver: string; car: string; plate: string;
  reason: string; license: string; insurance: string; database: string;
  alcohol: number | null;
  result: { ok: boolean; note: string; reward: number; pursuit: boolean } | null;
}
export interface Hud {
  screen: Screen;
  money: number; best: number;
  shift: number; rank: string; done: number; quota: number; escaped: number; correct: number;
  health: number; speed: number; onFoot: boolean; street: string;
  lights: boolean; style: number; siren: number;
  mic: MicState; talking: boolean; transcript: string; level: number;
  stars: number;
  objective: string;
  context: string; door: string | null;
  radar: { title: string; plate: string; speed: number; distance: number; over: boolean; nerve: number | null; target: boolean } | null;
  card: { plate: string; car: string; owner: string; flag: string } | null;
  dialog: DialogState | null;
  toasts: Toast[];
  radio: { id: number; text: string } | null;
  time: number; bigMap: boolean; failReason: string;
}

const START = { x: roadX(0) + 40, z: roadZ(NZ) + 5.45, heading: Math.PI / 2 };
/** The police station yard, where the patrol car gets patched up. */
const POST = { x: roadX(0) + 48, z: roadZ(NZ - 1) + 56 };
const BEST_KEY = "dps-rostov-3d-best";

const GRADE = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      c = mix(vec3(dot(c, vec3(.299,.587,.114))), c, 1.12);
      c = (c - .5) * 1.04 + .5;
      vec2 d = vUv - .5;
      gl_FragColor = vec4(c * (1.0 - dot(d,d) * .4), 1.0);
    }`,
};

/** Shortest way to push a circle out of a box. */
function pushOut(b: Box, x: number, z: number, r: number) {
  const dx = x - clamp(x, b.x0, b.x1), dz = z - clamp(z, b.z0, b.z1);
  const d = Math.hypot(dx, dz);
  if (d >= r) return null;
  if (d > 1e-5) return { nx: dx / d, nz: dz / d, depth: r - d };
  const [depth, nx, nz] = [[x - b.x0, -1, 0], [b.x1 - x, 1, 0], [z - b.z0, 0, -1], [b.z1 - z, 0, 1]].sort((p, q) => p[0] - q[0])[0];
  return { nx, nz, depth: depth + r };
}

/** A lap of the pavement around one block. */
function pavementPath(i: number, j: number, s: number) {
  const x0 = roadX(i) + ROAD + 2.9, x1 = roadX(i + 1) - ROAD - 2.9, z0 = roadZ(j) + ROAD + 2.9, z1 = roadZ(j + 1) - ROAD - 2.9;
  const w = x1 - x0, h = z1 - z0, L = 2 * (w + h);
  let u = ((s % L) + L) % L;
  if (u < w) return { x: x0 + u, z: z0, heading: Math.PI / 2 };
  u -= w;
  if (u < h) return { x: x1, z: z0 + u, heading: 0 };
  u -= h;
  if (u < w) return { x: x1 - u, z: z1, heading: -Math.PI / 2 };
  return { x: x0, z: z1 - (u - w), heading: Math.PI };
}

interface Ped { body: Person; i: number; j: number; s: number; dir: 1 | -1; speed: number; fright: number; ox: number; oz: number }

export class Game {
  readonly sound = new Sound();
  readonly sgu = new SGU(this.sound);
  readonly mic: Microphone;
  readonly input: Input;
  readonly touch = window.matchMedia("(pointer: coarse)").matches;
  screen: Screen = "loading";
  radar: HTMLCanvasElement | null = null;
  leds: (HTMLElement | null)[] = [];

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(60, 1, 0.25, 1400);
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private env: Environment;
  private city = new City();
  private traffic!: Traffic;
  private police!: Police;
  private car!: Car;
  private officer!: Person;
  private peds: Ped[] = [];
  private marker!: THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>;
  private ring!: THREE.Mesh;
  private spot = new THREE.SpotLight(0xfff1d6, 0, 70, 0.6, 0.7, 1.2);
  private streets!: StreetMap;

  private pos = new THREE.Vector3(START.x, 0, START.z);
  private heading = START.heading;
  private vx = 0;
  private vz = 0;
  private steer = 0;
  private speed = 0;
  private skid = 0;
  private braking = false;
  private pitch = 0;
  private lean = 0;
  private health = 100;
  private hurt = 0;
  private shake = 0;

  private onFoot = false;
  private foot = new THREE.Vector3();
  private footHeading = 0;
  private footSpeed = 0;

  private lights = false;
  private style = 0;
  private siren = 0;
  private tone = 1;

  private yaw = START.heading;
  private tilt = 0.2;
  private idle = 10;
  private view = 0;
  private pull = 1;

  private money = 0;
  private best = 0;
  private shift = 1;
  private bigMap = false;
  private toasts: Toast[] = [];
  private radio: { id: number; text: string; until: number } | null = null;
  private card: (NonNullable<Hud["card"]> & { until: number }) | null = null;
  private dialog: DialogState | null = null;
  private talkingTo: AiCar | null = null;
  private driver: Person | null = null;
  private subtitle = "";
  private subtitleUntil = 0;
  private batonUntil = 0;
  private endTimer = 0;
  private failReason = "";

  private uid = 0;
  private t = 0;
  private last = 0;
  private raf = 0;
  private hudClock = 0;
  private radarZoom = 1.5;
  private dead = false;
  private tier = 0;
  private frames = 0;
  private slow = 0;
  private ro: ResizeObserver;

  constructor(private host: HTMLElement, private emit: (hud: Hud) => void) {
    try {
      this.best = Number(localStorage.getItem(BEST_KEY)) || 0;
    } catch { /* storage blocked */ }
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    host.appendChild(this.renderer.domElement);
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.touch ? 2 : 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.45, 0.5, 1.15);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.addPass(new ShaderPass(GRADE));
    this.env = new Environment(this.scene, this.renderer);
    this.mic = new Microphone(this.sound, () => this.push(), (text, loud) => this.heard(text, loud));
    this.input = new Input(this.renderer.domElement, (c) => this.key(c, true), (c) => this.key(c, false));
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
  }

  async init() {
    const fonts = Promise.all(["700", "900"].map((w) => document.fonts.load(`${w} 40px Oswald`, "ДПС")));
    await Promise.race([fonts, new Promise((r) => setTimeout(r, 2500))]).catch(() => {});
    await this.city.build();
    if (this.dead) return;
    this.scene.add(this.city.group);
    this.streets = this.city.drawMap();

    this.car = new Car("vesta", 0xe9edf0, "", { lights: true, number: "0612" });
    this.spot.position.set(0, 0.9, 2.1);
    this.spot.target.position.set(0, 0, 17);
    this.car.root.add(this.spot, this.spot.target);
    this.scene.add(this.car.root);
    this.officer = new Person(OFFICER);
    this.officer.root.visible = false;
    this.scene.add(this.officer.root);

    this.traffic = new Traffic(this.scene, this.touch ? 18 : 28);
    this.police = new Police(this.traffic, { radio: (text) => this.dispatch(text), toast: (text, kind) => this.toast(text, kind) });
    this.addParked();
    this.addPedestrians();

    this.marker = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.52, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xffc400, fog: false }));
    this.ring = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 0.38, 32, 1, true).translate(0, 0.19, 0),
      new THREE.MeshBasicMaterial({ color: 0xffc820, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.marker.visible = this.ring.visible = false;
    this.scene.add(this.marker, this.ring);

    this.reset();
    this.setTime(0);
    this.update(0.016);
    this.composer.render();
    this.screen = "menu";
    this.push();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private addParked() {
    const kinds: CarType[] = ["priora", "vesta", "seven", "niva", "beha"];
    const cars = this.city.parking.map((s, i) => {
      const car = s.police ? new Car("vesta", 0xe9edf0, "", { lights: false, number: `06${20 + i}` }) : new Car(pick(kinds), pick(COLOR_NAMES)[0], randomPlate());
      car.root.position.set(s.x, 0.17, s.z);
      car.root.rotation.y = s.heading;
      this.city.colliders.add(s.x - 0.95, s.z - car.half, s.x + 0.95, s.z + car.half);
      return car;
    });
    // Bake block by block so parking lots out of view are skipped
    const lots = new Map<string, Car[]>();
    cars.forEach((car) => {
      const key = `${Math.floor((car.root.position.x - X0) / PITCH)},${Math.floor((car.root.position.z - Z0) / PITCH)}`;
      lots.set(key, [...(lots.get(key) ?? []), car]);
    });
    lots.forEach((lot) => this.scene.add(bakeParked(lot)));
  }

  private addPedestrians() {
    for (let k = 0; k < (this.touch ? 10 : 22); k++) {
      const ped: Ped = { body: new Person(civilian()), i: 0, j: 0, s: 0, dir: 1, speed: 1.3, fright: 0, ox: 0, oz: 0 };
      this.respawn(ped, START.x, START.z);
      this.scene.add(ped.body.root);
      this.peds.push(ped);
    }
  }

  private respawn(p: Ped, x: number, z: number) {
    p.i = clamp(Math.floor((x - X0) / PITCH) + Math.floor(rand(-1, 2)), 0, NX - 1);
    p.j = clamp(Math.floor((z - Z0) / PITCH) + Math.floor(rand(-1, 2)), 0, NZ - 1);
    p.s = rand(0, 500);
    p.dir = Math.random() < 0.5 ? 1 : -1;
    p.speed = rand(1.05, 1.7);
    p.ox = p.oz = p.fright = 0;
  }

  // ——— Flow ———
  private reset() {
    this.pos.set(START.x, 0, START.z);
    this.heading = this.yaw = START.heading;
    this.vx = this.vz = this.steer = this.speed = 0;
    this.onFoot = false;
    this.car.occupied = true;
    this.officer.root.visible = false;
    this.car.root.position.copy(this.pos);
    this.traffic.cars.forEach((c) => this.traffic.place(c, this.pos, 25, 230));
    this.closeDialog();
    this.card = this.radio = null;
    this.toasts = [];
    this.endTimer = 0;
    this.bigMap = false;
  }

  start(shift = 1) {
    if (this.screen === "loading") return;
    this.sound.unlock();
    this.sound.resume();
    if (shift === 1) {
      this.money = 0;
      this.health = 100;
    } else this.health = Math.min(100, this.health + 60);
    this.shift = shift;
    this.police.startShift(shift);
    this.reset();
    this.setLights(false);
    this.setTime((shift - 1) % PRESETS.length);
    this.input.clear();
    this.screen = "play";
    this.dispatch(`Дежурная часть на связи. ${this.rank}, заступайте на смену. План: ${this.police.quota} нарушителя.`.replace(/([567]) нарушителя/, "$1 нарушителей"));
  }

  nextShift() {
    this.start(this.shift + 1);
  }

  toMenu() {
    this.police.reset();
    this.closeDialog();
    this.setLights(false);
    this.sgu.silence();
    this.mic.close();
    this.input.clear();
    this.sound.suspend();
    this.screen = "menu";
    this.push();
  }

  pause() {
    if (this.screen !== "play") return;
    this.screen = "pause";
    this.mic.release();
    this.sgu.horn(false);
    this.sgu.manual(false);
    this.input.clear();
    this.sound.suspend();
    this.push();
  }

  resume() {
    if (this.screen !== "pause") return;
    this.screen = "play";
    this.sound.resume();
    this.input.clear();
    this.last = performance.now();
    this.push();
  }

  /** The window lost focus: nothing may stay held down. */
  away() {
    this.input.clear();
    this.mic.release();
    this.sgu.horn(false);
    this.sgu.manual(false);
  }

  private get rank() {
    return RANKS[Math.min(this.shift, RANKS.length) - 1];
  }

  private fail(reason: string) {
    this.screen = "fail";
    this.failReason = reason;
    this.sgu.silence();
    this.mic.close();
    this.closeDialog();
    this.sound.chime([392, 330, 262, 196]);
    this.push();
  }

  private saveBest() {
    if (this.money <= this.best) return;
    this.best = this.money;
    try {
      localStorage.setItem(BEST_KEY, String(this.best));
    } catch { /* storage blocked */ }
  }

  private toast(text: string, kind: Toast["kind"]) {
    if (this.toasts.some((x) => x.text === text && x.until > this.t)) return;
    this.toasts = [...this.toasts.filter((x) => x.until > this.t).slice(-1), { id: ++this.uid, text, kind, until: this.t + 4 }];
    this.push();
  }

  private dispatch(text: string) {
    this.radio = { id: ++this.uid, text, until: this.t + 8 };
    this.sound.dispatch(text);
    this.push();
  }

  private setTime(i: number) {
    const p = this.env.set(i);
    this.city.setLighting(p.night, p.wet);
    this.spot.intensity = p.night > 0.3 ? 160 * p.night : 0;
  }

  // ——— СГУ and commands ———
  private key(code: string, down: boolean) {
    if (code === "KeyV") {
      this.talk(down);
      return true;
    }
    if (code === "KeyZ") {
      this.horn(down);
      return true;
    }
    if (code === "KeyB") {
      this.manual(down);
      return true;
    }
    if (!down || this.screen === "menu" || this.screen === "loading") return false;
    const map: Record<string, Action> = {
      KeyQ: "lights", KeyR: "style", KeyG: "siren", Digit1: "siren1", Digit2: "siren2", Digit3: "siren3", Digit4: "siren4", Digit5: "say1", Digit6: "say2", Digit7: "say3",
      KeyX: "quack", KeyE: "context", KeyF: "door", KeyC: "camera", KeyM: "map", KeyN: "time", KeyP: "pause", Escape: "pause",
    };
    const a = map[code];
    if (a) this.action(a);
    return !!a;
  }

  action(a: Action) {
    if (a === "pause") {
      if (this.screen === "play") this.pause();
      else this.resume();
      return;
    }
    if (this.screen !== "play") return;
    if (a === "map") this.bigMap = !this.bigMap;
    else if (a === "camera") {
      this.view = (this.view + 1) % 3;
      this.idle = 10;
    } else if (a === "time") {
      this.setTime(this.env.index + 1);
      this.toast(`Погода и время: ${this.env.preset.name}`, "info");
    } else if (this.dialog) return;
    else if (a === "lights") {
      this.setLights(!this.lights);
      this.sound.chime([this.lights ? 980 : 520], "square", 0.04);
    } else if (a === "style") {
      this.style = (this.style + 1) % FLASH_STYLES.length;
      this.lights = true;
      this.sound.chime([1200], "square", 0.03);
    } else if (a === "siren") this.setSiren(this.siren ? 0 : this.tone);
    else if (a.startsWith("siren")) {
      const n = Number(a.slice(-1));
      this.setSiren(this.siren === n ? 0 : n);
    } else if (a === "quack") this.quack();
    else if (a === "context") this.context();
    else if (a === "door") this.door();
    else if (a === "say1") this.phrase("Водитель! Прижмитесь к обочине и остановитесь!", "stop");
    else if (a === "say2") this.phrase("Уступите дорогу! Примите вправо!", "yield");
    else if (a === "say3") this.phrase("Можете продолжать движение. Счастливого пути!", "go");
    this.push();
  }

  private setLights(on: boolean) {
    this.lights = on;
    if (!on) this.setSiren(0);
  }

  private setSiren(n: number) {
    this.siren = n;
    if (n) {
      this.tone = n;
      this.lights = true;
    }
    this.sgu.siren(n);
  }

  horn(on: boolean) {
    if (on && this.screen !== "play") return;
    this.sgu.horn(on);
    if (on) this.traffic.clearTheWay(this.pos.x, this.pos.z, this.heading, this.t, 40);
  }

  manual(on: boolean) {
    if (on && this.screen !== "play") return;
    this.sgu.manual(on);
    if (on) this.traffic.clearTheWay(this.pos.x, this.pos.z, this.heading, this.t, 40);
  }

  private where() {
    return this.onFoot ? { x: this.foot.x, z: this.foot.z, heading: this.footHeading } : { x: this.pos.x, z: this.pos.z, heading: this.heading };
  }

  private quack() {
    this.sgu.quack();
    this.traffic.clearTheWay(this.pos.x, this.pos.z, this.heading, this.t, 30);
    this.police.order(this.where(), this.lights, this.siren > 0, "quack");
  }

  /** Push-to-talk button of the loudspeaker. */
  talk(down: boolean) {
    if (down) {
      if (this.screen !== "play" || this.mic.held) return;
      this.sound.unlock();
      this.mic.press();
    } else this.mic.release();
  }

  private heard(text: string, loud: boolean) {
    if (this.screen !== "play") return;
    this.subtitle = text;
    this.subtitleUntil = this.t + 4;
    const command = parseCommand(text);
    if (command) this.command(command);
    else if (text) this.toast(`Непонятно: «${text}». Скажите «Прижмитесь к обочине»`, "info");
    else if (loud) this.command("stop");
    else if (this.mic.state === "denied" || this.mic.state === "missing") this.toast("Микрофон недоступен. Используйте готовые фразы", "info");
    else this.toast("Не слышно. Удерживайте тангенту, пока говорите", "info");
    this.push();
  }

  private command(c: Command) {
    const t = this.police.target;
    if (c === "stop") this.police.order(this.where(), this.onFoot || this.lights, this.siren > 0, this.onFoot ? "baton" : "voice");
    else if (c === "yield") {
      this.traffic.clearTheWay(this.pos.x, this.pos.z, this.heading, this.t, 60);
      this.toast("Водители впереди принимают вправо", "good");
    } else if (t?.phase !== "stopped") this.toast("Сначала остановите машину", "info");
    else if (c === "exit") this.driverOut(t.ai);
    else if (t.dossier.violation === "clean") this.verdict("release");
    else this.toast("Сначала проверьте документы у окна водителя", "info");
  }

  /** Ready-made phrase for players without a microphone. */
  private phrase(text: string, c: Command) {
    this.sgu.quack();
    window.setTimeout(() => !this.dead && this.sound.say(text, 1.05, 0.7), 500);
    this.subtitle = text;
    this.subtitleUntil = this.t + 4;
    this.command(c);
  }

  // ——— On foot and the document check ———
  private windowOf(ai: AiCar) {
    const h = ai.heading, out = ai.car.halfW + 0.6;
    return new THREE.Vector3(ai.x + Math.cos(h) * out + Math.sin(h) * 0.15, 0, ai.z - Math.sin(h) * out + Math.cos(h) * 0.15);
  }

  private context() {
    if (this.onFoot) {
      const t = this.police.target;
      if (t?.phase === "stopped" && this.foot.distanceTo(this.windowOf(t.ai)) < 2.6) return this.openDialog();
      this.batonUntil = this.t + 1.9;
      this.sound.chime([2900, 2750, 2900], "sine", 0.09);
      this.police.order(this.where(), true, false, "baton");
      return;
    }
    const info = this.police.scan(this.where());
    if (!info) return this.toast("Впереди нет машины для проверки номера", "info");
    this.card = { ...info, until: this.t + 6 };
    this.sound.chime([1400, 1750], "sine", 0.08);
  }

  private door() {
    const lx = Math.cos(this.heading), lz = -Math.sin(this.heading);
    if (this.onFoot) {
      if (this.foot.distanceTo(this.pos) > 3.8) return this.toast("Подойдите к своей машине", "info");
      this.onFoot = false;
      this.officer.root.visible = false;
      this.car.occupied = true;
      this.idle = 10;
    } else {
      if (Math.abs(this.speed) > 2) return this.toast("Сначала остановитесь", "info");
      this.onFoot = true;
      this.vx = this.vz = this.speed = 0;
      this.foot.set(this.pos.x + lx * 1.6, 0, this.pos.z + lz * 1.6);
      if (this.city.colliders.near(this.foot.x, this.foot.z, 0.5).some((b) => pushOut(b, this.foot.x, this.foot.z, 0.34))) this.foot.set(this.pos.x - lx * 1.6, 0, this.pos.z - lz * 1.6);
      this.footHeading = this.heading;
      this.officer.root.visible = true;
      this.car.occupied = false;
      this.sgu.horn(false);
      this.sgu.manual(false);
      this.setSiren(0);
    }
    this.sound.crash(1);
  }

  private openDialog() {
    const t = this.police.target!;
    const d = t.dossier, v = d.violation;
    this.talkingTo = t.ai;
    this.dialog = {
      officer: `Инспектор ДПС, ${this.rank.toLowerCase()} Соколов. Здравствуйте! Предъявите водительское удостоверение и документы на машину.`,
      excuse: d.excuse,
      driver: d.driver,
      car: carLabel(t.ai),
      plate: v === "noplate" ? "отсутствует" : d.plate,
      reason: v === "drunk" ? "Машину мотало по полосе" : v === "clean" ? "Проверка документов" : v === "wanted" || v === "stolen" ? "Сработала ориентировка" : VIOLATIONS[v].title,
      license: v === "nodocs" ? "не предъявлено" : "предъявлено",
      insurance: v === "insurance" ? "отсутствует" : "в порядке",
      database: v === "stolen" ? "АВТОМОБИЛЬ В УГОНЕ" : v === "wanted" ? "ВОДИТЕЛЬ В РОЗЫСКЕ" : "совпадений нет",
      alcohol: null,
      result: null,
    };
    this.input.clear();
    this.mic.release();
    const w = this.windowOf(t.ai);
    this.foot.copy(w);
    this.footHeading = Math.atan2(t.ai.x - w.x, t.ai.z - w.z);
    this.sound.chime([660, 880], "sine", 0.1);
    this.push();
  }

  private driverOut(ai: AiCar) {
    if (this.driver) return;
    const at = this.windowOf(ai);
    this.driver = new Person(civilian());
    this.driver.root.position.set(at.x, this.city.onPavement(at.x, at.z) ? 0.15 : 0, at.z);
    this.driver.root.rotation.y = ai.heading + Math.PI / 2;
    this.scene.add(this.driver.root);
    ai.car.occupied = false;
    if (this.onFoot) {
      this.foot.set(at.x + Math.cos(ai.heading) * 1.05, 0, at.z - Math.sin(ai.heading) * 1.05);
      this.footHeading = ai.heading - Math.PI / 2;
    }
    this.toast("Водитель вышел из машины", "info");
  }

  private closeDialog() {
    this.dialog = null;
    this.talkingTo = null;
    this.driver?.root.removeFromParent();
    this.driver = null;
  }

  private verdict(v: Verdict) {
    const result = this.police.decide(v);
    this.money = Math.max(0, this.money + result.reward);
    this.saveBest();
    this.sound.chime(result.ok ? [660, 880, 1175] : [300, 220], "triangle", 0.18);
    if (this.dialog) this.dialog = { ...this.dialog, result };
    else {
      this.toast(result.note, result.ok ? "good" : "bad");
      this.closeDialog();
    }
  }

  answer(a: DialogAction) {
    const d = this.dialog, t = this.police.target;
    if (!d || this.screen !== "play") return;
    if (a === "close") {
      if (d.result) this.closeDialog();
    } else if (t && !d.result) {
      if (a === "alcotest") {
        const value = t.dossier.alcohol || (Math.random() < 0.2 ? 0.05 : 0);
        t.tested = true;
        this.dialog = { ...d, alcohol: value };
        this.sound.chime(value > 0.16 ? [400, 400, 400] : [1200], "square", 0.06);
      } else if (a === "exit") this.driverOut(t.ai);
      else this.verdict(a);
    }
    this.push();
  }

  // ——— Simulation ———
  private update(dt: number) {
    this.t += dt;
    const t = this.t;
    const playing = this.screen === "play";
    const { night, wet } = this.env.preset;
    this.hurt -= dt;
    this.shake = Math.max(0, this.shake - dt * 2.2);

    if (!this.onFoot && playing && !this.dialog) {
      const steps = Math.ceil(dt * 120);
      for (let i = 0; i < steps; i++) this.physics(dt / steps);
    } else {
      this.vx = damp(this.vx, 0, 5, dt);
      this.vz = damp(this.vz, 0, 5, dt);
      this.speed = damp(this.speed, 0, 5, dt);
      this.pos.x += this.vx * dt;
      this.pos.z += this.vz * dt;
      this.braking = false;
      this.skid = this.pitch = this.lean = 0;
    }
    if (this.onFoot) this.walk(dt, playing && !this.dialog);
    else if (playing && this.health < 100 && Math.abs(this.speed) < 2 && Math.hypot(this.pos.x - POST.x, this.pos.z - POST.z) < 24) {
      this.health = Math.min(100, this.health + 20 * dt);
      this.toast("Пост ДПС: машину ремонтируют", "good");
    }

    const lift = this.city.onPavement(this.pos.x, this.pos.z) ? 0.15 : 0;
    this.car.root.position.set(this.pos.x, damp(this.car.root.position.y, lift, 18, dt), this.pos.z);
    this.car.root.rotation.y = this.heading;
    this.car.body.rotation.set(this.pitch, 0, this.lean);
    this.car.roll(this.speed, -this.steer, dt);

    const others: Obstacle[] = [{ x: this.pos.x, z: this.pos.z, half: this.car.half, heading: this.heading, v: Math.abs(this.speed) }];
    if (this.onFoot) others.push({ x: this.foot.x, z: this.foot.z, half: 0.5, heading: this.footHeading, v: 0 });
    this.traffic.update(dt, t, others, this.where(), night);
    this.city.update(t);
    if (this.lights && this.siren) this.traffic.clearTheWay(this.pos.x, this.pos.z, this.heading, t);
    if (playing) {
      this.police.update(dt, this.where(), this.lights, this.siren > 0);
      this.checkEnd(dt);
    }
    this.walkPeds(dt);

    if (this.onFoot) {
      this.officer.root.position.set(this.foot.x, this.city.onPavement(this.foot.x, this.foot.z) ? 0.15 : 0, this.foot.z);
      this.officer.root.rotation.y = this.footHeading;
      this.officer.pose = this.dialog ? "talk" : t < this.batonUntil ? "baton" : "stand";
      this.officer.update(dt, this.footSpeed, t);
    }
    this.driver?.update(dt, 0, t);

    this.car.lightbar!.update(this.lights, this.style, t, night);
    this.car.setLamps(night, this.braking, false, false, t, this.lights);
    this.updateMarkers();
    this.updateCamera(dt);
    this.env.update(dt, t, this.camera, this.onFoot ? this.foot : this.pos);
    this.mic.update(dt);
    this.sound.update(playing, this.onFoot ? 0 : this.speed, playing && !this.onFoot ? this.input.forward : 0, this.skid, wet > 0, this.mic.held);
    this.leds.forEach((el, i) => el && (el.style.opacity = String(0.16 + this.car.lightbar!.levels[i] * 0.84)));
  }

  private checkEnd(dt: number) {
    if (this.health <= 0) return this.fail("Патрульная машина разбита");
    if (this.police.escaped >= 3) return this.fail("Упущено три нарушителя");
    if (this.police.done < this.police.quota || this.police.target || this.dialog) {
      this.endTimer = 0;
      return;
    }
    this.endTimer += dt;
    if (this.endTimer < 2) return;
    this.screen = "summary";
    this.sgu.silence();
    this.mic.close();
    this.saveBest();
    this.sound.chime([523, 659, 784, 1047]);
    this.push();
  }

  private physics(h: number) {
    const gas = this.input.forward, brake = this.input.back, hand = this.input.handbrake, turn = this.input.x;
    let fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const before = this.vx * fx + this.vz * fz;
    const side = this.vx * -fz + this.vz * fx;
    let vf = before;
    const power = 0.55 + 0.45 * (this.health / 100);
    if (gas > 0) vf += (vf < -0.5 ? 15 : 9.5 * power * Math.max(0, 1 - (vf / 52) ** 2)) * gas * h;
    if (brake > 0) vf = vf > 0.6 ? vf - 18 * brake * h : Math.max(-11, vf - 5.5 * brake * h);
    if (!gas && !brake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), (0.9 + Math.abs(vf) * 0.035) * h);
    if (hand) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 6.5 * h);
    const v = Math.abs(vf);
    this.steer = damp(this.steer, turn * (0.6 / (1 + v / 14)), turn ? 8 : 12, h);
    const cap = (hand ? 20 : 14) / Math.max(v, 7);
    const yaw = clamp(-(vf / 2.65) * Math.tan(this.steer), -cap, cap) * (hand ? 1.3 : 1);
    // Momentum keeps the old direction, then tyre grip drags it round (less on the handbrake)
    const wx = fx * vf - fz * side, wz = fz * vf + fx * side;
    this.heading += yaw * h;
    fx = Math.sin(this.heading);
    fz = Math.cos(this.heading);
    const a = wx * fx + wz * fz;
    const b = (wx * -fz + wz * fx) * Math.exp(-(hand ? 1.7 : 10) * h);
    this.vx = fx * a - fz * b;
    this.vz = fz * a + fx * b;
    this.pos.x += this.vx * h;
    this.pos.z += this.vz * h;
    this.speed = a;
    this.skid = Math.max(0, Math.abs(b) - 1.6);
    this.braking = (brake > 0 && a > 0.5) || hand;
    this.pitch = damp(this.pitch, clamp((-(a - before) / h) * 0.0022, -0.035, 0.035), 7, h);
    this.lean = damp(this.lean, clamp(yaw * a * 0.0032, -0.045, 0.045), 6, h);
    this.collide();
  }

  private collide() {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    for (const off of [1.35, 0, -1.35]) {
      const x = this.pos.x + fx * off, z = this.pos.z + fz * off;
      for (const box of this.city.colliders.near(x, z, 1)) {
        const p = pushOut(box, x, z, 0.95);
        if (!p) continue;
        this.pos.x += p.nx * p.depth;
        this.pos.z += p.nz * p.depth;
        const impact = -(this.vx * p.nx + this.vz * p.nz);
        if (impact > 0) {
          this.vx += p.nx * impact * 1.2;
          this.vz += p.nz * impact * 1.2;
          this.hit(impact);
        }
        break;
      }
    }
    for (const ai of this.traffic.cars) this.collideCar(ai);
    if (this.pos.x < LIMIT.minX + 1.5 || this.pos.x > LIMIT.maxX - 1.5) {
      this.pos.x = clamp(this.pos.x, LIMIT.minX + 1.5, LIMIT.maxX - 1.5);
      this.vx *= -0.25;
    }
    if (this.pos.z < LIMIT.minZ + 1.5 || this.pos.z > LIMIT.maxZ - 1.5) {
      this.pos.z = clamp(this.pos.z, LIMIT.minZ + 1.5, LIMIT.maxZ - 1.5);
      this.vz *= -0.25;
    }
  }

  private collideCar(ai: AiCar) {
    if (Math.abs(ai.x - this.pos.x) > 7 || Math.abs(ai.z - this.pos.z) > 7) return;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const ax = Math.sin(ai.heading), az = Math.cos(ai.heading), reach = ai.car.half - 0.9;
    for (const mine of [1.35, 0, -1.35])
      for (const theirs of [reach, 0, -reach]) {
        const dx = this.pos.x + fx * mine - (ai.x + ax * theirs), dz = this.pos.z + fz * mine - (ai.z + az * theirs);
        const d = Math.hypot(dx, dz);
        if (d >= 1.84 || d < 0.01) continue;
        const nx = dx / d, nz = dz / d, depth = 1.84 - d;
        this.pos.x += nx * depth * 0.65;
        this.pos.z += nz * depth * 0.65;
        const impact = -((this.vx - ax * ai.v) * nx + (this.vz - az * ai.v) * nz);
        if (impact > 0) {
          this.vx += nx * impact * 0.7;
          this.vz += nz * impact * 0.7;
          ai.bump(-nx, -nz, impact * 0.6);
          this.police.rammed(ai, impact);
          this.hit(impact * 0.75);
        } else ai.bump(-nx, -nz, depth * 1.2);
        return;
      }
  }

  private hit(impact: number) {
    if (this.hurt > 0 || impact < 2.5) return;
    this.hurt = 0.35;
    this.sound.crash(impact);
    this.shake = Math.min(1, impact / 16);
    if (impact > 5) this.health = Math.max(0, this.health - (impact - 5) * 1.7);
  }

  private walk(dt: number, control: boolean) {
    let speed = 0;
    if (control) {
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      const ahead = this.input.forward - this.input.back, side = this.input.x;
      const mx = fx * ahead - fz * side, mz = fz * ahead + fx * side;
      const len = Math.hypot(mx, mz);
      if (len > 0.12) {
        speed = (this.input.run ? 6 : 3.1) * Math.min(1, len);
        this.footHeading = dampAngle(this.footHeading, Math.atan2(mx, mz), 12, dt);
        this.foot.x += (mx / len) * speed * dt;
        this.foot.z += (mz / len) * speed * dt;
        this.batonUntil = 0;
      }
      for (const box of this.city.colliders.near(this.foot.x, this.foot.z, 0.5)) {
        const p = pushOut(box, this.foot.x, this.foot.z, 0.34);
        if (p) {
          this.foot.x += p.nx * p.depth;
          this.foot.z += p.nz * p.depth;
        }
      }
      const cars = [{ x: this.pos.x, z: this.pos.z, heading: this.heading, half: this.car.half }, ...this.traffic.cars.map((c) => ({ x: c.x, z: c.z, heading: c.heading, half: c.car.half }))];
      for (const c of cars) {
        if (Math.abs(c.x - this.foot.x) > 5 || Math.abs(c.z - this.foot.z) > 5) continue;
        for (const off of [c.half - 0.9, 0, 0.9 - c.half]) {
          const dx = this.foot.x - c.x - Math.sin(c.heading) * off, dz = this.foot.z - c.z - Math.cos(c.heading) * off;
          const d = Math.hypot(dx, dz);
          if (d < 1.24 && d > 0.01) {
            this.foot.x += (dx / d) * (1.24 - d);
            this.foot.z += (dz / d) * (1.24 - d);
          }
        }
      }
      this.foot.x = clamp(this.foot.x, LIMIT.minX + 0.4, LIMIT.maxX - 0.4);
      this.foot.z = clamp(this.foot.z, LIMIT.minZ + 0.4, LIMIT.maxZ - 0.4);
    }
    this.footSpeed = speed;
  }

  private walkPeds(dt: number) {
    const me = this.where();
    for (const p of this.peds) {
      p.s += p.dir * p.speed * (p.fright > 0 ? 2.8 : 1) * dt;
      const at = pavementPath(p.i, p.j, p.s);
      const x = at.x + p.ox, z = at.z + p.oz;
      const dx = x - this.pos.x, dz = z - this.pos.z, d = Math.hypot(dx, dz);
      // People jump clear of a car on the pavement
      if (d < 5.5 && Math.abs(this.speed) > 4) p.fright = 1.5;
      if (p.fright > 0) {
        p.fright -= dt;
        if (d < 4.5 && d > 0.01) {
          p.ox += (dx / d) * 8 * dt;
          p.oz += (dz / d) * 8 * dt;
        }
      } else {
        p.ox = damp(p.ox, 0, 0.6, dt);
        p.oz = damp(p.oz, 0, 0.6, dt);
      }
      const far = Math.hypot(x - me.x, z - me.z);
      if (far > 150) this.respawn(p, me.x, me.z);
      p.body.root.visible = far < 85;
      if (!p.body.root.visible) continue;
      p.body.root.position.set(x, 0.15, z);
      p.body.root.rotation.y = at.heading + (p.dir > 0 ? 0 : Math.PI);
      p.body.update(dt, p.speed * (p.fright > 0 ? 2.6 : 1), this.t);
    }
  }

  private updateMarkers() {
    const t = this.police.target;
    this.marker.visible = !!t && !this.dialog;
    this.ring.visible = !!t && t.phase === "stopped" && !this.dialog;
    if (!t) return;
    const s = clamp(this.camera.position.distanceTo(t.ai.pos) / 30, 0.5, 3);
    this.marker.position.set(t.ai.x, SPECS[t.ai.car.type].cabin.roof + 0.9 + s * 0.4 + Math.sin(this.t * 3.4) * 0.14, t.ai.z);
    this.marker.rotation.y = this.t * 2.2;
    this.marker.scale.setScalar(s);
    this.marker.material.color.setHex(t.phase === "fleeing" ? 0xff3524 : 0xffc400);
    if (this.ring.visible) this.ring.position.copy(this.windowOf(t.ai)).y = 0.05;
  }

  private updateCamera(dt: number) {
    const cam = this.camera, w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    const tall = w / h < 0.85;
    const look = this.input.look();
    if (look.x || look.y) this.idle = 0;
    else this.idle += dt;
    this.yaw -= look.x * 0.0055;
    this.tilt = clamp(this.tilt + look.y * 0.0035, -0.04, 1.05);

    const target = new THREE.Vector3(), eye = new THREE.Vector3();
    const orbit = (dist: number) => eye.set(target.x - Math.sin(this.yaw) * Math.cos(this.tilt) * dist, target.y + Math.sin(this.tilt) * dist, target.z - Math.cos(this.yaw) * Math.cos(this.tilt) * dist);
    let fov = 60, ahead = 0;
    cam.clearViewOffset();
    if (this.dialog && this.talkingTo) {
      // Over the officer's shoulder, leaving room for the paperwork
      const ai = this.talkingTo, win = this.windowOf(ai);
      const ox = Math.cos(ai.heading), oz = -Math.sin(ai.heading), fx = Math.sin(ai.heading), fz = Math.cos(ai.heading);
      target.set(win.x - ox * 0.4 - fx * 0.1, 1.25, win.z - oz * 0.4 - fz * 0.1);
      eye.set(win.x + ox * 1.5 + fx * 2.6, 1.95, win.z + oz * 1.5 + fz * 2.6);
      fov = tall ? 58 : 46;
      cam.setViewOffset(w, h, tall ? 0 : w * 0.2, tall ? h * 0.3 : 0, w, h);
    } else if (this.onFoot) {
      target.set(this.foot.x - Math.cos(this.yaw) * 0.45, 1.65, this.foot.z + Math.sin(this.yaw) * 0.45);
      orbit(tall ? 4.4 : 3.5);
      fov = 58;
      ahead = 1.5;
    } else {
      const v = Math.abs(this.speed);
      if (this.idle > 1.5) {
        this.yaw = dampAngle(this.yaw, this.heading, clamp(v * 0.3, 1.2, 4), dt);
        this.tilt = damp(this.tilt, 0.2, 1.6, dt);
      }
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      if (this.view === 2) {
        eye.set(this.pos.x + fx * 0.62, this.car.root.position.y + 1.62, this.pos.z + fz * 0.62);
        target.set(eye.x + Math.sin(this.yaw) * 10, eye.y - Math.sin(this.tilt - 0.14) * 10, eye.z + Math.cos(this.yaw) * 10);
        fov = 68 + v * 0.2;
      } else {
        target.set(this.pos.x + fx * 0.4, tall ? 2 : 1.4, this.pos.z + fz * 0.4);
        orbit((this.view ? 10.5 : 6.5) * (tall ? 1.3 : 1) * (1 + v * 0.0025));
        fov = 60 + Math.min(17, v * 0.34);
        ahead = 2.5;
      }
    }

    // Pull the camera in when a wall is in the way
    let free = 1;
    if (this.view !== 2 || this.onFoot)
      for (let k = 1; k <= 14; k++) {
        const x = lerp(target.x, eye.x, k / 14), z = lerp(target.z, eye.z, k / 14);
        if (this.city.colliders.near(x, z, 0.4).some((b) => b.x1 - b.x0 > 1.5 && b.z1 - b.z0 > 1.5 && x > b.x0 - 0.35 && x < b.x1 + 0.35 && z > b.z0 - 0.35 && z < b.z1 + 0.35)) {
          free = (k - 1) / 14;
          break;
        }
      }
    this.pull = free < this.pull ? free : damp(this.pull, free, 3, dt);
    if (this.view !== 2 || this.onFoot) eye.lerpVectors(target, eye, Math.max(0.18, this.pull));
    const s = this.shake * this.shake * 0.3;
    eye.x += rand(-s, s);
    eye.y = Math.max(0.5, eye.y + rand(-s, s));
    cam.position.copy(eye);
    // Looking a little low keeps the car above the subtitles
    if (!this.dialog && !this.onFoot && this.view !== 2) target.y -= tall ? 0.9 : 0.6;
    target.x += Math.sin(this.yaw) * ahead;
    target.z += Math.cos(this.yaw) * ahead;
    cam.lookAt(target);
    cam.fov = damp(cam.fov, fov + (tall ? 9 : 0), 6, dt);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  }

  private drawMap(dt: number) {
    const cv = this.radar;
    if (!cv) return;
    const me = this.where(), t = this.police.target;
    const blips: Blip[] = [{ x: POST.x, z: POST.z, color: "#3b8cff", square: true }];
    if (t) blips.push({ x: t.ai.x, z: t.ai.z, color: t.phase === "fleeing" ? "#ff3b2f" : "#ffc400", area: t.phase === "fleeing" ? 20 : undefined });
    if (this.onFoot) blips.push({ x: this.pos.x, z: this.pos.z, color: "#7fd6ff", square: true });
    this.radarZoom = damp(this.radarZoom, Math.abs(this.speed) > 22 ? 0.95 : 1.4, 2, dt);
    const zoom = this.bigMap ? Math.min(cv.clientWidth / 650, cv.clientHeight / 640) : this.radarZoom * clamp(cv.clientWidth / 230, 0.6, 1.2);
    drawRadar(cv, this.streets, { x: me.x, z: me.z, heading: me.heading }, this.yaw, blips, zoom, this.bigMap);
  }

  // ——— Interface ———
  private objective() {
    const p = this.police, t = p.target;
    if (!t) {
      if (p.done >= p.quota) return "Смена выполнена!";
      if (this.onFoot) return this.touch ? "Вернитесь в *машину*" : "Вернитесь в *машину* (*F*)";
      return this.touch ? "Патрулируйте город. Ждите *ориентировку*" : "Патрулируйте город. Ждите *ориентировку* или проверяйте номера (*E*)";
    }
    const d = Math.hypot(t.ai.x - this.pos.x, t.ai.z - this.pos.z);
    if (t.phase === "suspect") {
      if (d > 55) return `Найдите нарушителя: *${carLabel(t.ai)}*. Он отмечен на радаре`;
      return this.touch ? "Включите *маячки*, держите *тангенту* и скажите: «Прижмитесь к обочине»" : "Включите маячки (*Q*), держите *V* и скажите: «Прижмитесь к обочине»";
    }
    if (t.phase === "fleeing") return `*${carLabel(t.ai)}* уходит! Держитесь рядом с сиреной и повторяйте требование`;
    if (t.phase === "stopping") return "Водитель принимает вправо. Встаньте *позади* него";
    if (!this.onFoot) return this.touch ? "Выйдите из *машины*" : "Выйдите из машины (*F*)";
    return this.touch ? "Подойдите к *окну водителя* и проверьте документы" : "Подойдите к *окну водителя* и нажмите *E*";
  }

  private radarReadout(): Hud["radar"] {
    const t = this.police.target, me = this.where();
    const read = (ai: AiCar, plate: string, target: boolean, nerve: number | null) => {
      const speed = Math.round(ai.v * 3.6);
      return { title: carLabel(ai), plate, speed, distance: Math.round(Math.hypot(ai.x - me.x, ai.z - me.z)), over: speed > 60, nerve, target };
    };
    if (t) {
      if (Math.hypot(t.ai.x - me.x, t.ai.z - me.z) > 110) return null;
      return read(t.ai, t.dossier.violation === "noplate" ? "без номеров" : t.dossier.plate, true, t.phase === "fleeing" ? t.nerve : null);
    }
    if (this.onFoot) return null;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let best: AiCar | null = null, near = 45;
    for (const ai of this.traffic.cars) {
      const dx = ai.x - this.pos.x, dz = ai.z - this.pos.z;
      const d = dx * fx + dz * fz;
      if (d > 3 && d < near && Math.abs(dx * -fz + dz * fx) < 8) {
        near = d;
        best = ai;
      }
    }
    return best ? read(best, best.car.plate, false, null) : null;
  }

  private push() {
    if (this.dead || !this.police) return;
    const p = this.police, t = p.target;
    const nearWindow = this.onFoot && t?.phase === "stopped" && this.foot.distanceTo(this.windowOf(t.ai)) < 2.6;
    const me = this.where();
    this.emit({
      screen: this.screen,
      money: this.money, best: this.best,
      shift: this.shift, rank: this.rank, done: p.done, quota: p.quota, escaped: p.escaped, correct: p.correct,
      health: this.health, speed: Math.round(Math.abs(this.speed) * 3.6), onFoot: this.onFoot, street: streetName(me.x, me.z),
      lights: this.lights, style: this.style, siren: this.siren,
      mic: this.mic.state, talking: this.mic.held, level: this.mic.level,
      transcript: this.mic.held ? this.mic.transcript : this.t < this.subtitleUntil ? this.subtitle : "",
      stars: t ? VIOLATIONS[t.dossier.violation].stars : 0,
      objective: this.objective(),
      context: this.onFoot ? (nearWindow ? "Проверить документы" : "Жезл: остановить") : "Пробить номер",
      door: this.onFoot ? (this.foot.distanceTo(this.pos) < 3.8 ? "Сесть в машину" : null) : Math.abs(this.speed) < 2 ? "Выйти из машины" : null,
      radar: this.radarReadout(),
      card: this.card && this.t < this.card.until ? this.card : null,
      dialog: this.dialog,
      toasts: this.toasts.filter((x) => x.until > this.t),
      radio: this.radio && this.t < this.radio.until ? this.radio : null,
      time: this.env.index, bigMap: this.bigMap, failReason: this.failReason,
    });
  }

  // ——— Loop ———
  private frame = (now: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.frame);
    const raw = (now - this.last) / 1000;
    this.last = now;
    if (this.screen === "menu" || this.screen === "pause") return;
    const dt = clamp(raw, 0.001, 0.05);
    this.update(dt);
    this.composer.render();
    this.drawMap(dt);
    this.hudClock += dt;
    if (this.hudClock > 0.1) {
      this.hudClock = 0;
      this.push();
    }
    this.adapt(raw);
  };

  /** Trade resolution, bloom and shadows for frame rate on slower devices. */
  private adapt(raw: number) {
    if (raw > 0.5 || this.tier >= 3 || this.screen !== "play") return;
    this.frames++;
    this.slow += raw;
    if (this.frames < 90) return;
    const avg = this.slow / this.frames;
    this.frames = this.slow = 0;
    if (avg < 0.029) return;
    this.tier++;
    if (this.tier === 2) this.bloom.enabled = false;
    if (this.tier === 3) this.env.shadows = false;
    this.resize();
  }

  private resize() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    const pr = Math.min(window.devicePixelRatio || 1, [this.touch ? 1.3 : 1.6, 1.1, 0.9, 0.7][this.tier]);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.screen === "pause" || this.screen === "menu") this.composer.render();
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.input.dispose();
    this.mic.dispose();
    this.sgu.silence();
    this.sound.dispose();
    this.env.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
