// car.js -- real car models (converted by tools/process_cars.py) + a
// procedural wheel set that actually rolls, steers and rides on springs.
//
// Rig: root(position, yaw) > spinG > pitchG > rollG > inner(-COM) > body(springs)
//                                                             > 4x wheel: mount(droop) > steer > spin
// Wheels are siblings of the body, so the body leans on its springs while
// the tyres stay planted on the road.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const COM = 0.55;
let META = null;
const BODY = {};            // id -> {lod0: geometry, lod1: geometry, mat: material}
const PAINT_CACHE = {};

// Paint jobs: hue rotation (radians) + saturation + brightness applied to the
// original texture, so one model can be red, blue, black, white...
export const PAINTS = [
  { name: 'Factory', h: 0, s: 1, b: 1 },
  { name: 'Rosso', h: 2.9, s: 1.4, b: 1.0 },
  { name: 'Azzurro', h: -0.9, s: 1.3, b: 1.1 },
  { name: 'Nero', h: 0, s: 0.15, b: 0.35 },
  { name: 'Bianco', h: 0, s: 0.1, b: 1.8 },
  { name: 'Giallo', h: 3.8, s: 1.5, b: 1.4 },
  { name: 'Verde', h: 1.2, s: 1.2, b: 0.9 },
  { name: 'Arancio', h: 3.4, s: 1.6, b: 1.2 },
];

export async function loadCars(base, onProgress) {
  META = await (await fetch(base + 'cars.json')).json();
  const loader = new GLTFLoader();
  const ids = Object.keys(META);
  let done = 0;
  await Promise.all(ids.map(async (id) => {
    const [g0, g1] = await Promise.all([loader.loadAsync(base + id + '.glb'), loader.loadAsync(base + id + '_lod1.glb')]);
    const m0 = firstMesh(g0.scene), m1 = firstMesh(g1.scene);
    // gltfpack quantizes vertices and stores the dequantize transform on the node
    m0.updateWorldMatrix(true, false); m1.updateWorldMatrix(true, false);
    const geo0 = toFloat(m0.geometry).applyMatrix4(m0.matrixWorld);
    const geo1 = toFloat(m1.geometry).applyMatrix4(m1.matrixWorld);
    BODY[id] = { lod0: geo0, lod1: geo1, src: m0.material };
    done++; if (onProgress) onProgress(done / ids.length);
  }));
  return META;
}
export const carMeta = (id) => META[id];

// quantized (int16, normalized) attributes -> float32 so transforms can be baked in
function toFloat(src) {
  const g = new THREE.BufferGeometry();
  for (const name of Object.keys(src.attributes)) {
    const a = src.attributes[name], out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  g.setIndex(src.index);
  return g;
}
function firstMesh(root) { let m = null; root.traverse((o) => { if (!m && o.isMesh) m = o; }); return m; }

function paintMaterial(id, paintIdx) {
  const key = id + ':' + paintIdx;
  if (PAINT_CACHE[key]) return PAINT_CACHE[key];
  const src = BODY[id].src, p = PAINTS[paintIdx] || PAINTS[0];
  const m = new THREE.MeshPhysicalMaterial({
    map: src.map, normalMap: src.normalMap, roughnessMap: src.roughnessMap, metalnessMap: src.metalnessMap,
    metalness: 1, roughness: 1, clearcoat: 0.9, clearcoatRoughness: 0.06, envMapIntensity: 1.15, side: THREE.DoubleSide,
  });
  m.userData.paint = p;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHue = { value: p.h }; sh.uniforms.uSat = { value: p.s }; sh.uniforms.uBri = { value: p.b };
    sh.fragmentShader = 'uniform float uHue, uSat, uBri;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      {
        // repaint: rotate hue in YIQ space, only where the texture is coloured
        vec3 c = diffuseColor.rgb;
        float Y = dot(c, vec3(0.299, 0.587, 0.114));
        float I = dot(c, vec3(0.596, -0.274, -0.322));
        float Q = dot(c, vec3(0.211, -0.523, 0.312));
        float chroma = length(vec2(I, Q));
        float cs = cos(uHue), sn = sin(uHue);
        vec2 iq = vec2(I * cs - Q * sn, I * sn + Q * cs) * uSat;
        vec3 rc = vec3(Y + 0.956 * iq.x + 0.621 * iq.y, Y - 0.272 * iq.x - 0.647 * iq.y, Y - 1.106 * iq.x + 1.703 * iq.y);
        float paintMask = smoothstep(0.03, 0.10, chroma);   // leave glass, tyres, carbon alone
        diffuseColor.rgb = mix(c, clamp(rc * uBri, 0.0, 1.0), paintMask);
      }`);
  };
  m.customProgramCacheKey = () => 'paint' + paintIdx;
  return (PAINT_CACHE[key] = m);
}

// ---------------------------------------------------------------- wheels
const WHEEL_CACHE = {};
function wheelParts(r, w) {
  const key = r.toFixed(3);
  if (WHEEL_CACHE[key]) return WHEEL_CACHE[key];
  // tyre: lathe profile (rounded sidewall + flat tread), axle along X
  const prof = [];
  const rim = r * 0.7;
  prof.push(new THREE.Vector2(rim, -w * 0.46));
  for (let i = 0; i <= 8; i++) {                         // sidewall bulge -> shoulder
    const t = i / 8, a = t * Math.PI / 2;
    prof.push(new THREE.Vector2(rim + (r - rim) * Math.sin(a), -w * 0.5 + (1 - Math.cos(a)) * w * 0.08 - 0.0));
  }
  prof.push(new THREE.Vector2(r, w * 0.42));
  for (let i = 0; i <= 8; i++) {
    const t = i / 8, a = Math.PI / 2 + t * Math.PI / 2;
    prof.push(new THREE.Vector2(rim + (r - rim) * Math.sin(a), w * 0.5 - (1 + Math.cos(a)) * w * 0.08));
  }
  prof.push(new THREE.Vector2(rim, w * 0.46));
  const tyre = new THREE.LatheGeometry(prof, 40);
  tyre.rotateZ(Math.PI / 2);

  // alloy: barrel + 5 twin spokes + hub + lip, dished toward the outside (+x)
  const parts = [];
  const barrel = new THREE.CylinderGeometry(rim * 0.98, rim * 0.98, w * 0.86, 28, 1, true); barrel.rotateZ(Math.PI / 2); parts.push(barrel);
  const lip = new THREE.TorusGeometry(rim * 0.97, 0.012, 6, 36); lip.rotateY(Math.PI / 2); lip.translate(w * 0.43, 0, 0); parts.push(lip);
  const hub = new THREE.CylinderGeometry(r * 0.16, r * 0.18, 0.06, 16); hub.rotateZ(Math.PI / 2); hub.translate(w * 0.36, 0, 0); parts.push(hub);
  for (let k = 0; k < 5; k++) {
    for (const off of [-0.09, 0.09]) {
      const len = rim - r * 0.15;
      const sp = new THREE.BoxGeometry(0.035, len, r * 0.075);
      sp.translate(0, r * 0.15 + len / 2, 0);
      sp.rotateX((k / 5) * Math.PI * 2 + off);
      sp.translate(w * 0.36, 0, 0);
      parts.push(sp);
    }
  }
  const spokes = mergeGeos(parts);
  const disc = new THREE.CylinderGeometry(rim * 0.8, rim * 0.8, 0.028, 28); disc.rotateZ(Math.PI / 2); disc.translate(w * 0.05, 0, 0);
  const caliper = new THREE.BoxGeometry(0.07, r * 0.36, r * 0.24); caliper.translate(w * 0.12, rim * 0.55, -rim * 0.2);
  const blur = new THREE.CircleGeometry(rim * 0.96, 28); blur.rotateY(Math.PI / 2); blur.translate(w * 0.44, 0, 0);
  return (WHEEL_CACHE[key] = { tyre, spokes, disc, caliper, blur });
}
function mergeGeos(list) {
  const geos = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0; for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

let WMAT = null;
function wheelMats() {
  if (WMAT) return WMAT;
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#1b1b1d'; g.fillRect(0, 0, 64, 256);
  g.fillStyle = '#0c0c0d';                                  // tread grooves
  for (let y = 0; y < 256; y += 16) { g.fillRect(22, y, 20, 8); }
  g.fillRect(0, 0, 64, 3);
  const treadTex = new THREE.CanvasTexture(c); treadTex.wrapS = treadTex.wrapT = THREE.RepeatWrapping; treadTex.repeat.set(1, 1);
  const bc = document.createElement('canvas'); bc.width = bc.height = 128;
  const b = bc.getContext('2d');
  const gr = b.createRadialGradient(64, 64, 10, 64, 64, 64);
  gr.addColorStop(0, 'rgba(90,90,95,0.95)'); gr.addColorStop(0.3, 'rgba(170,172,178,0.85)'); gr.addColorStop(0.85, 'rgba(120,122,128,0.8)'); gr.addColorStop(1, 'rgba(60,60,64,0.9)');
  b.fillStyle = gr; b.fillRect(0, 0, 128, 128);
  WMAT = {
    tyre: new THREE.MeshStandardMaterial({ color: 0xffffff, map: treadTex, roughness: 0.88, metalness: 0 }),
    rim: new THREE.MeshStandardMaterial({ color: 0xc9ccd2, metalness: 1, roughness: 0.28 }),
    rimDark: new THREE.MeshStandardMaterial({ color: 0x2a2b2e, metalness: 0.9, roughness: 0.35 }),
    disc: new THREE.MeshStandardMaterial({ color: 0x8a8a8e, metalness: 0.9, roughness: 0.45 }),
    caliper: new THREE.MeshStandardMaterial({ color: 0xd11a1a, metalness: 0.3, roughness: 0.4 }),
    blur: new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(bc), transparent: true, metalness: 0.9, roughness: 0.35, depthWrite: false }),
  };
  return WMAT;
}

export class CarModel {
  constructor(id, paintIdx, opts) {
    opts = opts || {};
    const M = META[id], B = BODY[id];
    this.id = id; this.meta = M;
    this.root = new THREE.Group();
    this.spinG = new THREE.Group(); this.pitchG = new THREE.Group(); this.rollG = new THREE.Group(); this.inner = new THREE.Group(); this.body = new THREE.Group();
    this.root.add(this.spinG); this.spinG.add(this.pitchG); this.pitchG.add(this.rollG); this.rollG.add(this.inner); this.inner.add(this.body);
    this.spinG.position.y = COM; this.inner.position.y = -COM;
    const mat = paintMaterial(id, paintIdx || 0);
    this.lod = new THREE.LOD();
    const hi = new THREE.Mesh(B.lod0, mat), lo = new THREE.Mesh(B.lod1, mat);
    for (const m of [hi, lo]) { m.castShadow = true; m.receiveShadow = true; }
    this.lod.addLevel(hi, 0); this.lod.addLevel(lo, opts.lodDist || 32);
    this.lod.autoUpdate = true;
    this.body.add(this.lod);

    const W = wheelParts(M.wheelR, 0.3), WM = wheelMats();
    const rimMat = opts.darkRims ? WM.rimDark : WM.rim;
    this.wheels = [];
    for (const [side, front] of [[1, true], [-1, true], [1, false], [-1, false]]) {
      const mount = new THREE.Group(), steer = new THREE.Group(), spin = new THREE.Group();
      mount.position.set(side * M.hubX, M.hubY, front ? M.hubZf : M.hubZr);
      const flip = side < 0 ? -1 : 1;                       // mirror so the dished face points outward
      const tyre = new THREE.Mesh(W.tyre, WM.tyre); tyre.castShadow = true;
      const spokes = new THREE.Mesh(W.spokes, rimMat);
      const disc = new THREE.Mesh(W.disc, WM.disc);
      spin.add(tyre, spokes, disc);
      spin.scale.x = flip;
      const cal = new THREE.Mesh(W.caliper, WM.caliper); cal.scale.x = flip;
      const blur = new THREE.Mesh(W.blur, WM.blur); blur.scale.x = flip;
      steer.add(spin, cal, blur);
      mount.add(steer);
      this.inner.add(mount);
      this.wheels.push({ side, front, mount, steer, spin, spokes, blur, angle: 0, baseY: M.hubY });
    }
    this.susp = { p: 0, pv: 0, r: 0, rv: 0, y: 0, yv: 0 };
    this.lastVF = 0;
  }

  setPaint(idx) {
    const m = paintMaterial(this.id, idx);
    this.lod.levels.forEach((l) => (l.object.material = m));
  }

  _spring(k, target, stiff, damp, dt) {
    const s = this.susp, v = k + 'v';
    s[v] += ((target - s[k]) * stiff - s[v] * damp) * dt;
    s[k] += s[v] * dt;
    return s[k];
  }

  // sim: {x,y,z,h, spin,pitch,roll, vF, latAcc, steerVis, wheelF, wheelR, grounded, landImpulse}
  update(sim, dt) {
    const M = this.meta;
    this.root.position.set(sim.x, sim.y, sim.z);
    this.root.rotation.y = sim.h;
    this.spinG.rotation.y = sim.spin || 0;
    this.pitchG.rotation.x = sim.pitch || 0;
    this.rollG.rotation.z = sim.roll || 0;
    // springs driven by real accelerations (nose dives on braking, squats on launch, leans in corners)
    const accLong = dt > 0 ? (sim.vF - this.lastVF) / dt : 0;
    this.lastVF = sim.vF;
    const g = sim.grounded !== false;
    if (sim.landImpulse) { this.susp.yv -= sim.landImpulse * 0.6; sim.landImpulse = 0; }
    const p = this._spring('p', g ? THREE.MathUtils.clamp(-accLong * 0.0028, -0.045, 0.045) : 0, 90, 11, dt);
    const r = this._spring('r', g ? THREE.MathUtils.clamp(-(sim.latAcc || 0) * 0.0035, -0.05, 0.05) : 0, 90, 10, dt);
    const y = this._spring('y', 0, 140, 11, dt);
    this.body.rotation.set(p, 0, r);
    this.body.position.y = y * 0.12;

    // Ackermann: inner front wheel turns tighter than the outer one
    const d = sim.steerVis || 0, wb = M.hubZf - M.hubZr, tw = M.hubX * 2;
    let aIn = d, aOut = d;
    if (Math.abs(d) > 1e-3) {
      const R = wb / Math.tan(Math.abs(d));
      aIn = Math.sign(d) * Math.atan(wb / Math.max(0.5, R - tw / 2));
      aOut = Math.sign(d) * Math.atan(wb / (R + tw / 2));
    }
    for (const w of this.wheels) {
      const surf = w.front ? sim.wheelF : sim.wheelR;
      w.angle = (w.angle + (surf / M.wheelR) * dt) % (Math.PI * 2);
      w.spin.rotation.x = w.angle;
      const fast = Math.abs(surf / M.wheelR) > 30;        // spokes would strobe: swap to a blurred disc
      w.spokes.visible = !fast; w.blur.visible = fast;
      if (w.front) {
        const inner = (d > 0) === (w.side < 0);            // car's right side is -x
        w.steer.rotation.y = -(inner ? aIn : aOut);
      }
      // wheels follow the body's pitch/roll/heave a little (suspension travel), droop in the air
      const travel = -y * 0.12 + (w.front ? -p : p) * Math.abs(M.hubZf) * 0.4 + (w.side > 0 ? r : -r) * M.hubX * 0.4;
      const target = w.baseY + (g ? THREE.MathUtils.clamp(travel, -0.05, 0.05) : -0.08);
      w.mount.position.y = THREE.MathUtils.damp(w.mount.position.y, target, 14, dt);
    }
  }
}
