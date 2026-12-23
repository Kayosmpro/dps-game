import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import brickUrl from "../assets/brick.jpg";
import facadeUrl from "../assets/facade.jpg";
import historicUrl from "../assets/historic.jpg";
import modernUrl from "../assets/modern.jpg";
import roadUrl from "../assets/road.jpg";
import shopsUrl from "../assets/shops.jpg";
import treeUrl from "../assets/tree.webp";
import { canvasTexture, clamp, glowTexture, imageTexture, loadImage, rng } from "./util";

export const PITCH = 96;
export const NX = 6;
export const NZ = 5;
export const ROAD = 7.5;
export const WALK = 4.5;
export const X0 = (-NX * PITCH) / 2;
export const Z0 = (-NZ * PITCH) / 2;
export const roadX = (i: number) => X0 + i * PITCH;
export const roadZ = (j: number) => Z0 + j * PITCH;
export const LIMIT = { minX: X0 - ROAD - WALK, maxX: -X0 + ROAD + WALK, minZ: Z0 - ROAD - WALK, maxZ: -Z0 + ROAD + WALK };

const STREETS_EW = ["ул. Текучёва", "ул. Пушкинская", "ул. Большая Садовая", "ул. Московская", "ул. Станиславского", "ул. Береговая"];
const STREETS_NS = ["пер. Семашко", "пр. Будённовский", "пр. Кировский", "пр. Ворошиловский", "пер. Соборный", "пр. Чехова", "пр. Театральный"];

export function streetName(x: number, z: number) {
  const i = clamp(Math.round((x - X0) / PITCH), 0, NX);
  const j = clamp(Math.round((z - Z0) / PITCH), 0, NZ);
  return Math.abs(x - roadX(i)) < Math.abs(z - roadZ(j)) ? STREETS_NS[i] : STREETS_EW[j];
}

/** Traffic lights. Axis 0 drives north–south, axis 1 east–west. */
export function lightState(axis: number, time: number): "g" | "y" | "r" {
  const t = time % 28;
  if (axis === 0) return t < 11 ? "g" : t < 14 ? "y" : "r";
  return t < 14 ? "r" : t < 25 ? "g" : "y";
}

/** b apartments, h old centre, p park, C cathedral, m market, s police station. Rows run north → south. */
const PLAN = ["bbmbpb", "bphhbb", "bhCpbm", "bbhhbb", "sbbbpb"];

export interface Box { x0: number; x1: number; z0: number; z1: number }

export class Colliders {
  private cells = new Map<string, Box[]>();
  add(x0: number, z0: number, x1: number, z1: number) {
    const b = { x0, x1, z0, z1 };
    for (let cx = Math.floor(x0 / 24); cx <= Math.floor(x1 / 24); cx++)
      for (let cz = Math.floor(z0 / 24); cz <= Math.floor(z1 / 24); cz++) {
        const k = `${cx},${cz}`;
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(b);
      }
    return b;
  }
  near(x: number, z: number, r: number) {
    const out: Box[] = [];
    for (let cx = Math.floor((x - r) / 24); cx <= Math.floor((x + r) / 24); cx++)
      for (let cz = Math.floor((z - r) / 24); cz <= Math.floor((z + r) / 24); cz++) {
        const list = this.cells.get(`${cx},${cz}`);
        if (list) out.push(...list);
      }
    return out;
  }
}

/** Collects geometry per material and per 2×2-block chunk, then merges it. */
class Batch {
  private map = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; cast: boolean }>();
  add(mat: THREE.Material, g: THREE.BufferGeometry, x: number, z: number, cast = false) {
    const key = `${mat.uuid}:${Math.floor((x - X0) / (PITCH * 2))}:${Math.floor((z - Z0) / (PITCH * 2))}:${cast}`;
    let e = this.map.get(key);
    if (!e) this.map.set(key, (e = { mat, geos: [], cast }));
    e.geos.push(g.index ? g.toNonIndexed() : g);
  }
  build(parent: THREE.Object3D) {
    for (const { mat, geos, cast } of this.map.values()) {
      const m = new THREE.Mesh(mergeGeometries(geos)!, mat);
      m.castShadow = cast;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      parent.add(m);
      geos.forEach((g) => g.dispose());
    }
    this.map.clear();
  }
}

function wall(w: number, h: number, x: number, y: number, z: number, rot: number, uRep = 1, vRep = 1, uOff = 0, tint?: THREE.Color) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uRep + uOff, uv.getY(i) * vRep);
  g.rotateY(rot).translate(x, y, z);
  if (tint) {
    const col = new Float32Array(uv.count * 3);
    for (let i = 0; i < uv.count; i++) col.set([tint.r, tint.g, tint.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  }
  return g;
}

/** Horizontal rectangle with world-space UVs. */
function flat(x0: number, z0: number, x1: number, z1: number, y: number, tile: number) {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / tile, -p.getZ(i) / tile);
  return g;
}

const boxGeo = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

interface Style { mat: THREE.MeshStandardMaterial; cols: number; rows: number; cw: number; fh: number }

function litWindows(img: HTMLImageElement, cols: number[], widths: number[], rows: [number, number][], random: () => number) {
  return canvasTexture(512, 512, (c) => {
    c.fillStyle = "#000";
    c.fillRect(0, 0, 512, 512);
    const k = img.width / 512;
    for (const [y0, y1] of rows)
      cols.forEach((x, i) => {
        if (random() > 0.42) return;
        const w = widths[i % widths.length];
        const dx = (x - w / 2) * 512, dy = y0 * 512, dw = w * 512, dh = (y1 - y0) * 512;
        c.globalAlpha = 1;
        c.fillStyle = ["#ffc56e", "#ffd99a", "#ff9f4d", "#cfe0ff"][Math.floor(random() * 4)];
        c.fillRect(dx, dy, dw, dh);
        c.globalAlpha = 0.5;
        c.drawImage(img, dx * k, dy * k, dw * k, dh * k, dx, dy, dw, dh);
      });
    c.globalAlpha = 1;
  }, true);
}

function waterNormals() {
  const n = 256;
  const h = (x: number, y: number) => {
    const u = (x / n) * Math.PI * 2, v = (y / n) * Math.PI * 2;
    return Math.sin(u * 3 + Math.sin(v * 2) * 1.4) + 0.7 * Math.sin(v * 7 + Math.sin(u * 3) * 1.8) + 0.5 * Math.sin(u * 9 - v * 11) + 0.3 * Math.sin(u * 17 + v * 13);
  };
  const d = new Uint8Array(n * n * 4);
  const v = new THREE.Vector3();
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      v.set((h(x - 1, y) - h(x + 1, y)) * 1.2, (h(x, y - 1) - h(x, y + 1)) * 1.2, 1).normalize();
      d.set([v.x * 127 + 128, v.y * 127 + 128, v.z * 127 + 128, 255], (y * n + x) * 4);
    }
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Foliage card seen from three angles; normals point up so it never goes black. */
function treeGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 6; k++) parts.push(new THREE.PlaneGeometry(1.05, 1).translate(0, 0.5, 0).rotateY((k * Math.PI) / 3));
  const g = mergeGeometries(parts)!;
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

export interface Spot { x: number; z: number; heading: number }

export class City {
  readonly group = new THREE.Group();
  readonly colliders = new Colliders();
  readonly parking: (Spot & { police?: boolean })[] = [];
  private footprints: Box[] = [];
  private parks: Box[] = [];
  private batch = new Batch();
  private random = rng(161);
  private styles!: Record<"panel" | "historic" | "brick" | "modern", Style>;
  private shopMat!: THREE.MeshStandardMaterial;
  private signMats: THREE.MeshStandardMaterial[] = [];
  private floodlit: THREE.MeshStandardMaterial[] = [];
  private roofMat = new THREE.MeshStandardMaterial({ color: 0x4d4844, roughness: 0.95 });
  private trimMat = new THREE.MeshStandardMaterial({ color: 0xb7ae9f, roughness: 0.85 });
  private roadMat!: THREE.MeshStandardMaterial;
  private paveMat!: THREE.MeshStandardMaterial;
  private grassMat!: THREE.MeshStandardMaterial;
  private curbMat = new THREE.MeshStandardMaterial({ color: 0x9c968c, roughness: 0.9 });
  private goldMat = new THREE.MeshStandardMaterial({ color: 0xe8b84a, metalness: 1, roughness: 0.22 });
  private water!: THREE.MeshStandardMaterial;
  private lampHeadMat = new THREE.MeshStandardMaterial({ color: 0xfff0d0, emissive: 0xffc47a, emissiveIntensity: 0.2 });
  private lampGlow!: THREE.Points;
  private lampPools!: THREE.InstancedMesh;
  private signal: THREE.MeshStandardMaterial[] = [];
  private jets!: THREE.Points;
  private trees: THREE.Matrix4[] = [];
  private lamps: THREE.Vector3[] = [];

  async build() {
    const [panel, historic, brick, modern, road, shops, tree] = await Promise.all(
      [facadeUrl, historicUrl, brickUrl, modernUrl, roadUrl, shopsUrl, treeUrl].map(loadImage),
    );
    const R = this.random;
    const style = (img: HTMLImageElement, cols: number, rows: number, cw: number, fh: number, xs: number[], ws: number[], ys: [number, number][]): Style => {
      const map = imageTexture(img);
      const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: litWindows(img, xs, ws, ys, R), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.85, bumpMap: map, bumpScale: 1.4, vertexColors: true });
      return { mat, cols, rows, cw, fh };
    };
    const six = [0.082, 0.247, 0.416, 0.582, 0.747, 0.913];
    this.styles = {
      panel: style(panel, 8, 9, 3.25, 2.9, [0.062, 0.188, 0.312, 0.438, 0.563, 0.688, 0.812, 0.938], [0.068, 0.068, 0.116, 0.068, 0.068, 0.116, 0.068, 0.068], Array.from({ length: 9 }, (_, r): [number, number] => [0.022 + r * 0.1115, 0.074 + r * 0.1115])),
      historic: style(historic, 6, 4, 2.8, 4, [0.105, 0.263, 0.421, 0.576, 0.734, 0.892], [0.058], [[0.1, 0.214], [0.32, 0.447], [0.55, 0.683], [0.796, 0.926]]),
      brick: style(brick, 6, 5, 2.7, 3, six, [0.072], [[0.07, 0.165], [0.262, 0.357], [0.455, 0.552], [0.647, 0.74], [0.84, 0.935]]),
      modern: style(modern, 6, 8, 3.6, 3.2, six, [0.128], Array.from({ length: 8 }, (_, r): [number, number] => [0.016 + r * 0.125, 0.11 + r * 0.125])),
    };
    const shopTex = imageTexture(shops);
    this.shopMat = new THREE.MeshStandardMaterial({ map: shopTex, emissiveMap: shopTex, emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.3, metalness: 0.15 });
    const signs = [["ШАУРМА 24", "#b3201d"], ["АПТЕКА", "#0b7a4b"], ["ЦВЕТЫ", "#96285c"], ["ПРОДУКТЫ", "#a85d05"], ["КОФЕЙНЯ", "#4a2f22"], ["ДОНСКАЯ РЫБА", "#0c5d73"], ["РАКИ · ПИВО", "#9c300d"], ["ПЕКАРНЯ", "#7a4a12"], ["СВЯЗЬ", "#3b2a86"], ["ШИНОМОНТАЖ", "#1b4d96"]];
    this.signMats = signs.map(([s, col]) => {
      const t = canvasTexture(512, 80, (c) => {
        c.fillStyle = col;
        c.fillRect(0, 0, 512, 80);
        c.fillStyle = "#fff";
        c.font = "bold 56px Oswald, Arial";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(s, 256, 43, 480);
      });
      return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.4 });
    });

    this.ground(road);
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) this.block(i, j, PLAN[j][i]);
    this.streets();
    this.outskirts();
    this.batch.build(this.group);
    this.plantTrees(tree);
    this.streetLamps();
    this.trafficLights();
  }

  private ground(road: HTMLImageElement) {
    const roadTex = imageTexture(road);
    this.roadMat = new THREE.MeshStandardMaterial({ map: roadTex, bumpMap: roadTex, bumpScale: 0.7, color: 0xc4c4c4, roughness: 0.9 });
    const w = -X0 + ROAD, h = -Z0 + ROAD;
    const asphalt = new THREE.Mesh(flat(-w, -h, w, h, 0, 7), this.roadMat);
    asphalt.receiveShadow = true;
    this.group.add(asphalt);

    const pave = canvasTexture(256, 256, (c) => {
      c.fillStyle = "#9d948a";
      c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 6; i++)
        for (let j = 0; j < 6; j++) {
          const v = 135 + this.random() * 40;
          c.fillStyle = `rgb(${v + 8},${v},${v - 8})`;
          c.fillRect(i * 42.67 + 1.5, j * 42.67 + 1.5, 40, 40);
        }
      for (let i = 0; i < 2500; i++) {
        c.fillStyle = `rgba(0,0,0,${this.random() * 0.18})`;
        c.fillRect(this.random() * 256, this.random() * 256, 2, 2);
      }
    }, true);
    this.paveMat = new THREE.MeshStandardMaterial({ map: pave, roughness: 0.92 });
    const grass = canvasTexture(256, 256, (c) => {
      c.fillStyle = "#4c6630";
      c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 5200; i++) {
        c.fillStyle = [`#5d7a39`, `#3e5626`, `#6d843f`, `#47602c`][Math.floor(this.random() * 4)];
        c.fillRect(this.random() * 256, this.random() * 256, 2, 4);
      }
    }, true);
    this.grassMat = new THREE.MeshStandardMaterial({ map: grass, roughness: 1 });

    // Countryside around the city, stopping at the embankment
    const lawn = new THREE.Mesh(flat(LIMIT.minX - 600, LIMIT.minZ - 600, LIMIT.maxX + 600, LIMIT.maxZ + 6, -0.06, 9), this.grassMat);
    lawn.receiveShadow = true;
    this.group.add(lawn);

    // Don river, embankment and the left bank
    const S = LIMIT.maxZ + 6;
    const wn = waterNormals();
    wn.repeat.set(70, 14);
    this.water = new THREE.MeshStandardMaterial({ color: 0x2e4a52, roughness: 0.1, metalness: 0.65, normalMap: wn, normalScale: new THREE.Vector2(0.35, 0.35) });
    const river = new THREE.Mesh(new THREE.PlaneGeometry(2000, 280).rotateX(-Math.PI / 2), this.water);
    river.position.set(0, -2.2, S + 140);
    this.group.add(river);
    const bank = new THREE.Mesh(flat(-1000, S + 280, 1000, S + 620, -1.4, 9), this.grassMat);
    this.group.add(bank);
    this.batch.add(this.curbMat, boxGeo(LIMIT.maxX - LIMIT.minX + 1200, 3.2, 0.8, 0, -1.45, S + 0.2), 0, S);
    this.batch.add(this.paveMat, flat(LIMIT.minX, LIMIT.maxZ, LIMIT.maxX, S, 0.15, 3), 0, LIMIT.maxZ);
    const iron = new THREE.MeshStandardMaterial({ color: 0x1f2b2a, roughness: 0.45, metalness: 0.6 });
    for (let x = LIMIT.minX; x <= LIMIT.maxX; x += 2.4) this.batch.add(iron, boxGeo(0.1, 1.1, 0.1, x, 0.7, S - 0.6), x, S);
    for (const y of [1.25, 0.75]) for (let x = LIMIT.minX; x < LIMIT.maxX; x += 96) this.batch.add(iron, boxGeo(Math.min(96, LIMIT.maxX - x), 0.08, 0.08, x + Math.min(96, LIMIT.maxX - x) / 2, y, S - 0.6), x, S);
    this.colliders.add(LIMIT.minX - 5, LIMIT.maxZ + 3, LIMIT.maxX + 5, S + 2);
    // Benches and flower tubs looking over the Don
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a34, roughness: 0.75 });
    const bloom = new THREE.MeshStandardMaterial({ color: 0x9c3b5a, roughness: 0.9 });
    for (let x = LIMIT.minX + 14; x < LIMIT.maxX - 10; x += 24) {
      const z = LIMIT.maxZ + 2.2;
      this.batch.add(wood, boxGeo(2.2, 0.09, 0.55, x, 0.6, z), x, z, true);
      this.batch.add(wood, boxGeo(2.2, 0.5, 0.09, x, 0.98, z - 0.3), x, z, true);
      this.batch.add(iron, boxGeo(0.09, 0.45, 0.5, x - 0.95, 0.37, z), x, z);
      this.batch.add(iron, boxGeo(0.09, 0.45, 0.5, x + 0.95, 0.37, z), x, z);
      this.batch.add(this.trimMat, new THREE.CylinderGeometry(0.55, 0.4, 0.5, 10).translate(x + 12, 0.4, z), x, z, true);
      this.batch.add(bloom, new THREE.SphereGeometry(0.5, 10, 6).scale(1, 0.55, 1).translate(x + 12, 0.72, z), x, z);
      this.colliders.add(x - 1.1, z - 0.4, x + 1.1, z + 0.3);
    }

    // Voroshilovsky bridge in the distance
    const bx = roadX(4) + 30;
    for (let k = 0; k < 7; k++) this.batch.add(this.curbMat, boxGeo(3, 9, 5, bx, 0.8, S + 30 + k * 40), bx, S + 100);
    this.batch.add(this.curbMat, boxGeo(13, 1.6, 300, bx, 5.8, S + 160), bx, S + 100);
    for (const s of [-6.2, 6.2]) this.batch.add(iron, boxGeo(0.15, 1.1, 300, bx + s, 7.1, S + 160), bx, S + 100);
    for (let x = -600; x < 600; x += 9 + this.random() * 6) this.tree(x, S + 292 + this.random() * 70, 8 + this.random() * 7, -1.4, false);
  }

  private tree(x: number, z: number, size: number, y = 0.1, solid = true) {
    this.trees.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.random() * 6.3), new THREE.Vector3(size, size, size)));
    if (solid) this.colliders.add(x - 0.25, z - 0.25, x + 0.25, z + 0.25);
  }

  private building(x0: number, z0: number, x1: number, z1: number, st: Style, floors: number, tint: THREE.Color, street: { n?: boolean; s?: boolean; e?: boolean; w?: boolean }) {
    const G = 4.4, up = floors * st.fh, h = G + up;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    const sides: [number, number, number, number, boolean | undefined][] = [
      [w, cx, z1, 0, street.s], [w, cx, z0, Math.PI, street.n], [d, x1, cz, Math.PI / 2, street.e], [d, x0, cz, -Math.PI / 2, street.w],
    ];
    for (const [len, px, pz, rot, shop] of sides) {
      const cols = Math.max(1, Math.round(len / st.cw));
      const off = Math.floor(this.random() * st.cols) / st.cols;
      this.batch.add(st.mat, wall(len, up, px, G + up / 2, pz, rot, cols / st.cols, floors / st.rows, off, tint), cx, cz, true);
      const nx = Math.sin(rot), nz = Math.cos(rot);
      if (!shop) {
        this.batch.add(st.mat, wall(len, G, px, G / 2, pz, rot, cols / st.cols, 1 / st.rows, off, tint), cx, cz, true);
        continue;
      }
      this.batch.add(this.shopMat, wall(len, G, px + nx * 0.12, G / 2, pz + nz * 0.12, rot, Math.max(1, Math.round(len / 9.6))), cx, cz);
      const ledge = new THREE.BoxGeometry(len, 0.22, 0.5).rotateY(rot).translate(px + nx * 0.15, G + 0.08, pz + nz * 0.15);
      this.batch.add(this.trimMat, ledge, cx, cz);
      const n = Math.max(1, Math.floor(len / 11));
      for (let k = 0; k < n; k++) {
        const t = ((k + 0.5) / n - 0.5) * len;
        const sign = this.signMats[Math.floor(this.random() * this.signMats.length)];
        this.batch.add(sign, wall(Math.min(5.4, len / n - 1), 0.62, px + nx * 0.2 + nz * t, G - 0.42, pz + nz * 0.2 - nx * t, rot), cx, cz);
      }
    }
    this.batch.add(this.roofMat, flat(x0, z0, x1, z1, h, 8), cx, cz);
    for (const [bw, bd, bx, bz] of [[w + 0.3, 0.35, cx, z0], [w + 0.3, 0.35, cx, z1], [0.35, d, x0, cz], [0.35, d, x1, cz]])
      this.batch.add(this.trimMat, boxGeo(bw, 0.8, bd, bx, h + 0.25, bz), cx, cz, true);
    for (let k = 0; k < 3; k++) this.batch.add(this.trimMat, boxGeo(1.6, 0.9, 1.3, x0 + 2 + this.random() * Math.max(0, w - 4), h + 0.45, z0 + 2 + this.random() * Math.max(0, d - 4)), cx, cz);
    this.footprints.push(this.colliders.add(x0 - 0.15, z0 - 0.15, x1 + 0.15, z1 + 0.15));
  }

  private randomStyle(kind: string): [Style, number] {
    const r = this.random();
    const S = this.styles;
    if (kind === "h") return r < 0.8 ? [S.historic, 2 + Math.floor(this.random() * 3)] : [S.brick, 3];
    if (r < 0.42) return [S.panel, 5 + Math.floor(this.random() * 5)];
    if (r < 0.74) return [S.brick, 4 + Math.floor(this.random() * 2)];
    if (r < 0.86) return [S.historic, 3 + Math.floor(this.random() * 2)];
    return [S.modern, 6 + Math.floor(this.random() * 7)];
  }

  private block(i: number, j: number, kind: string) {
    const x0 = roadX(i) + ROAD + WALK, x1 = roadX(i + 1) - ROAD - WALK;
    const z0 = roadZ(j) + ROAD + WALK, z1 = roadZ(j + 1) - ROAD - WALK;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const R = this.random;
    const floor = (m: THREE.Material, ax: number, az: number, bx: number, bz: number, y: number, tile: number) => this.batch.add(m, flat(ax, az, bx, bz, y, tile), cx, cz);

    // Pavement slab with kerbs around every block
    const a = roadX(i) + ROAD, b = roadX(i + 1) - ROAD, c = roadZ(j) + ROAD, d = roadZ(j + 1) - ROAD;
    floor(this.paveMat, a, c, b, d, 0.15, 3);
    for (const [w, dp, x, z] of [[b - a, 0.28, cx, c + 0.14], [b - a, 0.28, cx, d - 0.14], [0.28, d - c, a + 0.14, cz], [0.28, d - c, b - 0.14, cz]])
      this.batch.add(this.curbMat, boxGeo(w, 0.18, dp, x, 0.08, z), cx, cz);

    if (kind === "b" || kind === "h") {
      const D = 13;
      const tints = [0xffffff, 0xf6ddc6, 0xdfe8ee, 0xfff0cf, 0xf0c8b4, 0xdbe6d3];
      const strip = (from: number, to: number, make: (s0: number, s1: number, first: boolean, last: boolean) => void) => {
        let p = from;
        while (p < to - 10) {
          let len = 16 + R() * 18;
          if (to - (p + len) < 14) len = to - p;
          make(p, p + len, p === from, p + len >= to - 0.01);
          p += len + (R() < 0.22 ? 4.5 : 0);
        }
      };
      const put = (ax: number, az: number, bx: number, bz: number, street: { n?: boolean; s?: boolean; e?: boolean; w?: boolean }) => {
        const [st, floors] = this.randomStyle(kind);
        const tint = new THREE.Color(st === this.styles.modern ? 0xffffff : tints[Math.floor(R() * tints.length)]);
        this.building(ax, az, bx, bz, st, floors, tint, street);
      };
      strip(x0, x1, (s0, s1, first, last) => put(s0, z0, s1, z0 + D, { n: true, w: first, e: last }));
      strip(x0, x1, (s0, s1, first, last) => put(s0, z1 - D, s1, z1, { s: true, w: first, e: last }));
      strip(z0 + D + 6, z1 - D - 6, (s0, s1) => put(x0, s0, x0 + D, s1, { w: true }));
      strip(z0 + D + 6, z1 - D - 6, (s0, s1) => put(x1 - D, s0, x1, s1, { e: true }));
      floor(this.grassMat, x0 + D + 3, z0 + D + 3, x1 - D - 3, z1 - D - 3, 0.165, 5);
      for (let k = 0; k < 9; k++) this.tree(x0 + D + 5 + R() * (x1 - x0 - 2 * D - 10), z0 + D + 5 + R() * (z1 - z0 - 2 * D - 10), 4 + R() * 3, 0.15);
    } else if (kind === "p") {
      this.parks.push({ x0, x1, z0, z1 });
      floor(this.grassMat, x0, z0, x1, z1, 0.165, 5);
      floor(this.paveMat, cx - 2, z0, cx + 2, z1, 0.175, 3);
      floor(this.paveMat, x0, cz - 2, x1, cz + 2, 0.18, 3);
      this.fountain(cx, cz);
      for (let k = 0; k < 46; k++) {
        const x = x0 + 3 + R() * (x1 - x0 - 6), z = z0 + 3 + R() * (z1 - z0 - 6);
        if (Math.abs(x - cx) < 5 || Math.abs(z - cz) < 5 || Math.hypot(x - cx, z - cz) < 13) continue;
        this.tree(x, z, 5 + R() * 4, 0.15);
      }
      const wood = new THREE.MeshStandardMaterial({ color: 0x7a5232, roughness: 0.8 });
      for (const s of [-1, 1])
        for (let k = 1; k < 4; k++)
          for (const t of [-1, 1]) {
            const x = cx + s * 3, z = cz + t * (k * 8 + 4);
            this.batch.add(wood, boxGeo(0.55, 0.1, 2, x, 0.6, z), x, z, true);
            this.batch.add(wood, boxGeo(0.12, 0.55, 2, x + s * 0.3, 0.95, z), x, z, true);
            this.colliders.add(x - 0.4, z - 1, x + 0.4, z + 1);
          }
    } else if (kind === "C") this.cathedral(cx, cz);
    else if (kind === "m") {
      floor(this.roadMat, x0, z0 + 14, x1, z1, 0.165, 7);
      for (let k = 0; k < 5; k++) {
        const x = x0 + 8 + k * 14;
        const sign = this.signMats[(k * 3) % this.signMats.length];
        const body = new THREE.MeshStandardMaterial({ color: [0x8c3b2e, 0x2f6f6a, 0xb08a3e, 0x3e5a8a, 0x6a4a7a][k], roughness: 0.7 });
        this.batch.add(body, boxGeo(9, 3.2, 6, x, 1.75, z0 + 5), x, z0, true);
        this.batch.add(this.trimMat, boxGeo(9.6, 0.25, 7.4, x, 3.45, z0 + 5.5), x, z0, true);
        this.batch.add(sign, wall(6, 0.9, x, 2.75, z0 + 8.05, 0), x, z0);
        this.footprints.push(this.colliders.add(x - 4.5, z0 + 2, x + 4.5, z0 + 8));
      }
      for (let row = 0; row < 2; row++)
        for (let k = 0; k < 12; k++) {
          const x = x0 + 5 + k * 5.6, z = z0 + 30 + row * 24;
          this.batch.add(this.trimMat, boxGeo(0.12, 0.02, 5, x - 2.8, 0.175, z), x, z);
          if (R() < 0.4) this.parking.push({ x, z, heading: row ? Math.PI : 0 });
        }
    } else if (kind === "s") {
      floor(this.roadMat, x0, z0 + 30, x1, z1, 0.165, 7);
      this.building(x0 + 10, z0 + 4, x1 - 10, z0 + 20, this.styles.historic, 2, new THREE.Color(0xdde6f0), {});
      const board = canvasTexture(1024, 128, (cv) => {
        cv.fillStyle = "#0a3f86";
        cv.fillRect(0, 0, 1024, 128);
        cv.fillStyle = "#fff";
        cv.font = "bold 78px Oswald, Arial";
        cv.textAlign = "center";
        cv.textBaseline = "middle";
        cv.fillText("ПОЛИЦИЯ · ОТДЕЛ ГИБДД", 512, 68, 980);
      });
      const boardMat = new THREE.MeshStandardMaterial({ map: board, emissiveMap: board, emissive: 0xffffff, emissiveIntensity: 0.25 });
      this.batch.add(boardMat, wall(20, 2.5, cx, 4.2, z0 + 20.3, 0), cx, cz);
      this.batch.add(this.trimMat, boxGeo(7, 0.3, 3, cx, 2.7, z0 + 21.4), cx, cz, true);
      for (let k = 0; k < 8; k++) {
        const x = x0 + 8 + k * 8;
        this.batch.add(this.trimMat, boxGeo(0.14, 0.02, 6, x - 4, 0.175, z0 + 44), x, cz);
        if (k % 2 === 0) this.parking.push({ x, z: z0 + 44, heading: 0, police: true });
      }
      // Russian flag on a mast
      const fx = x0 + 5, fz = z0 + 28;
      this.batch.add(this.trimMat, boxGeo(0.18, 10, 0.18, fx, 5, fz), fx, fz, true);
      [0xffffff, 0x1c57a7, 0xd52b1e].forEach((col, k) => this.batch.add(new THREE.MeshStandardMaterial({ color: col, roughness: 0.7 }), boxGeo(2.6, 0.55, 0.05, fx + 1.4, 9.6 - k * 0.55, fz), fx, fz));
      this.colliders.add(fx - 0.3, fz - 0.3, fx + 0.3, fz + 0.3);
    }
  }

  private fountain(x: number, z: number) {
    const stone = new THREE.MeshStandardMaterial({ color: 0xcfc6b8, roughness: 0.7, side: THREE.DoubleSide });
    this.batch.add(stone, new THREE.CylinderGeometry(6, 6.3, 0.9, 32, 1, true).translate(x, 0.6, z), x, z, true);
    this.batch.add(stone, new THREE.TorusGeometry(6, 0.22, 8, 40).rotateX(Math.PI / 2).translate(x, 1.05, z), x, z);
    this.batch.add(stone, new THREE.CylinderGeometry(0.5, 0.9, 2.4, 12).translate(x, 1.3, z), x, z, true);
    const pool = new THREE.MeshStandardMaterial({ color: 0x4f8ea0, roughness: 0.05, metalness: 0.5 });
    this.batch.add(pool, new THREE.CircleGeometry(5.9, 32).rotateX(-Math.PI / 2).translate(x, 0.82, z), x, z);
    this.colliders.add(x - 5.5, z - 5.5, x + 5.5, z + 5.5);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(420 * 3), 3));
    this.jets = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xdff4ff, size: 0.22, map: glowTexture(), transparent: true, depthWrite: false }));
    this.jets.position.set(x, 0, z);
    this.group.add(this.jets);
  }

  private cathedral(cx: number, cz: number) {
    const tex = canvasTexture(256, 256, (c) => {
      c.fillStyle = "#f3efe4";
      c.fillRect(0, 0, 256, 256);
      c.fillStyle = "#d9b46a";
      c.fillRect(0, 0, 256, 9);
      c.fillRect(0, 238, 256, 6);
      for (const x of [40, 128, 216]) {
        c.fillStyle = "#cbbf9f";
        c.beginPath();
        c.arc(x, 92, 30, Math.PI, 0);
        c.lineTo(x + 30, 200);
        c.lineTo(x - 30, 200);
        c.fill();
        c.fillStyle = "#26313c";
        c.beginPath();
        c.arc(x, 94, 21, Math.PI, 0);
        c.lineTo(x + 21, 190);
        c.lineTo(x - 21, 190);
        c.fill();
        c.fillStyle = "#e7ddc4";
        c.fillRect(x - 2, 76, 4, 114);
        c.fillRect(x - 21, 130, 42, 3);
      }
    }, true);
    const white = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xfff2d8, emissiveIntensity: 0, roughness: 0.75 });
    this.floodlit.push(white);
    const green = new THREE.MeshStandardMaterial({ color: 0x4f7f66, roughness: 0.55, metalness: 0.3 });
    const solid = (w: number, h: number, d: number, x: number, y: number, z: number, repeat = 1) => {
      for (const [len, px, pz, rot] of [[w, x, z + d / 2, 0], [w, x, z - d / 2, Math.PI], [d, x + w / 2, z, Math.PI / 2], [d, x - w / 2, z, -Math.PI / 2]])
        this.batch.add(white, wall(len, h, px, y + h / 2, pz, rot, Math.max(1, Math.round(len / 7)), repeat), x, z, true);
      this.batch.add(green, boxGeo(w + 0.9, 0.5, d + 0.9, x, y + h + 0.2, z), x, z, true);
    };
    const profile = [[0, 0], [3.9, 0], [4.8, 1.2], [4.9, 2.4], [4.3, 3.8], [3, 4.9], [1.5, 5.8], [0.55, 6.8], [0.14, 7.8], [0, 7.9]].map(([r, y]) => new THREE.Vector2(r, y));
    const dome = (x: number, y: number, z: number, s: number, drum: number) => {
      this.batch.add(white, new THREE.CylinderGeometry(3.9 * s, 3.9 * s, drum, 20).translate(x, y + drum / 2, z), x, z, true);
      this.batch.add(this.goldMat, new THREE.LatheGeometry(profile, 32).scale(s, s, s).translate(x, y + drum, z), x, z, true);
      const top = y + drum + 7.9 * s;
      this.batch.add(this.goldMat, boxGeo(0.18, 1.9, 0.18, x, top + 0.8, z), x, z);
      this.batch.add(this.goldMat, boxGeo(1, 0.16, 0.16, x, top + 1.25, z), x, z);
    };
    const bx = cx - 6;
    solid(28, 13, 22, bx, 0.15, cz, 1);
    dome(bx, 13.4, cz, 1.25, 7);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) dome(bx + sx * 10, 13.4, cz + sz * 7.5, 0.55, 4);
    const tx = cx + 18;
    solid(10, 17, 10, tx, 0.15, cz, 2);
    solid(7.6, 11, 7.6, tx, 17.6, cz, 1);
    solid(5.4, 8, 5.4, tx, 29, cz, 1);
    dome(tx, 37.4, cz, 0.62, 3);
    this.footprints.push(this.colliders.add(bx - 14, cz - 11, bx + 14, cz + 11), this.colliders.add(tx - 5, cz - 5, tx + 5, cz + 5));
    for (let k = 0; k < 16; k++) {
      this.tree(cx - 33 + k * 4.4, cz - 30, 5.5, 0.15);
      this.tree(cx - 33 + k * 4.4, cz + 30, 5.5, 0.15);
    }
  }

  /** Markings, zebras, stop lines, outer pavements and kerbside trees. */
  private streets() {
    const pos: number[] = [];
    const quad = (ax: number, az: number, bx: number, bz: number) => pos.push(ax, 0.012, az, ax, 0.012, bz, bx, 0.012, bz, ax, 0.012, az, bx, 0.012, bz, bx, 0.012, az);
    // One road segment described along its own axis: s runs along, t across
    const segment = (horizontal: boolean, c: number, from: number, to: number) => {
      const q = (s0: number, t0: number, s1: number, t1: number) =>
        horizontal ? quad(s0, c + Math.min(t0, t1), s1, c + Math.max(t0, t1)) : quad(c + Math.min(t0, t1), s0, c + Math.max(t0, t1), s1);
      const a = from + 12.4, b = to - 12.4;
      q(a, -0.24, b, -0.12);
      q(a, 0.12, b, 0.24);
      q(a, -7.12, b, -7);
      q(a, 7, b, 7.12);
      for (let s = a + 1; s < b - 3; s += 8) {
        q(s, -3.66, s + 3, -3.54);
        q(s, 3.54, s + 3, 3.66);
      }
      // stop lines sit on the driver's right-hand half
      const right = horizontal ? 1 : -1;
      q(b - 0.1, 0.25 * right, b + 0.35, 7 * right);
      q(a - 0.35, -0.25 * right, a + 0.1, -7 * right);
      for (let t = -6.6; t < 6.6; t += 1.15) {
        q(from + 8.2, t, from + 11.1, t + 0.6);
        q(to - 11.1, t, to - 8.2, t + 0.6);
      }
    };
    for (let i = 0; i <= NX; i++) for (let j = 0; j < NZ; j++) segment(false, roadX(i), roadZ(j), roadZ(j + 1));
    for (let j = 0; j <= NZ; j++) for (let i = 0; i < NX; i++) segment(true, roadZ(j), roadX(i), roadX(i + 1));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    const paint = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xd9d8d2, roughness: 0.65, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    paint.receiveShadow = true;
    this.group.add(paint);

    const w = -X0 + ROAD, h = -Z0 + ROAD;
    for (const [a, b, c, d] of [[LIMIT.minX, LIMIT.minZ, LIMIT.maxX, -h], [LIMIT.minX, h, LIMIT.maxX, LIMIT.maxZ], [LIMIT.minX, -h, -w, h], [w, -h, LIMIT.maxX, h]])
      this.batch.add(this.paveMat, flat(a, b, c, d, 0.15, 3), (a + c) / 2, (b + d) / 2);
    for (const [bw, bd, x, z] of [[2 * w, 0.28, 0, -h - 0.14], [2 * w, 0.28, 0, h + 0.14], [0.28, 2 * h, -w - 0.14, 0], [0.28, 2 * h, w + 0.14, 0]])
      this.batch.add(this.curbMat, boxGeo(bw, 0.18, bd, x, 0.08, z), x, z);

    const off = ROAD + 2.1;
    for (let i = 0; i <= NX; i++)
      for (let j = 0; j < NZ; j++)
        for (let s = 19; s < PITCH - 14; s += 14) for (const side of [-off, off]) if (this.random() < 0.72) this.tree(roadX(i) + side, roadZ(j) + s, 5.2 + this.random() * 2);
    for (let j = 0; j <= NZ; j++)
      for (let i = 0; i < NX; i++)
        for (let s = 19; s < PITCH - 14; s += 14)
          for (const side of [-off, off]) {
            if (j === NZ && side > 0) continue; // keep the river view open
            if (this.random() < 0.72) this.tree(roadX(i) + s, roadZ(j) + side, 5.2 + this.random() * 2);
          }
  }

  /** Buildings beyond the drivable area so the city doesn't end abruptly. */
  private outskirts() {
    const R = this.random;
    const put = (x: number, z: number) => {
      const st = R() < 0.55 ? this.styles.panel : R() < 0.5 ? this.styles.brick : this.styles.modern;
      const w = 18 + R() * 18, d = 13;
      this.building(x - w / 2, z - d / 2, x + w / 2, z + d / 2, st, 5 + Math.floor(R() * 8), new THREE.Color(R() < 0.5 ? 0xffffff : 0xe8dccd), {});
    };
    for (let row = 0; row < 2; row++) {
      for (let x = LIMIT.minX - 60; x < LIMIT.maxX + 60; x += 42) put(x + R() * 8, LIMIT.minZ - 34 - row * 62);
      for (let z = LIMIT.minZ + 10; z < LIMIT.maxZ - 20; z += 42) {
        put(LIMIT.minX - 34 - row * 62, z + R() * 8);
        put(LIMIT.maxX + 34 + row * 62, z + R() * 8);
      }
    }
  }

  private plantTrees(img: HTMLImageElement) {
    const mat = new THREE.MeshStandardMaterial({ map: imageTexture(img, false), alphaTest: 0.5, color: 0xd6d8c4, roughness: 0.95 });
    // Foliage dissolves near the camera, so a kerbside tree never hides the car
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <clipping_planes_fragment>",
        "#include <clipping_planes_fragment>\n  if (smoothstep(5.0, 11.0, length(vViewPosition)) <= fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453)) discard;",
      );
    };
    const trees = new THREE.InstancedMesh(treeGeometry(), mat, this.trees.length);
    this.trees.forEach((m, i) => trees.setMatrixAt(i, m));
    trees.castShadow = true;
    trees.frustumCulled = false;
    this.group.add(trees);
  }

  private streetLamps() {
    const poles: THREE.Matrix4[] = [], arms: THREE.Matrix4[] = [], heads: THREE.Matrix4[] = [];
    const lamp = (x: number, z: number, dx: number, dz: number) => {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(dx, dz));
      const at = (px: number, y: number, pz: number) => new THREE.Matrix4().compose(new THREE.Vector3(px, y, pz), q, new THREE.Vector3(1, 1, 1));
      poles.push(at(x, 4.1, z));
      arms.push(at(x + dx * 1.1, 8.1, z + dz * 1.1));
      heads.push(at(x + dx * 2.3, 8.04, z + dz * 2.3));
      this.lamps.push(new THREE.Vector3(x + dx * 2.3, 7.9, z + dz * 2.3));
      this.colliders.add(x - 0.18, z - 0.18, x + 0.18, z + 0.18);
    };
    const off = ROAD + 0.7;
    for (let i = 0; i <= NX; i++) for (let j = 0; j < NZ; j++) [24, 48, 72].forEach((s, k) => lamp(roadX(i) + (k % 2 ? off : -off), roadZ(j) + s, k % 2 ? -1 : 1, 0));
    for (let j = 0; j <= NZ; j++) for (let i = 0; i < NX; i++) [24, 48, 72].forEach((s, k) => lamp(roadX(i) + s, roadZ(j) + (k % 2 ? off : -off), 0, k % 2 ? -1 : 1));
    const metal = new THREE.MeshStandardMaterial({ color: 0x3b4446, roughness: 0.45, metalness: 0.7 });
    const inst = (g: THREE.BufferGeometry, m: THREE.Material, list: THREE.Matrix4[]) => {
      const im = new THREE.InstancedMesh(g, m, list.length);
      list.forEach((x, i) => im.setMatrixAt(i, x));
      im.frustumCulled = false;
      this.group.add(im);
      return im;
    };
    inst(new THREE.CylinderGeometry(0.07, 0.13, 8.2, 8), metal, poles).castShadow = true;
    inst(new THREE.BoxGeometry(0.09, 0.09, 2.3), metal, arms);
    inst(new THREE.BoxGeometry(0.34, 0.14, 0.85), this.lampHeadMat, heads);

    const g = new THREE.BufferGeometry().setFromPoints(this.lamps);
    this.lampGlow = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffbd70, size: 4.2, map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.lampGlow.visible = false;
    this.group.add(this.lampGlow);
    const pool = new THREE.MeshBasicMaterial({ color: 0xffb265, map: glowTexture(), transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    this.lampPools = inst(new THREE.PlaneGeometry(19, 19).rotateX(-Math.PI / 2), pool, this.lamps.map((p) => new THREE.Matrix4().makeTranslation(p.x, 0.17, p.z)));
    this.lampPools.visible = false;
  }

  private trafficLights() {
    const poles: THREE.Matrix4[] = [], arms: THREE.Matrix4[] = [], boxes: THREE.Matrix4[] = [];
    const bulbs: THREE.Matrix4[][] = [[], [], [], [], [], []];
    const one = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i <= NX; i++)
      for (let j = 0; j <= NZ; j++) {
        if ((i === 0 || i === NX) && (j === 0 || j === NZ)) continue;
        const approaches: [boolean, number, number][] = [[i > 0, 1, 0], [i < NX, -1, 0], [j > 0, 0, 1], [j < NZ, 0, -1]];
        for (const [exists, dx, dz] of approaches) {
          if (!exists) continue;
          const rx = -dz, rz = dx;
          const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-dx, -dz));
          const at = (x: number, y: number, z: number) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, one);
          const x = roadX(i) - dx * 8.4 + rx * 8.4, z = roadZ(j) - dz * 8.4 + rz * 8.4;
          poles.push(at(x, 3.2, z));
          arms.push(at(x - rx * 2.6, 6.2, z - rz * 2.6));
          this.colliders.add(x - 0.2, z - 0.2, x + 0.2, z + 0.2);
          for (const [hx, hz, hy] of [[x, z, 4], [x - rx * 4.9, z - rz * 4.9, 5.7]]) {
            boxes.push(at(hx, hy, hz));
            const axis = dx ? 1 : 0;
            [0.38, 0, -0.38].forEach((dy, k) => bulbs[axis * 3 + k].push(at(hx - dx * 0.19, hy + dy, hz - dz * 0.19)));
          }
        }
      }
    const metal = new THREE.MeshStandardMaterial({ color: 0x23282b, roughness: 0.5, metalness: 0.6 });
    const inst = (g: THREE.BufferGeometry, m: THREE.Material, list: THREE.Matrix4[]) => {
      const im = new THREE.InstancedMesh(g, m, list.length);
      list.forEach((x, i) => im.setMatrixAt(i, x));
      im.frustumCulled = false;
      this.group.add(im);
    };
    inst(new THREE.CylinderGeometry(0.1, 0.13, 6.4, 8), metal, poles);
    inst(new THREE.BoxGeometry(5.2, 0.1, 0.1), metal, arms);
    inst(new THREE.BoxGeometry(0.46, 1.28, 0.34), metal, boxes);
    const colors = [0xff2a1a, 0xffb000, 0x1cff7a];
    bulbs.forEach((list, k) => {
      const m = new THREE.MeshStandardMaterial({ color: 0x151515, emissive: colors[k % 3], emissiveIntensity: 0.05 });
      this.signal.push(m);
      inst(new THREE.CircleGeometry(0.15, 16), m, list);
    });
  }

  /** Is this point on a raised pavement? */
  onPavement(x: number, z: number) {
    if (x < X0 - ROAD || x > -X0 + ROAD || z < Z0 - ROAD || z > -Z0 + ROAD) return true;
    const dx = (((x - X0) % PITCH) + PITCH) % PITCH, dz = (((z - Z0) % PITCH) + PITCH) % PITCH;
    return dx > ROAD && dx < PITCH - ROAD && dz > ROAD && dz < PITCH - ROAD;
  }

  setLighting(night: number, wet: number) {
    Object.values(this.styles).forEach((s) => (s.mat.emissiveIntensity = night * 1.25));
    this.shopMat.emissiveIntensity = 0.06 + night * 0.85;
    this.signMats.forEach((m) => (m.emissiveIntensity = 0.06 + night * 0.9));
    this.floodlit.forEach((m) => (m.emissiveIntensity = night * 0.35));
    this.lampHeadMat.emissiveIntensity = 0.15 + night * 7;
    this.lampGlow.visible = this.lampPools.visible = night > 0.3;
    this.roadMat.roughness = wet ? 0.16 : 0.9;
    this.roadMat.metalness = wet ? 0.45 : 0;
    this.roadMat.color.setHex(wet ? 0x8c8c8c : 0xc4c4c4);
    this.paveMat.roughness = wet ? 0.3 : 0.92;
    this.paveMat.metalness = wet ? 0.2 : 0;
  }

  update(time: number) {
    const ns = lightState(0, time), ew = lightState(1, time);
    this.signal.forEach((m, k) => (m.emissiveIntensity = (k < 3 ? ns : ew) === ["r", "y", "g"][k % 3] ? 3.4 : 0.04));
    this.water.normalMap!.offset.set(time * 0.008, time * 0.021);
    if (!this.jets) return;
    const p = this.jets.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const u = (time * 0.75 + i * 0.61803) % 1;
      const a = (i % 14) * ((Math.PI * 2) / 14);
      const r = i % 3 === 0 ? 0.2 + Math.sin(i) * 0.15 : u * 3.6;
      const y = i % 3 === 0 ? 2.5 + 4 * u * (1 - u) * 3 : 2.5 + u * 5.2 - u * u * 6.9;
      p.setXYZ(i, Math.cos(a) * r, y, Math.sin(a) * r);
    }
    p.needsUpdate = true;
    this.jets.geometry.computeBoundingSphere();
  }

  /** Static picture of the streets for the radar. */
  drawMap() {
    const scale = 1.5, ox = LIMIT.minX - 160, oz = LIMIT.minZ - 160;
    const cv = document.createElement("canvas");
    cv.width = (LIMIT.maxX - LIMIT.minX + 320) * scale;
    cv.height = (LIMIT.maxZ - LIMIT.minZ + 460) * scale;
    const c = cv.getContext("2d")!;
    const rect = (x0: number, z0: number, x1: number, z1: number, col: string) => {
      c.fillStyle = col;
      c.fillRect((x0 - ox) * scale, (z0 - oz) * scale, (x1 - x0) * scale, (z1 - z0) * scale);
    };
    c.fillStyle = "#232a31";
    c.fillRect(0, 0, cv.width, cv.height);
    rect(ox, LIMIT.maxZ + 6, ox + cv.width, LIMIT.maxZ + 286, "#2f5673");
    rect(X0 - ROAD, Z0 - ROAD, -X0 + ROAD, -Z0 + ROAD, "#9aa1a8");
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) rect(roadX(i) + ROAD, roadZ(j) + ROAD, roadX(i + 1) - ROAD, roadZ(j + 1) - ROAD, "#3a424a");
    this.parks.forEach((b) => rect(b.x0, b.z0, b.x1, b.z1, "#3f6b45"));
    this.footprints.forEach((b) => rect(b.x0, b.z0, b.x1, b.z1, "#6c7681"));
    rect(roadX(4) + 23, LIMIT.maxZ + 6, roadX(4) + 37, LIMIT.maxZ + 286, "#7b828a");
    return { canvas: cv, scale, ox, oz };
  }
}
