// track.js -- procedural racing tracks. Pure geometry, no rendering, so the
// engine tests can generate every level headlessly.
//
// A Track is a set of samples every `ds` metres along the road: P (x,y,z),
// T (tangent tx,tz) and K (signed curvature, 1/m). Heading increases when the
// road turns to its LEFT (see also the ± signs in world.js / trackside.js),
// so K > 0 is a left-hand corner. Sample i sits at arc length s = i * ds.
//
// Offsets across the road use lat: lat = 0 is the centre line, lat > 0 is to
// the road's RIGHT (the vector (-tz, tx), which also world.js uses).
//
// API used by the engine and the world builders:
//   closed, L, ds, N, P, T, K, roadHalf, halfW, bounds, checkpoints,
//   startS, finishS, items
//   pointAt(s, lat, out?)            -> {x, y, z}   (out is a THREE-style xyz object)
//   project(x, z, hint, out)         -> out (own q object: x,y,z,s,lat,heading,tx,tz,slope,i)
//   heightAt(s), headingAt(s), curvAt(s), surfaceY(lat), rampAt(s)
import * as THREE from 'three';

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class Track {
  constructor(opts) {
    opts = opts || {};
    this.closed = !!opts.closed;
    this.seed = opts.seed || 1;
    this.rng = null;                                   // built per phase below
    this.ds = opts.ds || 4;                            // m between samples
    this.roadHalf = opts.roadHalf || 9;                // drivable half width (kerbs count as track)
    this.halfW = opts.halfW || (this.roadHalf + 4);    // structural half width (barriers, verges)
    this.minR = Math.max(12, opts.minR || 60);         // tightest corner radius, m
    this.hills = opts.hills == null ? 6 : opts.hills;  // elevation amplitude, m
    this.items = [];                                   // pickups (assigned by the race)
    this.ramps = [];                                   // kicker ramps: {s0, s1, h, x, y, z}

    let length;
    if (this.closed) {
      this.radius = opts.radius || 300;
      this.points = opts.points || 12;                 // how busy the layout is
      this.wobble = opts.wobble == null ? 0.4 : opts.wobble;
      length = 2 * Math.PI * this.radius * (1 + this.wobble * 0.12);
    } else {
      this.length = length = Math.max(1200, opts.length || 5000);
      this.turn = opts.turn == null ? 1 : Math.min(1.6, opts.turn);
      this.startS = 100;                               // grid
      this.finishS = length - 140;                     // finish arch (flat run-out after)
    }
    length = Math.round(length / this.ds) * this.ds;
    this.L = length;
    this.N = Math.round(length / this.ds) + (this.closed ? 0 : 1);

    // ---- curvature profile: K(s) = K0 * (1 + sum of sines), normalised so the
    // integral over the whole track is exactly one full turn (closed) or stays
    // inside a +-60 degree corridor (sprints, so the road can never cross itself)
    if (this.closed) this._curvatureClosed();
    else this._curvatureSprint();
    this._positionsFromCurvature();
    this._elevation(opts);
    this._finish();
  }

  // closed loop: total signed turn = 2*pi exactly, |K| <= 1/minR everywhere.
  // Straights appear where the sines cancel (how "straight" a level is follows
  // from points / wobble: more points = busier layout).
  _curvatureClosed() {
    const L = this.L, r = HR.U.rng(this.seed);
    const K0 = 2 * Math.PI / L;                        // mean curvature for a full circle
    // how much variation the min radius allows: sum |aj| must stay under this
    const spare = Math.max(0, Math.min(0.92, (1 / this.minR) / K0 - 1));
    const busy = 1 + this.points * 0.035;              // more points -> busier sines
    const wob = this.wobble * 0.55;
    const A = Math.min(0.85 * spare, 0.12 + 0.28 * (this.points - 6) / 12 + wob);
    this.K = new Float32Array(this.N);
    const parts = [];
    let amp = A, a = 1;
    for (let j = 1; j <= 5 && amp > 0.02; j++) {
      const freq = j + (r() < 0.5 ? 0 : 1);            // components of the base shape + small detail
      parts.push({ f: freq * Math.max(1, Math.round(busy)), A: amp * (0.55 + r() * 0.45), ph: r() * 6.283 });
      amp *= 0.5;
    }
    const norm = 1 / (1 + parts.reduce((s, p) => s + Math.abs(p.A), 0));
    for (let i = 0; i < this.N; i++) {
      const s = i * this.ds / L;
      let v = 1;
      for (const p of parts) v += p.A * Math.sin(6.283 * p.f * s + p.ph);
      this.K[i] = K0 * v * norm;
    }
    // exact total turn (numerics): distribute the residual evenly
    let total = 0; for (let i = 0; i < this.N; i++) total += this.K[i] * this.ds;
    const fix = (2 * Math.PI - total) / L;
    for (let i = 0; i < this.N; i++) this.K[i] += fix;
  }

  // point-to-point sprint: sequence of straights and corners whose heading
  // stays within +-60 deg of the start direction (no self crossings, ever).
  _curvatureSprint() {
    const L = this.L, dsteps = this.N, r = HR.U.rng(this.seed);
    const Kmax = 1 / this.minR;
    const BAND = Math.PI / 3;                          // max deviation from the route direction
    const kOfCorner = (len, turn) => Math.min(Kmax, Math.abs(turn) / Math.max(30, len));  // hold min radius
    const turns = [], lens = [];
    let made = 0, dev = 0, guard = 0;
    while (made < L * 0.94 && guard++ < 5000) {
      const straight = (80 + r() * 240) * (this.turn < 1.1 ? 1.25 : 1);
      const sc = this.turn * (0.55 + r() * 0.9);
      const cornerLen = 60 + r() * 160;
      const want = dev > BAND * 0.8 ? -sign(dev) : dev < -BAND * 0.8 ? 1 : (r() < 0.5 ? -1 : 1);
      const turn = (Math.PI / 2) * (0.3 + r() * 0.55) * sc * want;
      const next = wrapAngle(dev + turn);
      if (Math.abs(next) > BAND) continue;             // keep the corridor
      dev = next;
      turns.push({ turn, len: cornerLen }); lens.push(straight);
      made += cornerLen + straight;
    }
    // lay out K piecewise: straight (0), ease-in corner, hold, ease-out
    const K = new Float32Array(dsteps), seq = [];
    let s = 0;
    for (let c = 0; c < turns.length; c++) {
      seq.push({ a: s, b: s + lens[c], k: 0 }); s += lens[c];
      const t = turns[c], mid = s + t.len / 2, kk = kOfCorner(t.len, t.turn) * Math.sign(t.turn);
      const e = Math.max(18, t.len * 0.22);
      seq.push({ a: s, b: mid - e, k: 0 }, { a: mid - e, b: mid, easeK: kk }, { a: mid, b: mid + t.len / 2 - e, k: kk }, { a: mid + t.len / 2 - e, b: mid + t.len / 2, easeK: -kk });
      s += t.len;
    }
    if (s < L) seq.push({ a: s, b: L, k: 0 });         // run-out to the finish
    for (let i = 0; i < dsteps; i++) {
      const p = i * this.ds;
      const seg = seq.find((q) => p >= q.a && p < q.b) || seq[seq.length - 1];
      if (seg.easeK != null) {                         // 18 m ease in / out of every corner
        const t = smooth((p - seg.a) / Math.max(1, seg.b - seg.a));
        K[i] = seg.easeK * Math.sin(t * Math.PI);      // smooth ramp (better feel)
      } else K[i] = seg.k;
    }
    this.K = K;
    // trim any rounding remainder at the very end
    const tail = Math.round(this.finishS / this.ds);
    for (let i = tail; i < dsteps; i++) K[i] = 0;
  }

  // integrate curvature -> heading -> x/z, then the y profile -> P
  _positionsFromCurvature() {
    const N = this.N, ds = this.ds;
    const tx = new Float32Array(N), tz = new Float32Array(N), P = new Float32Array(N * 3);
    let h = 0, x = 0, z = 0;
    for (let i = 0; i < N; i++) {
      tx[i] = Math.sin(h); tz[i] = Math.cos(h);
      P[i * 3] = x; P[i * 3 + 1] = 0; P[i * 3 + 2] = z;
      const k = 0.5 * (this.K[i] + (this.closed ? this.K[(i + 1) % N] : this.K[Math.min(i + 1, N - 1)]));
      h = wrapAngle(h + k * ds);
      x += Math.sin(h + k * ds * 0.5) * ds;            // midpoint integration: arc-accurate
      z += Math.cos(h + k * ds * 0.5) * ds;
    }
    if (this.closed) {                                  // pull the loop shut (it's already 2*pi exact)
      const dx = P[0] - x, dz = P[2] - z;
      for (let i = 0; i < N; i++) { const w = i / (N - 1); P[i * 3] += dx * w; P[i * 3 + 2] += dz * w; }
    }
    this.P = P; this.T = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) { this.T[i * 2] = tx[i]; this.T[i * 2 + 1] = tz[i]; }
  }

  // elevation: low-frequency sines over s; flat around the start (grid, pits)
  // and (for sprints) the finish. Slopes stay drivable.
  _elevation(opts) {
    const N = this.N, r = HR.U.rng((this.seed ^ 0x9e37) >>> 0);
    const A = Math.max(0, Math.min(30, this.hills * (this.closed ? 0.55 : 0.75)));
    const L = this.L;
    const y = new Float32Array(N);
    if (A > 0) {
      const parts = [{ f: 1, A: 1, ph: r() * 6.283 }];
      parts.push({ f: 2, A: 0.5 + r() * 0.3, ph: r() * 6.283 });
      parts.push({ f: 4, A: 0.22 * r(), ph: r() * 6.283 });
      for (let i = 0; i < N; i++) {
        const u = i * this.ds / L;
        let v = 0, na = 0;
        for (const p of parts) { v += p.A * Math.sin(6.283 * p.f * u + p.ph); na += p.A; }
        y[i] = A * (v / na);
      }
      // flat zone: the start / finish straight sits level (grid boxes, arch)
      const flat0 = this.closed ? 0 : this.startS + 240;
      const y0 = y[Math.round((this.closed ? 0 : this.startS) / this.ds)];
      for (let i = 0; i < N; i++) {
        const s = i * this.ds;
        let f = 0;
        if (this.closed) f = Math.max(smooth((240 - s) / 90), smooth((s - (L - 130)) / 90));
        else f = Math.max(smooth((flat0 - s) / 90), smooth((s - (this.finishS - 130)) / 90));
        y[i] = y[i] * (1 - f) + y0 * f;
      }
    }
    const P = this.P, b = { minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9, minY: 1e9, maxY: -1e9 };
    for (let i = 0; i < N; i++) {
      P[i * 3 + 1] = y[i];
      b.minX = Math.min(b.minX, P[i * 3]); b.maxX = Math.max(b.maxX, P[i * 3]);
      b.minZ = Math.min(b.minZ, P[i * 3 + 2]); b.maxZ = Math.max(b.maxZ, P[i * 3 + 2]);
      b.minY = Math.min(b.minY, y[i]); b.maxY = Math.max(b.maxY, y[i]);
    }
    this.bounds = b;
  }

  _finish() {
    // gates / checkpoints: closed = three around the lap; sprint = every ~1.4 km
    // (world.js places the inflatable pillars at these; the HUD walks them over prog)
    const cps = [];
    if (this.closed) cps.push(this.L * 0.25, this.L * 0.5, this.L * 0.75);
    else { for (let s = this.startS + 1300; s < this.finishS - 200; s += 1400) cps.push(s); cps.push(this.finishS); }
    this.checkpoints = cps;
  }

  // ---------------------------------------------------------------- queries
  // heading / position of the sample at arc length s (wraps on circuits, clamps on sprints)
  _s(s) {
    if (this.closed) return ((s % this.L) + this.L) % this.L;
    return Math.max(0, Math.min(this.L - 0.001, s));
  }
  _i(s) {
    const f = this._s(s) / this.ds, i = Math.floor(f);
    return { i, t: f - i };
  }
  heightAt(s) {
    const { i, t } = this._i(s), P = this.P, j = this.closed ? (i + 1) % this.N : Math.min(i + 1, this.N - 1);
    return P[i * 3 + 1] * (1 - t) + P[j * 3 + 1] * t;
  }
  headingAt(s) { const { i, t } = this._i(s); return this._heading(i, t); }
  curvAt(s) {
    const { i, t } = this._i(s);
    const a = this.K[i], b = this.K[this.closed ? (i + 1) % this.N : Math.min(i + 1, this.N - 1)];
    return a * (1 - t) + b * t;
  }
  _heading(i, t) {
    const a = Math.atan2(this.T[i * 2], this.T[i * 2 + 1]);
    if (t <= 0) return a;
    const j = this.closed ? (i + 1) % this.N : Math.min(i + 1, this.N - 1);
    const b = Math.atan2(this.T[j * 2], this.T[j * 2 + 1]);
    return a + HR.U.wrapAngle(b - a) * t;
  }

  // world position of a point `lat` off the centre line at arc length s
  pointAt(s, lat = 0, out) {
    s = this._s(s);
    const { i, t } = this._i(s);
    const P = this.P, T = this.T, j = this.closed ? (i + 1) % this.N : Math.min(i + 1, this.N - 1);
    const w = 1 - t;
    const x = (P[i * 3] * w + P[j * 3] * t) - (T[i * 2 + 1] * w + T[j * 2 + 1] * t) * lat;
    const z = (P[i * 3 + 2] * w + P[j * 3 + 2] * t) + (T[i * 2] * w + T[j * 2] * t) * lat;
    const y = P[i * 3 + 1] * w + P[j * 3 + 1] * t;
    if (out) { out.x = x; out.y = y; out.z = z; return out; }
    return { x, y, z };
  }

  // cross-section height (tyres vs drawn road; both use this, so they agree)
  surfaceY(lat) { return 0; }

  // kicker ramps (none by default; races that want them push into track.ramps)
  rampAt(s) { return null; }

  // nearest position on the road (cached index speeds it up). Writes into `out`
  // which the caller owns: {x,y,z,s,lat,heading,tx,tz,slope,i}
  project(x, z, hint, out) {
    const N = this.N, P = this.P, closed = this.closed;
    // coarse search window around the hint, else the whole track
    let i0 = 0, span = N;
    if (hint >= 0) {
      i0 = ((hint - 60) % N + N) % N; span = 121;
      let bd = Infinity, bi = hint;
      for (let k = 0; k < span; k++) {
        const i = closed ? (i0 + k) % N : i0 + k;
        if (!closed && i >= N) break;
        const dx = x - P[i * 3], dz = z - P[i * 3 + 2], d = dx * dx + dz * dz;
        if (d < bd) { bd = d; bi = i; }
      }
      // if the car was respawned / teleported, the window may miss: do a full pass
      if (bd > 3600) { bi = this._globalNearest(x, z); }
      i0 = bi;
    } else i0 = this._globalNearest(x, z);

    // refine on the segments around i0
    let best = null, bd2 = Infinity, bs = 0;
    const seg = closed ? [-1, 0, 1] : [0, 1];
    for (const off of seg) {
      const a = (i0 + off + N) % N, b = closed ? (a + 1) % N : a + 1;
      if (!closed && (b >= N)) continue;
      const ax = P[a * 3], az = P[a * 3 + 2], bx = P[b * 3], bz = P[b * 3 + 2];
      const ex = bx - ax, ez = bz - az, len2 = ex * ex + ez * ez || 1;
      let t = ((x - ax) * ex + (z - az) * ez) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + ex * t, pz = az + ez * t, d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 < bd2) { bd2 = d2; best = { a, b, t, px, pz }; }
    }
    if (!best) best = { a: i0, b: i0, t: 0, px: P[i0 * 3], pz: P[i0 * 3 + 2] };
    const { a, b, t, px, pz } = best;
    const s = this._s((a + t) * this.ds);
    const hAt = this._heading(a, t);
    const tx = Math.sin(hAt), tz = Math.cos(hAt);
    out.x = px; out.z = pz;
    out.y = this.P[a * 3 + 1] * (1 - t) + this.P[b * 3 + 1] * t;
    out.s = s; out.i = a;
    out.lat = (x - px) * -tz + (z - pz) * tx;          // offset along the right vector (-tz, tx)
    out.heading = hAt; out.tx = tx; out.tz = tz;
    out.slope = (this.P[b * 3 + 1] - this.P[a * 3 + 1]) / this.ds;
    return out;
  }
  _globalNearest(x, z) {
    const P = this.P, N = this.N;
    let bd = Infinity, bi = 0;
    for (let i = 0; i < N; i++) {
      const dx = x - P[i * 3], dz = z - P[i * 3 + 2], d = dx * dx + dz * dz;
      if (d < bd) { bd = d; bi = i; }
    }
    return bi;
  }
}

function sign(v) { return v > 0 ? 1 : -1; }
function wrapAngle(a) { return HR.U.wrapAngle(a); }
