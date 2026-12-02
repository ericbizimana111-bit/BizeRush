// combat.js -- roof-mounted guns, damage, wrecks and respawns. Pure logic, no
// rendering (runs headless in the tests), stepped by race.js at 120 Hz.
//
// Drive through a weapon crate and a minigun bolts onto your roof. It swivels
// and fires by itself at the closest car inside its arc in front of you. Every
// hit takes armour off; at zero the car explodes, burns for a few seconds and
// is then put back on the road (a big time loss, but the race goes on).
//
// Per car:  hp 0..1 (armour)   gunT / ammo (gun lasts until either runs out)
//           aimYaw (turret angle vs. the nose)   target (car or null)
//           wreckT > 0 while wrecked   invulnT > 0 just after a respawn
// race.fx collects visual events for the renderer (shots, hits, explosions),
// race.events gets the ones the player's HUD / audio react to.
HR.Combat = (function () {
  const { clamp, wrapAngle } = HR.U;
  const GUN = {
    time: 9,            // s before the gun is dropped
    ammo: 80,           // rounds (fires ~9 per second)
    rate: 9,            // shots per second
    range: 85,          // m
    arc: 1.1,           // rad either side of the nose the turret can cover
    traverse: 5,        // turret swivel speed, rad/s
    damage: 0.045,      // armour per hit (about 22 hits wreck a car)
  };
  const WRECK_TIME = 3.2, INVULN_TIME = 2.5, REPAIR = 0.5;
  const NEUTRAL = { steer: 0, brake: 0, throttle: 0, brakeTap: false, nitroTap: false };

  function init(c) {
    c.hp = 1; c.gunT = 0; c.ammo = 0; c.fireCd = 0; c.aimYaw = 0; c.target = null; c.retargetT = 0;
    c.wreckT = 0; c.invulnT = 0; c.hitT = 0; c.flashT = 0; c.lastHitBy = null;
    c.stat.takedowns = c.stat.takedowns || 0; c.stat.wrecks = c.stat.wrecks || 0; c.stat.shots = 0; c.stat.hits = 0;
  }

  class Combat {
    // opts: { playerDamage: multiplier on hits the player takes (difficulty), aiAim: 0..1 }
    constructor(race, opts) {
      this.race = race; this.opts = opts || {};
      this.rng = HR.U.rng(HR.U.hash(String(race.level.id) + 'combat'));
      for (const c of race.cars) init(c);
    }

    giveGun(c) {
      if (c.wreckT > 0) return;
      const had = c.gunT > 0;
      c.gunT = GUN.time; c.ammo = GUN.ammo; c.fireCd = 0.25;
      this.race.fx.push({ type: 'gunOn', car: c });
      if (c.isPlayer) this.race.events.push({ type: 'gun', car: c, data: had });
    }
    repair(c, k = REPAIR) {
      const before = c.hp; c.hp = Math.min(1, c.hp + k);
      if (c.isPlayer) this.race.events.push({ type: 'repair', car: c, data: c.hp - before });
      return c.hp - before;
    }

    damage(o, amt, by) {
      if (o.wreckT > 0 || o.invulnT > 0 || o.finished) return false;
      if (o.isPlayer) amt *= this.opts.playerDamage == null ? 1 : this.opts.playerDamage;
      o.hp = Math.max(0, o.hp - amt); o.hitT = 0.25; o.lastHitBy = by;
      if (o.isPlayer) this.race.events.push({ type: 'hurt', car: o, data: amt });
      if (o.hp <= 0) this.wreck(o, by);
      return true;
    }

    wreck(o, by) {
      o.hp = 0; o.wreckT = WRECK_TIME; o.gunT = 0; o.ammo = 0; o.target = null;
      o.boostLevel = 0; o.superT = 0; o.drift = false; o.stuckT = 0;
      // the blast throws the car sideways and kills most of its speed
      const s = this.rng() < 0.5 ? -1 : 1, rx = -Math.cos(o.h), rz = Math.sin(o.h);
      o.vx = o.vx * 0.45 + rx * s * 4; o.vz = o.vz * 0.45 + rz * s * 4;
      o.stat.wrecks++;
      if (by) by.stat.takedowns++;
      this.race.fx.push({ type: 'explode', car: o, x: o.x, y: o.y, z: o.z, vx: o.vx, vz: o.vz });
      if (by && by.isPlayer) this.race.events.push({ type: 'takedown', car: by, data: o });
      if (o.isPlayer) this.race.events.push({ type: 'wrecked', car: o, data: by });
    }

    _respawn(c) {
      const tr = this.race.track, lat = clamp(c.q.lat, -tr.roadHalf + 2.5, tr.roadHalf - 2.5), s = c.q.s;
      const p = tr.pointAt(s, lat);
      c.x = p.x; c.z = p.z; c.y = p.y + tr.surfaceY(lat); c.h = tr.headingAt(s);
      c.vx = Math.sin(c.h) * 10; c.vz = Math.cos(c.h) * 10; c.vy = 0; c.grounded = true; c.drift = false;
      tr.project(c.x, c.z, c.hint, c.q); c.hint = c.q.i;          // keep the cached road position in step with the jump
      c.hp = 1; c.invulnT = INVULN_TIME; c.wreckT = 0; c.stuckT = 0;
      this.race.fx.push({ type: 'respawn', car: c });
      if (c.isPlayer) this.race.events.push({ type: 'respawn', car: c });
    }

    // best target: closest car inside the turret arc, in range, on about the same level
    _pick(c) {
      let best = null, bs = Infinity;
      for (const o of this.race.cars) {
        if (o === c || o.wreckT > 0 || o.invulnT > 0 || o.finished) continue;
        const dx = o.x - c.x, dz = o.z - c.z, d = Math.hypot(dx, dz);
        if (d > GUN.range || d < 2 || Math.abs(o.y - c.y) > 5) continue;
        const rel = wrapAngle(Math.atan2(dx, dz) - c.h);
        if (Math.abs(rel) > GUN.arc) continue;
        const score = d * (1 + Math.abs(rel) * 0.8);
        if (score < bs) { bs = score; best = o; }
      }
      return best;
    }

    step(dt, firing) {
      for (const c of this.race.cars) {
        if (c.hitT > 0) c.hitT -= dt;
        if (c.flashT > 0) c.flashT -= dt;
        if (c.invulnT > 0) c.invulnT = Math.max(0, c.invulnT - dt);
        if (c.wreckT > 0) {
          // burning wreck: rolls to a stop, then back on the road
          const k = Math.exp(-2.4 * dt); c.vx *= k; c.vz *= k;
          c.wreckT -= dt;
          if (c.wreckT <= 0) this._respawn(c);
          continue;
        }
        if (c.gunT <= 0) { c.aimYaw += (0 - c.aimYaw) * Math.min(1, dt * 4); continue; }
        c.gunT -= dt; c.fireCd -= dt; c.retargetT -= dt;
        if (c.retargetT <= 0 || (c.target && (c.target.wreckT > 0 || c.target.invulnT > 0))) { c.target = this._pick(c); c.retargetT = 0.12; }
        const o = c.target;
        let want = 0, dist = 0;
        if (o) {
          const dx = o.x - c.x, dz = o.z - c.z; dist = Math.hypot(dx, dz);
          want = wrapAngle(Math.atan2(dx, dz) - c.h);
          if (dist > GUN.range * 1.1 || Math.abs(want) > GUN.arc * 1.15) { c.target = null; want = 0; }
        }
        c.aimYaw += clamp(want - c.aimYaw, -GUN.traverse * dt, GUN.traverse * dt);
        if (firing && c.target && c.fireCd <= 0 && Math.abs(want - c.aimYaw) < 0.12) {
          c.fireCd += 1 / GUN.rate; if (c.fireCd < 0) c.fireCd = 0;
          c.ammo--; c.flashT = 0.05; c.stat.shots++;
          // hit chance: worse at range, against a car sliding across the sights, and for weaker AI gunners
          const t = c.target;
          const cross = Math.abs((t.vx - c.vx) * Math.cos(c.h + c.aimYaw) - (t.vz - c.vz) * Math.sin(c.h + c.aimYaw));
          const aim = c.isPlayer ? 1 : 0.55 + 0.4 * (this.opts.aiAim == null ? 0.6 : this.opts.aiAim);
          const p = clamp((0.95 - (dist / GUN.range) * 0.4 - Math.min(0.3, cross * 0.015)) * aim, 0.15, 0.95);
          const hit = this.rng() < p;
          if (hit) { c.stat.hits++; this.damage(t, GUN.damage, c); }
          this.race.fx.push({ type: 'shot', car: c, to: t, hit });
          if (c.ammo <= 0) c.gunT = 0;
        }
        if (c.gunT <= 0) { c.gunT = 0; c.ammo = 0; c.target = null; this.race.fx.push({ type: 'gunOff', car: c }); if (c.isPlayer) this.race.events.push({ type: 'gunEnd', car: c }); }
      }
    }
  }
  Combat.WRECK_TIME = WRECK_TIME; Combat.INVULN_TIME = INVULN_TIME; Combat.REPAIR = REPAIR; Combat.GUN = GUN;
  Combat.init = init; Combat.NEUTRAL = NEUTRAL;
  return Combat;
})();
