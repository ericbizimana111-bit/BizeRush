// levels.js -- glue from the data tables (data.js) to the engine: how a level's
// Track is generated, who the two rivals are and how well they drive, and how
// the chosen difficulty re-tunes a level (pace, pack-keeping, gun damage).
import { CARS, EVENTS, DIFFICULTY, RIVAL_NAMES, RIVAL_TAGS } from './data.js';

export const ROAD_HALF = 9;        // drivable half-width of every road (m)

// NOTE: track geometry must stay DOM-free (the headless tests build Tracks), so
// trackOpts is pure data -> data.

// how a level's Track is generated (see Track in track.js)
export function trackOpts(ev) {
  if (ev.type === 'sprint') {
    return {
      seed: (HR.U.hash(ev.id) ^ 0x7a11) >>> 0,
      closed: false,
      length: ev.length,
      turn: ev.turn,
      minR: ev.minR,
      hills: ev.hills,
      roadHalf: ROAD_HALF,
    };
  }
  return {
    seed: (HR.U.hash(ev.id) ^ 0x1c1c) >>> 0,
    closed: true,
    radius: ev.radius,
    points: ev.points,
    wobble: ev.wobble,
    minR: ev.minR,
    hills: ev.hills,
    roadHalf: ROAD_HALF,
  };
}

// the two rivals in every race. Fixed identities per level so you learn who's
// who; they drive the two car models you are NOT driving, in other paints.
export function rivalDefs(ev, playerCar, playerPaint, diff) {
  const r = HR.U.rng(HR.U.hash(ev.id + 'rivals' + playerCar));
  const others = CARS.filter((c) => c.id !== playerCar);
  // worst rival drives the slower of the two remaining models, the better one the faster
  others.sort((a, b) => a.base.speed - b.base.speed);
  const duo = r() < 0.35 ? [others[1], others[0]] : [others[0], others[1]];
  const names = RIVAL_NAMES.slice().sort(() => r() - 0.5);
  const paints = [1, 2, 3, 4, 5, 6, 7].sort(() => r() - 0.5);
  return ev.rivals.map((skill, i) => {
    const car = duo[i % 2];
    const D = diff;                                     // DIFFICULTY entry or undefined
    const s = skill + (D ? D.skill : 0);
    const dd = D ? D.diff : 0;
    return {
      def: car.id,
      color: (paints[i] % 8) || 1,                      // never the player's factory paint
      name: names[i],
      mk: car.name,
      skill: HR.U.clamp(s, 0, 1.35),
      tag: RIVAL_TAGS[i].tag,
      css: RIVAL_TAGS[i].css,
      boss: ev.n === EVENTS.length,
      stats: {
        speed: car.base.speed + dd * 8.5 + skill * 2.5,
        accel: car.base.accel + dd * 2.5 + skill * 1.5,
        handling: car.base.handling + dd * 0.1,
        nitro: car.base.nitro,
      },
    };
  });
}

// Settings -> Difficulty applied to one level. diff shifts the pace (rival car
// stats and AI corner speed both read it), band scales the pack-keeping, dmg /
// aim feed engine/combat.js, pay scales the credits in Save.award.
export function raceTuning(ev, diff) {
  const D = diff || DIFFICULTY.normal;
  return {
    name: D.name || 'NORMAL',
    diff: ev.diff + D.diff,
    band: ev.band * D.band,
    playerDamage: D.dmg == null ? 1 : D.dmg,
    aiAim: D.aim == null ? 0.6 : D.aim,
    pay: D.pay,
  };
}
