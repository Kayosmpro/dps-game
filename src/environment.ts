import * as THREE from "three";

export interface Preset {
  name: string;
  elevation: number; azimuth: number; sun: number; sunI: number;
  sky: number; ground: number; hemi: number;
  top: number; horizon: number; cloud: number; cover: number; stars: number; disc: number;
  fog: number; near: number; far: number;
  night: number; wet: number; exposure: number; env: number;
}

export const PRESETS: Preset[] = [
  { name: "День", elevation: 44, azimuth: -35, sun: 0xfff0da, sunI: 2.9, sky: 0xbcd6ff, ground: 0x8a7a66, hemi: 0.9, top: 0x2f6cc0, horizon: 0xb5cfe8, cloud: 0xf2f5f8, cover: 0.46, stars: 0, disc: 1, fog: 0xb4c9de, near: 120, far: 640, night: 0, wet: 0, exposure: 0.92, env: 0.8 },
  { name: "Закат", elevation: 13, azimuth: -68, sun: 0xffa35c, sunI: 3.3, sky: 0xd9a896, ground: 0x5a463c, hemi: 0.85, top: 0x29457c, horizon: 0xf09a62, cloud: 0xf0a988, cover: 0.52, stars: 0, disc: 1.3, fog: 0xc9957f, near: 90, far: 540, night: 0.42, wet: 0, exposure: 1, env: 0.9 },
  { name: "Ночь", elevation: 46, azimuth: -30, sun: 0xa9bdff, sunI: 1.1, sky: 0x5d74b4, ground: 0x35303a, hemi: 1.35, top: 0x050c1d, horizon: 0x1d2c4e, cloud: 0x222e4a, cover: 0.4, stars: 1, disc: 0.2, fog: 0x121c32, near: 70, far: 430, night: 1, wet: 0, exposure: 1.15, env: 0.8 },
  { name: "Дождь", elevation: 40, azimuth: -20, sun: 0xcdd8e6, sunI: 0.9, sky: 0xaebacb, ground: 0x4d4a47, hemi: 1.25, top: 0x525c69, horizon: 0x959ea8, cloud: 0x848c96, cover: 0.96, stars: 0, disc: 0, fog: 0x8a949f, near: 40, far: 330, night: 0.45, wet: 1, exposure: 0.95, env: 1.1 },
];

const vertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w;
}`;

const fragment = /* glsl */ `
uniform vec3 top, horizon, sunColor, cloudColor, sunDir;
uniform float cover, time, stars, disc;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.3; a *= 0.5; }
  return v;
}
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(horizon, top, pow(h, 0.5));
  float s = max(dot(d, sunDir), 0.0);
  col += sunColor * (pow(s, 1400.0) * 12.0 + pow(s, 14.0) * 0.26) * disc;
  if (stars > 0.0) {
    vec2 g = floor(d.xz / (d.y + 0.35) * 240.0);
    col += vec3(step(0.9962, hash(g)) * stars * smoothstep(0.04, 0.3, h) * (0.35 + hash(g + 3.1)));
  }
  vec2 uv = d.xz / (h + 0.13) * 1.35 + vec2(time * 0.006, time * 0.002);
  float n = fbm(uv);
  float c = smoothstep(1.0 - cover, 1.0 - cover + 0.3, n + 0.09) * smoothstep(0.0, 0.13, d.y);
  float shade = clamp((n - fbm(uv + sunDir.xz * 0.14)) * 3.0 + 0.45, 0.0, 1.0);
  col = mix(col, cloudColor * (0.66 + 0.6 * shade) + sunColor * pow(s, 8.0) * 0.3 * disc, c * 0.93);
  if (d.y < 0.0) col = mix(horizon, horizon * 0.45, clamp(-d.y * 4.0, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}`;

export class Environment {
  preset = PRESETS[0];
  index = 0;
  private sun = new THREE.DirectionalLight(0xffffff, 3);
  private hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  private dir = new THREE.Vector3(0, 1, 0);
  private uniforms = {
    top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunColor: { value: new THREE.Color() },
    cloudColor: { value: new THREE.Color() }, sunDir: { value: this.dir }, cover: { value: 0.5 }, time: { value: 0 }, stars: { value: 0 }, disc: { value: 1 },
  };
  private sky: THREE.Mesh;
  private envScene = new THREE.Scene();
  private envGround = new THREE.MeshBasicMaterial();
  private envBlocks = new THREE.MeshBasicMaterial();
  private pmrem: THREE.PMREMGenerator;
  private envMap?: THREE.WebGLRenderTarget;
  private rain: THREE.LineSegments;
  private drops = new Float32Array(1500 * 3);

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer) {
    const material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: vertex, fragmentShader: fragment, side: THREE.BackSide, depthWrite: false });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), material);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    // What the paintwork reflects: sky, a dark street and a ring of rooftops
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene.add(this.sky.clone());
    const ground = new THREE.Mesh(new THREE.CircleGeometry(200, 32).rotateX(-Math.PI / 2), this.envGround);
    ground.position.y = -3;
    this.envScene.add(ground);
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2, h = 6 + ((i * 7) % 11) * 2;
      const b = new THREE.Mesh(new THREE.BoxGeometry(9, h, 6), this.envBlocks);
      b.position.set(Math.cos(a) * 60, h / 2 - 3, Math.sin(a) * 60);
      b.lookAt(0, b.position.y, 0);
      this.envScene.add(b);
    }

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -48;
    c.right = c.top = 48;
    c.near = 10;
    c.far = 190;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun, this.sun.target, this.hemi);
    scene.fog = new THREE.Fog(0xffffff, 100, 600);

    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(1500 * 6), 3));
    for (let i = 0; i < 1500; i++) this.drops.set([Math.random() * 44 - 22, Math.random() * 18, Math.random() * 44 - 22], i * 3);
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xbfd3ea, transparent: true, opacity: 0.34, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    scene.add(this.rain);
  }

  set(index: number) {
    const p = (this.preset = PRESETS[(this.index = index % PRESETS.length)]);
    const el = THREE.MathUtils.degToRad(p.elevation), az = THREE.MathUtils.degToRad(p.azimuth);
    this.dir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    const u = this.uniforms;
    u.top.value.set(p.top);
    u.horizon.value.set(p.horizon);
    u.sunColor.value.set(p.sun);
    u.cloudColor.value.set(p.cloud);
    u.cover.value = p.cover;
    u.stars.value = p.stars;
    u.disc.value = p.disc;
    this.sun.color.set(p.sun);
    this.sun.intensity = p.sunI;
    this.hemi.color.set(p.sky);
    this.hemi.groundColor.set(p.ground);
    this.hemi.intensity = p.hemi;
    const fog = this.scene.fog as THREE.Fog;
    fog.color.set(p.fog);
    fog.near = p.near;
    fog.far = p.far;
    this.renderer.toneMappingExposure = p.exposure;
    this.envGround.color.set(p.fog).multiplyScalar(0.18);
    this.envBlocks.color.set(p.fog).multiplyScalar(0.4);
    this.envMap?.dispose();
    this.envMap = this.pmrem.fromScene(this.envScene, 0, 0.1, 1000);
    this.scene.environment = this.envMap.texture;
    this.scene.environmentIntensity = p.env;
    this.rain.visible = p.wet > 0;
    return p;
  }

  set shadows(on: boolean) {
    this.sun.castShadow = on;
  }

  update(dt: number, t: number, camera: THREE.Camera, focus: THREE.Vector3) {
    this.uniforms.time.value = t;
    this.sky.position.copy(camera.position);
    const fx = Math.round(focus.x), fz = Math.round(focus.z);
    this.sun.target.position.set(fx, 0, fz);
    this.sun.position.set(fx + this.dir.x * 90, this.dir.y * 90, fz + this.dir.z * 90);
    if (!this.rain.visible) return;
    const pos = this.rain.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < 1500; i++) {
      let y = this.drops[i * 3 + 1] - dt * 19;
      if (y < 0) y += 18;
      this.drops[i * 3 + 1] = y;
      const x = camera.position.x + this.drops[i * 3], z = camera.position.z + this.drops[i * 3 + 2];
      pos.setXYZ(i * 2, x, y, z);
      pos.setXYZ(i * 2 + 1, x + 0.04, y + 0.55, z);
    }
    pos.needsUpdate = true;
  }

  dispose() {
    this.envMap?.dispose();
    this.pmrem.dispose();
  }
}
