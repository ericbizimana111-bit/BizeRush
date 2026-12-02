// pickups.js -- the pickup definitions (what each one does, how long it takes
// to respawn) and the code that scatters them along a track for a level.
// items live on the track as { kind, s, lat, x, y, z, takenUntil } so race.js
// can collect them and the AI can chase them; takenUntil < raceTime = available.
export const PICKUP = {
  red:    { nitro: 0.10, respawn: 10,  chime: 0.55 },   // common: right on the racing line
  yellow: { nitro: 0.25, respawn: 12,  chime: 0.75 },   // toward the edges
  green:  { nitro: 0.50, respawn: 15,  chime: 1 },      // rare: inside of the tightest corners
  super:  { respawn: 30 },                              // special speed boost: one per lap
  gun:    { respawn: 22 },                              // weapon crate -> roof minigun
  repair: { respawn: 25 },                              // blue repair kit (+50 % armour)
};
HR.PICKUP = PICKUP;   // race.js reads the values straight from the engine's global namespace

// lay out the pickups for a level. opts (from the level table in data.js):
//   red / yellow / green: average spacing in metres between bottles
//   super: how many special boosts per lap
//   gun / repair: spacing of weapon crates / repair kits
export function layoutPickups(track, opts, rng) {
  opts = opts || {};
  const r = rng || Math.random, out = [];
  const straddle = track.closed ? track.L : track.finishS;     // racing part of the route
  const start = track.closed ? 40 : track.startS + 120;        // keep the grid / start clear
  const end = track.closed ? track.L - 40 : track.finishS - 20;
  const range = end - start;

  const line = (s) => {                                        // where's the racing line here?
    const k = track.curvAt(s);                                 // cutting the inside of a corner
    return k > 0.004 ? -track.roadHalf * 0.55 : k < -0.004 ? track.roadHalf * 0.55 : 0;
  };

  const every = (kind, spacing, place) => {
    if (!spacing) return;
    let s = start + r() * spacing * 0.5;
    while (s < end) {
      const lat = place(s);
      if (Math.abs(lat) < track.roadHalf - 1) {
        const p = track.pointAt(s, lat);
        out.push({ kind, s, lat, x: p.x, y: p.y, z: p.z, takenUntil: -1 });
      }
      s += spacing * (0.8 + r() * 0.4);
    }
  };

  every('red', opts.red || 200, (s) => line(s) + (r() - 0.5) * 3);                                  // racing line
  every('yellow', opts.yellow || 500, (s) => Math.sign(r() - 0.5) * (track.roadHalf * 0.55 + r() * (track.roadHalf * 0.4 - 1)));   // near the edges
  // green: rare, on the inside of the tightest corners only
  {
    const spacing = opts.green || 1000;
    const corners = [];
    for (let s = start; s < end; s += 20) { const k = Math.abs(track.curvAt(s)); if (k > 1 / 90) corners.push([s, k]); }
    let n = Math.max(1, Math.round(range / spacing));
    if (corners.length) {
      corners.sort((a, b) => b[1] - a[1]);
      const step = Math.max(1, Math.floor(corners.length / n));
      for (let c = 0; c < n; c++) {
        const [s, k] = corners[Math.min(corners.length - 1, c * step)];
        const lat = Math.sign(k) * (track.roadHalf * 0.45);     // inside of the turn (k>0 = left = -lat)
        const p = track.pointAt(s, -lat);
        out.push({ kind: 'green', s, lat: -lat, x: p.x, y: p.y, z: p.z, takenUntil: -1 });
      }
    } else every('green', spacing, (s) => line(s));
  }
  // special speed boosts: spread evenly, one per `per` metres (opts.super per lap)
  if (opts.super) {
    const spacing = straddle / opts.super;
    let s = start + spacing * (0.4 + r() * 0.4);
    while (s < end) {
      const lat = (r() - 0.5) * 6;
      const p = track.pointAt(s, lat);
      out.push({ kind: 'super', s, lat, x: p.x, y: p.y, z: p.z, takenUntil: -1 });
      s += spacing;
    }
  }
  every('gun', opts.gun || 600, (s) => Math.sign(r() - 0.5) * (2 + r() * 5));
  every('repair', opts.repair || 1000, (s) => Math.sign(r() - 0.5) * (2 + r() * 5));
  return out;
}
