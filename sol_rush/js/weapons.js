// weapons.js -- what combat (engine/combat.js) looks like: a minigun turret that
// pops up on the roof and swivels onto its target, spinning barrels, muzzle
// flash, tracers, bullet sparks, damage smoke and flames, and the explosion
// when a car is wrecked: flash, fireball, soot column, shockwave, flying
// debris, a scorch mark, the car thrown into the air and left burnt out until
// it respawns. Everything is pooled: nothing is allocated per frame.
import * as THREE from 'three';
import { Particles } from './fx.js';
import { Tex } from './tex.js';

const TRACERS = 48, DEBRIS = 36, RINGS = 3, SCORCH = 8;
let PARTS = null;

// ---------------------------------------------------------------- shared geometry / materials
function parts() {
  if (PARTS) return PARTS;
  const box = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; };
  const cyl = (r0, r1, h, seg, x, y, z, alongZ) => { const g = new THREE.CylinderGeometry(r0, r1, h, seg); if (alongZ) g.rotateX(Math.PI / 2); g.translate(x, y, z); return g; };
  const merge = (list) => {
    const geos = list.map((g) => (g.index ? g.toNonIndexed() : g));
    let n = 0; for (const g of geos) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
    for (const g of geos) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
    const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    return out;
  };
  // turret, in its own frame: y up from the roof, barrels along +z
  const metal = merge([
    cyl(0.36, 0.42, 0.1, 22, 0, 0.05, 0),              // roof mount plate
    cyl(0.27, 0.27, 0.14, 18, 0, 0.17, 0),             // slewing ring
    box(0.06, 0.36, 0.34, 0.21, 0.36, 0), box(0.06, 0.36, 0.34, -0.21, 0.36, 0),   // yoke
    box(0.3, 0.28, 0.66, 0, 0.42, 0.04),                // receiver
    box(0.7, 0.34, 0.05, 0, 0.47, 0.42),                // gun shield
    cyl(0.12, 0.12, 0.07, 14, 0, 0.42, 0.78, true),     // barrel clamps
    cyl(0.12, 0.12, 0.07, 14, 0, 0.42, 1.28, true),
  ]);
  const olive = merge([box(0.24, 0.26, 0.36, -0.34, 0.34, -0.06), box(0.05, 0.05, 0.26, -0.2, 0.38, 0.08)]);   // ammo can + feed chute
  const barrelList = [];
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; barrelList.push(cyl(0.026, 0.026, 1.02, 7, Math.cos(a) * 0.075, Math.sin(a) * 0.075, 0.51, true)); }
  barrelList.push(cyl(0.035, 0.035, 1.02, 8, 0, 0, 0.51, true));
  const barrels = merge(barrelList);
  // muzzle flash: three crossed star cards
  const flashC = document.createElement('canvas'); flashC.width = flashC.height = 128;
  const g = flashC.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,230,1)'); gr.addColorStop(0.25, 'rgba(255,210,110,.95)'); gr.addColorStop(0.6, 'rgba(255,120,30,.35)'); gr.addColorStop(1, 'rgba(255,80,0,0)');
  g.fillStyle = gr; g.beginPath();
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, r = k % 2 ? 22 : 64; g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); }
  g.fill();
  const flashTex = new THREE.CanvasTexture(flashC); flashTex.colorSpace = THREE.SRGBColorSpace;
  const fp = new THREE.PlaneGeometry(0.9, 0.9), fl = [fp.clone(), fp.clone().rotateY(Math.PI / 2), fp.clone().rotateX(Math.PI / 2)];
  const flashGeo = merge(fl.map((q) => { const n = q.clone(); return n; }));
  flashGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(fl.reduce((a, q) => a.concat(Array.from(q.toNonIndexed().attributes.uv.array)), [])), 2));
  const tracerGeo = new THREE.BoxGeometry(1, 1, 1); tracerGeo.translate(0, 0, -0.5);        // unit length behind its head, along -z
  const ringGeo = new THREE.RingGeometry(0.82, 1, 48); ringGeo.rotateX(-Math.PI / 2);
  const scorchGeo = new THREE.PlaneGeometry(1, 1); scorchGeo.rotateX(-Math.PI / 2);
  const debrisGeo = [new THREE.BoxGeometry(0.9, 0.06, 0.6), new THREE.BoxGeometry(0.5, 0.05, 1.1), new THREE.BoxGeometry(0.35, 0.3, 0.35),
    (() => { const w = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 14); w.rotateZ(Math.PI / 2); return w; })()];
  PARTS = {
    metal, olive, barrels, flashGeo, tracerGeo, ringGeo, scorchGeo, debrisGeo,
    mMetal: new THREE.MeshStandardMaterial({ color: 0x4a5058, metalness: 0.8, roughness: 0.38 }),
    mOlive: new THREE.MeshStandardMaterial({ color: 0x4b5436, metalness: 0.2, roughness: 0.7 }),
    mBarrel: new THREE.MeshStandardMaterial({ color: 0x17181b, metalness: 0.95, roughness: 0.28 }),
    mFlash: new THREE.MeshBasicMaterial({ map: flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
    mTracer: new THREE.MeshBasicMaterial({ color: 0xffc46a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    mRing: new THREE.MeshBasicMaterial({ color: 0xffb070, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    mScorch: new THREE.MeshBasicMaterial({ map: Tex.blob(), color: 0x000000, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5 }),
    mDebris: new THREE.MeshStandardMaterial({ color: 0x1d1b1a, metalness: 0.5, roughness: 0.6 }),
    mDebrisHot: new THREE.MeshStandardMaterial({ color: 0x2a1a12, emissive: 0xff5a14, emissiveIntensity: 1.6, metalness: 0.4, roughness: 0.6 }),
  };
  return PARTS;
}
// burnt-out look for a wrecked car: the same texture, charred and matt
const CHAR = {};
function charred(src) {
  const k = src.uuid;
  if (!CHAR[k]) CHAR[k] = new THREE.MeshStandardMaterial({ map: src.map, normalMap: src.normalMap, color: 0x2b2724, roughness: 0.92, metalness: 0.25, side: src.side });
  return CHAR[k];
}

const rnd = (a, b) => a + Math.random() * (b - a);
const FIRE = [[1, 0.72, 0.32], [1, 0.52, 0.14], [0.95, 0.36, 0.07], [0.85, 0.22, 0.04]];
const fireCol = () => FIRE[Math.floor(Math.random() * FIRE.length)];

export class Weapons {
  // models[i] draws race.cars[i]; world gives the ground height; smoke / sparks are the
  // game's shared particle systems; hooks = { shot(car), hit(car), explode(car, x, y, z), gunOn(car) }
  constructor(world, race, models, opts) {
    const P = parts();
    this.world = world; this.track = world.track; this.race = race; this.models = models;
    this.smoke = opts.smoke; this.sparks = opts.sparks; this.hooks = opts.hooks || {};
    const Q = { low: 0.45, medium: 0.75, high: 1 }[opts.quality] || 0.75;
    this.q = Q;
    this.fire = new Particles(Math.round(700 * Q) + 150, true);
    this.soot = new Particles(Math.round(600 * Q) + 100, false);
    world.scene.add(this.fire.points, this.soot.points);
    this.group = new THREE.Group(); world.scene.add(this.group);
    // explosion flash light: always in the scene (so no shader recompile when it first lights up)
    this.light = opts.quality === 'low' ? null : new THREE.PointLight(0xff8a3a, 0, 90, 1.4);
    if (this.light) { this.light.position.set(0, -500, 0); world.scene.add(this.light); }
    this.lightT = 0; this.lightMax = 0;
    // per car: turret rig + wreck / pop state
    this.cars = race.cars.map((c, i) => {
      const m = models[i], M = m.meta;
      const root = new THREE.Group(), yaw = new THREE.Group(), spin = new THREE.Group();
      root.position.set(0, M.height - 0.07, -0.3); root.scale.setScalar(0.001); root.visible = false;
      yaw.add(new THREE.Mesh(P.metal, P.mMetal), new THREE.Mesh(P.olive, P.mOlive));
      spin.position.set(0, 0.42, 0.36); spin.add(new THREE.Mesh(P.barrels, P.mBarrel));
      const flash = new THREE.Mesh(P.flashGeo, P.mFlash); flash.position.set(0, 0, 1.12); flash.visible = false; spin.add(flash);
      const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0, 1.1); spin.add(muzzle);
      yaw.add(spin); root.add(yaw);
      root.traverse((o) => { if (o.isMesh && o !== flash) o.castShadow = true; });
      m.body.add(root);
      return { c, m, root, yaw, spin, flash, muzzle, show: 0, spinV: 0, popY: 0, popV: 0, roll: 0, rollV: 0, charred: false, smokeT: 0, prevWreck: 0 };
    });
    // tracers
    this.tracers = new THREE.InstancedMesh(P.tracerGeo, P.mTracer, TRACERS); this.tracers.frustumCulled = false;
    this.tr = []; for (let k = 0; k < TRACERS; k++) this.tr.push({ age: 9, life: 0.1, x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0 });
    this.trI = 0; this.group.add(this.tracers);
    // debris
    this.debris = [];
    for (let k = 0; k < DEBRIS; k++) {
      const mesh = new THREE.Mesh(P.debrisGeo[k % P.debrisGeo.length], P.mDebris); mesh.visible = false; mesh.castShadow = true;
      this.group.add(mesh);
      this.debris.push({ mesh, v: new THREE.Vector3(), w: new THREE.Vector3(), age: 99, hint: -1, q: {} });
    }
    this.dI = 0;
    this.rings = []; for (let k = 0; k < RINGS; k++) { const r = new THREE.Mesh(P.ringGeo, P.mRing.clone()); r.visible = false; this.group.add(r); this.rings.push({ mesh: r, age: 9 }); }
    this.scorch = []; for (let k = 0; k < SCORCH; k++) { const s = new THREE.Mesh(P.scorchGeo, P.mScorch); s.visible = false; s.renderOrder = 1; this.group.add(s); this.scorch.push(s); }
    this.sI = 0; this.rI = 0;
    this.d = new THREE.Object3D(); this.v = new THREE.Vector3(); this.v2 = new THREE.Vector3(); this.e = {};   // scratch
    this.t = 0;
  }
  get systems() { return [this.fire, this.soot]; }

  // ------------------------------------------------------------ events from the engine
  _consume() {
    const fx = this.race.fx;
    for (let k = 0; k < fx.length; k++) {
      const f = fx[k], i = this.race.cars.indexOf(f.car); if (i < 0) continue;
      if (f.type === 'shot') this._shot(i, f);
      else if (f.type === 'explode') this._explode(i, f);
      else if (f.type === 'respawn') this._restore(i);
      else if (f.type === 'gunOn' && this.hooks.gunOn) this.hooks.gunOn(f.car);
    }
    fx.length = 0;
  }
  _shot(i, f) {
    const S = this.cars[i], t = f.to, v = this.v, e = this.e;
    S.muzzle.updateWorldMatrix(true, false); S.muzzle.getWorldPosition(v);
    // hit: somewhere on the target's body; miss: the road just past it
    let x, y, z;
    if (f.hit) { x = t.x + rnd(-0.8, 0.8); y = t.y + rnd(0.45, 1.1); z = t.z + rnd(-0.8, 0.8); }
    else { x = t.x + rnd(-3, 3); y = t.y + 0.05; z = t.z + rnd(-3, 3); }
    const T = this.tr[this.trI++ % TRACERS];
    T.x0 = v.x; T.y0 = v.y; T.z0 = v.z; T.x1 = x; T.y1 = y; T.z1 = z; T.age = 0; T.life = Math.max(0.04, Math.hypot(x - v.x, y - v.y, z - v.z) / 700);
    T.hit = f.hit; T.done = false;
    if (this.hooks.shot) this.hooks.shot(f.car, f.hit, f.to);
    Object.assign(e, { x, y, z, vx: t.vx * 0.8, vy: 2.2, vz: t.vz * 0.8 });
    if (f.hit) {
      this.sparks.emit(Object.assign(e, { spread: 7, life: 0.3, size: 0.13, grow: -0.5, grav: 12, color: [1, 0.82, 0.45], alpha: 1, drag: 1.5 }), Math.round(6 * this.q) + 2);
    } else {
      this.smoke.emit(Object.assign(e, { vx: t.vx * 0.2, vy: 1.2, vz: t.vz * 0.2, spread: 1.4, life: 0.7, size: 0.5, grow: 2.5, alpha: 0.35, color: [0.62, 0.58, 0.52], grav: 0, drag: 1.5 }), 1);
    }
  }
  _explode(i, f) {
    const S = this.cars[i], c = f.car, q = this.q, e = this.e;
    const x = c.x, y = c.y + 0.8, z = c.z;
    // the car is thrown up and half rolled, then comes down on its wheels
    S.popV = rnd(6.5, 8); S.popY = 0.01; S.rollV = (Math.random() < 0.5 ? -1 : 1) * rnd(2.5, 4);
    this._char(S, true);
    // flash
    if (this.light) { this.light.position.set(x, y + 2.5, z); this.lightT = 0; this.lightMax = 1; }
    // fireball: fast bright core, then a rolling orange ball
    const fire = this.fire;
    fire.emit(Object.assign(e, { x, y, z, vx: c.vx * 0.4, vy: 5, vz: c.vz * 0.4, spread: 13, life: 0.5, size: 1.7, grow: 1.6, grav: -2, alpha: 0.5, color: fireCol, drag: 3.5, jitter: 1.4 }), Math.round(60 * q) + 8);
    fire.emit(Object.assign(e, { vy: 8, spread: 8, life: 1.0, size: 2.3, grow: 1.1, grav: -3, alpha: 0.42, drag: 2.2 }), Math.round(34 * q) + 6);
    // sparks / burning bits
    this.sparks.emit(Object.assign(e, { vx: c.vx * 0.5, vy: 9, vz: c.vz * 0.5, spread: 26, life: 1.3, size: 0.18, grow: -0.6, grav: 14, alpha: 1, color: [1, 0.7, 0.3], drag: 0.8, jitter: 1 }), Math.round(60 * q));
    // thick soot column
    this.soot.emit(Object.assign(e, { y: y + 1.2, vx: c.vx * 0.2, vy: 6, vz: c.vz * 0.2, spread: 5, life: 3, size: 2.1, grow: 3, grav: -0.8, alpha: 0.62, color: [0.07, 0.066, 0.062], drag: 1.3, jitter: 1.6 }), Math.round(45 * q) + 6);
    // shockwave + dust ring
    const R = this.rings[this.rI++ % RINGS]; R.age = 0; R.mesh.visible = true; R.mesh.position.set(x, c.y + 0.25, z); R.mesh.scale.setScalar(0.5);
    this.smoke.emit(Object.assign(e, { y: c.y + 0.3, vx: 0, vy: 0.6, vz: 0, spread: 20, life: 1.4, size: 1.6, grow: 2.2, grav: 0, alpha: 0.24, color: [0.42, 0.39, 0.35], drag: 2.8, jitter: 3 }), Math.round(30 * q) + 4);
    // debris
    const nD = Math.round(10 + 8 * q);
    for (let k = 0; k < nD; k++) {
      const D = this.debris[this.dI++ % DEBRIS], a = Math.random() * Math.PI * 2, sp = rnd(4, 13);
      D.mesh.position.set(x + Math.cos(a) * 0.6, y, z + Math.sin(a) * 0.6);
      D.v.set(c.vx * 0.7 + Math.cos(a) * sp, rnd(5, 14), c.vz * 0.7 + Math.sin(a) * sp);
      D.w.set(rnd(-12, 12), rnd(-12, 12), rnd(-12, 12));
      D.age = 0; D.hint = c.q.i; D.mesh.visible = true; D.mesh.material = k % 3 === 0 ? parts().mDebrisHot : parts().mDebris;
      D.mesh.scale.setScalar(rnd(0.6, 1.25));
    }
    // scorch mark on the road
    const sc = this.scorch[this.sI++ % SCORCH]; sc.visible = true; sc.position.set(x, c.y + 0.06, z); sc.scale.setScalar(rnd(6, 8)); sc.rotation.y = Math.random() * 6;
    if (this.hooks.explode) this.hooks.explode(c, x, y, z);
  }
  _char(S, on) {
    if (S.charred === on) return;
    S.charred = on;
    for (const l of S.m.lod.levels) {
      const o = l.object;
      if (on) { o.userData.mat = o.material; o.material = charred(o.material); }
      else if (o.userData.mat) o.material = o.userData.mat;
    }
  }
  _restore(i) { const S = this.cars[i]; this._char(S, false); S.popY = 0; S.popV = 0; S.roll = 0; S.rollV = 0; }

  // ------------------------------------------------------------ per frame (after the car models are updated)
  update(dt, camera) {
    this._consume();
    this.t += dt;
    const e = this.e, cars = this.race.cars;
    for (let i = 0; i < this.cars.length; i++) {
      const S = this.cars[i], c = S.c, m = S.m;
      const near = Math.abs(c.x - camera.position.x) + Math.abs(c.z - camera.position.z) < 220;
      // turret: pops up with a little overshoot, swivels, barrels spin up while firing
      const armed = c.gunT > 0 && c.wreckT <= 0;
      S.show += ((armed ? 1 : 0) - S.show) * Math.min(1, dt * (armed ? 7 : 10));
      const sc = armed ? S.show * (1 + 0.25 * Math.sin(Math.min(1, S.show) * Math.PI)) : S.show;
      S.root.visible = S.show > 0.02;
      if (S.root.visible) {
        S.root.scale.setScalar(Math.max(0.001, sc * 1.3));
        S.yaw.rotation.y = c.aimYaw || 0;
        const firing = c.flashT > 0 || (c.target && c.gunT > 0);
        S.spinV += ((firing ? 34 : 0) - S.spinV) * Math.min(1, dt * (firing ? 6 : 1.5));
        S.spin.rotation.z += S.spinV * dt;
        S.flash.visible = c.flashT > 0;
        if (S.flash.visible) { S.flash.rotation.z = Math.random() * 6; S.flash.scale.setScalar(0.8 + Math.random() * 0.6); }
      }
      // pop from the blast: ballistic hop + roll that settles back upright
      if (S.popY > 0 || S.popV > 0) {
        S.popV -= 22 * dt; S.popY += S.popV * dt;
        S.rollV -= S.roll * 30 * dt; S.rollV *= Math.exp(-3 * dt); S.roll += S.rollV * dt;
        if (S.popY <= 0) { S.popY = 0; S.popV = S.popV < -3 ? -S.popV * 0.25 : 0; }
      } else { S.rollV -= S.roll * 30 * dt; S.rollV *= Math.exp(-5 * dt); S.roll += S.rollV * dt; }
      m.root.position.y += S.popY; m.rollG.rotation.z += S.roll;
      // blink while invulnerable after a respawn (the body only: hiding the root would switch the
      // headlight off and on, and a changing light count recompiles every shader)
      m.spinG.visible = !(c.invulnT > 0 && Math.floor(this.t * 12) % 2 === 1);
      if (!near) continue;
      const fx = Math.sin(c.h), fz = Math.cos(c.h);
      if (c.wreckT > 0) {                                       // burning wreck
        if (Math.random() < dt * 40 * this.q) this.fire.emit(Object.assign(e, { x: c.x + fx * 0.6, y: c.y + 0.9 + S.popY, z: c.z + fz * 0.6, vx: 0, vy: 3.2, vz: 0, spread: 1.6, life: 0.7, size: 1.1, grow: 0.8, grav: -1.5, alpha: 0.6, color: fireCol, drag: 1.4, jitter: 1.4 }), 1);
        if (Math.random() < dt * 18 * this.q) this.soot.emit(Object.assign(e, { x: c.x, y: c.y + 2 + S.popY, z: c.z, vx: 0.6, vy: 4.5, vz: 0.4, spread: 1.2, life: 2.4, size: 1.3, grow: 3.2, grav: -0.6, alpha: 0.5, color: [0.07, 0.066, 0.062], drag: 0.8, jitter: 0.6 }), 1);
      } else if (c.hp < 0.55) {                                 // damaged: engine smoke, flames when critical
        const k = (0.55 - c.hp) / 0.55, black = c.hp < 0.3, g = black ? 0.12 : 0.55;
        if (Math.random() < dt * (8 + 26 * k) * this.q) this.soot.emit(Object.assign(e, { x: c.x + fx * 1.4, y: c.y + 1.0, z: c.z + fz * 1.4, vx: c.vx * 0.55, vy: 1.8, vz: c.vz * 0.55, spread: 1, life: 1.5, size: 0.7, grow: 3, grav: -0.4, alpha: black ? 0.55 : 0.35, color: [g, g, g * 1.02], drag: 1.6, jitter: 0.4 }), 1);
        if (c.hp < 0.25 && Math.random() < dt * 30 * this.q) this.fire.emit(Object.assign(e, { x: c.x + fx * 1.5, y: c.y + 0.95, z: c.z + fz * 1.5, vx: c.vx * 0.8, vy: 1.6, vz: c.vz * 0.8, spread: 0.8, life: 0.3, size: 0.6, grow: 0.4, grav: -2, alpha: 0.9, color: fireCol, drag: 2, jitter: 0.5 }), 1);
      }
      if (c.hitT > 0.2 && Math.random() < 0.5) this.sparks.emit(Object.assign(e, { x: c.x + rnd(-0.9, 0.9), y: c.y + rnd(0.5, 1.1), z: c.z + rnd(-0.9, 0.9), vx: c.vx * 0.9, vy: 2, vz: c.vz * 0.9, spread: 5, life: 0.25, size: 0.1, grow: -0.5, grav: 10, alpha: 1, color: [1, 0.85, 0.5], drag: 1, jitter: 0 }), 2);
    }
    this._tracers(dt);
    this._debris(dt);
    for (const R of this.rings) {
      if (!R.mesh.visible) continue;
      R.age += dt; const k = R.age / 0.55;
      if (k >= 1) { R.mesh.visible = false; continue; }
      R.mesh.scale.setScalar(0.5 + 16 * (1 - (1 - k) * (1 - k))); R.mesh.material.opacity = 0.85 * (1 - k);
    }
    if (this.light) {
      if (this.lightMax > 0) {
        this.lightT += dt;
        const burn = cars.some((c) => c.wreckT > 0);
        const flash = Math.max(0, 1 - this.lightT / 0.5);
        this.light.intensity = (flash * flash * 160 + (burn ? 12 + Math.random() * 10 : 0)) * this.lightMax;
        if (!burn && flash <= 0) { this.lightMax = 0; this.light.intensity = 0; }
      }
    }
    this.fire.update(dt); this.soot.update(dt);
  }

  _tracers(dt) {
    const d = this.d, im = this.tracers;
    for (let k = 0; k < TRACERS; k++) {
      const T = this.tr[k];
      if (T.age > T.life + 0.05) { if (!T.done) { d.scale.setScalar(0); d.position.set(0, -999, 0); d.updateMatrix(); im.setMatrixAt(k, d.matrix); T.done = true; } continue; }
      T.age += dt;
      const f = Math.min(1, T.age / T.life), len = Math.min(7, Math.hypot(T.x1 - T.x0, T.y1 - T.y0, T.z1 - T.z0) * f);
      const hx = T.x0 + (T.x1 - T.x0) * f, hy = T.y0 + (T.y1 - T.y0) * f, hz = T.z0 + (T.z1 - T.z0) * f;
      d.position.set(hx, hy, hz); d.lookAt(T.x0 * 2 - T.x1, T.y0 * 2 - T.y1, T.z0 * 2 - T.z1);   // -z (the tail) points back to the muzzle
      d.rotateY(Math.PI);
      d.scale.set(0.07, 0.07, Math.max(0.01, len)); d.updateMatrix(); im.setMatrixAt(k, d.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
  }

  _debris(dt) {
    const tr = this.track, W = this.world;
    for (const D of this.debris) {
      if (D.age > 6) continue;
      D.age += dt;
      const m = D.mesh;
      if (D.age > 6) { m.visible = false; continue; }
      if (D.age > 1.8 && m.material !== parts().mDebris) m.material = parts().mDebris;   // cooled down
      D.v.y -= 20 * dt;
      m.position.addScaledVector(D.v, dt);
      m.rotation.x += D.w.x * dt; m.rotation.y += D.w.y * dt; m.rotation.z += D.w.z * dt;
      const q = tr.project(m.position.x, m.position.z, D.hint, D.q); D.hint = q.i;
      const gy = Math.abs(q.lat) < tr.halfW ? q.y + tr.surfaceY(q.lat) : W.groundAt(m.position.x, m.position.z);
      if (m.position.y < gy + 0.08) {
        m.position.y = gy + 0.08;
        if (D.v.y < 0) { D.v.y = -D.v.y * 0.3; D.v.x *= 0.55; D.v.z *= 0.55; D.w.multiplyScalar(0.5); }
        if (Math.abs(D.v.y) < 0.8) { D.v.y = 0; D.w.multiplyScalar(Math.exp(-6 * dt)); D.v.x *= Math.exp(-4 * dt); D.v.z *= Math.exp(-4 * dt); }
      }
    }
  }

  dispose() {
    for (const S of this.cars) { this._char(S, false); if (S.root.parent) S.root.parent.remove(S.root); }
  }
}
