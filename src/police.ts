import { streetName } from "./city";
import type { AiCar, Traffic } from "./traffic";
import { clamp, pick, rand } from "./util";
import { SPECS, type CarType } from "./vehicle";

export type Violation = "speed" | "redlight" | "drunk" | "noplate" | "insurance" | "nodocs" | "stolen" | "wanted" | "clean";
export type Verdict = "warn" | "fine" | "arrest" | "release";

export const VIOLATIONS: Record<Violation, { title: string; stars: number; flee: number; right: Verdict; fine: number; excuses: string[] }> = {
  speed: { title: "Превышение скорости", stars: 1, flee: 0.18, right: "fine", fine: 750, excuses: ["Командир, да я всего чуть-чуть! Раки стынут!", "Дорога же пустая, начальник.", "Жена рожает! …второй раз за месяц."] },
  redlight: { title: "Проезд на красный", stars: 1, flee: 0.16, right: "fine", fine: 1500, excuses: ["Там жёлтый был, мамой клянусь!", "Я проскочил, пока он думал.", "Светофор моргнул первым."] },
  noplate: { title: "Езда без номеров", stars: 2, flee: 0.36, right: "fine", fine: 5000, excuses: ["Номера в багажнике, с мойки еду.", "Открутили хулиганы, честное слово!"] },
  insurance: { title: "Нет полиса ОСАГО", stars: 1, flee: 0.12, right: "fine", fine: 800, excuses: ["Страховку завтра оформлю, прямо с утра.", "Она была. В прошлом году."] },
  nodocs: { title: "Нет водительских прав при себе", stars: 1, flee: 0.15, right: "fine", fine: 500, excuses: ["Права дома, на холодильнике.", "Кот съел. Почти весь документ."] },
  drunk: { title: "Нетрезвый за рулём", stars: 3, flee: 0.55, right: "arrest", fine: 45000, excuses: ["Я только кваса выпил. Два литра.", "Это не я пахну, это освежитель.", "Ин-спек-тор… вы такой красивый."] },
  stolen: { title: "Угнанный автомобиль", stars: 4, flee: 0.85, right: "arrest", fine: 0, excuses: ["Это машина друга… как его… Серёги!", "Нашёл вот, везу сдавать в полицию."] },
  wanted: { title: "Водитель в федеральном розыске", stars: 5, flee: 0.94, right: "arrest", fine: 0, excuses: ["Вы меня с кем-то путаете, я Петя.", "Я ничего не делал. Сегодня."] },
  clean: { title: "Нарушений нет", stars: 0, flee: 0, right: "release", fine: 0, excuses: ["Здравствуйте! Что-то случилось?", "Всё в порядке, инспектор? Вот документы."] },
};

export const RANKS = ["Сержант", "Старший сержант", "Лейтенант", "Старший лейтенант", "Капитан", "Майор"];

const FEMININE: CarType[] = ["vesta", "priora", "niva", "gazel"];
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function carLabel(ai: AiCar) {
  const c = ai.colorName;
  const colour = FEMININE.includes(ai.car.type) ? c.slice(0, -2) + (c.endsWith("ий") ? "яя" : "ая") : c;
  return `${colour} ${SPECS[ai.car.type].name}`;
}

const NAMES = ["Петренко С. В.", "Ковалёв А. И.", "Савченко Д. О.", "Григорян А. В.", "Бондаренко Н. П.", "Лысенко В. А.", "Мельник П. Ю.", "Козлов Р. Е.", "Аветисян Г. К.", "Шевченко О. Л."];

export interface Dossier { driver: string; violation: Violation; excuse: string; alcohol: number; plate: string }

export interface Target {
  ai: AiCar;
  dossier: Dossier;
  phase: "suspect" | "fleeing" | "stopping" | "stopped";
  nerve: number;
  lost: number;
  cooldown: number;
  /** Seconds spent running. */
  ran: number;
  fled: boolean;
  tested: boolean;
}

export interface Where { x: number; z: number; heading: number }

export interface PoliceEvents {
  radio(text: string): void;
  toast(text: string, kind: "good" | "bad" | "info"): void;
}

export type OrderKind = "voice" | "quack" | "baton";

export class Police {
  target: Target | null = null;
  shift = 1;
  quota = 2;
  done = 0;
  escaped = 0;
  correct = 0;
  private wait = 4;
  /** A dispatched offender parked for later while the officer deals with another car. */
  private pending: Target | null = null;
  private files = new Map<AiCar, Dossier>();
  private abandoned: AiCar[] = [];

  constructor(private traffic: Traffic, private events: PoliceEvents) {}

  startShift(n: number) {
    this.reset();
    this.shift = n;
    this.quota = Math.min(1 + n, 7);
    this.done = this.escaped = this.correct = 0;
    this.wait = 3.5;
  }

  reset() {
    if (this.target) this.free(this.target.ai);
    if (this.pending) this.free(this.pending.ai);
    this.target = this.pending = null;
    this.abandoned.forEach((a) => this.free(a));
    this.abandoned = [];
    this.files.clear();
  }

  private free(ai: AiCar) {
    ai.suspect = false;
    ai.mode = "drive";
    ai.halt = undefined;
    ai.ignoreLights = ai.drunk = ai.hazard = false;
    ai.cruise = rand(9.5, 13);
    ai.car.occupied = true;
    ai.car.platesVisible = true;
    this.files.delete(ai);
  }

  private pool(): Violation[] {
    const list: Violation[] = ["speed", "speed", "redlight", "noplate"];
    if (this.shift >= 2) list.push("drunk", "insurance", "drunk");
    if (this.shift >= 3) list.push("stolen", "wanted", "stolen");
    return list;
  }

  private file(ai: AiCar, violation: Violation): Dossier {
    return { driver: pick(NAMES), violation, excuse: pick(VIOLATIONS[violation].excuses), alcohol: violation === "drunk" ? rand(0.45, 2.2) : 0, plate: ai.car.plate };
  }

  /** What a routine check would find. A few ordinary drivers have something to hide. */
  private dossier(ai: AiCar) {
    let d = this.files.get(ai);
    if (!d) {
      const hidden: Violation[] = this.shift >= 3 ? ["insurance", "nodocs", "wanted", "stolen"] : ["insurance", "nodocs"];
      this.files.set(ai, (d = this.file(ai, Math.random() < 0.16 ? pick(hidden) : "clean")));
    }
    return d;
  }

  private make(ai: AiCar, dossier: Dossier) {
    if (this.pending?.ai === ai) {
      const back = this.pending;
      this.pending = null;
      if (this.target) this.free(this.target.ai);
      return (this.target = back);
    }
    if (this.target && this.target.ai !== ai) {
      if (!this.pending && this.target.dossier.violation !== "clean") this.pending = this.target;
      else this.free(this.target.ai);
    }
    ai.suspect = true;
    this.files.set(ai, dossier);
    this.target = { ai, dossier, phase: "suspect", nerve: 1, lost: 0, cooldown: 0, ran: 0, fled: false, tested: false };
    return this.target;
  }

  private dispatch(me: Where) {
    const spare = this.traffic.cars.filter((c) => !c.suspect);
    let ai = spare.find((c) => {
      const d = Math.hypot(c.x - me.x, c.z - me.z);
      return d > 80 && d < 190;
    });
    if (!ai) {
      ai = pick(spare);
      this.traffic.place(ai, me, 100, 180);
    }
    const v = this.shift === 1 && this.done === 0 ? "speed" : pick(this.pool());
    const t = this.make(ai, this.file(ai, v));
    ai.cruise = v === "speed" ? 17 + Math.min(this.shift, 5) : v === "drunk" ? 9 : rand(11.5, 14);
    ai.ignoreLights = v === "speed" || v === "redlight";
    ai.drunk = v === "drunk";
    ai.car.platesVisible = v !== "noplate";
    const plate = v === "noplate" ? "без номеров" : `номер ${t.dossier.plate}`;
    this.events.radio(`Всем постам! ${capital(carLabel(ai))}, ${plate}. ${VIOLATIONS[v].title}. Район: ${streetName(ai.x, ai.z)}.`);
  }

  /** The car a loudspeaker command is aimed at: the suspect if ahead, otherwise whoever is in front. */
  private listener(me: Where, reach: number) {
    const fx = Math.sin(me.heading), fz = Math.cos(me.heading);
    const look = (ai: AiCar) => {
      const dx = ai.x - me.x, dz = ai.z - me.z;
      return { d: Math.hypot(dx, dz), ahead: dx * fx + dz * fz, side: Math.abs(dx * -fz + dz * fx) };
    };
    if (this.target) {
      const l = look(this.target.ai);
      if (this.target.phase !== "suspect" || l.d < 14 || (l.d < reach && l.ahead > l.d * 0.4)) return this.target.ai;
    }
    let best: AiCar | undefined, score = Infinity;
    for (const ai of this.traffic.cars) {
      const l = look(ai);
      if (ai.suspect || l.ahead < -3 || l.ahead > 32 || l.side > 7 || Math.cos(ai.heading - me.heading) < 0.3) continue;
      if (l.ahead + l.side * 3 < score) {
        score = l.ahead + l.side * 3;
        best = ai;
      }
    }
    return best;
  }

  /** The baton stops whoever is driving towards the officer. */
  private approaching(me: Where) {
    let best: AiCar | undefined, near = 45;
    for (const ai of this.traffic.cars) {
      const dx = me.x - ai.x, dz = me.z - ai.z, d = Math.hypot(dx, dz);
      const fx = Math.sin(ai.heading), fz = Math.cos(ai.heading);
      const ahead = dx * fx + dz * fz, side = Math.abs(dx * -fz + dz * fx);
      if (ahead < 9 || side > 11 || d >= near) continue;
      near = d;
      best = ai;
    }
    return best;
  }

  order(me: Where, lights: boolean, siren: boolean, kind: OrderKind) {
    const busy = this.target && this.target.phase !== "suspect";
    if (kind === "baton" && busy) return this.events.toast("Сначала закончите с остановленной машиной", "info");
    const ai = kind === "baton" ? this.approaching(me) : this.listener(me, 60);
    if (busy && ai && Math.hypot(ai.x - me.x, ai.z - me.z) > 65) return this.events.toast("Нарушитель вас не слышит. Догоняйте!", "info");
    // A bare quack means something only to the car already being chased
    if (kind === "quack" && (!ai || this.target?.ai !== ai)) return;
    if (!ai) return this.events.toast(kind === "baton" ? "Подходящих машин рядом нет" : "Впереди никого. Подъедьте ближе к нарушителю", "info");
    let t = this.target?.ai === ai ? this.target : this.pending?.ai === ai ? this.make(ai, this.pending.dossier) : null;
    if (t && (t.phase === "stopping" || t.phase === "stopped")) return;
    if (t?.phase === "fleeing") {
      if (t.cooldown > 0) return;
      t.cooldown = 5;
      t.nerve = Math.max(0, t.nerve - (kind === "quack" ? 0.04 : 0.12) * (siren ? 1.2 : 1) * (lights ? 1 : 0.6));
      this.events.toast("Водитель занервничал. Держитесь рядом!", "info");
      return;
    }
    if (kind === "quack" && !lights) return this.events.toast("Крякнули без маячков: водитель не понял. Включите их (Q)", "info");
    t ??= this.make(ai, this.dossier(ai));
    const v = t.dossier.violation;
    const tutorial = this.shift === 1 && this.done === 0;
    const chance = clamp(VIOLATIONS[v].flee * (lights ? 1 : 1.3) * (1 + (this.shift - 1) * 0.07), 0, 0.97);
    ai.cruise = Math.min(ai.cruise, 13);
    ai.drunk = false;
    if (!tutorial && Math.random() < chance) {
      t.phase = "fleeing";
      t.fled = true;
      t.cooldown = 2.5;
      ai.mode = "flee";
      ai.hazard = false;
      ai.fleeSpeed = Math.min(36, 19 + this.shift * 1.8 + VIOLATIONS[v].stars * 1.3);
      this.events.radio(`${capital(carLabel(ai))} не подчиняется требованию! Начинаю преследование!`);
    } else {
      t.phase = "stopping";
      ai.mode = "pullover";
      ai.halt = kind === "baton" ? { x: me.x, z: me.z } : undefined;
      this.events.toast("Водитель принимает вправо", "good");
    }
  }

  /** Nobody gives up in the first few seconds, however loud you are. */
  private cornered(t: Target) {
    return t.nerve <= 0 && t.ran > 14 + this.shift * 2;
  }

  private surrender(t: Target) {
    t.phase = "stopping";
    t.ai.mode = "pullover";
    t.ai.ignoreLights = false;
    this.events.toast("Водитель сдаётся и останавливается!", "good");
  }

  /** Ramming costs the fugitive some nerve. */
  rammed(ai: AiCar, impact: number) {
    const t = this.target;
    if (!t || t.ai !== ai || t.phase !== "fleeing") return;
    t.nerve = Math.max(0, t.nerve - Math.min(0.2, impact * 0.018));
    if (this.cornered(t)) this.surrender(t);
  }

  /** Run the plate of the car in front through the database. */
  scan(me: Where) {
    const ai = this.listener(me, 34);
    if (!ai || Math.hypot(ai.x - me.x, ai.z - me.z) > 34) return null;
    const active = this.target?.ai === ai || this.pending?.ai === ai;
    const d = this.dossier(ai);
    const flag = d.violation === "stolen" ? "ЧИСЛИТСЯ В УГОНЕ" : d.violation === "wanted" ? "ВЛАДЕЛЕЦ В РОЗЫСКЕ" : d.violation === "insurance" ? "НЕТ ПОЛИСА ОСАГО" : d.violation === "noplate" ? "НОМЕР НЕ ЧИТАЕТСЯ" : "";
    if (flag && !active && (!this.target || this.target.phase === "suspect")) {
      this.make(ai, d);
      this.events.radio(`Подтверждаю: ${carLabel(ai)}, ${flag.toLowerCase()}. Остановите водителя.`);
    }
    const wanted = active && d.violation !== "clean" ? `ОРИЕНТИРОВКА: ${VIOLATIONS[d.violation].title.toUpperCase()}` : "";
    return { plate: d.violation === "noplate" ? "— — —" : d.plate, car: carLabel(ai), owner: d.driver, flag: flag || wanted };
  }

  decide(verdict: Verdict) {
    const t = this.target!;
    const v = t.dossier.violation, rule = VIOLATIONS[v];
    const lenient = verdict === "warn" && (v === "speed" || v === "nodocs" || v === "insurance");
    const ok = verdict === rule.right || lenient;
    let reward = ok ? { fine: 2500, arrest: 6000, warn: 1200, release: 700 }[verdict] : -1500;
    let note = ok
      ? { fine: `Постановление выписано: штраф ${rule.fine} ₽`, arrest: "Задержан. Эвакуатор заберёт машину", warn: "Водителю вынесено предупреждение", release: "Счастливого пути!" }[verdict]
      : `Ошибка! Нужно было: ${{ fine: "оштрафовать", arrest: "задержать", release: "отпустить", warn: "предупредить" }[rule.right]}`;
    if (ok && v === "drunk" && !t.tested) {
      reward = 2500;
      note = "Задержан, но без алкотеста протокол слабый";
    }
    if (ok && t.fled) reward += 3000;
    if (ok) this.correct++;
    if (v !== "clean") this.done++;
    if (verdict === "arrest") {
      t.ai.car.occupied = false;
      this.abandoned.push(t.ai);
    } else this.free(t.ai);
    this.next();
    return { ok, reward, note, pursuit: ok && t.fled };
  }

  private lose(t: Target, why: string) {
    this.escaped++;
    this.free(t.ai);
    this.next();
    this.events.toast(why, "bad");
  }

  /** Go back to the offender that was waiting, or wait for a new call. */
  private next() {
    this.target = null;
    this.wait = 6;
    if (!this.pending) return;
    if (this.done < this.quota) {
      this.target = this.pending;
      this.events.radio(`Ориентировка в силе: ${carLabel(this.pending.ai)}.`);
    } else this.free(this.pending.ai);
    this.pending = null;
  }

  update(dt: number, me: Where, lights: boolean, siren: boolean) {
    this.abandoned = this.abandoned.filter((ai) => {
      if (Math.hypot(ai.x - me.x, ai.z - me.z) < 75) return true;
      this.free(ai);
      this.traffic.place(ai, me, 120, 220);
      return false;
    });
    const t = this.target;
    if (!t) {
      this.wait -= dt;
      if (this.wait <= 0 && this.done < this.quota) this.dispatch(me);
      return;
    }
    const d = Math.hypot(t.ai.x - me.x, t.ai.z - me.z);
    t.cooldown -= dt;
    if (t.phase === "fleeing") {
      t.ran += dt;
      const pressure = d < 32 ? (siren ? 0.03 : 0.018) * (lights ? 1.2 : 0.8) : 0;
      t.nerve = clamp(t.nerve - (pressure * dt) / (1 + this.shift * 0.14) + (d > 90 ? 0.015 * dt : 0), 0, 1);
      t.lost = d > 210 ? t.lost + dt : Math.max(0, t.lost - dt * 2);
      if (this.cornered(t)) this.surrender(t);
      else if (t.lost > 9) this.lose(t, "Нарушитель скрылся!");
    } else if (t.phase === "stopping") {
      if (t.ai.mode === "stopped") {
        t.phase = "stopped";
        this.events.toast("Остановился. Выйдите (F) и подойдите к водителю", "good");
      }
    } else if (t.phase === "stopped" && d > 110) this.lose(t, "Вы уехали, и водитель скрылся");
  }
}
