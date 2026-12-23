import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { canvasTexture, clamp, damp, pick } from "./util";

export interface Look { skin: number; hair: number; top: number; pants: number; shoes: number; officer?: boolean }

export const OFFICER: Look = { skin: 0xc99275, hair: 0x2a1d16, top: 0x18233f, pants: 0x151d33, shoes: 0x0b0b0d, officer: true };

export const civilian = (): Look => ({
  skin: pick([0xd3a184, 0xc28a6b, 0xe0b294, 0xa9735a]),
  hair: pick([0x1c130e, 0x3b2616, 0x8a6232, 0x222222, 0x9b9b9b]),
  top: pick([0x26303b, 0x8e2a2a, 0x2e5d7c, 0x4a5540, 0xd8d4cc, 0x1b1b1d, 0xb8862f, 0x57406e]),
  pants: pick([0x232936, 0x2f3d55, 0x1a1a1c, 0x5a5348]),
  shoes: pick([0x111111, 0x3a2a1e, 0xd8d8d8]),
});

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
let vestText: THREE.MeshStandardMaterial | undefined;
let stripes: THREE.CanvasTexture | undefined;

type Part = [THREE.BufferGeometry, number];
function solid(list: Part[]) {
  const geos = list.map(([g, color]) => {
    const flat = g.index ? g.toNonIndexed() : g;
    const c = new THREE.Color(color);
    const n = flat.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
    flat.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    return flat;
  });
  const m = new THREE.Mesh(mergeGeometries(geos)!, material);
  m.castShadow = true;
  return m;
}

const sphere = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => new THREE.SphereGeometry(r, 10, 8).scale(sx, sy, sz).translate(x, y, z);
const capsule = (r: number, len: number, y: number) => new THREE.CapsuleGeometry(r, len, 2, 8).translate(0, y, 0);
const block = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0.35) => new RoundedBoxGeometry(w, h, d, 1, Math.min(w, h, d) * r).translate(x, y, z);
const lathe = (pts: [number, number][], sx: number, sz: number, open = false) => {
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 14);
  if (open) g.computeVertexNormals();
  return g.scale(sx, 1, sz);
};

export class Person {
  readonly root = new THREE.Group();
  private hips = new THREE.Group();
  private chest = new THREE.Group();
  private arms: { shoulder: THREE.Group; elbow: THREE.Group }[] = [];
  private legs: { hip: THREE.Group; knee: THREE.Group }[] = [];
  private baton?: THREE.Mesh;
  private phase = Math.random() * 6;
  private amp = 0;
  private lift = 0;
  pose: "stand" | "baton" | "talk" = "stand";

  constructor(look: Look) {
    const { skin, hair, top, pants, shoes, officer } = look;
    this.hips.position.y = 0.93;
    this.root.add(this.hips);
    this.hips.add(this.chest);

    const torso: Part[] = [
      [lathe([[0.001, -0.02], [0.14, -0.02], [0.138, 0.1], [0.133, 0.19], [0.162, 0.36], [0.17, 0.45], [0.145, 0.53], [0.06, 0.58], [0.001, 0.585]], 1.17, 0.74), top],
      [block(0.3, 0.17, 0.19, 0, -0.05, 0), pants],
      [new THREE.CylinderGeometry(0.048, 0.056, 0.11, 12).translate(0, 0.61, 0), skin],
    ];
    if (officer) {
      torso.push([lathe([[0.143, 0.06], [0.143, 0.19], [0.17, 0.36], [0.178, 0.45], [0.155, 0.525], [0.08, 0.575]], 1.19, 0.77), 0xb9e011]);
      for (const y of [0.1, 0.175]) torso.push([lathe([[0.147, y], [0.152, y + 0.035]], 1.2, 0.78, true), 0xdfe6ea]);
      torso.push([lathe([[0.147, 0.0], [0.147, 0.055]], 1.19, 0.77, true), 0xeeeeea]);
      torso.push([block(0.055, 0.012, 0.075, 0.165, 0.548, 0, 0.2), 0x0d1430], [block(0.055, 0.012, 0.075, -0.165, 0.548, 0, 0.2), 0x0d1430]);
      for (const x of [0.165, -0.165]) torso.push([sphere(0.01, x, 0.556, 0), 0xe0b648]);
    }
    this.chest.add(solid(torso));

    if (officer) {
      vestText ??= new THREE.MeshStandardMaterial({
        map: canvasTexture(256, 112, (c) => {
          c.fillStyle = "#0d1838";
          c.fillRect(0, 0, 256, 112);
          c.fillStyle = "#fff";
          c.font = "900 92px Oswald, Arial";
          c.textAlign = "center";
          c.textBaseline = "middle";
          c.fillText("ДПС", 128, 60, 240);
        }),
        roughness: 0.6,
      });
      for (const [z, ry, w] of [[-0.139, Math.PI, 0.2], [0.14, 0, 0.13]]) {
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.44), vestText);
        plate.position.set(z > 0 ? 0.075 : 0, 0.36, z);
        plate.rotation.y = ry;
        this.chest.add(plate);
      }
    }

    const head: Part[] = [
      [sphere(0.104, 0, 0.745, 0, 0.93, 1.14, 0.98), skin],
      [sphere(0.014, 0.036, 0.762, 0.093), 0x1a1410], [sphere(0.014, -0.036, 0.762, 0.093), 0x1a1410],
      [new THREE.ConeGeometry(0.017, 0.045, 8).rotateX(0.35).translate(0, 0.732, 0.105), skin],
      [block(0.048, 0.01, 0.012, 0, 0.692, 0.092), 0x8a4a40],
      [sphere(0.025, 0.096, 0.745, 0, 0.45, 1, 0.8), skin], [sphere(0.025, -0.096, 0.745, 0, 0.45, 1, 0.8), skin],
      [block(0.042, 0.009, 0.012, 0.038, 0.785, 0.096), hair], [block(0.042, 0.009, 0.012, -0.038, 0.785, 0.096), hair],
      [new THREE.SphereGeometry(0.108, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52).rotateX(-0.45).scale(0.95, 1.12, 1).translate(0, 0.752, -0.006), hair],
    ];
    if (officer) {
      // Peaked cap with a red band
      head.push(
        [new THREE.CylinderGeometry(0.104, 0.104, 0.045, 24).translate(0, 0.845, 0), 0x131c36],
        [new THREE.CylinderGeometry(0.106, 0.106, 0.012, 24, 1, true).translate(0, 0.838, 0), 0xb3201c],
        [new THREE.CylinderGeometry(0.14, 0.108, 0.04, 24).rotateX(-0.07).translate(0, 0.886, 0.004), 0x1a2647],
        [new THREE.CylinderGeometry(0.115, 0.115, 0.008, 24, 1, false, -Math.PI / 2.6, Math.PI / 1.3).scale(1, 1, 1.25).rotateX(0.22).translate(0, 0.826, 0.022), 0x07070a],
        [sphere(0.018, 0, 0.872, 0.124, 1, 1, 0.5), 0xe0b648],
      );
    }
    this.chest.add(solid(head));

    for (const side of [1, -1]) {
      const shoulder = new THREE.Group(), elbow = new THREE.Group();
      shoulder.position.set(side * 0.228, 0.47, 0);
      elbow.position.y = -0.29;
      shoulder.add(solid([[capsule(0.054, 0.23, -0.14), top], [sphere(0.066, -side * 0.012, -0.012, 0), officer ? 0xb9e011 : top]]));
      const fore: Part[] = [[sphere(0.05, 0, 0, 0), top], [capsule(0.045, 0.2, -0.11), top], [block(0.055, 0.095, 0.045, 0, -0.275, 0.004, 0.45), skin]];
      if (officer) fore.push([new THREE.CylinderGeometry(0.048, 0.048, 0.04, 12, 1, true).translate(0, -0.17, 0), 0xdfe6ea]);
      elbow.add(solid(fore));
      shoulder.add(elbow);
      shoulder.rotation.z = side * 0.07;
      this.chest.add(shoulder);
      this.arms.push({ shoulder, elbow });

      const hip = new THREE.Group(), knee = new THREE.Group();
      hip.position.set(side * 0.09, -0.04, 0);
      knee.position.y = -0.42;
      hip.add(solid([[capsule(0.076, 0.32, -0.2), pants]]));
      knee.add(solid([[sphere(0.072, 0, 0, 0), pants], [capsule(0.062, 0.31, -0.19), pants], [block(0.11, 0.085, 0.25, 0, -0.425, 0.05, 0.4), shoes]]));
      hip.add(knee);
      this.hips.add(hip);
      this.legs.push({ hip, knee });
    }

    if (officer) {
      stripes ??= canvasTexture(8, 128, (c) => {
        for (let i = 0; i < 8; i++) {
          c.fillStyle = i % 2 ? "#111" : "#f5f5f5";
          c.fillRect(0, i * 16, 8, 16);
        }
      });
      this.baton = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.46, 12), new THREE.MeshStandardMaterial({ map: stripes, emissiveMap: stripes, emissive: 0xffffff, emissiveIntensity: 0.18, roughness: 0.4 }));
      this.baton.position.set(0, -0.46, 0.015);
      this.baton.castShadow = true;
      this.arms[1].elbow.add(this.baton);
    }
  }

  set batonVisible(v: boolean) {
    if (this.baton) this.baton.visible = v;
  }

  update(dt: number, speed: number, t: number) {
    this.amp = damp(this.amp, clamp(speed / 1.3, 0, 1), 9, dt);
    this.phase += dt * (speed > 0.05 ? 3 + speed * 1.55 : 1);
    this.lift = damp(this.lift, this.pose === "baton" ? 1 : 0, 9, dt);
    const a = this.amp, run = clamp((speed - 2.4) / 2, 0, 1);
    this.legs.forEach((l, i) => {
      const p = this.phase + i * Math.PI;
      l.hip.rotation.x = -Math.sin(p) * (0.46 + run * 0.36) * a;
      l.knee.rotation.x = Math.max(0, Math.cos(p)) * (0.85 + run * 0.75) * a;
    });
    this.arms.forEach((arm, i) => {
      const p = this.phase + i * Math.PI;
      let sx = Math.sin(p) * (0.34 + run * 0.5) * a, ex = -0.16 - run * 0.9 * a;
      if (this.pose === "talk" && i === 1) {
        sx = -0.45 + Math.sin(t * 2.6) * 0.08;
        ex = -1.15 + Math.sin(t * 3.7) * 0.14;
      }
      if (i === 1 && this.lift > 0.01) {
        sx = sx * (1 - this.lift) - 1.55 * this.lift;
        ex = ex * (1 - this.lift) - 0.12 * this.lift;
      }
      arm.shoulder.rotation.x = damp(arm.shoulder.rotation.x, sx, 14, dt);
      arm.elbow.rotation.x = damp(arm.elbow.rotation.x, ex, 14, dt);
    });
    if (this.baton) this.baton.rotation.z = Math.sin(t * 7) * 0.35 * this.lift;
    this.hips.position.y = 0.93 + Math.abs(Math.cos(this.phase)) * 0.035 * a + run * 0.02;
    this.chest.rotation.x = run * 0.18 * a;
    this.chest.scale.y = 1 + Math.sin(t * 1.9) * 0.004;
  }
}
