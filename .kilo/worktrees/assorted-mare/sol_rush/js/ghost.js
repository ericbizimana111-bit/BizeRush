// ghost.js -- records a run (position samples + split times) and plays one
// back as a see-through "ghost" car. Splits drive the live +/- delta on the
// HUD; position samples drive the Time Trial ghost.
import * as THREE from 'three';
import { CarModel } from './car.js';

export const SAMPLE = 0.1;         // s between ghost position samples
export const SPLIT = 50;           // m between split times

const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;

export class Recorder {
  constructor(startProg) { this.start = startProg; this.pos = []; this.splits = []; }
  // once per frame while racing: t = race time (s), c = the player's CarSim
  update(t, c) {
    while ((this.pos.length / 4) * SAMPLE <= t) this.pos.push(r2(c.x), r2(c.y), r2(c.z), r3(c.h));
    const d = c.prog - this.start;
    while (d >= (this.splits.length + 1) * SPLIT) this.splits.push(r3(t));
  }
  dist(c) { return c.prog - this.start; }
  trace(time, car, paint, withGhost) {
    return { time: r3(time), car, paint, splits: this.splits, pos: withGhost ? this.pos : null };
  }
}

// the best run's time at distance d, or null past its end
export function timeAt(splits, d) {
  if (!splits || d < 0) return null;
  const f = d / SPLIT, i = Math.floor(f);
  if (i >= splits.length) return null;
  const t0 = i === 0 ? 0 : splits[i - 1];
  return t0 + (splits[i] - t0) * (f - i);
}

let GHOST_MAT = null;
function ghostMat() {
  return GHOST_MAT || (GHOST_MAT = new THREE.MeshStandardMaterial({
    color: 0x9fe8ff, emissive: 0x1f5f80, roughness: 0.35, metalness: 0.2, transparent: true, opacity: 0.34, depthWrite: false,
  }));
}

export class Ghost {
  constructor(scene, trace) {
    this.scene = scene; this.P = trace.pos; this.n = this.P.length / 4; this.time = trace.time;
    this.model = new CarModel(trace.car, trace.paint || 0);
    const mat = ghostMat();
    this.model.root.traverse((o) => { if (o.isMesh) { o.material = mat; o.castShadow = o.receiveShadow = false; o.renderOrder = 3; } });
    scene.add(this.model.root);
    this.sim = { x: 0, y: 0, z: 0, h: 0, vF: 0, latAcc: 0, steerVis: 0, wheelF: 0, wheelR: 0, grounded: true };
  }
  // t = race time; player = the player's CarSim (the ghost fades when you drive through it)
  update(t, dt, player) {
    const P = this.P, S = this.sim;
    const f = HR.U.clamp(t / SAMPLE, 0, this.n - 1.001), i = Math.floor(f), a = f - i, k = i * 4;
    S.x = P[k] + (P[k + 4] - P[k]) * a; S.y = P[k + 1] + (P[k + 5] - P[k + 1]) * a; S.z = P[k + 2] + (P[k + 6] - P[k + 2]) * a;
    S.h = P[k + 3] + HR.U.wrapAngle(P[k + 7] - P[k + 3]) * a;
    const v = Math.hypot(P[k + 4] - P[k], P[k + 6] - P[k + 2]) / SAMPLE;
    S.vF = v; S.wheelF = S.wheelR = t > 0 ? v : 0;
    this.model.root.visible = t < this.time + 1.5;
    const near = Math.hypot(S.x - player.x, S.z - player.z);
    ghostMat().opacity = 0.1 + 0.24 * HR.U.smooth((near - 2) / 8);
    this.model.update(S, dt);
  }
  dispose() { this.scene.remove(this.model.root); }
}
