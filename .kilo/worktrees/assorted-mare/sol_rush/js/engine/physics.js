// physics.js -- arcade car simulation. Pure math, no rendering, so it can
// run headless (see tests) and at a fixed 120 Hz step regardless of FPS.
//
// Model: velocity is a free 2D vector; heading is where the nose points.
// Each step we rotate the heading, re-express velocity in the car's frame
// (vF forward, vR sideways) and bleed off vR by a grip factor.
//   high grip  -> vR dies instantly  -> car goes where it points
//   drift grip -> vR lingers         -> car slides sideways (slip angle)
// Drifting doesn't just remove grip: some of the sideways speed that the
// tyres scrub off is fed back into vF, so a drift keeps its momentum.
HR.CarSim = (function () {
  const { clamp, wrapAngle } = HR.U;
  const G = 19.6;                  // gravity (2g: arcade-heavy so crests don't launch cars forever)
  const BEAT = 0.8;                // nitro rhythm period (s)
  const PERFECT_LO = 0.8, PERFECT_HI = 1.1;   // perfect window, as a fraction of BEAT
  const BOOST_MUL = [1, 1.2, 1.33, 1.5];      // top-speed multiplier per boost level
  const GRIP = 11, DRIFT_GRIP = 2.6, AIR_GRIP = 0;
  const MAX_BOOST = 1.7;                      // cap on nitro x special-boost top-speed multiplier
  // special speed power-up: temporary top-speed / acceleration lift
  const SUPER = { time: 5, speed: 1.25, accel: 1.8 };
  // drift -> nitro: charge while sliding (scaled by slip angle and speed), capped
  // per drift so one endless slide can't fill the tank; a clean exit pays a
  // bonus that grows with the drift's length
  const DRIFT_CHARGE = 0.16, DRIFT_CAP = 0.3;
  const DRIFT_TIERS = [[3.5, 0.15, 'GREAT'], [2, 0.1, 'GOOD'], [1, 0.05, 'NICE']];

  class CarSim {
    constructor(track, stats, s, lat, opts) {
      this.track = track;
      this.stats = stats;          // {speed, accel, handling, nitro}
      this.isPlayer = !!opts.isPlayer;
      const p = track.pointAt(s, lat);
      this.x = p.x; this.z = p.z; this.y = p.y;
      this.h = track.headingAt(s);
      this.vx = this.vz = this.vy = 0;
      this.vF = 0; this.vR = 0; this.latAcc = 0;
      this.grounded = true; this.groundY = p.y;
      this.q = {}; this.hint = -1;
      track.project(this.x, this.z, -1, this.q); this.hint = this.q.i;
      this.lap = s > track.L / 2 ? -1 : 0;          // grid sits just behind the line
      this.prevS = this.q.s; this.prog = this.lap * track.L + this.q.s;
      // drift
      this.drift = false; this.driftDir = 0; this.driftTime = 0;
      // nitro
      this.nitro = 0.35; this.boostLevel = 0; this.beatT = 0;
      this.superT = 0; this.driftGain = 0; this.driftQ = 0;
      // air + tricks
      this.airTime = 0; this.airPredicted = 0;
      this.roll = 0; this.rollTarget = 0; this.spin = 0; this.spinTarget = 0; this.pitch = 0;
      this.tricksQueued = 0;
      // visuals the view reads
      this.steerIn = 0; this.steerVis = 0; this.wheelF = 0; this.wheelR = 0;
      this.landImpulse = 0; this.bumpImpulse = 0; this.landKick = 0;
      this.wallCd = 0; this.rubber = 1;
      this.finished = false; this.finishTime = 0;
      this.events = [];            // drained by the race each frame
      this.stat = { donuts: 0, drift: 0, tricks: 0, perfects: 0, hypers: 0, walls: 0, air: 0, nitroGot: 0, pickups: 0, bestDrift: 0, driftScore: 0 };
    }

    get speed() { return Math.hypot(this.vx, this.vz); }
    get topSpeed() { return this.stats.speed * Math.min(MAX_BOOST, BOOST_MUL[this.boostLevel] * (this.superT > 0 ? SUPER.speed : 1)) * this.rubber; }
    // every nitro gain goes through here: clamped to 0..1 and counted for the results screen
    addNitro(k) { const before = this.nitro; this.nitro = clamp(this.nitro + k, 0, 1); this.stat.nitroGot += this.nitro - before; return this.nitro - before; }
    giveSuper() { this.superT = SUPER.time; this.emit('super'); }
    emit(type, data) { this.events.push({ type, car: this, data }); }

    // ---- nitro: tap to start, tap ON THE BEAT to level up ------------------
    //   level 1 NITRO  ->  PERFECT  ->  level 2  ->  PERFECT  ->  level 3 HYPER
    // beatPhase (0..1.1) drives the shrinking ring in the HUD; a tap when the
    // ring overlaps the gauge (phase 0.8-1.1) is PERFECT.
    get beatPhase() { return this.beatT / BEAT; }
    tapNitro() {
      if (this.boostLevel === 0) {
        if (this.nitro < 0.12) { this.emit('noNitro'); return; }
        this.boostLevel = 1; this.beatT = 0;
        this.emit('boost', 1);
        return;
      }
      const ph = this.beatPhase;
      if (ph >= PERFECT_LO && ph <= PERFECT_HI) {
        this.stat.perfects++;
        this.addNitro(0.08);
        if (this.boostLevel < 3) {
          this.boostLevel++;
          if (this.boostLevel === 3) this.stat.hypers++;
          this.emit(this.boostLevel === 3 ? 'hyper' : 'perfect', this.boostLevel);
        } else this.emit('perfect', 3);
      } else {
        this.emit('miss');
      }
      this.beatT = 0;
    }

    // ---- main step --------------------------------------------------------
    step(dt, inp) {
      const st = this.stats, tr = this.track;
      if (this.wallCd > 0) this.wallCd -= dt;
      this.steerIn = inp.steer;
      if (inp.nitroTap) this.tapNitro();
      if (this.superT > 0) { this.superT -= dt; if (this.superT <= 0) { this.superT = 0; this.emit('superEnd'); } }

      // nitro drain / beat clock
      if (this.boostLevel > 0) {
        this.beatT += dt;
        if (this.beatT > BEAT * PERFECT_HI) this.beatT -= BEAT;   // missed the window: next beat
        this.nitro -= (0.16 / st.nitro) * (0.85 + 0.15 * this.boostLevel) * dt;
        if (this.nitro <= 0) { this.nitro = 0; this.boostLevel = 0; this.emit('boostEnd'); }
      }

      if (this.grounded) this._ground(dt, inp); else this._air(dt, inp);

      // progress & laps (s wraps from L back to 0 at the finish line)
      tr.project(this.x, this.z, this.hint, this.q);
      this.hint = this.q.i;
      const s = this.q.s;
      if (this.prevS > tr.L * 0.75 && s < tr.L * 0.25) { this.lap++; this.emit('lap', this.lap); }
      else if (this.prevS < tr.L * 0.25 && s > tr.L * 0.75) this.lap--;
      this.prevS = s;
      this.prog = this.lap * tr.L + s;
      this.groundY = this.q.y;
      this._walls(dt);
    }

    _ground(dt, inp) {
      const st = this.stats;
      let fx = Math.sin(this.h), fz = Math.cos(this.h);
      const vF0 = this.vx * fx + this.vz * fz;
      const speed = this.speed;
      const offRoad = Math.abs(this.q.lat) > this.track.roadHalf + 1.3;      // kerbs count as track
      this.offRoad = offRoad;
      const top = this.topSpeed * (offRoad ? 0.72 : 1);

      // --- drift trigger: brake TAP while turning at speed
      // --- drift trigger: drift button TAP while turning at speed
      if (inp.brakeTap && !this.drift && Math.abs(inp.steer) > 0.3 && vF0 > 14 && !offRoad) {
        this.drift = true; this.driftDir = Math.sign(inp.steer); this.driftTime = 0; this.driftGain = 0; this.driftDist = 0;
        this.emit('driftStart');
      }
      if (this.drift) {
        this.driftTime += dt;
        this.driftDist += speed * dt;
        this.stat.drift += speed * dt;
        // quality: a real slip angle (not just a flick) at a real speed
        const slipA = Math.abs(Math.atan2(this.vR, Math.max(1, Math.abs(vF0))));
        this.driftQ = clamp(slipA / 0.3, 0, 1) * clamp((speed - 12) / 38, 0, 1);
        if (this.driftGain < DRIFT_CAP) this.driftGain += this.addNitro(Math.min(DRIFT_CAP - this.driftGain, DRIFT_CHARGE * this.driftQ * dt));
        const released = Math.abs(inp.steer) < 0.12 || Math.sign(inp.steer) === -this.driftDir;
        if ((released && this.driftTime > 0.3) || speed < 9 || offRoad) this._endDrift(!offRoad && speed >= 9);
      }

      // --- steering: yaw rate falls off at very low and very high speed
      const spdF = clamp(speed / 12, 0, 1) * (1 - 0.45 * clamp(speed / 100, 0, 1));
      let yaw;
      if (this.drift) {
        // drift holds a turn in driftDir; stick only tightens / widens it
        yaw = -(this.driftDir * 0.55 + inp.steer * 0.6) * st.handling * 1.25 * spdF;
      } else yaw = -inp.steer * st.handling * spdF;
      this.h = wrapAngle(this.h + yaw * dt);
      fx = Math.sin(this.h); fz = Math.cos(this.h);
      const rx = -fz, rz = fx;                        // right vector (see track.js)

      // --- decompose velocity in the NEW heading frame
      let vF = this.vx * fx + this.vz * fz;
      let vR = this.vx * rx + this.vz * rz;

      // --- longitudinal: auto-throttle toward top speed (asymptotic).
      // brake may be a bool or an analog 0..1 (trigger); throttle is optional
      // (0..1, default 1 = auto) so a controller's right trigger can modulate it
      const brakeAmt = this.drift ? 0 : +inp.brake || 0;
      const thr = inp.throttle == null ? 1 : clamp(inp.throttle, 0, 1);
      if (brakeAmt > 0.02) vF -= 38 * brakeAmt * dt;
      else if (vF < top) {
        const boosting = this.boostLevel > 0 || this.superT > 0;
        const boostAcc = (this.boostLevel ? 1.6 + this.boostLevel * 0.4 : 1) * (this.superT > 0 ? SUPER.accel : 1);
        vF += st.accel * boostAcc * Math.max(thr, boosting ? 1 : 0) * (1 - (vF / top) * (vF / top) * 0.85) * dt;
        if (!boosting && vF > 0) vF -= (1 - thr) * (2.5 + vF * 0.03) * dt;   // lift off: engine braking / coast
        if (vF > top) vF = top;
      } else vF += (top - vF) * 1.2 * dt;           // over top (boost ended): ease down
      if (vF < 0) vF = Math.max(vF, -5);

      // --- lateral grip; drift converts part of the scrubbed speed into vF
      const grip = this.drift ? DRIFT_GRIP : offRoad ? 6 : GRIP;
      const vR2 = vR * Math.exp(-grip * dt);
      if (this.drift) vF += Math.abs(vR - vR2) * 0.3;
      this.latAcc = -yaw * vF;                        // centripetal accel, + = right (body roll & eyes)
      vR = vR2;

      this.vx = fx * vF + rx * vR; this.vz = fz * vF + rz * vR;
      this.vF = vF; this.vR = vR;
      this.x += this.vx * dt; this.z += this.vz * dt;

      // --- stick to the road surface. Only a ramp kicker can launch the car:
      // crests on normal road keep all four tyres planted (no floating / hopping)
      const q = this.track.project(this.x, this.z, this.hint, this.q);
      const rampNow = this.track.rampAt(q.s);
      const ballistic = this.y + this.vy * dt - 0.5 * G * dt * dt;
      const surf = q.y + this.track.surfaceY(q.lat);
      if ((rampNow || this.onRamp) && ballistic > surf + 0.25) {
        let vy = this.vy;
        if (this.onRamp && !rampNow) vy = Math.max(vy, vF * (this.onRamp.h / 14) * 1.12) + 1.5; // ramp kicker: ~1.2 s of air
        this._launch(vy, q.y);
      } else {
        const ny = surf;
        this.vy = clamp((ny - this.y) / dt, -30, 30);
        this.y = ny;
        this.pitch = HR.U.damp(this.pitch, -Math.atan(rampNow ? this.onRampSlope(rampNow) : q.slope), 14, dt);
      }
      this.onRamp = rampNow;

      // --- visual steering: countersteer into the slide while drifting
      const slip = Math.atan2(vR, Math.max(1, Math.abs(vF)));
      const vis = this.drift ? clamp(slip * 1.2, -0.55, 0.55) : inp.steer * 0.5;
      this.steerVis = HR.U.damp(this.steerVis, vis, 12, dt);
      this.wheelF = brakeAmt > 0.6 && vF > 8 ? vF * 0.15 : vF;                       // front lock-up under hard braking
      this.wheelR = this.drift ? vF * 1.35 : this.boostLevel ? vF * 1.15 : vF; // rear wheelspin
      this.roll = HR.U.damp(this.roll, 0, 10, dt);
      this.spin = HR.U.damp(this.spin, 0, 10, dt);
    }

    onRampSlope(r) { return r.h / (r.s1 - r.s0); }

    // clean = the driver straightened out (not a wall hit / spin-out / grass)
    _endDrift(clean) {
      this.drift = false;
      const t = this.driftTime, dist = this.driftDist || 0;
      this.stat.bestDrift = Math.max(this.stat.bestDrift, dist);
      if (!clean) { this.emit('driftFail', dist); return; }
      const tier = DRIFT_TIERS.find(([sec]) => t >= sec);
      if (!tier) return;
      const got = this.addNitro(tier[1]);
      const score = Math.round(dist * (1 + this.driftQ));
      this.stat.driftScore += score;
      this.emit('driftEnd', { time: t, dist, tier: tier[2], nitro: got + this.driftGain, score });
    }

    _launch(vy, groundY) {
      this.grounded = false; if (this.drift) this._endDrift(false);
      this.vy = vy; this.airTime = 0;
      // predicted flight time (flat landing): t = (vy + sqrt(vy^2 + 2 g dh)) / g
      const dh = Math.max(0, this.y - groundY);
      this.airPredicted = (vy + Math.sqrt(vy * vy + 2 * G * dh)) / G;
      this.rollTarget = 0; this.spinTarget = 0; this.roll = 0; this.spin = 0; this.tricksQueued = 0;
      this.emit('launch', this.airPredicted);
    }

    _air(dt, inp) {
      this.airTime += dt;
      this.stat.air += dt;
      this.vy -= G * dt;
      this.y += this.vy * dt;
      this.x += this.vx * dt; this.z += this.vz * dt;
      this.addNitro(0.08 * dt);
      // slight air control
      this.h = wrapAngle(this.h - inp.steer * 0.35 * dt);
      // queue tricks: steer = barrel roll, brake = flat spin. Each is 360 deg.
      const remaining = this.airPredicted - this.airTime;
      if (remaining > 0.45 && this.tricksQueued < 3) {
        if (Math.abs(inp.steer) > 0.6 && Math.abs(this.rollTarget - this.roll) < 1.2) {
          this.rollTarget += Math.PI * 2 * -Math.sign(inp.steer); this.tricksQueued++; this.emit('trickStart', 'roll');
        } else if (inp.brakeTap && Math.abs(this.spinTarget - this.spin) < 1.2) {
          this.spinTarget += Math.PI * 2; this.tricksQueued++; this.emit('trickStart', 'spin');
        }
      }
      const rate = Math.PI * 2 / 0.6;       // one full rotation in 0.6 s
      this.roll += clamp(this.rollTarget - this.roll, -rate * dt, rate * dt);
      this.spin += clamp(this.spinTarget - this.spin, -rate * dt, rate * dt);
      // nose follows the flight path a little
      const sp = Math.max(5, Math.hypot(this.vx, this.vz));
      this.pitch = HR.U.damp(this.pitch, -Math.atan2(this.vy, sp) * 0.6, 4, dt);
      this.steerVis = HR.U.damp(this.steerVis, 0, 4, dt);
      this.wheelF *= Math.exp(-0.6 * dt); this.wheelR *= Math.exp(-0.6 * dt);   // free-spinning in the air

      const q = this.track.project(this.x, this.z, this.hint, this.q);
      if (this.y <= q.y + this.track.surfaceY(q.lat) && this.vy < 0) this._land(q);
    }

    _land(q) {
      const impact = clamp(-this.vy / 18, 0, 1.5);
      this.y = q.y + this.track.surfaceY(q.lat); this.grounded = true;
      const rollLeft = Math.abs(this.rollTarget - this.roll), spinLeft = Math.abs(this.spinTarget - this.spin);
      const clean = rollLeft < 0.7 && spinLeft < 0.7;
      if (this.tricksQueued > 0) {
        if (clean) {
          this.stat.tricks += this.tricksQueued;
          this.addNitro(0.22 * this.tricksQueued);
          this.emit('trick', { n: this.tricksQueued, roll: this.rollTarget !== 0, spin: this.spinTarget !== 0 });
        } else {
          this.emit('sloppy');
          this.vx *= 0.85; this.vz *= 0.85;
        }
      }
      // unwind remaining rotation to the nearest upright (always land on wheels: it's a chill game)
      this.roll = wrapAngle(this.roll); this.spin = wrapAngle(this.spin);
      this.rollTarget = this.spinTarget = 0; this.tricksQueued = 0;
      this.landImpulse = 2 + impact * 5; this.landKick = impact;
      this.vy = 0;
      this.emit('land', impact);
    }

    _walls(dt) {
      const q = this.q, lim = this.track.halfW - 1.1;
      if (Math.abs(q.lat) <= lim) return;
      const side = Math.sign(q.lat), rx = -q.tz, rz = q.tx;   // track right
      const over = Math.abs(q.lat) - lim;
      this.x -= rx * over * side; this.z -= rz * over * side;
      const vLat = this.vx * rx + this.vz * rz;
      if (vLat * side > 0) {                 // moving into the wall: bounce off softly
        this.vx -= rx * vLat * 1.4; this.vz -= rz * vLat * 1.4;
        // a hard hit costs speed, grazing along the wall barely does (this runs
        // every 120 Hz step while in contact, so it must scale with the impact)
        const scrub = 1 - Math.min(0.2, Math.abs(vLat) * 0.018);
        this.vx *= scrub; this.vz *= scrub;
        if (this.wallCd <= 0 && Math.abs(vLat) > 2) {
          this.stat.walls++; this.wallCd = 0.5; this.bumpImpulse = side * 1.5;
          this.emit('wall', Math.abs(vLat));
        }
      }
      // gently turn the nose back toward the road direction (forgiving)
      this.h = HR.U.dampAngle(this.h, q.heading, 3, dt);
      if (this.drift && this.driftTime > 0.3) this._endDrift(false);
    }
  }

  CarSim.SUPER = SUPER; CarSim.DRIFT_CAP = DRIFT_CAP;
  CarSim.BEAT = BEAT; CarSim.PERFECT_LO = PERFECT_LO; CarSim.PERFECT_HI = PERFECT_HI; CarSim.G = G;
  return CarSim;
})();
