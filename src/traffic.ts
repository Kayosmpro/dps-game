import * as THREE from "three";
import { lightState, NX, NZ, PITCH, roadX, roadZ } from "./city";
import { angleDiff, clamp, damp, dampAngle, pick, rand } from "./util";
import { Car, COLOR_NAMES, randomPlate, type CarType } from "./vehicle";

export const LANES = [1.85, 5.45];
const CURB = 6.3;
const STOP = 15;

export interface Node { i: number; j: number }
interface Vec { x: number; z: number }

const dirOf = (a: Node, b: Node): Vec => ({ x: Math.sign(b.i - a.i), z: Math.sign(b.j - a.j) });
const rightOf = (d: Vec): Vec => ({ x: -d.z, z: d.x });
const same = (a: Node, b: Node) => a.i === b.i && a.j === b.j;

export function neighbours(n: Node) {
  const out: Node[] = [];
  if (n.i > 0) out.push({ i: n.i - 1, j: n.j });
  if (n.i < NX) out.push({ i: n.i + 1, j: n.j });
  if (n.j > 0) out.push({ i: n.i, j: n.j - 1 });
  if (n.j < NZ) out.push({ i: n.i, j: n.j + 1 });
  return out;
}

/** A straight lane between two junctions, or the curve through a junction. */
export interface Segment { turn: boolean; curvy: boolean; len: number; from: Node; to: Node; lane: number; dir: Vec; p0: Vec; p1: Vec; p2: Vec; after?: Segment }

export function laneSegment(a: Node, b: Node, lane: number): Segment {
  const d = dirOf(a, b), r = rightOf(d), off = LANES[lane];
  const p0 = { x: roadX(a.i) + d.x * STOP + r.x * off, z: roadZ(a.j) + d.z * STOP + r.z * off };
  const p2 = { x: roadX(b.i) - d.x * STOP + r.x * off, z: roadZ(b.j) - d.z * STOP + r.z * off };
  return { turn: false, curvy: false, len: PITCH - STOP * 2, from: a, to: b, lane, dir: d, p0, p1: p0, p2 };
}

function turnSegment(inc: Segment, c: Node): Segment {
  const b = inc.to, d1 = inc.dir, d2 = dirOf(b, c);
  const cross = d1.x * d2.z - d1.z * d2.x;
  const after = laneSegment(b, c, cross > 0 ? 1 : cross < 0 ? 0 : inc.lane);
  const r1 = rightOf(d1), r2 = rightOf(d2), o1 = LANES[inc.lane], o2 = LANES[after.lane];
  const p0 = inc.p2, p2 = after.p0;
  const p1 = cross ? { x: roadX(b.i) + r1.x * o1 + r2.x * o2, z: roadZ(b.j) + r1.z * o1 + r2.z * o2 } : { x: (p0.x + p2.x) / 2, z: (p0.z + p2.z) / 2 };
  const seg: Segment = { turn: true, curvy: cross !== 0, len: 0, from: inc.from, to: b, lane: after.lane, dir: d2, p0, p1, p2, after };
  let px = p0.x, pz = p0.z;
  for (let k = 1; k <= 14; k++) {
    const q = point(seg, k / 14);
    seg.len += Math.hypot(q.x - px, q.z - pz);
    px = q.x;
    pz = q.z;
  }
  return seg;
}

function point(s: Segment, t: number): Vec {
  if (!s.turn) return { x: s.p0.x + (s.p2.x - s.p0.x) * t, z: s.p0.z + (s.p2.z - s.p0.z) * t };
  const u = 1 - t;
  return { x: u * u * s.p0.x + 2 * u * t * s.p1.x + t * t * s.p2.x, z: u * u * s.p0.z + 2 * u * t * s.p1.z + t * t * s.p2.z };
}

function tangent(s: Segment, t: number): Vec {
  if (!s.turn) return s.dir;
  const x = (1 - t) * (s.p1.x - s.p0.x) + t * (s.p2.x - s.p1.x), z = (1 - t) * (s.p1.z - s.p0.z) + t * (s.p2.z - s.p1.z);
  const l = Math.hypot(x, z) || 1;
  return { x: x / l, z: z / l };
}

export interface Obstacle { x: number; z: number; half: number; heading: number; v: number; ai?: AiCar }

export type Mode = "drive" | "pullover" | "stopped" | "flee";

export class AiCar {
  seg!: Segment;
  s = 0;
  next!: Node;
  v = 0;
  cruise = rand(9.5, 13);
  mode: Mode = "drive";
  offset = 0;
  offsetTarget = 0;
  heading = 0;
  readonly pos = new THREE.Vector3();
  /** Police business: kept out of respawning. */
  suspect = false;
  ignoreLights = false;
  drunk = false;
  fleeSpeed = 26;
  hazard = false;
  braking = false;
  /** Where an officer is waving the car down. */
  halt?: Vec;
  yieldUntil = 0;
  private ghost = 0;
  private stuck = 0;
  private kx = 0;
  private kz = 0;
  private vkx = 0;
  private vkz = 0;
  private seed = Math.random() * 10;

  constructor(readonly car: Car, readonly colorName: string) {}

  get x() { return this.pos.x; }
  get z() { return this.pos.z; }

  setRoute(a: Node, b: Node, lane: number, s: number) {
    this.seg = laneSegment(a, b, lane);
    this.s = s;
    this.next = this.chooseNext(a, b);
    this.offset = this.offsetTarget = this.kx = this.kz = this.vkx = this.vkz = 0;
    this.mode = "drive";
    this.v = this.cruise * 0.7;
    const p = point(this.seg, s / this.seg.len);
    this.pos.set(p.x, 0, p.z);
    this.heading = Math.atan2(this.seg.dir.x, this.seg.dir.z);
    this.car.root.position.copy(this.pos);
    this.car.root.rotation.y = this.heading;
  }

  chooseNext(a: Node, b: Node, away?: Vec): Node {
    const options = neighbours(b).filter((n) => !same(n, a));
    if (!options.length) return a;
    if (away) {
      const score = (n: Node) => Math.hypot(roadX(n.i) - away.x, roadZ(n.j) - away.z) + rand(0, 110);
      return options.map((n) => [score(n), n] as const).sort((p, q) => q[0] - p[0])[0][1];
    }
    const d = dirOf(a, b);
    const straight = options.find((n) => same(n, { i: b.i + d.x, j: b.j + d.z }));
    return straight && Math.random() < 0.6 ? straight : pick(options);
  }

  bump(nx: number, nz: number, force: number) {
    this.vkx += nx * force;
    this.vkz += nz * force;
    this.v *= 0.72;
  }

  update(dt: number, t: number, obstacles: Obstacle[], player: Vec) {
    const seg = this.seg;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const flee = this.mode === "flee";
    let target = flee ? this.fleeSpeed : this.cruise;
    let accel = flee ? 7.5 : 2.8, brake = flee ? 13 : 9;
    let waiting = false;
    const remaining = seg.len - this.s;
    const laneOff = LANES[seg.lane];

    if (this.mode === "drive") {
      if (this.drunk) {
        this.offsetTarget = Math.sin(t * 1.25 + this.seed) * 1.45;
        target *= 0.8 + 0.35 * Math.sin(t * 0.7 + this.seed);
      } else this.offsetTarget = 0;
      if (t < this.yieldUntil) {
        this.offsetTarget = CURB - laneOff;
        target = Math.min(target, 4);
      }
      if (!this.ignoreLights && !seg.turn) {
        const state = lightState(seg.dir.x ? 1 : 0, t);
        if (state === "r" || (state === "y" && remaining > 6)) {
          target = Math.min(target, Math.sqrt(Math.max(0, remaining - 0.4) * 8));
          waiting = true;
        }
      }
    } else if (this.mode === "pullover") {
      brake = 4.5;
      const toHalt = this.halt ? (this.halt.x - this.pos.x) * fx + (this.halt.z - this.pos.z) * fz : 0;
      if (toHalt > 8) {
        // Roll up to the officer along the kerb
        this.offsetTarget = seg.turn ? 0 : CURB - laneOff;
        target = clamp(Math.sqrt((toHalt - 7) * 6), 2.5, 8);
      } else if (!seg.turn && (remaining > 17 || this.v < 2)) {
        this.offsetTarget = CURB - laneOff;
        const there = Math.abs(this.offset - this.offsetTarget) < 0.3;
        target = there ? 0 : 4.5;
        if (there && this.v < 0.15) {
          this.mode = "stopped";
          this.hazard = true;
        }
      } else target = 6.5;
    } else if (this.mode === "stopped") target = 0;

    // Slow down for corners
    const nd = seg.turn ? null : dirOf(seg.to, this.next);
    const corner = flee ? 13 : 6.5;
    if (seg.turn ? seg.curvy : nd && seg.dir.x * nd.z - seg.dir.z * nd.x !== 0)
      target = Math.min(target, seg.turn ? corner : remaining < 36 ? corner + remaining * (flee ? 0.55 : 0.28) : target);

    if (flee) {
      // Weave: take whichever line has the most room, oncoming lanes included
      const options = [0, LANES[1 - seg.lane] - laneOff, -2 * laneOff, CURB - laneOff];
      const room = (o: number) => {
        let best = 60;
        for (const q of obstacles) {
          if (q.ai === this) continue;
          const dx = q.x - this.pos.x, dz = q.z - this.pos.z;
          const ahead = dx * fx + dz * fz, side = dx * -fz + dz * fx;
          if (ahead > 0 && ahead < best && Math.abs(side - (o - this.offset)) < 2.2) best = ahead;
        }
        return best;
      };
      const current = options.find((o) => Math.abs(o - this.offsetTarget) < 0.1);
      if (current === undefined || room(current) < 24) this.offsetTarget = options.map((o) => [room(o), o]).sort((a, b) => b[0] - a[0])[0][1];
    }

    this.ghost -= dt;
    for (const q of obstacles) {
      if (q.ai === this || (this.ghost > 0 && q.ai)) continue;
      const dx = q.x - this.pos.x, dz = q.z - this.pos.z;
      const ahead = dx * fx + dz * fz;
      if (ahead <= 0 || ahead > 6 + this.v * 1.15 + q.half || Math.abs(dx * -fz + dz * fx) > 2.15) continue;
      const align = Math.cos(q.heading - this.heading);
      if (align < -0.5 && q.v > 1) continue;
      const gap = ahead - q.half - this.car.half;
      const lead = Math.max(0, align) * q.v;
      target = Math.min(target, Math.max(0, lead + (gap - (flee ? 1 : 2.2)) * (flee ? 1.4 : 0.85)));
    }

    if (this.mode === "drive" && this.v < 0.4 && !waiting) {
      this.stuck += dt;
      if (this.stuck > 7) {
        this.ghost = 3.5;
        this.stuck = 0;
      }
    } else this.stuck = 0;

    this.braking = target < this.v - 0.6 || (this.v < 0.3 && this.mode !== "stopped");
    this.v = this.v < target ? Math.min(target, this.v + accel * dt) : Math.max(target, this.v - brake * dt);

    this.s += this.v * dt;
    while (this.s >= this.seg.len) {
      this.s -= this.seg.len;
      if (this.seg.turn) {
        this.seg = this.seg.after!;
        this.next = this.chooseNext(this.seg.from, this.seg.to, this.mode === "flee" ? player : undefined);
      } else this.seg = turnSegment(this.seg, this.next);
    }

    const maxLat = flee ? 7 : Math.max(1.1, this.v * 0.3);
    const lat = clamp((this.offsetTarget - this.offset) * (flee ? 2.4 : 1.4), -maxLat, maxLat);
    this.offset += lat * dt;
    this.kx = damp(this.kx + this.vkx * dt, 0, 0.9, dt);
    this.kz = damp(this.kz + this.vkz * dt, 0, 0.9, dt);
    this.vkx = damp(this.vkx, 0, 4, dt);
    this.vkz = damp(this.vkz, 0, 4, dt);

    const u = this.s / this.seg.len, p = point(this.seg, u), tg = tangent(this.seg, u);
    this.pos.set(p.x - tg.z * this.offset + this.kx, 0, p.z + tg.x * this.offset + this.kz);
    const old = this.heading;
    this.heading = dampAngle(old, Math.atan2(tg.x, tg.z) - Math.atan2(lat, Math.max(this.v, 4)), 14, dt);
    this.car.root.position.copy(this.pos);
    this.car.root.rotation.y = this.heading;
    this.car.roll(this.v, clamp((angleDiff(this.heading, old) / dt) * (2.7 / Math.max(this.v, 3)), -0.55, 0.55), dt);
  }

  setLamps(night: number, t: number) {
    const turningRight = this.mode === "pullover", h = this.hazard;
    this.car.setLamps(night, this.braking, h, h || turningRight, t);
  }
}

const TYPES: CarType[] = ["priora", "vesta", "seven", "priora", "niva", "vesta", "beha", "gazel"];

export class Traffic {
  readonly cars: AiCar[] = [];

  constructor(private scene: THREE.Scene, count: number) {
    for (let i = 0; i < count; i++) this.cars.push(this.create(TYPES[i % TYPES.length]));
  }

  create(type: CarType, colour?: [number, string]) {
    const [hex, name] = colour ?? (type === "gazel" ? pick([COLOR_NAMES[0], COLOR_NAMES[8], COLOR_NAMES[4]]) : pick(COLOR_NAMES.slice(0, 8)));
    const car = new Car(type, hex, randomPlate());
    car.addHeadlightPool();
    this.scene.add(car.root);
    return new AiCar(car, name);
  }

  /** Put a car on a random lane at the wanted distance from a point. */
  place(ai: AiCar, at: Vec, min: number, max: number) {
    for (let tries = 0; tries < 80; tries++) {
      const a = { i: Math.floor(rand(0, NX + 1)), j: Math.floor(rand(0, NZ + 1)) };
      const b = pick(neighbours(a));
      const lane = Math.random() < 0.5 ? 0 : 1, s = rand(2, PITCH - STOP * 2 - 4);
      const p = point(laneSegment(a, b, lane), s / (PITCH - STOP * 2));
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      if ((d < min || d > max) && tries < 70) continue;
      if (this.cars.some((o) => o !== ai && o.seg && Math.hypot(o.x - p.x, o.z - p.z) < 12)) continue;
      ai.setRoute(a, b, lane, s);
      return true;
    }
    return false;
  }

  /** Drivers ahead pull to the right when they hear the siren. */
  clearTheWay(x: number, z: number, heading: number, t: number, reach = 40) {
    const fx = Math.sin(heading), fz = Math.cos(heading);
    for (const ai of this.cars) {
      if (ai.mode !== "drive" || ai.suspect) continue;
      const dx = ai.x - x, dz = ai.z - z;
      const ahead = dx * fx + dz * fz;
      if (ahead > 2 && ahead < reach && Math.abs(dx * -fz + dz * fx) < 5.5 && Math.cos(ai.heading - heading) > 0.7) ai.yieldUntil = t + 3.5;
    }
  }

  update(dt: number, t: number, others: Obstacle[], player: Vec, night: number) {
    const obstacles = others.concat(this.cars.map((ai) => ({ x: ai.x, z: ai.z, half: ai.car.half, heading: ai.heading, v: ai.v, ai })));
    for (const ai of this.cars) {
      const d = Math.hypot(ai.x - player.x, ai.z - player.z);
      if (!ai.suspect && d > 270) this.place(ai, player, 130, 220);
      ai.update(dt, t, obstacles, player);
      ai.setLamps(night, t);
      ai.car.root.visible = d < 330;
      ai.car.detail = d < 95;
    }
  }
}
