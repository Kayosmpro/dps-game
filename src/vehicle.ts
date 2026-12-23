import * as THREE from "three";
import { DecalGeometry } from "three/examples/jsm/geometries/DecalGeometry.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { canvasTexture, clamp, glowTexture, lerp } from "./util";

export type CarType = "vesta" | "priora" | "seven" | "niva" | "beha" | "gazel";

type Pt = [number, number];
interface Spec {
  name: string;
  /** Upper line of the lower body, rear → front, as [z, y]. */
  top: Pt[];
  width: Pt[];
  sill: number;
  wheelR: number;
  front: number;
  rear: number;
  cabin: { back: number; backTop: number; frontTop: number; front: number; roof: number; roofW: number; pillars: number[]; windowsFrom?: number };
}

export const SPECS: Record<CarType, Spec> = {
  vesta: {
    name: "Lada Vesta",
    top: [[-2.2, 0.82], [-2.17, 0.98], [-2.04, 1.06], [-1.6, 1.09], [-1.3, 1.07], [-0.7, 1.02], [0.2, 0.99], [1.05, 0.96], [1.55, 0.9], [1.95, 0.83], [2.14, 0.76], [2.2, 0.64]],
    width: [[-2.2, 0.74], [-2.05, 0.83], [-1.5, 0.88], [1.3, 0.88], [1.85, 0.85], [2.08, 0.79], [2.2, 0.66]],
    sill: 0.24, wheelR: 0.32, front: 1.36, rear: -1.3,
    cabin: { back: -1.55, backTop: -0.78, frontTop: 0.2, front: 1.1, roof: 1.5, roofW: 0.62, pillars: [-0.2] },
  },
  priora: {
    name: "Лада Приора",
    top: [[-2.17, 0.84], [-2.14, 1.0], [-2.0, 1.09], [-1.4, 1.09], [-0.8, 1.03], [0.3, 0.98], [1.0, 0.95], [1.55, 0.86], [2.0, 0.77], [2.17, 0.62]],
    width: [[-2.17, 0.72], [-2.0, 0.8], [-1.4, 0.84], [1.3, 0.84], [1.9, 0.8], [2.17, 0.64]],
    sill: 0.23, wheelR: 0.31, front: 1.33, rear: -1.2,
    cabin: { back: -1.4, backTop: -0.8, frontTop: 0.22, front: 1.05, roof: 1.45, roofW: 0.6, pillars: [-0.22] },
  },
  seven: {
    name: "ВАЗ-2107",
    top: [[-2.07, 0.7], [-2.05, 0.95], [-1.3, 0.96], [-1.15, 0.94], [0.85, 0.93], [1.1, 0.91], [2.03, 0.88], [2.07, 0.66]],
    width: [[-2.07, 0.79], [-2.0, 0.81], [2.0, 0.81], [2.07, 0.79]],
    sill: 0.27, wheelR: 0.31, front: 1.22, rear: -1.18,
    cabin: { back: -1.25, backTop: -0.95, frontTop: 0.42, front: 0.85, roof: 1.43, roofW: 0.68, pillars: [-0.22] },
  },
  niva: {
    name: "Нива",
    top: [[-1.95, 0.92], [-1.9, 1.1], [-1.2, 1.12], [0.7, 1.08], [1.2, 1.04], [1.8, 0.98], [1.95, 0.76]],
    width: [[-1.95, 0.82], [-1.8, 0.86], [1.7, 0.86], [1.95, 0.78]],
    sill: 0.36, wheelR: 0.37, front: 1.22, rear: -1.18,
    cabin: { back: -1.9, backTop: -1.68, frontTop: 0.42, front: 0.95, roof: 1.68, roofW: 0.69, pillars: [-0.2, -1.15] },
  },
  beha: {
    name: "BMW",
    top: [[-2.36, 0.84], [-2.32, 0.99], [-2.15, 1.05], [-1.45, 1.03], [-0.6, 0.98], [0.9, 0.93], [1.7, 0.85], [2.22, 0.76], [2.36, 0.56]],
    width: [[-2.36, 0.78], [-2.0, 0.92], [1.7, 0.92], [2.15, 0.86], [2.36, 0.72]],
    sill: 0.2, wheelR: 0.34, front: 1.48, rear: -1.42,
    cabin: { back: -1.6, backTop: -0.78, frontTop: 0.02, front: 0.98, roof: 1.41, roofW: 0.6, pillars: [-0.4] },
  },
  gazel: {
    name: "ГАЗель",
    top: [[-2.75, 1.2], [-2.7, 1.32], [1.5, 1.32], [2.0, 1.25], [2.45, 1.08], [2.75, 0.78]],
    width: [[-2.75, 0.98], [-2.6, 1.02], [2.2, 1.02], [2.75, 0.9]],
    sill: 0.42, wheelR: 0.37, front: 1.85, rear: -1.6,
    cabin: { back: -2.74, backTop: -2.68, frontTop: 1.5, front: 2.4, roof: 2.3, roofW: 0.94, pillars: [], windowsFrom: 1.3 },
  },
};

export const COLOR_NAMES: [number, string][] = [
  [0xe8e9e6, "белый"], [0x9ea4a8, "серебристый"], [0x14161a, "чёрный"], [0x8c1620, "красный"],
  [0x1c4f8f, "синий"], [0x1e5640, "зелёный"], [0x6b1f3a, "вишнёвый"], [0xb9a27a, "бежевый"], [0xd58a14, "жёлтый"],
];

const LETTERS = "АВЕКМНОРСТУХ";
export function randomPlate() {
  const L = () => LETTERS[Math.floor(Math.random() * LETTERS.length)];
  return `${L()}${String(1 + Math.floor(Math.random() * 998)).padStart(3, "0")}${L()}${L()}`;
}

const at = (pts: Pt[], z: number) => {
  if (z <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++)
    if (z <= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], (z - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]));
  return pts[pts.length - 1][1];
};

interface Station { z: number; yb: number; yt: number; w: number; flare: number }

function stations(s: Spec): Station[] {
  const z0 = s.top[0][0], z1 = s.top[s.top.length - 1][0];
  const n = Math.ceil((z1 - z0) / 0.048);
  const zs = Array.from({ length: n + 1 }, (_, i) => z0 + ((z1 - z0) * i) / n);
  const soften = (a: number[]) => a.map((v, i) => (i < 2 || i > a.length - 3 ? v : (a[i - 2] + a[i - 1] + v + a[i + 1] + a[i + 2]) / 5));
  const tops = soften(soften(zs.map((z) => at(s.top, z))));
  const widths = soften(zs.map((z) => at(s.width, z)));
  return zs.map((z, i) => {
    let yt = tops[i], w = widths[i], yb = s.sill, flare = 0;
    const end = Math.min(z - z0, z1 - z);
    if (end < 0.4) yb += (0.4 - end) * 0.22;
    const R = s.wheelR + 0.075;
    for (const a of [s.front, s.rear]) {
      const d = Math.abs(z - a);
      if (d < R) yb = Math.max(yb, s.wheelR + Math.sqrt(R * R - d * d));
      flare = Math.max(flare, 0.016 * clamp((R + 0.16 - d) / 0.12, 0, 1));
    }
    if (end < 0.2) {
      const f = Math.sqrt(Math.max(0, 1 - (1 - end / 0.2) ** 2));
      w *= 0.9 + 0.1 * f;
      yt -= (1 - f) * 0.07;
      yb += (1 - f) * 0.06;
    }
    return { z, yb: Math.min(yb, yt - 0.12), yt, w, flare };
  });
}

/** Right half of a body cross-section, from bottom centre round to top centre. */
function section({ yb, yt, w, flare }: Station): Pt[] {
  const H = yt - yb;
  return [
    [0, yb], [w - 0.16, yb], [w - 0.045, yb + H * 0.06], [w - 0.008 + flare, yb + H * 0.22], [w + flare, yb + H * 0.46],
    [w - 0.022, yb + H * 0.6], [w - 0.012, yb + H * 0.66], [w - 0.035, yb + H * 0.86], [w - 0.09, yt - 0.012], [w * 0.6, yt + 0.022], [0, yt + 0.04],
  ];
}

const mirror = (half: Pt[], z: number) => [...half, ...half.slice(0, -1).reverse().map(([x, y]): Pt => [-x, y])].map(([x, y]) => new THREE.Vector3(x, y, z));

/** Skins a series of cross-sections; normals are smooth across material borders. */
function loft(rings: THREE.Vector3[][], material: (k: number, s: number) => string, cap?: string) {
  const n = rings[0].length;
  const g = new THREE.BufferGeometry().setFromPoints(rings.flat());
  const idx: number[] = [];
  const keys: string[] = [];
  for (let k = 0; k < rings.length - 1; k++)
    for (let s = 0; s < n - 1; s++) {
      const a = k * n + s, b = a + 1, c = a + n, d = c + 1;
      idx.push(a, b, c, b, d, c);
      keys.push(material(k, s));
    }
  g.setIndex(idx);
  g.computeVertexNormals();
  const P = g.attributes.position, N = g.attributes.normal;
  const out = new Map<string, { p: number[]; n: number[] }>();
  const bucket = (key: string) => {
    let e = out.get(key);
    if (!e) out.set(key, (e = { p: [], n: [] }));
    return e;
  };
  keys.forEach((key, q) => {
    const e = bucket(key);
    for (let v = q * 6; v < q * 6 + 6; v++) {
      const i = idx[v];
      e.p.push(P.getX(i), P.getY(i), P.getZ(i));
      e.n.push(N.getX(i), N.getY(i), N.getZ(i));
    }
  });
  if (cap)
    [0, rings.length - 1].forEach((k, end) => {
      const r = rings[k], e = bucket(cap);
      const mid = new THREE.Vector3(0, (r[0].y + r[(n - 1) / 2].y) / 2, r[0].z + (end ? 0.025 : -0.025));
      for (let s = 0; s < n - 1; s++) {
        const tri = end ? [mid, r[s], r[s + 1]] : [mid, r[s + 1], r[s]];
        for (const v of tri) {
          e.p.push(v.x, v.y, v.z);
          e.n.push(0, 0, end ? 1 : -1);
        }
      }
    });
  const result = new Map<string, THREE.BufferGeometry>();
  for (const [key, { p, n: nn }] of out) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nn, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((p.length / 3) * 2), 2));
    result.set(key, geo);
  }
  return result;
}

const flatten = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
const rbox = (w: number, h: number, d: number, x: number, y: number, z: number, segments = 1) =>
  flatten(new RoundedBoxGeometry(w, h, d, segments, Math.min(w, h, d) * 0.4).translate(x, y, z));
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => flatten(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
const tube = (pts: THREE.Vector3[], r: number) => flatten(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, r, 4, false));

type Key = "paint" | "glass" | "trim" | "chrome" | "dark" | "head" | "headL" | "headR" | "tail" | "amberL" | "amberR";
interface Parts {
  geo: Partial<Record<Key, THREE.BufferGeometry>>;
  nose: Station;
  tail: Station;
  body: Station[];
}

const cache = new Map<CarType, Parts>();

function parts(type: CarType): Parts {
  const hit = cache.get(type);
  if (hit) return hit;
  const s = SPECS[type], c = s.cabin;
  const body = stations(s);
  const bins: Record<Key, THREE.BufferGeometry[]> = { paint: [], glass: [], trim: [], chrome: [], dark: [], head: [], headL: [], headR: [], tail: [], amberL: [], amberR: [] };
  const zMin = body[0].z, zMax = body[body.length - 1].z;
  const near = (z: number) => body[clamp(Math.round(((z - zMin) / (zMax - zMin)) * (body.length - 1)), 0, body.length - 1)];

  loft(body.map((st) => mirror(section(st), st.z)), () => "paint", "paint").forEach((g) => bins.paint.push(g));

  // Greenhouse: pillars and roof in paint, everything between them glass
  const count = Math.ceil((c.front - c.back) / 0.05);
  const backBase = near(c.back).yt, frontBase = near(c.front).yt;
  const cab = Array.from({ length: count + 1 }, (_, i) => {
    const z = c.back + ((c.front - c.back) * i) / count;
    const st = near(z);
    const base = st.yt - 0.03;
    let roof: number;
    if (z < c.backTop) roof = lerp(backBase - 0.02, c.roof, 1 - (1 - (z - c.back) / (c.backTop - c.back)) ** 1.5);
    else if (z > c.frontTop) roof = lerp(frontBase - 0.02, c.roof, 1 - (1 - (c.front - z) / (c.front - c.frontTop)) ** 1.35);
    else {
      const u = ((z - c.backTop) / (c.frontTop - c.backTop)) * 2 - 1;
      roof = c.roof + 0.03 * (1 - u * u);
    }
    roof = Math.max(roof, base + 0.02);
    const r = clamp((roof - base) / Math.max(0.1, c.roof - base), 0, 1);
    const wb = st.w - 0.075, wt = lerp(wb, c.roofW, r);
    const half: Pt[] = [
      [wb, base], [lerp(wb, wt, 0.33) + 0.014 * r, lerp(base, roof, 0.33)], [lerp(wb, wt, 0.66) + 0.014 * r, lerp(base, roof, 0.66)],
      [wt, roof - 0.065 * r], [wt - 0.01 - 0.04 * r, roof - 0.016 * r], [wt * 0.74, roof + 0.012 * r], [wt * 0.4, roof + 0.028 * r], [0, roof + 0.034 * r],
    ];
    return { z, half };
  });
  const from = c.windowsFrom ?? c.back + (c.backTop - c.back) * 0.72;
  loft(cab.map((r) => mirror(r.half, r.z)), (k, seg) => {
    const m = seg < 7 ? seg : 13 - seg;
    const z = (cab[k].z + cab[k + 1].z) / 2;
    if (m >= 4) {
      const windscreen = z > c.frontTop + 0.04 && z < c.front - 0.04;
      const rear = !c.windowsFrom && z < c.backTop - 0.02 && z > c.back + 0.07;
      return windscreen || rear ? "glass" : "paint";
    }
    if (m === 3 || z < from || z > c.front - 0.2) return "paint";
    return c.pillars.some((p) => Math.abs(z - p) < 0.045) ? "trim" : "glass";
  }).forEach((g, key) => bins[key as Key].push(g));

  for (const side of [-1, 1]) {
    const line = (i: number, off: number) => cab.filter((_, k) => k % 4 === 0 || k === cab.length - 1).map((r) => new THREE.Vector3(side * (r.half[i][0] + off), r.half[i][1] + 0.004, r.z));
    bins.chrome.push(tube(line(0, 0.006), 0.012));
    bins.trim.push(tube(line(3, 0.004), 0.011));
    // door shut lines, handles and mirrors
    const seams = c.windowsFrom ? [0.45, 1.25, c.front - 0.25] : [c.back + 0.5, c.pillars[0], c.front - 0.22];
    for (const z of seams) bins.trim.push(tube(section(near(z)).slice(2, 9).map(([x, y]) => new THREE.Vector3(side * (x + 0.002), y, z)), 0.0055));
    for (const z of [seams[1] + 0.17, seams[0] + 0.17]) {
      const st = near(z);
      bins.chrome.push(rbox(0.035, 0.03, 0.15, side * (st.w - 0.012), st.yb + (st.yt - st.yb) * 0.76, z));
    }
    const m = near(c.front - 0.22);
    bins.paint.push(rbox(0.21, 0.13, 0.11, side * (m.w + 0.13), m.yt + 0.1, c.front - 0.24, 2));
    bins.trim.push(box(0.12, 0.035, 0.06, side * (m.w + 0.03), m.yt + 0.05, c.front - 0.23));
    bins.chrome.push(box(0.17, 0.095, 0.008, side * (m.w + 0.13), m.yt + 0.1, c.front - 0.3));
    for (const axle of [s.front, s.rear]) bins.dark.push(box(0.02, 0.02, 0.02, side * 0.2, s.wheelR, axle));
  }
  for (const axle of [s.front, s.rear]) bins.dark.push(box((near(axle).w - 0.23) * 2, s.wheelR * 1.62, s.wheelR * 2.2, 0, s.wheelR + 0.13, axle));

  // Nose and tail furniture
  const nose = body[body.length - 6], tail = body[5];
  bins.trim.push(box(nose.w * 0.84, 0.13, 0.1, 0, nose.yt - 0.09, zMax - 0.035));
  for (const dy of [0.055, 0.115]) bins.chrome.push(box(nose.w * 0.8, 0.014, 0.02, 0, nose.yt - dy, zMax + 0.018));
  bins.trim.push(rbox(nose.w * 1.3, 0.12, 0.14, 0, nose.yb + 0.08, zMax - 0.05));
  bins.trim.push(rbox(nose.w * 1.74, 0.06, 0.16, 0, nose.yb + 0.01, zMax - 0.085));
  bins.trim.push(rbox(tail.w * 1.76, 0.09, 0.14, 0, tail.yb + 0.03, zMin + 0.07));
  bins.paint.push(rbox(tail.w * 1.82, 0.13, 0.1, 0, tail.yb + 0.14, zMin + 0.045));
  bins.chrome.push(flatten(new THREE.CylinderGeometry(0.048, 0.048, 0.2, 12).rotateX(Math.PI / 2).translate(-0.46, tail.yb - 0.02, zMin + 0.07)));
  for (const side of [-1, 1]) {
    const L = side > 0;
    const hx = side * (nose.w - 0.3), hy = nose.yt - 0.075;
    bins.trim.push(rbox(0.4, 0.135, 0.1, hx, hy, zMax - 0.072));
    bins[L ? "headL" : "headR"].push(rbox(0.35, 0.09, 0.1, hx, hy, zMax - 0.052));
    bins.head.push(rbox(0.35, 0.09, 0.1, hx, hy, zMax - 0.052));
    bins[L ? "amberL" : "amberR"].push(rbox(0.08, 0.075, 0.1, side * (nose.w - 0.07), hy, zMax - 0.13));
    bins.chrome.push(flatten(new THREE.SphereGeometry(0.045, 8, 6).scale(1, 1, 0.4).translate(side * (nose.w - 0.2), nose.yb + 0.09, zMax + 0.022)));
    const ty = tail.yt - 0.13;
    bins.tail.push(rbox(0.3, 0.13, 0.1, side * (tail.w - 0.21), ty, zMin + 0.035));
    bins[L ? "amberL" : "amberR"].push(rbox(0.09, 0.13, 0.11, side * (tail.w - 0.04), ty, zMin + 0.05));
  }

  // Cabin interior seen through the glass
  const belt = near(c.front - 0.3).yt;
  bins.dark.push(rbox(c.roofW * 2 + 0.1, 0.12, 0.3, 0, belt - 0.02, c.front - 0.3));
  for (const x of [0.37, -0.37]) {
    bins.dark.push(rbox(0.44, 0.58, 0.13, x, belt, c.frontTop - 0.42));
    bins.dark.push(rbox(0.22, 0.17, 0.09, x, belt + 0.37, c.frontTop - 0.44));
  }
  if (!c.windowsFrom) bins.dark.push(rbox(1.2, 0.42, 0.16, 0, belt - 0.08, c.backTop + 0.05));
  bins.dark.push(flatten(new THREE.TorusGeometry(0.16, 0.022, 5, 16).rotateX(-0.3).translate(0.37, belt + 0.05, c.front - 0.52)));

  const geo: Parts["geo"] = {};
  (Object.keys(bins) as Key[]).forEach((k) => {
    if (bins[k].length) geo[k] = mergeGeometries(bins[k])!;
  });
  const out = { geo, nose, tail, body };
  cache.set(type, out);
  return out;
}

const shared = {
  glass: new THREE.MeshPhysicalMaterial({ color: 0x16222b, roughness: 0.03, metalness: 0.3, transparent: true, opacity: 0.66, depthWrite: false, envMapIntensity: 2, side: THREE.DoubleSide }),
  trim: new THREE.MeshStandardMaterial({ color: 0x121315, roughness: 0.55, metalness: 0.25 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xd7dbe0, roughness: 0.2, metalness: 1 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.9 }),
  tire: new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.88 }),
  rim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.9 }),
  driver: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }),
};

function tint(g: THREE.BufferGeometry, color: number) {
  const flat = flatten(g), c = new THREE.Color(color);
  const arr = new Float32Array(flat.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) arr.set([c.r, c.g, c.b], i);
  flat.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return flat;
}

const wheelCache = new Map<number, { tire: THREE.BufferGeometry; rim: THREE.BufferGeometry }>();
function wheelGeometry(R: number) {
  const hit = wheelCache.get(R);
  if (hit) return hit;
  const profile = [[R * 0.66, -0.1], [R * 0.86, -0.115], [R * 0.97, -0.098], [R, -0.062], [R, 0.062], [R * 0.97, 0.098], [R * 0.86, 0.115], [R * 0.66, 0.1]].map(([r, y]) => new THREE.Vector2(r, y));
  const tire = new THREE.LatheGeometry(profile, 22).rotateZ(-Math.PI / 2);
  const rim: THREE.BufferGeometry[] = [
    flatten(new THREE.TorusGeometry(R * 0.645, 0.022, 6, 22).rotateY(Math.PI / 2).translate(0.092, 0, 0)),
    flatten(new THREE.CylinderGeometry(R * 0.17, R * 0.2, 0.06, 16).rotateZ(-Math.PI / 2).translate(0.078, 0, 0)),
  ];
  for (let k = 0; k < 5; k++)
    for (const d of [-0.13, 0.13]) rim.push(flatten(new THREE.BoxGeometry(0.03, R * 0.52, 0.035).translate(0, R * 0.4, 0).rotateX((k / 5) * Math.PI * 2 + d).translate(0.074, 0, 0)));
  const disc = new THREE.CircleGeometry(R * 0.66, 18).rotateY(Math.PI / 2).translate(0.02, 0, 0);
  const out = { tire: flatten(tire), rim: mergeGeometries([...rim.map((g) => tint(g, 0xc4c9d0)), tint(disc, 0x24262a)])! };
  wheelCache.set(R, out);
  return out;
}

function plateTexture(text: string, police: boolean) {
  return canvasTexture(260, 58, (c) => {
    c.fillStyle = police ? "#0b4a9e" : "#f2f2ee";
    c.fillRect(0, 0, 260, 58);
    c.strokeStyle = c.fillStyle = police ? "#fff" : "#101010";
    c.lineWidth = 3;
    c.strokeRect(2.5, 2.5, 255, 53);
    c.beginPath();
    c.moveTo(190, 3);
    c.lineTo(190, 55);
    c.stroke();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = "bold 40px 'Roboto Mono', 'Arial Narrow', Arial";
    c.fillText(text, 97, 31, 174);
    c.font = "bold 29px Arial";
    c.fillText("161", 224, 21);
    c.font = "bold 13px Arial";
    c.fillText("RUS", 212, 44);
    [["#fff", 0], ["#1c57a7", 1], ["#d52b1e", 2]].forEach(([col, i]) => {
      c.fillStyle = col as string;
      c.fillRect(231, 39 + (i as number) * 3.6, 18, 3.6);
    });
  });
}

export const FLASH_STYLES = ["Двойной", "Стробоскоп", "Бегущий огонь", "Крест", "Шторм"];

/** Brightness of the eight roof modules (0–3 red, left; 4–7 blue, right). */
export function flashPattern(style: number, t: number): number[] {
  const out = [0, 0, 0, 0, 0, 0, 0, 0];
  const double = (q: number) => (q < 0.085 || (q > 0.14 && q < 0.225) ? 1 : 0);
  for (let i = 0; i < 8; i++) {
    const right = i > 3;
    if (style === 0) out[i] = t % 0.72 < 0.36 === !right ? double(t % 0.36) : 0;
    else if (style === 1) out[i] = t % 0.8 < 0.4 === !right && Math.floor((t % 0.4) / 0.05) % 2 === 0 ? 1 : 0;
    else if (style === 2) {
      let p = (t * 13) % 8;
      p = p > 4 ? 8 - p : p;
      out[i] = Math.max(0, 1 - Math.abs((i > 3 ? 7 - i : i) - p * 0.85) * 0.8);
    } else if (style === 3) {
      const outer = i < 2 || i > 5;
      out[i] = t % 0.6 < 0.3 === outer ? double(t % 0.3) : 0;
    } else out[i] = Math.sin((Math.floor(t * 17) + i * 7.31) * 91.7) > 0.15 ? 1 : 0;
  }
  return out;
}

interface Lamp { mat: THREE.MeshStandardMaterial; sprite: THREE.Sprite }

export class Lightbar {
  private lamps: Lamp[] = [];
  private lights: THREE.PointLight[] = [];
  readonly levels = [0, 0, 0, 0, 0, 0, 0, 0];

  constructor(body: THREE.Group, s: Spec, p: Parts, real: boolean) {
    const c = s.cabin;
    const barZ = (c.backTop + c.frontTop) / 2 + 0.1, y = c.roof + 0.075;
    const base = new THREE.Mesh(rbox(1.2, 0.06, 0.34, 0, y - 0.01, barZ), shared.trim);
    const speaker = new THREE.Mesh(rbox(0.16, 0.07, 0.1, 0, y + 0.04, barZ + 0.16), shared.chrome);
    body.add(base, speaker);
    const lamp = (geo: THREE.BufferGeometry, x: number, ly: number, z: number, red: boolean, glow: number) => {
      const mat = new THREE.MeshStandardMaterial({ color: red ? 0x6a0806 : 0x061c70, emissive: red ? 0xff1606 : 0x1348ff, emissiveIntensity: 0.1, roughness: 0.12, metalness: 0.2 });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, ly, z);
      m.castShadow = true;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: red ? 0xff2a14 : 0x2a62ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      sprite.position.set(x, ly, z);
      sprite.scale.setScalar(glow);
      body.add(m, sprite);
      this.lamps.push({ mat, sprite });
    };
    const module = rbox(0.128, 0.095, 0.3, 0, 0, 0);
    for (let i = 0; i < 8; i++) lamp(module, 0.49 - i * 0.14, y + 0.065, barZ, i < 4, 0.85);
    const strobe = rbox(0.13, 0.045, 0.04, 0, 0, 0);
    const zMax = p.body[p.body.length - 1].z;
    lamp(strobe, 0.24, p.nose.yt - 0.085, zMax + 0.03, true, 0.7);
    lamp(strobe, -0.24, p.nose.yt - 0.085, zMax + 0.03, false, 0.7);
    const deck = p.body[Math.floor(p.body.length * 0.17)].yt;
    lamp(strobe, 0.36, deck + 0.09, c.back + 0.2, false, 0.55);
    lamp(strobe, -0.36, deck + 0.09, c.back + 0.2, true, 0.55);
    if (real)
      for (const [x, col] of [[0.75, 0xff2010], [-0.75, 0x1c50ff]]) {
        const l = new THREE.PointLight(col, 0, 30, 1.5);
        l.position.set(x, y + 1.25, barZ);
        body.add(l);
        this.lights.push(l);
      }
  }

  update(on: boolean, style: number, t: number, night: number) {
    const p = on ? flashPattern(style, t) : [0, 0, 0, 0, 0, 0, 0, 0];
    const red = (p[0] + p[1] + p[2] + p[3]) / 4, blue = (p[4] + p[5] + p[6] + p[7]) / 4;
    const all = [...p, red, blue, blue, red];
    this.lamps.forEach((l, i) => {
      const v = all[i];
      l.mat.emissiveIntensity = 0.12 + v * 4.4;
      l.sprite.material.opacity = v * (0.14 + night * 0.5);
    });
    p.forEach((v, i) => (this.levels[i] = v));
    const power = 7 + night * 42;
    if (this.lights.length) {
      this.lights[0].intensity = red * power;
      this.lights[1].intensity = blue * power;
    }
    return { red, blue };
  }
}

function liveryDecals(body: THREE.Group, s: Spec, p: Parts, paint: THREE.BufferGeometry, number: string) {
  const target = new THREE.Mesh(paint);
  target.updateMatrixWorld();
  const BLUE = "#0a4a9c";
  const stick = (tex: THREE.Texture, pos: THREE.Vector3, rot: THREE.Euler, size: THREE.Vector3) => {
    const mat = new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 });
    const m = new THREE.Mesh(new DecalGeometry(target, pos, rot, size), mat);
    m.receiveShadow = true;
    m.renderOrder = 1;
    body.add(m);
  };
  const text = (w: number, h: number, str: string, colour: string, size = 0.82, bg?: string) =>
    canvasTexture(w, h, (c) => {
      if (bg) {
        c.fillStyle = bg;
        c.fillRect(0, 0, w, h);
      }
      c.fillStyle = colour;
      c.font = `900 ${h * size}px Oswald, 'Arial Narrow', Arial`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(str, w / 2, h * 0.55, w * 0.96);
    });

  const len = p.body[p.body.length - 1].z - p.body[0].z;
  for (const side of [1, -1]) {
    // One stripe per side; u grows towards the rear on the left and towards the nose on the right
    const stripe = canvasTexture(2048, 180, (c) => {
      const X = (z: number) => (0.5 - (side * z) / (len * 0.99)) * 2048;
      c.fillStyle = BLUE;
      c.fillRect(0, 34, 2048, 146);
      c.fillStyle = "#c4231c";
      c.fillRect(0, 8, 2048, 14);
      c.fillStyle = "#fff";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.font = "900 128px Oswald, 'Arial Narrow', Arial";
      c.fillText("ДПС", X(0.38), 112);
      c.font = "800 80px Oswald, 'Arial Narrow', Arial";
      c.fillText("ПОЛИЦИЯ", X(-0.48), 110);
      c.font = "800 80px Oswald, Arial";
      c.fillText("102", X(-1.9), 110);
    });
    stick(stripe, new THREE.Vector3(side * 0.86, 0.69, 0), new THREE.Euler(0, (side * Math.PI) / 2, 0), new THREE.Vector3(len * 0.99, 0.38, 0.34));
    const emblem = canvasTexture(128, 128, (c) => {
      c.fillStyle = "#c9a227";
      c.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2, r = i % 2 ? 46 : 62;
        c.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
      }
      c.fill();
      c.fillStyle = "#a51d1d";
      c.beginPath();
      c.arc(64, 64, 34, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#fff";
      c.font = "bold 26px Arial";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText("МВД", 64, 66);
    });
    stick(emblem, new THREE.Vector3(side * 0.85, 0.93, 0.72), new THREE.Euler(0, (side * Math.PI) / 2, 0), new THREE.Vector3(0.15, 0.15, 0.34));
  }
  stick(text(512, 210, "ДПС", BLUE), new THREE.Vector3(0, 0.9, 1.62), new THREE.Euler(-Math.PI / 2, 0, 0), new THREE.Vector3(0.95, 0.4, 0.6));
  stick(text(512, 200, number, BLUE), new THREE.Vector3(0, s.cabin.roof, -0.62), new THREE.Euler(-Math.PI / 2, 0, Math.PI), new THREE.Vector3(0.78, 0.3, 0.4));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.13), new THREE.MeshStandardMaterial({ map: text(430, 100, "ДПС", "#fff", 0.9, BLUE), roughness: 0.3 }));
  sign.position.set(0, p.tail.yt - 0.075, p.body[0].z - 0.031);
  sign.rotation.y = Math.PI;
  body.add(sign);
}

export class Car {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly driver = new THREE.Group();
  readonly half: number;
  readonly halfW: number;
  lightbar?: Lightbar;
  private wheels: { pivot: THREE.Group; spin: THREE.Group; front: boolean }[] = [];
  private tailMat = new THREE.MeshStandardMaterial({ color: 0x5a0806, emissive: 0xff1205, emissiveIntensity: 0.3, roughness: 0.42 });
  private headL = new THREE.MeshStandardMaterial({ color: 0xdfe6ea, emissive: 0xfff2d6, emissiveIntensity: 0.25, roughness: 0.05, metalness: 0.4 });
  private headR = this.headL.clone();
  private amberL = new THREE.MeshStandardMaterial({ color: 0xa85408, emissive: 0xff8a00, emissiveIntensity: 0.12, roughness: 0.2 });
  private amberR = this.amberL.clone();
  private pool?: THREE.Mesh;
  private own: THREE.Material[] = [];
  private plates!: THREE.Mesh;
  private trimmings: THREE.Object3D[] = [];

  constructor(readonly type: CarType, readonly color: number, readonly plate: string, police?: { lights: boolean; number: string }) {
    const s = SPECS[type], p = parts(type);
    this.half = s.top[s.top.length - 1][0];
    this.halfW = Math.max(...s.width.map((w) => w[1]));
    const paint = new THREE.MeshPhysicalMaterial({ color, metalness: police ? 0.15 : 0.45, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06, side: THREE.DoubleSide });
    this.own.push(paint, this.tailMat, this.headL, this.headR, this.amberL, this.amberR);
    const mats: Record<Key, THREE.Material> = { paint, glass: shared.glass, trim: shared.trim, chrome: shared.chrome, dark: shared.dark, head: this.headL, headL: this.headL, headR: this.headR, tail: this.tailMat, amberL: this.amberL, amberR: this.amberR };
    // Only the patrol car needs its two headlights apart, for the alternating flash
    (Object.keys(p.geo) as Key[]).filter((k) => (police ? k !== "head" : k !== "headL" && k !== "headR")).forEach((k) => {
      const m = new THREE.Mesh(p.geo[k], mats[k]);
      m.castShadow = k === "paint" || k === "glass" || k === "dark";
      m.receiveShadow = k !== "glass";
      if (k === "glass") m.renderOrder = 2;
      if (k === "chrome" || k === "amberL" || k === "amberR") this.trimmings.push(m);
      this.body.add(m);
    });

    const g = wheelGeometry(s.wheelR);
    for (const [z, front] of [[s.front, true], [s.rear, false]] as const)
      for (const side of [1, -1]) {
        const pivot = new THREE.Group(), spin = new THREE.Group(), face = new THREE.Group();
        const tire = new THREE.Mesh(g.tire, shared.tire);
        tire.castShadow = true;
        face.add(tire, new THREE.Mesh(g.rim, shared.rim));
        face.rotation.y = side > 0 ? 0 : Math.PI;
        spin.add(face);
        pivot.add(spin);
        pivot.position.set(side * (at(s.width, z) - 0.1), s.wheelR, z);
        this.root.add(pivot);
        this.wheels.push({ pivot, spin, front });
      }

    const plateMat = new THREE.MeshStandardMaterial({ map: plateTexture(police ? `О ${police.number}` : plate, !!police), roughness: 0.35 });
    this.own.push(plateMat);
    const zMin = p.body[0].z, zMax = p.body[p.body.length - 1].z;
    this.plates = new THREE.Mesh(
      mergeGeometries([
        new THREE.PlaneGeometry(0.52, 0.115).translate(0, p.nose.yb + 0.16, zMax + 0.045),
        new THREE.PlaneGeometry(0.52, 0.115).rotateY(Math.PI).translate(0, p.tail.yt - 0.215, zMin - 0.034),
      ])!,
      plateMat,
    );
    this.body.add(this.plates);

    // Somebody behind the wheel
    const c = s.cabin, belt = p.body[Math.round(((c.front - 0.3 - zMin) / (zMax - zMin)) * (p.body.length - 1))].yt;
    const suit = police ? 0x16223c : [0x2b2f38, 0x6d2a2a, 0x2a4a63, 0x444a3a][Math.floor(Math.random() * 4)];
    const hy = belt + 0.3, hz = c.frontTop - 0.24;
    this.driver.add(
      new THREE.Mesh(
        mergeGeometries([
          tint(new THREE.SphereGeometry(0.105, 12, 9).translate(0.37, hy, hz), 0xc69274),
          tint(new THREE.CapsuleGeometry(0.17, 0.24, 3, 9).translate(0.37, belt + 0.02, hz - 0.03), suit),
          tint(new THREE.SphereGeometry(police ? 0.122 : 0.11, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.45).translate(0.37, hy + 0.015, hz), police ? 0x16223c : 0x231a14),
        ])!,
        shared.driver,
      ),
    );
    this.body.add(this.driver);
    this.trimmings.push(this.plates);

    if (police) {
      this.lightbar = new Lightbar(this.body, s, p, police.lights);
      liveryDecals(this.body, s, p, p.geo.paint!, police.number);
    }
    this.root.add(this.body);
  }

  set platesVisible(v: boolean) {
    this.noPlates = !v;
    this.plates.visible = v;
  }

  /** Far-away cars lose their wheels and trimmings to save draw calls. */
  set detail(near: boolean) {
    this.near = near;
    this.wheels.forEach((w) => (w.pivot.visible = near));
    this.trimmings.forEach((o) => (o.visible = near && (o !== this.plates || !this.noPlates)));
    this.driver.visible = near && this.seated;
  }

  /** Is the driver in the seat? */
  set occupied(v: boolean) {
    this.seated = v;
    this.driver.visible = v && this.near;
  }

  private noPlates = false;
  private seated = true;
  private near = true;

  addHeadlightPool() {
    const m = new THREE.MeshBasicMaterial({ color: 0xfff0cc, map: glowTexture(), transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 });
    this.pool = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 13).rotateX(-Math.PI / 2), m);
    this.pool.position.set(0, 0.04, this.half + 4.8);
    this.pool.visible = false;
    this.own.push(m);
    this.root.add(this.pool);
  }

  roll(speed: number, steer: number, dt: number) {
    const R = SPECS[this.type].wheelR;
    for (const w of this.wheels) {
      w.spin.rotation.x += (speed / R) * dt;
      if (w.front) w.pivot.rotation.y = steer;
    }
  }

  setLamps(night: number, braking: boolean, left: boolean, right: boolean, t: number, wigwag = false) {
    this.tailMat.emissiveIntensity = braking ? 3.2 : 0.25 + night * 0.9;
    const base = night > 0.3 ? 2.6 : 0.25;
    const flip = Math.floor(t * 4.5) % 2 === 0;
    this.headL.emissiveIntensity = wigwag ? (flip ? 5 : 0.2) : base;
    this.headR.emissiveIntensity = wigwag ? (flip ? 0.2 : 5) : base;
    const blink = t % 0.76 < 0.38;
    this.amberL.emissiveIntensity = left && blink ? 3.5 : 0.12;
    this.amberR.emissiveIntensity = right && blink ? 3.5 : 0.12;
    if (this.pool) this.pool.visible = night > 0.3;
  }

  /** Which shared lamp material replaces this car's own one once it is baked. */
  lampKind(m: THREE.Material) {
    if (m === this.tailMat) return "tail";
    if (m === this.headL || m === this.headR) return "head";
    return m === this.amberL || m === this.amberR ? "amber" : null;
  }

  dispose() {
    this.root.removeFromParent();
    this.own.forEach((m) => {
      (m as THREE.MeshStandardMaterial).map?.dispose();
      m.dispose();
    });
  }
}

/** Merges parked cars into a handful of meshes: they never move. */
export function bakeParked(cars: Car[]) {
  const lamps = {
    tail: new THREE.MeshStandardMaterial({ color: 0x5a0806, roughness: 0.15 }),
    head: new THREE.MeshStandardMaterial({ color: 0xdfe6ea, roughness: 0.05, metalness: 0.4 }),
    amber: new THREE.MeshStandardMaterial({ color: 0xa85408, roughness: 0.2 }),
  };
  const bins = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const car of cars) {
    car.body.remove(car.driver);
    car.root.updateMatrixWorld(true);
    car.root.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const own = m.material as THREE.Material, kind = car.lampKind(own);
      const mat = kind ? lamps[kind] : own;
      let list = bins.get(mat);
      if (!list) bins.set(mat, (list = []));
      list.push((m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld));
    });
  }
  const group = new THREE.Group();
  for (const [mat, list] of bins) {
    const mesh = new THREE.Mesh(mergeGeometries(list)!, mat);
    mesh.castShadow = mat !== shared.glass;
    mesh.receiveShadow = true;
    if (mat === shared.glass) mesh.renderOrder = 2;
    group.add(mesh);
  }
  return group;
}
