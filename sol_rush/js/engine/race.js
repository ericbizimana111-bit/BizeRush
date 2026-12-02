// race.js -- race state machine, AI drivers and rubber-banding. No rendering.
// Supports closed circuits (laps) and open point-to-point sprints.
import * as THREE from 'three';
HR.AI = (function () {
  const { clamp, wrapAngle } = HR.U;
  const tmp = new THREE.Vector3();

  // AI "brain" per rival: follows a lane with look-ahead steering, slows for
  // corners, uses nitro on straights and even goes for PERFECT taps.
  class Driver {
    constructor(car, skill, rng) {
      this.car = car; this.skill = skill; this.r = rng;
      this.lane = (rng() - 0.5) * 10; this.laneT = 2 + rng() * 3;
      this.nitroWish = 0.3 + rng() * 0.5;
      this.trickLove = rng();
      this.prevBrake = false;
    }
    control(dt, race) {
      const c = this.car, tr = race.track, sp = c.speed;
      this.laneT -= dt;
      if (this.laneT < 0) { this.lane = HR.U.clamp(this.lane + (this.r() - 0.5) * 8, -tr.roadHalf + 2, tr.roadHalf - 2); this.laneT = 2 + this.r() * 4; }
      // dodge the car in front (simple lane shift)
      for (const o of race.cars) {
        if (o === c) continue;
        const d = o.prog - c.prog;
        if (d > 0 && d < 14 && Math.abs(o.q.lat - this.lane) < 2.6) { this.lane += (this.lane > o.q.lat ? 1 : -1) * 6 * dt; }
      }
      // go for a nitro bottle / power-up just ahead if it's a sensible detour
      // (better drivers spot more of them); decided once per item
      if (tr.items && tr.items.length) {
        if (this.goal && (this.goal.takenUntil > race.raceTime || this.goal.s < c.q.s - 2 || this.goal.s - c.q.s > 90)) this.goal = null;
        if (!this.goal) for (const it of tr.items) {
          let ds = it.s - c.q.s; if (tr.closed && ds < -tr.L / 2) ds += tr.L;
          if (ds < 25 || ds > 80 || it.takenUntil > race.raceTime || it._seen === this) continue;
          it._seen = this;
          const k = it.kind, weapon = k === 'gun' || k === 'repair';
          const worth = k === 'super' ? 1 : k === 'gun' ? (c.gunT > 0 ? 0 : 0.9) : k === 'repair' ? (c.hp < 0.7 ? 0.95 : 0) : k === 'red' ? 0.35 : 0.6;
          if (Math.abs(it.lat - c.q.lat) < 7 && (c.nitro < 0.85 || k === 'super' || weapon) && this.r() < worth * (0.4 + this.skill * 0.6)) { this.goal = it; break; }
        }
        if (this.goal) this.lane = this.goal.lat;
      }
      // armed: line up behind the car you're shooting at so it stays in the gun's arc
      if (c.gunT > 0 && c.target && !this.goal && c.target.prog > c.prog) this.lane += HR.U.clamp(c.target.q.lat - this.lane, -4 * dt, 4 * dt);
      this.lane = clamp(this.lane, -tr.roadHalf + 1.4, tr.roadHalf - 1.4);
      const look = 7 + sp * 0.4;
      tr.pointAt(c.q.s + look, this.lane, tmp);
      const want = Math.atan2(tmp.x - c.x, tmp.z - c.z);
      const diff = wrapAngle(want - c.h);
      const steer = clamp(-diff * 2.6, -1, 1);
      // corner speed: v = sqrt(a_lat / curvature), scaled by skill
      let kMax = 0;
      for (let d = 10; d < 40 + sp * 1.2; d += 8) kMax = Math.max(kMax, Math.abs(tr.curvAt(c.q.s + d)));
      const vCorner = Math.sqrt((28 + this.skill * 22) / Math.max(kMax, 1e-4));
      const brake = sp > vCorner + 4;
      const straight = kMax < 0.004;
      // nitro: start on straights, then try to hit the beat
      let nitroTap = false;
      if (c.boostLevel === 0) {
        if (straight && c.nitro > this.nitroWish && c.grounded) nitroTap = this.r() < dt * 1.5;
      } else {
        const ph = c.beatPhase;
        if (ph > 0.88 && ph < 0.98 && !this.tappedThisBeat) {
          this.tappedThisBeat = true;
          nitroTap = this.r() < 0.25 + this.skill * 0.45;
        }
        if (ph < 0.5) this.tappedThisBeat = false;
      }
      // drift through fast corners sometimes (looks great)
      const brakeTap = (kMax > 0.014 && Math.abs(steer) > 0.35 && this.r() < dt * 2 && !c.drift) ||
                       (!c.grounded && c.airPredicted - c.airTime > 0.5 && this.trickLove > 0.5 && this.r() < dt * 3);
      const inp = { steer: c.grounded ? steer : (this.trickLove > 0.75 && c.airPredicted > 0.9 ? 0.9 : 0), brake: brake && !c.drift, brakeTap, nitroTap };
      return inp;
    }
  }
  return { Driver };
})();

HR.Race = class {
  constructor(track, level, playerDef, playerStats, rivalDefs, opts) {
    this.track = track; this.level = level; this.laps = track.closed ? level.laps : 1;
    this.target = track.closed ? this.laps * track.L : track.finishS;
    this.state = 'intro'; this.t = 0; this.introT = opts && opts.intro != null ? opts.intro : 0.2; this.raceTime = 0; this.countdown = 3.6;
    this.cars = []; this.drivers = []; this.events = [];
    this.fx = [];                        // visual-only events (shots, explosions) for the renderer
    this.finishOrder = [];
    const rng = HR.U.rng(HR.U.hash(level.id + 'grid'));
    const diff = level.diff != null ? level.diff : (level.world || 0) * 0.25;   // 0 = beginner .. 1 = expert
    const n = rivalDefs.length + 1;
    const playerSlot = n - 1;            // start at the back: overtaking is the fun part
    const slots = HR.Race.gridSlots(track, n);
    for (let k = 0; k < n; k++) {
      const { s, lat } = slots[k];
      if (k === playerSlot) {
        this.player = new HR.CarSim(track, playerStats, s, lat, { isPlayer: true });
        this.player.def = playerDef; this.player.name = 'You';
        this.cars.push(this.player);
      } else {
        const rd = rivalDefs[k < playerSlot ? k : k - 1];
        const skill = rd.skill;
        // rivals get real car stats in the range of the player's garage cars
        // (no hidden super-acceleration): harder levels = better-driven, better-tuned cars
        const stats = rd.stats || {
          speed: 72 + diff * 8.5 + skill * 3,
          accel: 13 + diff * 2.5 + skill,
          handling: 1.95 + diff * 0.15,
          nitro: 1 + diff * 0.2,
        };
        const car = new HR.CarSim(track, stats, s, lat, {});
        car.def = rd.def; car.color = rd.color; car.name = rd.name; car.isBoss = rd.boss; car.tag = rd.tag; car.css = rd.css;
        this.cars.push(car);
        this.drivers.push(new HR.AI.Driver(car, skill, HR.U.rng(rng() * 1e9)));
      }
    }
    this.band = opts && opts.band != null ? opts.band : 1;
    this.grid = slots;
    // pickups live on the track so the AI and the view can both read them
    track.items = opts && opts.pickups ? opts.pickups : (track.items || []);
    for (const it of track.items) it.takenUntil = -1;
    // roof guns, armour, wrecks (combat.js). Without it every car still gets the fields the HUD reads.
    this.combat = opts && opts.weapons && HR.Combat ? new HR.Combat(this, opts.combat) : null;
    if (!this.combat) for (const c of this.cars) { c.hp = 1; c.gunT = 0; c.ammo = 0; c.wreckT = 0; c.invulnT = 0; c.aimYaw = 0; c.hitT = 0; c.flashT = 0; c.stat.takedowns = 0; c.stat.wrecks = 0; }
    this.inp = { steer: 0, brake: false, brakeTap: false, nitroTap: false };
    this.acc = 0;
  }

  // starting grid: staggered pairs; with an odd count the back car sits in the middle
  static gridSlots(track, n) {
    const out = [];
    for (let k = 0; k < n; k++) {
      const row = Math.floor(k / 2), alone = n % 2 === 1 && k === n - 1;
      const lat = alone ? 0 : (k % 2 ? 1 : -1) * 3.4;
      const s = (track.closed ? track.L - 14 : track.startS) - row * 11 - (alone ? 0 : (k % 2) * 3);
      out.push({ s, lat });
    }
    return out;
  }

  get playerPlace() { return this.standings().indexOf(this.player) + 1; }
  standings() {
    return this.cars.slice().sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1; if (b.finished) return 1;
      return b.prog - a.prog;
    });
  }

  // Gentle pack-keeping: a rival far ahead lifts a little, one far behind pushes
  // a little (a few % at most), so races stay close without the AI cheating.
  // Off on the final lap: the finish is decided by YOUR driving.
  _rubberBand(dt) {
    const p = this.player, finalLap = p.lap >= this.laps - 1;
    const strength = this.band * (finalLap ? 0 : 1);
    for (const d of this.drivers) {
      const c = d.car;
      const gap = c.prog - p.prog;                     // + = rival is ahead of you
      let f;
      if (gap > 0) f = 1 - strength * 0.1 * HR.U.smooth((gap - 40) / 260);
      else f = 1 + strength * 0.06 * HR.U.smooth((-gap - 40) / 260);
      if (c.isBoss) f += 0.03;
      c.rubber = HR.U.damp(c.rubber, f, 1.2, dt);    // smoothed so it never looks like a teleport
    }
  }

  // fixed 120 Hz physics, decoupled from render FPS
  update(dt, input) {
    this.t += dt;
    if (this.state === 'intro') { if (this.t > this.introT) { this.state = 'countdown'; } return; }
    if (this.state === 'countdown') {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const after = Math.ceil(this.countdown);
      if (after !== before && after > 0 && after <= 3) this.events.push({ type: 'count', data: after });
      // perfect start: nitro tapped in the last 0.3 s of the countdown
      if (input.nitroTap && this.countdown < 0.3) this.perfectStart = true;
      else if (input.nitroTap) this.perfectStart = false;
      if (this.countdown <= 0) {
        this.state = 'racing';
        this.events.push({ type: 'go' });
        if (this.perfectStart) { this.player.nitro = 0.6; this.player.boostLevel = 1; this.player.vx = Math.sin(this.player.h) * 22; this.player.vz = Math.cos(this.player.h) * 22; this.events.push({ type: 'perfectStart' }); }
      }
      input.nitroTap = false;
      return;
    }
    const STEP = 1 / 120;
    this.acc += Math.min(dt, 0.1);
    let first = true;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      if (this.state === 'racing' || this.state === 'finished') {
        this.raceTime += STEP;
        this._rubberBand(STEP);
        const NEU = HR.Combat && HR.Combat.NEUTRAL;
        const pin = this.player.wreckT > 0 ? NEU : this.player.finished ? this._autoPilot() : input;
        if (first || pin === NEU) this.player.step(STEP, pin);
        else { const q = this._noTap || (this._noTap = {}); Object.assign(q, pin); q.brakeTap = false; q.nitroTap = false; this.player.step(STEP, q); }
        for (const d of this.drivers) d.car.step(STEP, d.car.wreckT > 0 ? NEU : d.control(STEP, this));
        this._collide();
        if (this.combat) this.combat.step(STEP, this.state === 'racing');
        this._pickups();
        this._recover(STEP);
        this._checkFinish();
        first = false;
      }
    }
    if (!first) { input.brakeTap = false; input.nitroTap = false; }   // taps consumed by a physics step
    for (const c of this.cars) { for (const e of c.events) this.events.push(e); c.events.length = 0; }
    if (this.fx.length > 400) this.fx.splice(0, this.fx.length - 400);   // nobody draining (headless): keep it bounded
  }

  _autoPilot() {
    // after the flag, an invisible AI drives you through the victory lap
    if (!this.autoDriver) this.autoDriver = new HR.AI.Driver(this.player, 0.6, HR.U.rng(1));
    const inp = this.autoDriver.control(1 / 120, this);
    inp.nitroTap = false;
    return inp;
  }

  _collide() {
    const cs = this.cars, R = 2.4;
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i], b = cs[j];
      const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
      if (d2 > R * R || Math.abs(a.y - b.y) > 1.6) continue;
      const d = Math.sqrt(d2) || 0.01, nx = dx / d, nz = dz / d, push = (R - d) / 2;
      a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
      const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      if (rel < 0) {                            // bouncy, equal-mass, a bit elastic
        const imp = -rel * 0.8;
        a.vx -= nx * imp * 0.5; a.vz -= nz * imp * 0.5; b.vx += nx * imp * 0.5; b.vz += nz * imp * 0.5;
        if (-rel > 3 && (a.isPlayer || b.isPlayer)) {
          const other = a.isPlayer ? b : a;
          if (!this._bumpCd || this.raceTime - this._bumpCd > 0.6) {
            this._bumpCd = this.raceTime;
            this.events.push({ type: 'bump', car: this.player, data: other });
            this.player.bumpImpulse = (a.isPlayer ? -1 : 1) * 1.2;
          }
        }
      }
    }
  }

  _pickups() {
    const tr = this.track, t = this.raceTime, K = HR.PICKUP || {};
    for (const c of this.cars) {
      if (c.finished || c.wreckT > 0) continue;
      for (const it of tr.items) {
        if (it.takenUntil > t) continue;
        let ds = c.q.s - it.s; if (tr.closed) { if (ds > tr.L / 2) ds -= tr.L; if (ds < -tr.L / 2) ds += tr.L; }
        if (Math.abs(ds) > 2.4 || Math.abs(c.q.lat - it.lat) > 2.1) continue;
        const def = K[it.kind] || { nitro: 0.25, respawn: 10 };
        if ((it.kind === 'gun' || it.kind === 'repair') && !this.combat) continue;
        if (it.kind === 'repair' && c.hp >= 0.999) continue;       // full armour: leave the kit for someone who needs it
        it.takenUntil = t + def.respawn;
        c.stat.pickups++;
        if (it.kind === 'super') c.giveSuper();
        else if (it.kind === 'gun') this.combat.giveGun(c);
        else if (it.kind === 'repair') this.combat.repair(c);
        else c.addNitro(def.nitro);
        this.events.push({ type: 'pickup', car: c, data: it });
      }
    }
  }

  // Recovery: a car that's stuck (wedged, spun backwards, crawling) for a few
  // seconds is put back on the road where it already is, facing the right way.
  // It never gains distance: it's the "reset to track" every racer has.
  _recover(dt) {
    const tr = this.track;
    for (const c of this.cars) {
      if (c.finished || c.wreckT > 0) { c.stuckT = 0; c.wrongWay = false; continue; }
      const back = Math.abs(HR.U.wrapAngle(c.h - c.q.heading)) > 1.9;
      const fwd = c.vx * c.q.tx + c.vz * c.q.tz;
      if (c.isPlayer) {                         // wrong-way warning for the HUD
        c.wrongT = back && fwd < -3 ? (c.wrongT || 0) + dt : 0;
        c.wrongWay = c.wrongT > 0.6;
      }
      const stuck = c.speed < 3 || (back && c.speed < 10) || fwd < -2;
      c.stuckT = stuck ? (c.stuckT || 0) + dt : 0;
      if (c.stuckT < (c.isPlayer ? 3.5 : 2.5) && !c.forceRecover) continue;
      c.stuckT = 0; c.forceRecover = false;
      const lat = HR.U.clamp(c.q.lat, -tr.roadHalf + 2.5, tr.roadHalf - 2.5), s = c.q.s;
      const p = tr.pointAt(s, lat);
      c.x = p.x; c.z = p.z; c.y = p.y + tr.surfaceY(lat); c.h = tr.headingAt(s);
      c.vx = Math.sin(c.h) * 6; c.vz = Math.cos(c.h) * 6; c.vy = 0; c.grounded = true; c.drift = false;
      c.emit('recover');
    }
  }

  _checkFinish() {
    const target = this.target;
    for (const c of this.cars) {
      if (!c.finished && c.prog >= target) {
        c.finished = true; c.finishTime = this.raceTime;
        this.finishOrder.push(c);
        if (c.isPlayer) { this.state = 'finished'; this.events.push({ type: 'finish', car: c }); }
      }
    }
  }

  // Final order once the player has crossed the line: rivals still racing are
  // ranked by projected finish time (remaining distance / current speed).
  finalResults() {
    const target = this.target;
    const est = this.cars.map((c) => ({
      car: c,
      time: c.finished ? c.finishTime : this.raceTime + (target - c.prog) / Math.max(20, c.speed),
    }));
    est.sort((a, b) => a.time - b.time);
    return est;
  }
};
