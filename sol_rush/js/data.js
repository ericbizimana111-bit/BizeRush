// data.js -- regions (environments), cars, the level ladder and the save / economy model.

export const REGIONS = {
  coast: {
    id: 'coast', name: 'Costa del Sol', blurb: 'Pastel fishing towns, palms and the Pacific.',
    sky: { zenith: '#4a86c8', horizon: '#dde6ec', sunColor: '#fff2dc', cloud: 0.55, sunElev: 0.75, sunAz: 2.2 },
    fog: { color: '#d9e2e8', density: 0.00042 },
    ground: { grass: '#6e8c3c', dry: '#a39a62', sand: '#cdbb90', rock: '#8b8274', road: '#c2b089' },
    hills: 3, mountains: 260, sea: true, cliffs: 0, towns: [[0.0, 0.2], [0.55, 0.68]],
    veg: { palm: 0.9, tree: 0.35, bush: 1.0, grass: 1.0, pine: 0, cactus: 0, rock: 0.15 }, leafHue: 92, grassHue: 70, grassLight: 30,
  },
  jungle: {
    id: 'jungle', name: 'Selva Verde', blurb: 'Dense rainforest roads and misty hills.',
    sky: { zenith: '#5a8fc0', horizon: '#e4ecef', sunColor: '#fff6e6', cloud: 0.7, sunElev: 0.9, sunAz: 1.1 },
    fog: { color: '#dfe6e3', density: 0.0006 },
    ground: { grass: '#3f7a2c', dry: '#6d8a3a', sand: '#9d8a62', rock: '#6f6b60', road: '#8f7d5a' },
    hills: 10, mountains: 340, sea: false, cliffs: 0, towns: [[0.42, 0.5]],
    veg: { palm: 0.45, tree: 1.6, bush: 1.6, grass: 1.3, pine: 0, cactus: 0, rock: 0.2 }, leafHue: 108, grassHue: 95, grassLight: 22,
  },
  canyon: {
    id: 'canyon', name: 'Cañón Rojo', blurb: 'Red rock cliffs and sun-baked desert highways.',
    sky: { zenith: '#3f7cc9', horizon: '#eadfcf', sunColor: '#ffe3b8', cloud: 0.3, sunElev: 0.55, sunAz: -0.6 },
    fog: { color: '#e6d9c7', density: 0.00035 },
    ground: { grass: '#9b8c50', dry: '#b58a57', sand: '#c9955e', rock: '#a0553a', road: '#b98a5c' },
    hills: 12, mountains: 300, sea: false, cliffs: 1, towns: [[0.3, 0.36]],
    veg: { palm: 0, tree: 0.2, bush: 0.7, grass: 0.8, pine: 0.35, cactus: 0.55, rock: 1.0 }, leafHue: 70, grassHue: 45, grassLight: 38,
  },
  highland: {
    id: 'highland', name: 'Sierra Alta', blurb: 'Pine forests and mountain passes.',
    sky: { zenith: '#3b78c4', horizon: '#dfe8f0', sunColor: '#fff4e2', cloud: 0.45, sunElev: 0.65, sunAz: 0.4 },
    fog: { color: '#dde6ee', density: 0.00045 },
    ground: { grass: '#557f38', dry: '#8d8a58', sand: '#a59478', rock: '#7c7a74', road: '#9c9078' },
    hills: 16, mountains: 520, sea: false, cliffs: 0.4, towns: [[0.12, 0.2]],
    veg: { palm: 0, tree: 0.6, bush: 0.8, grass: 1.1, pine: 1.7, cactus: 0, rock: 0.45 }, leafHue: 100, grassHue: 85, grassLight: 26,
  },
  // purpose-built circuit: grandstands, light towers, kerbs, barriers all the way round
  stadium: {
    id: 'stadium', name: 'Sol Rush Stadium', blurb: 'A packed professional racing stadium.',
    sky: { zenith: '#3f80cc', horizon: '#e3e9ee', sunColor: '#fff3de', cloud: 0.4, sunElev: 0.8, sunAz: 2.0 },
    fog: { color: '#dde5ea', density: 0.00032 },
    ground: { grass: '#4f8a34', dry: '#6f9444', sand: '#a89a82', rock: '#8a8478', road: '#8d8a84' },
    hills: 1, mountains: 180, sea: false, cliffs: 0, towns: [], stadium: true, barriers: true,
    veg: { palm: 0.25, tree: 0.3, bush: 0.3, grass: 0.6, pine: 0, cactus: 0, rock: 0 }, leafHue: 100, grassHue: 90, grassLight: 30,
  },
  // the canyon after dark: moonlight, floodlit road, headlights
  night: {
    id: 'night', name: 'Cañón Nocturno', blurb: 'Red-rock canyon racing under the floodlights.',
    sky: { zenith: '#060a1c', horizon: '#2b2238', sunColor: '#aebfff', cloud: 0.18, sunElev: 0.6, sunAz: -0.9, ground: '#120f14', stars: 1 },
    fog: { color: '#1b1822', density: 0.0011 },
    ground: { grass: '#6d6340', dry: '#8a6a45', sand: '#9c7650', rock: '#7c4330', road: '#8c6b4a' },
    hills: 10, mountains: 300, sea: false, cliffs: 1, towns: [], night: true, barriers: true, lamps: 48,
    veg: { palm: 0, tree: 0.15, bush: 0.6, grass: 0.6, pine: 0.3, cactus: 0.55, rock: 1.0 }, leafHue: 70, grassHue: 45, grassLight: 30,
  },
  // stadium in the middle of a city, at night: skyline, floodlights, the full show
  city: {
    id: 'city', name: 'Metrópoli GP', blurb: 'A floodlit city-stadium street circuit.',
    sky: { zenith: '#070b1e', horizon: '#3a2a4a', sunColor: '#b8c6ff', cloud: 0.25, sunElev: 0.7, sunAz: 1.4, ground: '#141218', stars: 1 },
    fog: { color: '#221c2c', density: 0.0009 },
    ground: { grass: '#355a2a', dry: '#4a5a36', sand: '#6d6a66', rock: '#5c5a58', road: '#5a5856' },
    hills: 4, mountains: 120, sea: false, cliffs: 0, towns: [], stadium: true, city: true, night: true, barriers: true, lamps: 40,
    veg: { palm: 0.35, tree: 0.2, bush: 0.2, grass: 0.3, pine: 0, cactus: 0, rock: 0 }, leafHue: 100, grassHue: 90, grassLight: 22,
  },
  // ---- season 2 environments (levels 7-12)
  // downtown streets in daylight: office towers right against the pavement, palms, traffic lights
  downtown: {
    id: 'downtown', name: 'Vista Downtown', blurb: 'Sun-baked downtown boulevards lined with towers.',
    sky: { zenith: '#3d7fcf', horizon: '#e9e2d6', sunColor: '#fff0d8', cloud: 0.35, sunElev: 0.6, sunAz: 2.5 },
    fog: { color: '#d8dde2', density: 0.0005 },
    ground: { grass: '#5b7a3c', dry: '#8a8a66', sand: '#8f8a80', rock: '#77736c', road: '#77777a' },
    hills: 2, mountains: 160, sea: false, cliffs: 0, towns: [], city: true, streets: true, barriers: true, lamps: 44,
    veg: { palm: 0.8, tree: 0.25, bush: 0, grass: 0, pine: 0, cactus: 0, rock: 0 }, leafHue: 100, grassHue: 88, grassLight: 26,
  },
  // snowy mountain pass: packed snow, pines, a grey salted road
  alpine: {
    id: 'alpine', name: 'Nevada Alta', blurb: 'A snowbound mountain pass above the tree line.',
    sky: { zenith: '#3569b8', horizon: '#e6eef6', sunColor: '#fff6ea', cloud: 0.5, sunElev: 0.45, sunAz: 0.9 },
    fog: { color: '#e4ebf2', density: 0.0007 },
    ground: { grass: '#e9eef3', dry: '#cfd8e0', sand: '#b9b8b2', rock: '#6c6f76', road: '#a4a7ac' },
    hills: 20, mountains: 640, sea: false, cliffs: 0.35, towns: [[0.44, 0.5]], snow: true,
    veg: { palm: 0, tree: 0, bush: 0.2, grass: 0, pine: 2.2, cactus: 0, rock: 0.9 }, leafHue: 110, grassHue: 90, grassLight: 70,
  },
  // desert highway in the last light of the day
  dusk: {
    id: 'dusk', name: 'Ruta del Ocaso', blurb: 'An endless desert highway into the sunset.',
    sky: { zenith: '#27336a', horizon: '#ff9848', sunColor: '#ffb070', cloud: 0.4, sunElev: 0.1, sunAz: -0.3 },
    fog: { color: '#e0a57e', density: 0.00045 },
    ground: { grass: '#9a8448', dry: '#b98a52', sand: '#d09a5e', rock: '#9c4f36', road: '#b88758' },
    hills: 9, mountains: 280, sea: false, cliffs: 1, towns: [[0.62, 0.67]],
    veg: { palm: 0.1, tree: 0.1, bush: 0.6, grass: 0.6, pine: 0, cactus: 0.9, rock: 1.0 }, leafHue: 68, grassHue: 45, grassLight: 36,
  },
  // the coast at night: harbour lamps, sea on one side, lit villages
  harbor: {
    id: 'harbor', name: 'Puerto Nocturno', blurb: 'Harbour roads under the street lights.',
    sky: { zenith: '#050a1f', horizon: '#243049', sunColor: '#b7c8ff', cloud: 0.3, sunElev: 0.55, sunAz: 2.0, ground: '#0f1216', stars: 1 },
    fog: { color: '#18202c', density: 0.0009 },
    ground: { grass: '#3e5a2c', dry: '#5d6440', sand: '#8c8068', rock: '#5f5c56', road: '#6a665e' },
    hills: 5, mountains: 200, sea: true, cliffs: 0, towns: [[0.1, 0.24], [0.58, 0.7]], night: true, barriers: true, lamps: 34,
    veg: { palm: 0.9, tree: 0.3, bush: 0.8, grass: 0.8, pine: 0, cactus: 0, rock: 0.1 }, leafHue: 92, grassHue: 70, grassLight: 22,
  },
  // downtown after dark: lit towers, neon, street lights
  neon: {
    id: 'neon', name: 'Neón Centro', blurb: 'Downtown after midnight, towers and neon.',
    sky: { zenith: '#07061a', horizon: '#3a1a48', sunColor: '#c0b0ff', cloud: 0.2, sunElev: 0.7, sunAz: 1.1, ground: '#120e18', stars: 1 },
    fog: { color: '#1e1428', density: 0.001 },
    ground: { grass: '#2f4a28', dry: '#3e4a30', sand: '#5e5a60', rock: '#56525a', road: '#4a484c' },
    hills: 2, mountains: 120, sea: false, cliffs: 0, towns: [], city: true, streets: true, night: true, barriers: true, lamps: 30,
    veg: { palm: 0.7, tree: 0.2, bush: 0, grass: 0, pine: 0, cactus: 0, rock: 0 }, leafHue: 100, grassHue: 90, grassLight: 20,
  },
  // the championship final: the big stadium at sunset
  final: {
    id: 'final', name: 'Sol Rush Arena', blurb: 'The championship final, at sunset.',
    sky: { zenith: '#2d3f7a', horizon: '#ffb46a', sunColor: '#ffc58a', cloud: 0.35, sunElev: 0.14, sunAz: 2.3 },
    fog: { color: '#e6b894', density: 0.0004 },
    ground: { grass: '#4c7f30', dry: '#6a8a40', sand: '#a89a82', rock: '#8a8478', road: '#85827c' },
    hills: 1, mountains: 200, sea: false, cliffs: 0, towns: [], stadium: true, barriers: true,
    veg: { palm: 0.35, tree: 0.3, bush: 0.3, grass: 0.6, pine: 0, cactus: 0, rock: 0 }, leafHue: 100, grassHue: 90, grassLight: 30,
  },
};

// id matches assets/cars/<id>.glb
export const CARS = [
  { id: 'veloce', name: 'Aurion Veloce', cls: 'S1', price: 0, stars: 0, desc: 'Quad-turbo hypercar. Brutal in a straight line.',
    base: { speed: 80, accel: 14.5, handling: 1.95, nitro: 1.0 }, horn: 'deep' },
  { id: 'corsa', name: 'Lince GT', cls: 'S1', price: 45000, stars: 4, desc: 'Hybrid V12 with razor-sharp turn-in.',
    base: { speed: 82, accel: 15.5, handling: 2.1, nitro: 1.1 } },
  { id: 'toro', name: 'Furia Roadster', cls: 'S2', price: 90000, stars: 9, desc: 'Open-top V12 monster. The festival favourite.',
    base: { speed: 86, accel: 16.5, handling: 2.05, nitro: 1.25 } },
];

export const REGION_ORDER = ['stadium', 'highland', 'coast', 'night', 'city', 'jungle', 'downtown', 'alpine', 'dusk', 'harbor', 'neon', 'final'];

// The level ladder. Every race is 3 cars: you + 2 rivals. Difficulty climbs on
// every axis, not just rival speed: tighter minimum corner radius (minR), more
// complex layouts (points / wobble / turn), bigger hills, longer races, rivals
// that brake later and use nitro better (diff / rivals skill), sparser nitro
// (pickups: average spacing in metres, super = special boosts per lap; gun /
// repair = spacing of weapon crates and armour repair kits).
export const EVENTS = [
  { id: 'L1', n: 1, region: 'stadium', name: 'Sol Rush Stadium', loc: 'Professional racing stadium', type: 'circuit', laps: 3,
    radius: 270, points: 9, wobble: 0.35, minR: 110, hills: 0.6, diff: 0, band: 0.6, rivals: [0.15, 0.3],
    pickups: { red: 170, yellow: 420, green: 800, super: 1, gun: 520, repair: 900 }, bonus: { type: 'nitro', n: 8 },
    focus: 'Learn the controls: wide curves and plenty of nitro bottles.' },
  { id: 'L2', n: 2, region: 'highland', name: 'Sierra Mountain Circuit', loc: 'Mountain circuit', type: 'circuit', laps: 3,
    radius: 360, points: 12, wobble: 0.55, minR: 85, hills: 9, diff: 0.25, band: 0.45, rivals: [0.3, 0.45],
    pickups: { red: 230, yellow: 520, green: 950, super: 1, gun: 560, repair: 950 }, bonus: { type: 'drift', n: 300 },
    focus: 'More curves and climbs through the pine forest. Faster rivals.' },
  { id: 'L3', n: 3, region: 'coast', name: 'Costa Hill Country', loc: 'Hilly countryside', type: 'sprint', length: 5800,
    turn: 1.15, minR: 78, hills: 16, diff: 0.45, band: 0.35, rivals: [0.45, 0.6],
    pickups: { red: 270, yellow: 600, green: 1100, super: 1, gun: 600, repair: 1000 }, bonus: { type: 'topspeed', n: 330 },
    focus: 'Big hills, blind crests and village corners. Plan your nitro.' },
  { id: 'L4', n: 4, region: 'night', name: 'Cañón Night Circuit', loc: 'Night racing circuit', type: 'circuit', laps: 3,
    radius: 390, points: 15, wobble: 0.7, minR: 66, hills: 8, diff: 0.65, band: 0.3, rivals: [0.6, 0.72],
    pickups: { red: 300, yellow: 700, green: 1200, super: 1, gun: 560, repair: 950 }, bonus: { type: 'clean', n: 2 },
    focus: 'Technical corners under the floodlights. Strong, consistent rivals.' },
  { id: 'L5', n: 5, region: 'city', name: 'Metrópoli Grand Prix', loc: 'City stadium circuit', type: 'circuit', laps: 3,
    radius: 360, points: 18, wobble: 0.85, minR: 56, hills: 4, diff: 0.85, band: 0.25, rivals: [0.75, 0.88],
    pickups: { red: 330, yellow: 780, green: 1400, super: 1, gun: 540, repair: 900 }, bonus: { type: 'perfect', n: 4 },
    focus: 'Complex layout, high-speed sections, very little room for mistakes.' },
  { id: 'L6', n: 6, region: 'jungle', name: 'Selva Verde Ultimate', loc: 'Expert jungle sprint', type: 'sprint', length: 7200,
    turn: 1.3, minR: 60, hills: 18, diff: 1, band: 0.2, rivals: [0.88, 1],
    pickups: { red: 360, yellow: 850, green: 1500, super: 2, gun: 600, repair: 1000 }, bonus: { type: 'drift', n: 600 },
    focus: 'The final exam: long, hilly and twisty, against the best drivers.' },
  // ---- season 2: faster rivals, tighter streets, more weapons
  { id: 'L7', n: 7, region: 'downtown', name: 'Vista Boulevard', loc: 'Downtown street circuit', type: 'circuit', laps: 3,
    radius: 380, points: 15, wobble: 0.75, minR: 60, hills: 3, diff: 0.9, band: 0.22, rivals: [0.85, 0.95],
    pickups: { red: 320, yellow: 760, green: 1300, super: 1, gun: 460, repair: 820 }, bonus: { type: 'takedown', n: 2 },
    focus: 'Street racing between the towers. Grab the weapon crates and take the rivals out.' },
  { id: 'L8', n: 8, region: 'alpine', name: 'Snowline Pass', loc: 'Snowy mountain pass', type: 'sprint', length: 6400,
    turn: 1.25, minR: 62, hills: 22, diff: 0.95, band: 0.2, rivals: [0.9, 1.0],
    pickups: { red: 360, yellow: 850, green: 1500, super: 1, gun: 700, repair: 1100 }, bonus: { type: 'drift', n: 500 },
    focus: 'Steep climbs and hairpins in the snow. Drift the long bends to keep your nitro topped up.' },
  { id: 'L9', n: 9, region: 'dusk', name: 'Sunset Highway', loc: 'Desert highway', type: 'sprint', length: 8200,
    turn: 0.9, minR: 95, hills: 10, diff: 1.0, band: 0.18, rivals: [0.92, 1.02],
    pickups: { red: 380, yellow: 900, green: 1600, super: 2, gun: 750, repair: 1200 }, bonus: { type: 'topspeed', n: 360 },
    focus: 'Flat out into the sunset. Long straights, huge speed, rivals with guns.' },
  { id: 'L10', n: 10, region: 'harbor', name: 'Harbour Lights', loc: 'Coastal night circuit', type: 'circuit', laps: 3,
    radius: 420, points: 16, wobble: 0.8, minR: 58, hills: 6, diff: 1.05, band: 0.16, rivals: [0.95, 1.05],
    pickups: { red: 360, yellow: 850, green: 1500, super: 1, gun: 520, repair: 900 }, bonus: { type: 'perfect', n: 5 },
    focus: 'Night racing along the sea wall. Fast sweepers and dark corners.' },
  { id: 'L11', n: 11, region: 'neon', name: 'Neon Downtown', loc: 'Downtown night circuit', type: 'circuit', laps: 3,
    radius: 370, points: 18, wobble: 0.9, minR: 54, hills: 3, diff: 1.1, band: 0.14, rivals: [1.0, 1.08],
    pickups: { red: 380, yellow: 900, green: 1600, super: 1, gun: 420, repair: 800 }, bonus: { type: 'takedown', n: 3 },
    focus: 'Tight streets under the neon. Weapon crates everywhere: armour up and fight.' },
  { id: 'L12', n: 12, region: 'final', name: 'Championship Final', loc: 'Sol Rush Arena', type: 'circuit', laps: 4,
    radius: 340, points: 17, wobble: 0.9, minR: 52, hills: 4, diff: 1.15, band: 0.1, rivals: [1.05, 1.12],
    pickups: { red: 400, yellow: 950, green: 1700, super: 1, gun: 450, repair: 850 }, bonus: { type: 'takedown', n: 4 },
    focus: 'The championship final. Four laps against the two best drivers in the world.' },
];
export const LEVELS = EVENTS;

export const BONUS_TEXT = {
  topspeed: (n) => `Hit ${n} km/h`,
  drift: (n) => `Drift ${n} m in total`,
  clean: (n) => `Hit the barriers ${n} times or less`,
  perfect: (n) => `Land ${n} PERFECT nitro boosts`,
  nitro: (n) => `Collect ${n} nitro bottles or power-ups`,
  takedown: (n) => `Take down ${n} rivals with the roof gun`,
};

export const RIVAL_NAMES = ['M. Herrera', 'L. Castillo', 'S. Moreau', 'K. Tanaka', 'J. Alvarez', 'R. Okafor', 'E. Lindqvist', 'D. Rossi',
  'A. Novak', 'P. Mendes', 'C. Duarte', 'V. Ramos', 'T. Becker', 'N. Silva'];
// the two rivals in every race: fixed identities so the player learns who's who
export const RIVAL_TAGS = [{ tag: 'R1', css: '#39d7ff' }, { tag: 'R2', css: '#ffb020' }];

export const AWARDS = [
  { name: 'GOLD MEDAL', medal: 'gold' },
  { name: 'SILVER MEDAL', medal: 'silver' },
  { name: 'BRONZE MEDAL', medal: 'bronze' },
];

// Settings -> Difficulty. Shifts every level's rival pace / skill (diff, skill),
// scales the pack-keeping (band) and the credits paid (pay).
// dmg = multiplier on the gun damage the player takes, aim = rival gunner accuracy (0..1)
export const DIFFICULTY = {
  easy: { name: 'EASY', diff: -0.18, skill: -0.2, band: 1.5, pay: 0.8, dmg: 0.5, aim: 0.3 },
  normal: { name: 'NORMAL', diff: 0, skill: 0, band: 1, pay: 1, dmg: 0.75, aim: 0.6 },
  hard: { name: 'HARD', diff: 0.14, skill: 0.12, band: 0.5, pay: 1.3, dmg: 1, aim: 0.9 },
};
export const DIFF_ORDER = ['easy', 'normal', 'hard'];

// Career achievements: test(career, save data, Save) -> unlocked. Each pays its credits once.
export const ACHIEVEMENTS = [
  { id: 'first', name: 'Lights Out', desc: 'Finish your first race', cr: 2000, test: (c) => c.races >= 1 },
  { id: 'win', name: 'Top Step', desc: 'Win a race', cr: 3000, test: (c) => c.wins >= 1 },
  { id: 'wins5', name: 'Serial Winner', desc: 'Win 5 races', cr: 8000, test: (c) => c.wins >= 5 },
  { id: 'podium10', name: 'Podium Regular', desc: 'Finish 2nd or better 10 times', cr: 6000, test: (c) => c.podiums >= 10 },
  { id: 'clean', name: 'Clean Sweep', desc: 'Win without touching a barrier', cr: 5000, test: (c) => c.cleanWins >= 1 },
  { id: 'hard', name: 'No Mercy', desc: 'Win a race on HARD difficulty', cr: 10000, test: (c) => c.hardWins >= 1 },
  { id: 'trial', name: 'Against the Clock', desc: 'Finish a Time Trial', cr: 2000, test: (c) => c.trials >= 1 },
  { id: 'ghost', name: 'Ghost Buster', desc: 'Beat your own ghost in a Time Trial', cr: 4000, test: (c) => c.ghostBeats >= 1 },
  { id: 'drift5k', name: 'Sideways Specialist', desc: 'Drift 5 km in total', cr: 6000, test: (c) => c.drift >= 5000 },
  { id: 'dist100', name: 'Road Warrior', desc: 'Drive 100 km in total', cr: 8000, test: (c) => c.dist >= 100000 },
  { id: 'speed350', name: 'Sound Barrier', desc: 'Hit 350 km/h', cr: 5000, test: (c) => c.topSpeed >= 350 },
  { id: 'perfect25', name: 'On the Beat', desc: 'Land 25 PERFECT nitro boosts', cr: 5000, test: (c) => c.perfects >= 25 },
  { id: 'garage', name: 'Collector', desc: 'Own every car', cr: 10000, test: (c, d) => d.owned.length >= CARS.length },
  { id: 'maxed', name: 'Fully Tuned', desc: 'Max out every upgrade on one car', cr: 8000, test: (c, d) => Object.values(d.up).some((u) => u.speed + u.accel + u.handling + u.nitro >= 20) },
  { id: 'stars9', name: 'Rising Star', desc: 'Earn 9 stars', cr: 6000, test: (c, d, S) => S.totalStars() >= 9 },
  { id: 'stars18', name: 'Sol Rush Legend', desc: `Earn all ${EVENTS.length * 3} stars`, cr: 25000, test: (c, d, S) => S.totalStars() >= EVENTS.length * 3 },
  { id: 'takedown', name: 'Locked On', desc: 'Take down a rival with the roof gun', cr: 3000, test: (c) => c.takedowns >= 1 },
  { id: 'takedown25', name: 'Demolition Man', desc: 'Take down 25 rivals', cr: 12000, test: (c) => c.takedowns >= 25 },
  { id: 'season2', name: 'Downtown Debut', desc: 'Unlock Level 7', cr: 6000, test: (c, d) => (d.stars.L6 || 0) > 0 },
  { id: 'champion', name: 'World Champion', desc: 'Win the Championship Final', cr: 30000, test: (c, d) => (d.stars.L12 || 0) >= 2 },
];
const CAREER = () => ({ races: 0, wins: 0, podiums: 0, cleanWins: 0, hardWins: 0, trials: 0, ghostBeats: 0, dist: 0, drift: 0, time: 0, topSpeed: 0, perfects: 0, pickups: 0, takedowns: 0, wrecks: 0 });

export const RADIO = [
  'SOL RUSH Radio: the track is dry — perfect racing weather!',
  'The grandstands are packed for this one.',
  'Reminder: tap NITRO again right on the pulse for a PERFECT boost.',
  'Red bottles +10%, yellow +25%, green +50% nitro. Purple bolt = SPECIAL SPEED BOOST!',
  'Drifting through the long corners charges your nitro.',
  'Word is {r} skipped breakfast to shave off weight. Committed.',
  '{r} is pushing hard up front — can anyone hold them?',
  'That is a LOT of horsepower coming down the straight.',
  'Stay off the sand — it will cost you serious speed.',
  'Weapon crates are live today. Drive through one and the roof gun does the rest.',
  '{r} just grabbed a minigun. Keep your armour up!',
  'Blue repair kits patch your armour back up.',
  'Word is {r} has a score to settle with you.',
];

// ---------------------------------------------------------------- save
const KEY = 'solRush.save.v1';
const SAVE_VERSION = 2;
const DEFAULT_KEY_MAP = {
  left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'],
  throttle: ['ArrowUp', 'KeyW'], brake: ['ArrowDown', 'KeyS'],
  drift: ['Space'], nitro: ['ShiftLeft', 'KeyN'], reset: ['KeyR'],
  camera: ['KeyC'], radio: ['KeyM'], pause: ['KeyP'],
};
const UP_MAX = 5, UP_COST = [3000, 6000, 11000, 18000, 28000];
const PER = { speed: 1.6, accel: 0.7, handling: 0.05, nitro: 0.08 };
function fresh() {
  return { saveVersion: SAVE_VERSION, credits: 20000, stars: {}, best: {}, owned: ['veloce'], sel: 'veloce', paint: { veloce: 0 },
    up: {}, trophies: { gold: 0, silver: 0, bronze: 0 }, tutorial: false, tutorialDone: false, stats: {},
    bestPlace: {}, bestLap: {}, bestTT: {}, career: CAREER(), ach: {},
    settings: { music: true, sfx: true, quality: 'auto', padThrottle: 'trigger', keyThrottle: 'keys', rumble: true, deadzone: 0.15,
      difficulty: 'normal', units: 'kmh', fps: false, weapons: true, station: 'auto',
      keyMap: Object.fromEntries(Object.entries(DEFAULT_KEY_MAP).map(([key, value]) => [key, value.slice()])),
      highContrast: false, reducedMotion: false, largeText: false, vol: { music: 0.6, sfx: 0.9, engine: 0.8 } } };
}
let d = fresh();
export const Save = {
  load() {
    let raw = null;
    try {
      const stored = localStorage.getItem(KEY);
      if (stored) raw = JSON.parse(stored);
    } catch (error) {
      console.error('Sol Rush could not read its saved progress; starting with defaults.', error);
      d = fresh();
      return d;
    }
    if (raw != null && (typeof raw !== 'object' || Array.isArray(raw))) {
      console.error('Sol Rush save data is invalid; starting with defaults.');
      d = fresh();
      return d;
    }
    const version = raw && Number.isInteger(raw.saveVersion) ? raw.saveVersion : 1;
    if (version > SAVE_VERSION) throw new Error(`Save data version ${version} is newer than this game supports.`);
    d = Object.assign(fresh(), raw || {});
    d.saveVersion = SAVE_VERSION;
    // fill in settings added after a save was made
    const f = fresh().settings, hadVol = !!(d.settings && d.settings.vol);
    d.settings = Object.assign({}, f, d.settings && typeof d.settings === 'object' ? d.settings : {});
    d.settings.vol = Object.assign({}, f.vol, d.settings.vol && typeof d.settings.vol === 'object' ? d.settings.vol : {});
    d.settings.keyMap = Object.fromEntries(Object.entries(DEFAULT_KEY_MAP).map(([action, defaults]) => {
      const saved = d.settings.keyMap && d.settings.keyMap[action];
      const keys = Array.isArray(saved) ? saved.filter((code) => typeof code === 'string' && code.length > 0) :
        typeof saved === 'string' && saved ? [saved] : defaults.slice();
      return [action, keys.length ? keys : defaults.slice()];
    }));
    if (!hadVol) {                     // old on/off switches -> volume levels
      if (d.settings.music === false) d.settings.vol.music = 0;
      if (d.settings.sfx === false) { d.settings.vol.sfx = 0; d.settings.vol.engine = 0; }
    }
    for (const k of ['stars', 'best', 'bestPlace', 'stats', 'bestLap', 'bestTT', 'ach', 'paint', 'up']) {
      if (!d[k] || typeof d[k] !== 'object' || Array.isArray(d[k])) d[k] = {};
    }
    d.trophies = Object.assign({ gold: 0, silver: 0, bronze: 0 }, d.trophies && typeof d.trophies === 'object' ? d.trophies : {});
    d.owned = Array.isArray(d.owned) ? d.owned.filter((id) => CARS.some((car) => car.id === id)) : ['veloce'];
    if (!d.owned.length) d.owned = ['veloce'];
    if (!d.owned.includes(d.sel)) d.sel = d.owned[0];
    d.career = Object.assign(CAREER(), d.career && typeof d.career === 'object' ? d.career : {});
    if (!DIFFICULTY[d.settings.difficulty]) d.settings.difficulty = 'normal';
    for (const k of ['music', 'sfx', 'engine']) {
      const value = Number(d.settings.vol[k]);
      d.settings.vol[k] = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : f.vol[k];
    }
    if (!Number.isFinite(d.settings.deadzone)) d.settings.deadzone = f.deadzone;
    d.settings.deadzone = Math.max(0.05, Math.min(0.3, d.settings.deadzone));
    for (const k of ['highContrast', 'reducedMotion', 'largeText']) d.settings[k] = d.settings[k] === true;
    if (raw && version < SAVE_VERSION) this.save();
    return d;
  },
  save() {
    d.saveVersion = SAVE_VERSION;
    try { localStorage.setItem(KEY, JSON.stringify(d)); }
    catch (error) {
      console.error('Sol Rush could not save progress. Check browser storage availability.', error);
      throw error;
    }
  },
  reset() { d = fresh(); this.save(); Traces.clear(); },
  get diff() { return DIFFICULTY[d.settings.difficulty] || DIFFICULTY.normal; },
  // newly unlocked achievements (their credits are paid here)
  checkAchievements() {
    const got = [];
    for (const a of ACHIEVEMENTS) {
      if (d.ach[a.id] || !a.test(d.career, d, this)) continue;
      d.ach[a.id] = Date.now(); d.credits += a.cr; got.push(a);
    }
    if (got.length) this.save();
    return got;
  },
  // Time Trial: a small payout, more for a new record. No stars / unlocks (those come from races).
  awardTrial(ev, time) {
    const mult = 1 + (ev.n - 1) * 0.35, prev = d.bestTT[ev.id];
    const lines = [['Time Trial finished', Math.round(1500 * mult)]];
    const newBest = !prev || time < prev;
    if (newBest && prev) lines.push([`New record (−${(prev - time).toFixed(2)} s)`, Math.round(3000 * mult)]);
    if (newBest) d.bestTT[ev.id] = time;
    const total = lines.reduce((a, l) => a + l[1], 0);
    d.credits += total; this.save();
    return { lines, total, newBest, prev };
  },
  get d() { return d; },
  car: (id) => CARS.find((c) => c.id === id),
  ups(id) { return d.up[id] || (d.up[id] = { speed: 0, accel: 0, handling: 0, nitro: 0 }); },
  stats(id) { const c = this.car(id), u = this.ups(id), s = {}; for (const k in c.base) s[k] = c.base[k] + u[k] * PER[k]; return s; },
  pi(id) { const s = this.stats(id); return Math.round(s.speed * 7 + s.accel * 10 + s.handling * 60 + s.nitro * 40); },
  totalStars() { return EVENTS.reduce((a, e) => a + (d.stars[e.id] || 0), 0); },
  upCost(id, k) { const l = this.ups(id)[k]; return l >= UP_MAX ? null : UP_COST[l]; },
  buyUp(id, k) { const c = this.upCost(id, k); if (c == null || d.credits < c) return false; d.credits -= c; this.ups(id)[k]++; this.save(); return true; },
  buyCar(id) { const c = this.car(id); if (d.owned.includes(id) || d.credits < c.price || this.totalStars() < c.stars) return false; d.credits -= c.price; d.owned.push(id); d.sel = id; this.save(); return true; },
  regionOpen() { return true; },
  // a level opens once the previous one is finished in the top 2 (silver or gold)
  eventOpen(i) { const prev = EVENTS[i - 1]; return !prev || (d.stars[prev.id] || 0) > 0; },
  award(ev, res) {
    const mult = 1 + (ev.n - 1) * 0.35;
    const PLACE = [25000, 14000, 7000];
    const lines = [[`${ord(res.place)} place`, Math.round((PLACE[res.place - 1] || 500) * mult)]];
    if (res.drift > 50) lines.push([`Drift ${Math.round(res.drift)} m`, Math.round(res.drift * 5)]);
    if (res.pickups) lines.push([`Nitro pickups ×${res.pickups}`, res.pickups * 250]);
    if (res.perfects) lines.push([`Perfect nitro ×${res.perfects}`, res.perfects * 600]);
    if (res.clean) lines.push(['Clean racing', 2500]);
    if (res.takedowns) lines.push([`Takedowns ×${res.takedowns}`, res.takedowns * 1500]);
    // ★ top 2 (unlocks the next level)  ★ win  ★ the level's bonus goal
    let stars = (res.place <= 2 ? 1 : 0) + (res.place === 1 ? 1 : 0) + (res.bonusMet ? 1 : 0);
    const prev = d.stars[ev.id] || 0;
    if (stars === 3 && prev < 3) lines.push(['First 3-star finish', 8000]);
    if (res.place === 1 && prev < 2) lines.push([`First win: Level ${ev.n}`, 5000 * ev.n]);
    const D = this.diff;
    if (D.pay !== 1) lines.push([`${D.name} difficulty ×${D.pay}`, Math.round(lines.reduce((a, l) => a + l[1], 0) * (D.pay - 1))]);
    const total = lines.reduce((a, l) => a + l[1], 0);
    d.credits += total;
    d.stars[ev.id] = Math.max(prev, stars);
    if (res.place <= 3) d.trophies[['gold', 'silver', 'bronze'][res.place - 1]]++;
    const newBest = !d.best[ev.id] || res.time < d.best[ev.id];
    if (newBest) d.best[ev.id] = res.time;
    this.save();
    return { lines, total, stars, newBest };
  },
};
// Best-run traces (live split delta + Time Trial ghost), kept apart from the main
// save because the ghost's position samples are the bulk of the data.
// key: level id (race) or '<id>:tt' (time trial)
const TKEY = 'solRush.trace.v1';
let traces = null;
export const Traces = {
  all() { if (!traces) { try { traces = JSON.parse(localStorage.getItem(TKEY)) || {}; } catch (_) { traces = {}; } } return traces; },
  get(k) { return this.all()[k] || null; },
  set(k, v) {
    this.all()[k] = v;
    try { localStorage.setItem(TKEY, JSON.stringify(traces)); } catch (_) { delete traces[k]; }   // storage full: keep the old ones
  },
  clear() { traces = {}; try { localStorage.removeItem(TKEY); } catch (_) {} },
};

export function ord(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
