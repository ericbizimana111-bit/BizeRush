// main.js -- everything the engine modules don't do: boot, menus (mouse,
// touch, keyboard and controller), the input layer (keyboard / touch /
// gamepad / Arduino USB joystick), the cameras, the race renderer that drives
// HUD + world + audio, time trial ghosts, pause, restart and results.
import * as THREE from 'three';
import '../js/engine/util.js';
import '../js/engine/physics.js';
import '../js/engine/race.js';
import '../js/engine/combat.js';
import { Track } from './track.js';
import { layoutPickups } from './pickups.js';
import { World } from './world.js';
import { Hud } from './hud.js';
import { Weapons } from './weapons.js';
import { Particles, Skids, Post } from './fx.js';
import { loadCars, CarModel, PAINTS } from './car.js';
import { Ghost, Recorder, timeAt } from './ghost.js';
import { MenuNav } from './menunav.js';
import { Gamepads } from './gamepad.js';
import { SerialPad } from './serialpad.js';
import { Tutorial } from './tutorial.js';
import { Audio } from './audio.js';
import { REGIONS, EVENTS, CARS, DIFFICULTY, DIFF_ORDER, ACHIEVEMENTS, BONUS_TEXT, Save, Traces, ord } from './data.js';
import { trackOpts, rivalDefs, raceTuning } from './levels.js';

const $ = (id) => document.getElementById(id);
const fmt = HR.U.fmtTime;
const clamp = HR.U.clamp;
const V3 = (x, y, z) => { const v = new THREE.Vector3(); v.set(x, y, z); return v; };

function toast(text) { const t = $('toast'); t.textContent = text; t.classList.remove('go'); void t.offsetWidth; t.classList.add('go'); }
function achPop(a) { const el = $('achPop'); el.innerHTML = `<em>ACHIEVEMENT UNLOCKED · +${a.cr.toLocaleString()} CR</em><b>${a.name}</b><span>${a.desc}</span>`; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); }
let crashed = false;
function reportCrash(error, context = 'runtime') {
  if (crashed) return;
  crashed = true;
  const message = error && error.message ? error.message : String(error || 'Unknown error');
  console.error(`Sol Rush ${context} error:`, error);
  $('crashMessage').textContent = `${context === 'loading' ? 'The game could not finish loading.' : 'The game encountered an unexpected error.'} ${message}`;
  $('crashDismiss').hidden = context !== 'runtime';
  if (race) st.paused = true;
  $('crash').classList.add('show');
  nav && nav.show(true);
}

// ----------------------------------------------------------------------
let saveLoadFailure = null;
const S = { d: Save.d };
try { S.d = Save.load(); }
catch (error) { saveLoadFailure = error; }
const settings = () => S.d.settings;
const quality = () => ['low', 'medium', 'high'].includes(settings().quality) ? settings().quality : 'medium';

const shown = (id) => $(id).classList.contains('show');

// screens ---------------------------------------------------------------
function show(id) {
  for (const el of document.querySelectorAll('.screen')) if (el.id !== id) el.classList.remove('show');
  for (const el of document.querySelectorAll('.modal')) el.classList.remove('show');
  document.body.classList.toggle('in-race', id === 'hud');
  if (id) $(id).classList.add('show');
}

// state -----------------------------------------------------------------
const st = {
  mode: 'title',                    // title | menu | race | closed
  paused: false,
  brief: null,
  tt: false,                        // the brief's TIME TRIAL switch
  finished: false,
  device: 'kb',
};

let renderer = null, post = null, camera = null, world = null, scene = null;
let models = null, weapons = null, hud = null, nav = null, pads = null, serial = null, tutorial = null;
let race = null, track = null, ev = null, tuning = null, trial = false;
let smoke = null, dust = null, flames = null, sparks = null, skids = null;
let cps = [], cpNext = 0, recorder = null, ghost = null, ghostTrace = null;
let autoDriver = null, autopilot = false, topSpeedSeen = 0;
const cam = { mode: 0, back: false, look: 0, lift: 0, shake: 0 };
const touch = { mode: false, l: false, r: false, brake: false, steer: () => 0 };
const keys = {};
let lastT = 0, frames = 0, fpsT = 0, ST_t = 0, ST_frame = 0;

// ---------------------------------------------------------------- menus
const VOL_KEYS = ['music', 'sfx', 'engine'];
const KEY_ACTIONS = [
  ['left', 'STEER LEFT'], ['right', 'STEER RIGHT'], ['throttle', 'THROTTLE'],
  ['brake', 'BRAKE'], ['drift', 'DRIFT'], ['nitro', 'NITRO'],
  ['reset', 'RECOVER'], ['camera', 'CAMERA'], ['radio', 'RADIO'], ['pause', 'PAUSE'],
];
let keybindPending = null;
let garageView = null;
const TOGGLES = [
  { id: 'sKeys', txt: () => 'KEYBOARD GAS: ' + (settings().keyThrottle === 'auto' ? 'AUTOMATIC' : 'ARROWS'), click: () => { settings().keyThrottle = settings().keyThrottle === 'auto' ? 'keys' : 'auto'; } },
  { id: 'sPadThr', txt: () => 'CONTROLLER GAS: ' + (settings().padThrottle === 'auto' ? 'AUTOMATIC' : 'RT TRIGGER'), click: () => { settings().padThrottle = settings().padThrottle === 'auto' ? 'trigger' : 'auto'; } },
  { id: 'sRumble', txt: () => 'VIBRATION: ' + (settings().rumble ? 'ON' : 'OFF'), click: () => { settings().rumble = !settings().rumble; pads.rumbleOn = settings().rumble; } },
  { id: 'sHighContrast', txt: () => 'HIGH CONTRAST: ' + (settings().highContrast ? 'ON' : 'OFF'), click: () => { settings().highContrast = !settings().highContrast; } },
  { id: 'sReducedMotion', txt: () => 'REDUCED MOTION: ' + (settings().reducedMotion ? 'ON' : 'OFF'), click: () => { settings().reducedMotion = !settings().reducedMotion; } },
  { id: 'sLargeText', txt: () => 'LARGE TEXT: ' + (settings().largeText ? 'ON' : 'OFF'), click: () => { settings().largeText = !settings().largeText; } },
  { id: 'sDiff', txt: () => 'DIFFICULTY: ' + DIFFICULTY[settings().difficulty].name, click: () => { const i = DIFF_ORDER.indexOf(settings().difficulty); settings().difficulty = DIFF_ORDER[(i + 1) % 3]; } },
  { id: 'sWeapons', txt: () => 'WEAPONS: ' + (settings().weapons !== false ? 'ON' : 'OFF'), click: () => { settings().weapons = settings().weapons === false; } },
  { id: 'sStation', txt: () => 'RACE MUSIC: ' + (settings().station === 'off' ? 'OFF' : settings().station === 'auto' ? 'AUTO' : 'STATION ' + (+settings().station + 1)), click: () => { const o = ['auto', '0', '1', '2', 'off'], i = o.indexOf(settings().station); settings().station = o[(i + 1) % 5]; } },
  { id: 'sUnits', txt: () => 'UNITS: ' + (settings().units === 'mph' ? 'MPH' : 'KM/H'), click: () => { settings().units = settings().units === 'mph' ? 'kmh' : 'mph'; hud.setUnits(settings().units); } },
  { id: 'sQuality', txt: () => 'QUALITY: ' + String(settings().quality || 'auto').toUpperCase(), click: () => { const o = ['auto', 'low', 'medium', 'high'], i = o.indexOf(settings().quality || 'auto'); settings().quality = o[(i + 1) % 4]; } },
  { id: 'sFps', txt: () => 'SHOW FPS: ' + (settings().fps ? 'ON' : 'OFF'), click: () => { settings().fps = !settings().fps; if (!settings().fps) $('fps').textContent = ''; } },
];
const fmtStat = (k, v) => k === 'speed' ? Math.round(v * 4.5) + ' KM/H' : k === 'accel' ? v.toFixed(1) + ' M/S²' : k === 'handling' ? v.toFixed(2) : '×' + v.toFixed(2);

function refreshSettings() {
  for (const t of TOGGLES) { const b = $(t.id); if (b) b.textContent = t.txt(); }
  for (const k of VOL_KEYS) {
    const v = Math.round(settings().vol[k] * 100);
    const key = k[0].toUpperCase() + k.slice(1);
    $('v' + key).style.width = v + '%';
    $('e' + key).textContent = v + '%';
  }
  const dz = Math.round(settings().deadzone * 100);
  $('vDead').style.width = dz + '%'; $('eDead').textContent = dz + '%';
  $('mDiff').textContent = DIFFICULTY[settings().difficulty].name;
  applyAccessibility();
  renderKeyBindings();
}

function applyAccessibility() {
  document.body.classList.toggle('high-contrast', settings().highContrast);
  document.body.classList.toggle('reduced-motion', settings().reducedMotion);
  document.body.classList.toggle('large-text', settings().largeText);
}

function keyName(code) {
  const names = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'SPACE', ShiftLeft: 'LEFT SHIFT', ShiftRight: 'RIGHT SHIFT' };
  return names[code] || code.replace(/^(Key|Digit)/, '');
}

function renderKeyBindings() {
  const host = $('keyBindings');
  if (!host) return;
  host.replaceChildren();
  for (const [action, label] of KEY_ACTIONS) {
    const row = document.createElement('div');
    row.className = 'keybinding';
    const name = document.createElement('span');
    name.textContent = label;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn sm';
    button.dataset.keyAction = action;
    const keys = settings().keyMap[action];
    button.textContent = keybindPending === action ? 'PRESS A KEY…' : keys.map(keyName).join(' / ');
    button.setAttribute('aria-label', `${label} key: ${keys.map(keyName).join(' or ')}. Activate to remap.`);
    button.onclick = () => {
      keybindPending = action;
      renderKeyBindings();
      const active = host.querySelector(`[data-key-action="${action}"]`);
      active && active.focus();
    };
    row.append(name, button);
    host.appendChild(row);
  }
}

function keyPressed(action) {
  const bindings = settings().keyMap[action] || [];
  return bindings.some((code) => keys[code]);
}

const keyLabel = (action) => settings().keyMap[action].map(keyName).join(' / ');

function captureKey(e) {
  if (!keybindPending) return false;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.code === 'Escape') {
    keybindPending = null;
    renderKeyBindings();
    toast('KEY REMAPPING CANCELLED');
    return true;
  }
  if (e.code === 'Tab' || e.code === 'Enter' || e.code.startsWith('Control') || e.code.startsWith('Alt') || e.code.startsWith('Meta')) return true;
  if (!e.code || e.code === 'Unidentified') {
    toast('THIS KEY CANNOT BE BOUND');
    return true;
  }
  const conflict = KEY_ACTIONS.find(([action]) => action !== keybindPending && settings().keyMap[action].includes(e.code));
  if (conflict) {
    toast(`KEY ALREADY USED: ${conflict[1]}`);
    return true;
  }
  settings().keyMap[keybindPending] = [e.code];
  keybindPending = null;
  Save.save();
  refreshSettings();
  Audio.play('tick');
  return true;
}

function menuChips() {
  $('mCredits').textContent = Save.d.credits.toLocaleString();
  $('mStars').textContent = Save.totalStars() + '/' + EVENTS.length * 3;
  $('mDiff').textContent = DIFFICULTY[settings().difficulty].name;
}

function go(name) {
  if (stateInRace(name)) quitRace(true);
  st.mode = name === 'hud' ? 'race' : 'menu';
  show(name);
  Audio.setMusic('menu');
  if (name === 'menu') menuChips();
  if (name === 'events') buildEvents();
  if (name === 'garage') { garageView = Save.d.sel; buildGarage(); }
  if (name === 'settings') refreshSettings();
  if (name === 'records') buildRecords();
  if (name === 'title') st.mode = 'title';
  nav.update(true);
}
const stateInRace = () => race != null;

// buildEvents / brief / garage / records --------------------------------
function buildEvents() {
  $('evCredits').textContent = Save.d.credits.toLocaleString();
  $('evMode').textContent = 'CAREER';
  const grid = $('eventGrid');
  grid.innerHTML = '';
  EVENTS.forEach((e, i) => {
    const locked = !Save.eventOpen(i);
    const stars = Save.d.stars[e.id] || 0;
    const best = Save.d.best[e.id];
    const d = document.createElement('div');
    d.className = 'level' + (locked ? ' locked' : '');
    d.dataset.navAction = 'true';
    d.setAttribute('role', 'button');
    d.setAttribute('aria-disabled', String(locked));
    d.tabIndex = locked ? -1 : 0;
    d.innerHTML = `<div class="lnum"><small>LEVEL</small>${String(e.n).padStart(2, '0')}</div>` +
      `<div class="lstars">${'<span>★</span>'.repeat(3 - stars)}${'★'.repeat(stars)}</div>` +
      `<div class="lloc">${e.loc}</div><div class="lname">${e.name}</div>` +
      `<div class="lmeta">${e.type === 'circuit' ? 'CIRCUIT · ' + e.laps + ' LAPS' : 'SPRINT · ' + (e.length / 1000).toFixed(1) + ' KM'}</div>` +
      `<div class="ldiff">${[0, 1, 2, 3].map((k) => `<i class="${clamp(Math.round(e.diff * 4) + 1, 1, 4) >= k + 1 ? 'on' : ''}"></i>`).join('')}</div>`;
    d.onclick = () => { if (!locked) { Audio.play('click'); openBrief(i); } };
    grid.appendChild(d);
  });
}

function openBrief(i) {
  st.brief = i;
  st.tt = false;
  const e = EVENTS[i];
  $('bLv').textContent = 'LEVEL ' + String(e.n).padStart(2, '0');
  $('bName').textContent = e.name.toUpperCase();
  $('bLoc').textContent = (e.loc + ' · ' + e.focus).toUpperCase();
  const stars = Save.d.stars[e.id] || 0;
  const goal = BONUS_TEXT[e.bonus.type](e.bonus.n);
  $('bGoals').innerHTML = [
    [stars >= 1, `FINISH 2ND OR BETTER — UNLOCKS LEVEL ${Math.min(EVENTS.length, e.n + 1)}`],
    [stars >= 2, 'WIN THE RACE'],
    [stars >= 3, goal],
  ].map(([done, txt]) => `<li class="${done ? 'done' : ''}">${done ? '✓ ' : ''}${txt}</li>`).join('');
  $('bRace').classList.toggle('on', !st.tt);
  $('bTT').classList.toggle('on', st.tt);
  go('brief');
}

function buildGarage() {
  const id = garageView || Save.d.sel, car = Save.car(id);
  $('gName').textContent = car.name;
  $('gCls').textContent = car.cls;
  $('gPi').textContent = 'PI ' + Save.pi(id);
  $('gDesc').textContent = car.desc;
  const owned = Save.d.owned.includes(id);
  const ups = Save.ups(id), stats = Save.stats(id);
  const rws = { speed: 100, accel: 24, handling: 2.75, nitro: 2.2 };
  const LBL = { speed: 'TOP SPEED', accel: 'ACCELERATION', handling: 'HANDLING', nitro: 'NITRO' };
  $('gStats').innerHTML = Object.keys(LBL).map((k) => {
    const cost = Save.upCost(id, k);
    return `<div class="stat"><div class="sl"><span>${LBL[k]} <em>${fmtStat(k, stats[k])}</em></span></div>` +
      `<div class="bar"><i style="width:${clamp(stats[k] / rws[k] * 100, 4, 100)}%"></i></div>` +
      `<div class="pips">${'●'.repeat(ups[k])}${'○'.repeat(5 - ups[k])}</div>` +
      `${owned ? (cost == null ? '<span class="max">MAX</span>' : `<button class="btn sm ${Save.d.credits < cost ? 'poor' : ''}" data-up="${k}">UPGRADE ${cost} CR</button>`) : ''}</div>`;
  }).join('');
  $('gPaints').innerHTML = PAINTS.map((p, i) => `<button class="sw ${i === (Save.d.paint[id] || 0) ? 'sel' : ''}" data-paint="${i}">${p.name}</button>`).join('');
  const act = $('gAct');
  const afford = Save.d.credits >= car.price && Save.totalStars() >= car.stars;
  act.textContent = owned ? (Save.d.sel === id ? 'SELECTED' : 'SELECT') : car.stars > Save.totalStars() ? `LOCKED · NEEDS ${car.stars}★` : `BUY · ${car.price.toLocaleString()} CR`;
  act.toggleAttribute('disabled', owned ? Save.d.sel === id : !afford);
  act.onclick = () => {
    if (owned && Save.d.sel !== id) { Save.d.sel = id; Save.save(); buildGarage(); menuChips(); Audio.play('click'); }
    else if (!owned && Save.buyCar(id)) { Audio.play('finish'); buildGarage(); menuChips(); }
  };
  for (const b of $('gStats').querySelectorAll('button[data-up]'))
    b.onclick = () => { if (Save.buyUp(id, b.dataset.up)) { Audio.play('pickup'); buildGarage(); menuChips(); } };
  for (const b of $('gPaints').querySelectorAll('button[data-paint]'))
    b.onclick = () => { Save.d.paint[id] = +b.dataset.paint; Save.save(); buildGarage(); Audio.play('tick'); };
}

function cycleGarage(dir) {
  const current = CARS.findIndex((car) => car.id === garageView);
  const i = current < 0 ? 0 : current;
  garageView = CARS[(i + dir + CARS.length) % CARS.length].id;
  buildGarage(); Audio.play('tick');
}

function buildRecords() {
  const c = Save.d.career;
  $('recCareer').innerHTML = [
    ['RACES', c.races], ['WINS', c.wins], ['PODIUMS', c.podiums], ['TOP SPEED', Math.round(topSpeedSeen * 4.5) + ' KM/H'],
    ['DISTANCE', (c.dist / 1000).toFixed(1) + ' KM'], ['DRIFT', (c.drift / 1000).toFixed(1) + ' KM'],
    ['PERFECTS', c.perfects], ['TAKEDOWNS', c.takedowns], ['TIME TRIALS', c.trials],
    ['TROPHIES', `${Save.d.trophies.gold}🥇 ${Save.d.trophies.silver}🥈 ${Save.d.trophies.bronze}🥉`], ['STARS', Save.totalStars() + '/' + EVENTS.length * 3], ['CREDITS', Save.d.credits.toLocaleString()],
  ].map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('');
  $('recTable').innerHTML = `<span class="h">LEVEL</span><span class="h">BEST</span><span class="h">MEDAL</span><span class="h lap">STARS</span>` + EVENTS.map((e) => {
    const stars = Save.d.stars[e.id] || 0, best = Save.d.best[e.id];
    const medal = stars >= 2 ? 'GOLD' : stars >= 1 ? 'SILVER' : stars ? 'BRONZE' : '—';
    return `<span>${String(e.n).padStart(2, '0')}</span><span>${best != null ? fmt(best) : '—'}</span><span><em>${medal}</em></span><span class="lap"><em>${'★'.repeat(stars)}</em></span>`;
  }).join('');
  $('achList').innerHTML = ACHIEVEMENTS.map((a) => {
    const got = Save.d.ach[a.id];
    return `<div class="ach ${got ? 'done' : ''}"><i>${got ? '🏆' : '🏅'}</i><div><b>${a.name}</b><small>${a.desc}</small></div><em>${got ? 'DONE' : a.cr.toLocaleString() + ' CR'}</em></div>`;
  }).join('');
}

// ---------------------------------------------------------------- audio glue
const sfx = (n, ...a) => { try { Audio.play(n, ...a); } catch (_) {} };

// ---------------------------------------------------------------- input
const DIRECTIONS = new Set();

addEventListener('keydown', (e) => {
  if (captureKey(e)) return;
  if (e.repeat) { e.preventDefault(); return; }
  keys[e.code] = true;
  const code = e.code;
  if (shown('crash')) {
    if (code === 'ArrowDown' || code === 'KeyS') navMove('down');
    else if (code === 'ArrowUp' || code === 'KeyW') navMove('up');
    else if (code === 'ArrowRight' || code === 'KeyD') navMove('right');
    else if (code === 'ArrowLeft' || code === 'KeyA') navMove('left');
    else if (code === 'Enter') navConfirm();
    e.preventDefault();
    return;
  }
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(code) ||
    KEY_ACTIONS.some(([action]) => settings().keyMap[action].includes(code))) e.preventDefault();
  // menus follow keyboard focus while a screen is up
  if (!tutorial.active) {
    if (code === 'ArrowDown' || code === 'KeyS') { if (navMove('down')) return; }
    else if (code === 'ArrowUp' || code === 'KeyW') { if (navMove('up')) return; }
    else if (code === 'ArrowRight' || code === 'KeyD') { if (navMove('right')) return; }
    else if (code === 'ArrowLeft' || code === 'KeyA') { if (navMove('left')) return; }
    else if (code === 'Enter') { if (navConfirm()) return; }
  }
  if (code === 'Escape' || settings().keyMap.pause.includes(code)) {
    if (tutorial.active) return;               // the tutorial eats its own pause card
    if (shown('pause')) togglePause();
    else if (st.mode === 'race') togglePause();
    else navBack();
    return;
  }
  if (tutorial.active && (code === 'Backspace' || code === 'KeyB')) { tutorial.close(false); return; }
  if (stateRaceLive()) {
    if (KEY_ACTIONS.some(([action]) => ['drift', 'nitro', 'reset', 'camera', 'radio'].includes(action) && settings().keyMap[action].includes(code))) {
      const action = KEY_ACTIONS.find(([name]) => ['drift', 'nitro', 'reset', 'camera', 'radio'].includes(name) && settings().keyMap[name].includes(code))[0];
      if (action === 'drift') act('drift');
      if (action === 'nitro') act('nitro');
      if (action === 'reset') act('reset');
      if (action === 'camera') cycleCamera();
      if (action === 'radio') cycleStation();
    }
  }
  if (tutorial.active) {
    if (settings().keyMap.drift.includes(code)) tutorial.action('drift');
    if (settings().keyMap.nitro.includes(code)) tutorial.action('nitro');
  }
  activity();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('pointerdown', activity, { passive: true });

const stateRaceLive = () => st.mode === 'race' && race && !st.paused;

function activity() {
  if (nav && nav.visible) { nav.el && nav.el.classList.remove('navfocus'); nav.visible = false; nav.update(true); }
  // turning any controller / mouse on menus hides the pad focus ring
  if (pads && pads.connected) st.device = 'pad';
}

function navMove(dir) {
  if (tutorial.active) return false;
  nav.update();
  if (!nav.layer) return false;
  nav.show(true);
  return nav.move(dir);
}
function navConfirm() {
  if (tutorial.active) return false;
  nav.update();
  if (!nav.layer) return false;
  nav.show(true);
  return nav.confirm();
}
function navBack() {
  if (tutorial.active) return;
  if (shown('pause')) { togglePause(); return; }
  if (shown('joyCal')) { show('title'); return; }
  const pairs = [['events', 'menu'], ['brief', 'events'], ['garage', 'menu'], ['settings', 'menu'], ['records', 'menu']];
  for (const [a, b] of pairs) if (shown(a)) { Audio.play('click'); go(b); return; }
  if (shown('results')) { hideResults(false); return; }
}

// keyboard analog read
function readKeyboard(inp) {
  const auto = settings().keyThrottle === 'auto';
  inp.steer = (keyPressed('left') ? -1 : 0) + (keyPressed('right') ? 1 : 0);
  inp.throttle = auto ? 1 : (keyPressed('throttle') ? 1 : 0);
  inp.brake = keyPressed('brake') ? 1 : 0;
}

// touch -----------------------------------------------------------------
function initTouch() {
  touch.mode = HR.U.isTouch();
  const bind = (id, down, up) => { const el = $(id); if (!el) return; el.addEventListener('touchstart', (e) => { e.preventDefault(); down(); }, { passive: false }); const f = (e) => { e.preventDefault(); up && up(); }; el.addEventListener('touchend', f, { passive: false }); el.addEventListener('touchcancel', f, { passive: false }); };
  bind('tLeft', () => { touch.l = true; activity(); }, () => { touch.l = false; });
  bind('tRight', () => { touch.r = true; activity(); }, () => { touch.r = false; });
  bind('tBrake', () => { touch.brake = true; }, () => { touch.brake = false; });
  bind('tNitro', () => { act('nitro'); }, null);
  bind('tDrift', () => { act('drift'); }, null);
  bind('btnPause', () => { togglePause(); }, null);
  touch.steer = () => (touch.r ? 1 : 0) - (touch.l ? 1 : 0);
}

// driving actions --------------------------------------------------------
function act(a) {
  if (tutorial.active) { tutorial.action(a); return; }
  if (!stateRaceLive()) return;
  if (a === 'drift') race.inp.brakeTap = true;
  if (a === 'nitro') race.inp.nitroTap = true;
  if (a === 'reset') race.player.forceRecover = true;
}

function cycleCamera() { cam.mode = (cam.mode + 1) % 3; cam.look = 0; cam.lift = 0; toast(['CAMERA: FAR', 'CAMERA: NEAR', 'CAMERA: BUMPER'][cam.mode]); Audio.play('click'); }

function cycleStation() {
  const o = ['auto', '0', '1', '2', 'off'], i = o.indexOf(settings().station);
  settings().station = o[(i + 1) % 5];
  Save.save();
  Audio.setMusic('race', stationIndex(), race.musicFlash ? 1 : 0);
  toast('RADIO: ' + Audio.station);
}
const stationIndex = () => settings().station === 'auto' ? (ev && trial ? 0 : (ev.n - 1) % 3) : +settings().station || 0;

// pads ------------------------------------------------------------------
function bindPads() {
  pads = new Gamepads();
  serial = new SerialPad();
  pads.extra = [serial];
  pads.deadzone = settings().deadzone;
  pads.rumbleOn = settings().rumble !== false;
  // a second controller takes over when a menu / pause screen is up, never mid-race
  pads.allowSwitch = () => (st.mode !== 'race' || st.paused || (race && race.state !== 'racing'));

  pads.onButton = (name, down, rep) => {
    if (!down) { if (name === 'B') cam.back = false; return; }
    if (stateRaceLive() && !tutorial.active) {
      if (name === 'A' || name === 'RB' || name === 'LS_UP' && settings().padThrottle === 'auto') act('nitro');
      if (name === 'X' || name === 'LB') act('drift');
      if (name === 'Y') cycleCamera();
      if (name === 'B') cam.back = true;
      if (name === 'START' || name === 'BACK') { togglePause(); return; }
      if (name === 'UP' && settings().padThrottle === 'auto') act('nitro');
      if (name === 'DOWN' && settings().padThrottle === 'auto') act('drift');
    } else if (tutorial.active) {
      if (name === 'A') tutorial.action('nitro');
      if (name === 'X' || name === 'LB') tutorial.action('drift');
      if (name === 'RT') tutorial.action('gas');
      if (name === 'LT') tutorial.action('brake');
      if (name === 'START') tutorial.action('pause');
      if (name === 'B') tutorial.action('confirm');
    } else {
    }
    menuButton(name);
    // NOTE: no activity() here — a controller driving the menus keeps the pad focus ring
  };
  pads.onConnect = (name, first) => {
    st.device = 'pad';
    $('padStatus').innerHTML = `<em>${name}</em> CONNECTED — PRESS ${pads.labels.A} TO SELECT`;
    $('padStatus').classList.remove('none');
    toast(`${name} connected`);
    nav.update(true);
  };
  pads.onDisconnect = (name, wasPlayer) => {
    st.device = pads.connected ? 'pad' : 'kb';
    if (!pads.count) { $('padStatus').textContent = 'No controller detected'; $('padStatus').classList.add('none'); }
    else $('padStatus').innerHTML = `<em>${pads.name}</em> CONNECTED — PRESS ${pads.labels.A} TO SELECT`;
    if (wasPlayer && st.mode === 'race' && race && race.state === 'racing' && !st.paused) {
      togglePause(true);
      toast('controller disconnected — race paused');
    }
  };
  pads.onSwitch = (name) => {
    st.device = 'pad';
    $('padStatus').innerHTML = `<em>${name}</em> IS PLAYER 1`;
    toast(`${name} is now Player 1`);
  };
  if (serial.supported) serial.autoConnect();
  serial.onStatus = (stt) => { if (stt === 'live') { $('padStatus').innerHTML = `<em>${serial.name}</em> CONNECTED`; $('padStatus').classList.remove('none'); } };
  updatePadChip();
}
function updatePadChip() {
  if (pads.count) {
    $('padStatus').classList.remove('none');
    $('padStatus').innerHTML = `<em>${pads.name}</em> CONNECTED — PRESS ${pads.labels.A} TO SELECT`;
  } else {
    $('padStatus').textContent = 'No controller detected';
    $('padStatus').classList.add('none');
  }
}

// menu buttons via controller -------------------------------------------
function menuButton(name) {
  if (shown('garage') && name === 'LB') { cycleGarage(-1); return; }
  if (shown('garage') && name === 'RB') { cycleGarage(1); return; }
  const dir = { UP: 'up', DOWN: 'down', LEFT: 'left', RIGHT: 'right', LS_UP: 'up', LS_DOWN: 'down', LS_LEFT: 'left', LS_RIGHT: 'right' }[name];
  if (tutorial.active) return;
  if (dir && (shownAnyScreen()) && navMove(dir)) { Audio.play('tick'); return; }
  if ((name === 'A' || name === 'START') && navConfirm()) { Audio.play('click'); return; }
  if (name === 'B') navBack();
}
const shownAnyScreen = () => ['title', 'menu', 'settings', 'garage', 'records', 'events', 'brief', 'pause', 'results', 'joyCal', 'crash'].some(shown);

// tutorial ---------------------------------------------------------------
function makeTutorial() {
  tutorial = new Tutorial({
    labels: () => (pads && pads.labels) || { A: 'A', B: 'B', X: 'X', Y: 'Y', LT: 'LT', RT: 'RT', LB: 'LB', RB: 'RB', START: '☰' },
    keys: () => Object.fromEntries(KEY_ACTIONS.map(([action]) => [action, settings().keyMap[action].map(keyName)])),
    device: () => (touch.mode && !pads.count) ? 'touch' : pads && pads.count ? 'pad' : 'kb',
    twin: () => pads && pads.twin,
    onStep: () => {},
    onDone: (completed) => {
      S.d.tutorialDone = true;
      Save.save();
      if (shown('hud')) nav.show(false);           // replayed from the pause menu: stay in the race
      else go('menu');                             // first launch / HOW TO PLAY: continue to the main menu
    },
  });
}

// boot ------------------------------------------------------------------
function main() {
  addEventListener('error', (event) => reportCrash(event.error || event.message));
  addEventListener('unhandledrejection', (event) => reportCrash(event.reason));
  renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.3, 4000);
  post = new Post(renderer, 0);
  hud = new Hud();
  hud.setUnits(settings().units);
  initTouch();
  bindPads();
  makeTutorial();
  bindMenus();
  addEventListener('resize', resize);
  addEventListener('visibilitychange', () => { if (document.hidden && st.mode === 'race' && race && !st.paused && race.state === 'racing') togglePause(true); });

  nav = new MenuNav(navLayer, navDefault);
  applyAccessibility();
  if (saveLoadFailure) {
    reportCrash(saveLoadFailure, 'save');
    return;
  }
  progress(0.02);
  loadCars('assets/cars/', (p) => progress(0.05 + p * 0.9)).then(() => {
    progress(1);
    $('loadTxt').textContent = 'PRESS START';
    setTimeout(() => { if (!shown('title')) { show('title'); st.mode = 'title'; nav.update(true); } }, 400);
  }).catch((e) => reportCrash(e, 'loading'));
  requestAnimationFrame(loop);
}
function navLayer() {
  if (shown('crash')) return $('crash');
  if (tutorial.active || st.mode === 'race' && !st.paused && race && race.state === 'racing') return null;
  if (shown('pause')) return $('pause');
  if (shown('results')) return $('results');
  if (shown('joyCal')) return $('joyCal');
  for (const id of ['title', 'menu', 'events', 'brief', 'garage', 'settings', 'records']) if (shown(id)) return $(id);
  if (st.mode === 'race') return $('hud');
  return null;
}
function navDefault(layer) {
  if (layer.id === 'events') return layer.querySelector('.level[aria-disabled="false"]');
  if (layer.id === 'settings') return layer.querySelector('.vol[data-k="music"] button[data-d="-1"]');
  const id = { title: 'btnStart', menu: 'SELECT LEVEL', brief: 'bGo', garage: 'gNext', pause: 'pResume', results: 'rNext', joyCal: 'jBack', crash: 'crashReload' }[layer.id];
  if (id) { const el = $(id); if (el && !el.disabled) return el; }
  return layer.querySelector('button:not([disabled])');
}
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  post.setSize(innerWidth, innerHeight, renderer.getPixelRatio());
}
const progress = (p) => {
  const value = Math.round(p * 100);
  $('loadFill').style.width = value + '%';
  $('loadFill').parentElement.setAttribute('aria-valuenow', String(value));
};

function bindMenus() {
  $('btnStart').onclick = () => { Audio.init().then(() => { sfx('beep'); if (!S.d.tutorialDone) tutorial.open(); else go('menu'); }); };
  $('btnJoy').onclick = openJoy;
  $('SELECT LEVEL').onclick = () => go('events');
  $('GARAGE').onclick = () => go('garage');
  $('mTut').onclick = () => tutorial.open();
  $('RECORDS').onclick = () => go('records');
  $('SETTINGS').onclick = () => go('settings');
  $('evBack').onclick = () => { Audio.play('click'); go('menu'); };
  $('bBack').onclick = () => { Audio.play('click'); go('events'); };
  $('gBack').onclick = () => { Audio.play('click'); go('menu'); };
  $('sBack').onclick = () => { Audio.play('click'); go('menu'); };
  $('recBack').onclick = () => { Audio.play('click'); go('menu'); };
  $('gPrev').onclick = () => cycleGarage(-1);
  $('gNext').onclick = () => cycleGarage(1);
  $('bRace').onclick = () => { st.tt = false; openBrief(st.brief); };
  $('bTT').onclick = () => { st.tt = true; openBrief(st.brief); };
  $('bGo').onclick = () => startEvent(st.brief, st.tt);
  $('pResume').onclick = () => togglePause();
  $('pRestart').onclick = () => restartRace();
  $('pQuit').onclick = () => { show(null); quitRace(true); go('events'); };
  $('rNext').onclick = () => hideResults(true);
  $('rRetry').onclick = () => { const i = EVENTS.indexOf(ev), tt = trial; quitRace(false); startEvent(i, tt); };
  $('jBack').onclick = () => { Audio.play('click'); show(st.mode === 'title' ? 'title' : 'menu'); };
  $('crashDismiss').onclick = () => {
    crashed = false;
    $('crash').classList.remove('show');
    if (race) { st.paused = true; $('pause').classList.add('show'); }
  };
  $('crashReload').onclick = () => location.reload();
  $('jSkip').onclick = () => serial.skipStep();
  $('jCal').onclick = () => doJoySetup(true);
  for (const t of TOGGLES) $(t.id).onclick = () => { t.click(); refreshSettings(); Save.save(); Audio.play('click'); };
  document.querySelectorAll('.vol[data-k]').forEach((row) => {
    const key = row.dataset.k;
    for (const b of row.querySelectorAll('button[data-d]')) b.onclick = () => {
      const d = +b.dataset.d * (key === 'dead' ? 0.05 : 0.1);
      if (key === 'dead') settings().deadzone = clamp(settings().deadzone + d, 0.05, 0.3);
      else { settings().vol[key] = clamp(settings().vol[key] + d, 0, 1); Audio.applyVolumes(); }
      if (key === 'dead') pads.deadzone = settings().deadzone;
      refreshSettings(); Save.save(); Audio.play('tick');
    };
  });
  $('sReset').onclick = () => { if (confirm('Reset all progress? This cannot be undone.')) { Save.reset(); refreshSettings(); menuChips(); toast('PROGRESS RESET'); } };
}

// ----------------------------------------------------------- joy (serial)
function openJoy() {
  if (!serial.supported) { toast('WEB SERIAL NEEDS CHROME OR EDGE'); Audio.play('noNitro'); return; }
  Audio.init();
  show('joyCal');
  $('jcText').textContent = serial.calibrated ? 'The joystick is ready. Press START SETUP to re-teach the wiring, or BACK to play.' : 'Plug the joystick in (Jostest: Arduino Uno) and press START SETUP.';
  $('jcStatus').textContent = 'status: ' + serial.state;
  $('jCal').textContent = 'START SETUP';
  nav.update(true);
}
async function doJoySetup(auto) {
  nav.show(true);
  if (!serial.live) {
    $('jcText').textContent = 'Pick the Arduino (COMx) in the browser window…';
    const ok = auto ? await serial.autoConnect().then(() => serial.live) : await serial.request();
    if (!ok) { $('jcStatus').textContent = 'status: ' + serial.state + (serial.state === 'nodata' ? " (the board's sketch doesn't print stick values — see ../tools/benax_joystick)" : serial.state === 'busy' ? ' (close the Arduino Serial Monitor)' : ''); return; }
  }
  const ok = await serial.calibrate((text, i, n) => { $('jcText').textContent = text; $('jcFill').style.width = Math.round(i / n * 100) + '%'; });
  $('jcText').textContent = ok ? '✓ JOYSTICK READY' : 'Setup was skipped — the game will guess the wiring automatically.';
  $('jcStatus').textContent = 'status: ' + serial.state;
  nav.update(true);
}

// ----------------------------------------------------------- race lifecycle
function startEvent(i, tt) {
  if (race) quitRace(false);
  ev = EVENTS[i];
  trial = !!tt;
  tuning = raceTuning(ev, Save.diff);
  show('building');
  $('buildTxt').textContent = trial ? 'BUILDING THE COURSE…' : `LEVEL ${String(ev.n).padStart(2, '0')} · BUILDING THE TRACK…`;
  setTimeout(() => {
    let err = null;
    try { buildRace(tt); }
    catch (e) { err = e; console.error(e); }
    show(err ? 'events' : 'hud');
    if (err) { toast('⚠ ' + err.message); return; }
    st.mode = 'race'; st.paused = false; st.finished = false;
    nav.show(false);
    keysOrPad();
    hud.start(race, track, ev, touch.mode, {
      trial, best: trial ? Save.d.bestTT[ev.id] : null,
      weapons: !!(race.combat), diffName: trial ? null : tuning.name,
      hints: pads.connected
        ? `LS STEER · ${pads.labels.RT} GAS · ${pads.labels.LT} BRAKE · ${pads.labels.X} DRIFT · ${pads.labels.A} NITRO · ${pads.labels.START} PAUSE`
        : `${keyLabel('left')} / ${keyLabel('right')} STEER · ${keyLabel('throttle')} GAS · ${keyLabel('brake')} BRAKE · ${keyLabel('drift')} DRIFT · ${keyLabel('nitro')} NITRO · ${keyLabel('pause')} PAUSE`,
    });
    hud.tips(tipsList(ev, tt));
    Audio.setMusic('race', stationIndex(), 0);
  }, 40);
}

const keysOrPad = () => { st.device = pads.count ? 'pad' : 'kb'; };

function tipsList(e, tt) {
  if (S.d.career.races > 0 || tt) return [];
  const tips = [[2, `Steer with ${keyLabel('left')} / ${keyLabel('right')} or the stick. The harder you push, the tighter you turn.`],
    [8, `Tap ${keyLabel('drift')} while turning at speed to DRIFT — it charges NITRO.`],
    [15, `NITRO: ${keyLabel('nitro')}. Tap again exactly when the ring closes for PERFECT → HYPER.`],
    [30, 'Red bottles +10%, yellow +25%, green +50% nitro. The purple bolt is 5 s of raw speed.'],
    e.bonus.type === 'takedown' || !tt ? null : null,
    [46, 'Weapon crates mount a roof minigun — drive through one and it does the rest.'],
    [64, 'Pause restores you: R puts a stuck car back on the track.']].filter(Boolean);
  return tips;
}

function stationOk() { return settings().station !== 'off'; }

function buildRace(tt) {
  const t0 = performance.now();
  track = new Track(trackOpts(ev));
  world = new World(renderer, track, REGIONS[ev.region], quality(), HR.U.hash(ev.id + 'w'), { levelName: ev.name.toUpperCase() });
  scene = world.scene;
  // particle systems + skid marks
  smoke = new Particles(700, false); dust = new Particles(500, false); flames = new Particles(300, true); sparks = new Particles(420, true);
  skids = new Skids(1100);
  scene.add(smoke.points, dust.points, flames.points, sparks.points, skids.mesh);
  smoke.setViewport(innerHeight, camera.fov);
  // the race
  const useWeapons = settings().weapons !== false && !tt;
  const pickups = layoutPickups(track, ev.pickups, HR.U.rng(HR.U.hash(ev.id + 'pk')));
  race = new HR.Race(track, { id: ev.id, laps: ev.laps || 1, diff: tuning.diff }, Save.d.sel, Save.stats(Save.d.sel),
    rivalDefs(ev, Save.d.sel, Save.d.paint[Save.d.sel] || 0, Save.diff), {
      band: tuning.band, pickups,
      weapons: useWeapons,
      combat: { playerDamage: tuning.playerDamage, aiAim: tuning.aiAim },
      intro: 0.6,
    });
  autoDriver = new HR.AI.Driver(race.player, 0.75, HR.U.rng(7));
  // checkpoint ladder (prog-space distances for the HUD)
  cps = track.closed ? Array.from({ length: race.laps }, (_, k) => (k + 1) * track.L) : track.checkpoints.slice();
  cpNext = 0;
  // car meshes
  models = race.cars.map((c) => new CarModel(c.isPlayer ? Save.d.sel : c.def, c.isPlayer ? (Save.d.paint[Save.d.sel] || 0) : c.color, { lodDist: 44 }));
  for (const m of models) scene.add(m.root);
  // roof guns (visual)
  if (race.combat) {
    weapons = new Weapons(world, race, models, {
      quality: quality(), smoke, sparks,
      hooks: { shot: () => sfx('shot'), gunOn: () => sfx('gun') },
    });
    for (const p of weapons.systems) scene.add(p.points);
    scene.add(weapons.group);
  } else weapons = null;
  // ghost / split recording
  if (tt) {
    recorder = new Recorder(race.player.prog);
    ghostTrace = Traces.get(ev.id + ':tt');
    ghost = ghostTrace ? new Ghost(scene, ghostTrace) : null;
  } else {
    if (S.d.best[ev.id] != null) {
      const prev = Traces.get(ev.id);
      if (prev && prev.splits) { ghostTrace = prev; }
    }
    recorder = new Recorder(race.player.prog);
    ghost = null;
  }
  topSpeedSeen = 0;
  cam.mode = 0; cam.back = false; cam.look = 0; cam.lift = 0; cam.shake = 0;
  race.musicFlash = false;
  world.setStartLights(0);
  console.warn(`INFO track ${track.L.toFixed(0)}m dg world ${(performance.now() - t0).toFixed(0)}ms calls`);
}

function quitRace(toMenu) {
  if (race) {
    if (weapons) { weapons.dispose(); weapons = null; }
    if (ghost) { ghost.dispose(); ghost = null; }
    if (world) { world.dispose(); }
    race = null; track = null; world = null; scene = null; models = null; recorder = null;
    Audio.engine({ active: false });
    Audio.setMusic('menu');
  }
  st.paused = false;
  hud && hud.wrecked(false);
}

function restartRace() {
  const i = EVENTS.indexOf(ev), tt = trial;
  quitRace(false);
  startEvent(i, tt);
}

// pause ------------------------------------------------------------------
function togglePause(force) {
  if (st.mode !== 'race' || !race) return;
  if (tutorial.active) return;
  st.paused = force === true ? true : !st.paused;
  $('pause').classList.toggle('show', st.paused);
  $('pInfo').textContent = ev && `${ev.name.toUpperCase()} · LVL ${String(ev.n).padStart(2, '0')} · ${fmt(race.raceTime)}`;
  if (st.paused) { nav.show(true); nav.update(true); Audio.play('click'); } else nav.show(false);
}

// results ------------------------------------------------------------------
function finishRace() {
  if (!race || race.player.finished) return;
  race.player.finished = true; race.player.finishTime = race.raceTime;
  race.finishOrder.push(race.player);
  race.state = 'finished';
  const order = race.finalResults();
  const place = order.findIndex((o) => o.car === race.player) + 1;
  const playerStat = race.player.stat;
  topSpeedSeen = Math.max(topSpeedSeen, race.player.speed);
  Save.d.career.races++;
  Save.d.career.dist += playerStat.drift ? playerStat.drift : 0;
  Save.d.career.drift += playerStat.drift || 0;
  Save.d.career.perfects += playerStat.perfects || 0;
  Save.d.career.topSpeed = Math.max(Save.d.career.topSpeed, topSpeedSeen * 4.5);
  if (place === 1) Save.d.career.wins++;
  if (place <= 2) Save.d.career.podiums++;
  if (place > 2 || race.player.stat.walls > 0) 0;
  if (trial) Save.d.career.trials++;
  const award = trial ? Save.awardTrial(ev, race.raceTime) : Save.award(ev, {
    place, time: race.raceTime, drift: playerStat.drift, pickups: playerStat.pickups,
    perfects: playerStat.perfects, clean: playerStat.walls === 0, takedowns: playerStat.takedowns,
  });
  const news = Save.checkAchievements();
  // traces: ghost for TT, split reference on races
  const trace = recorder.trace(race.raceTime, Save.d.sel, Save.d.paint[Save.d.sel] || 0, trial);
  const key = trial ? ev.id + ':tt' : ev.id;
  const prev = Traces.get(key);
  if (!prev || race.raceTime < prev.time) Traces.set(key, trace);
  if (trial) Save.d.career.ghostBeats += (ghostTrace && race.raceTime < ghostTrace.time) ? 1 : 0;
  buildResults(order, place, award, news);
  Save.save();
  st.paused = true;
  $('results').classList.add('show');
  nav.show(true); nav.update(true);
  sfx('finish');
}

function buildResults(order, place, award, achievements) {
  $('rMedal').className = 'medal ' + (place === 1 ? 'gold' : place === 2 ? 'silver' : 'bronze') + (trial ? '' : '');
  $('rMedal').dataset.n = place;
  $('rMedal').style.display = trial ? 'none' : '';
  $('rTitle').textContent = trial ? 'TIME TRIAL · ' + fmt(race.raceTime) : ord(place).toUpperCase() + ' PLACE';
  $('rOrder').innerHTML = order.map((o, k) => {
    const c = o.car, gap = o.time - order[0].time;
    return `<div class="${c.isPlayer ? 'me' : ''}"><b>${k + 1}</b><span>${c.isPlayer ? 'YOU · ' + Save.car(c.def).name.toUpperCase() : (c.name.toUpperCase() + ' · ' + Save.car(c.def).name.toUpperCase())}</span><em>${k ? '+' + gap.toFixed(1) + ' S' : 'WINNER'}</em></div>`;
  }).join('');
  const pStat = race.player.stat;
  const rows = [
    ['TIME', fmt(race.raceTime)],
    ['BEST', (() => { const b = trial ? Save.d.bestTT[ev.id] : Save.d.best[ev.id]; return b != null ? fmt(b) : '—'; })()],
    ['NITRO COLLECTED', Math.round(pStat.nitroGot * 100) + '%'],
    ['PICKUPS', pStat.pickups],
    ['DRIFT', Math.round(pStat.drift) + ' M'],
    ['PERFECT BOOSTS', pStat.perfects],
    ['WALL HITS', pStat.walls],
    ['TOP SPEED', Math.round(topSpeedSeen * 4.5) + ' KM/H'],
  ];
  if (!trial) rows.push(['ARMOUR', Math.round((race.player.hp != null ? race.player.hp : 1) * 100) + '%'], ['TAKEDOWNS', pStat.takedowns]);
  $('rStats').innerHTML = rows.map(([k, v]) => `<div><span>${k}</span><em>${v}</em></div>`).join('');
  $('rUnlock').textContent = !trial && place <= 2 && (Save.d.stars[ev.id] || 0) >= 1 && ev.n < EVENTS.length ? `LEVEL ${EVENTS[ev.n].n} — ${EVENTS[ev.n].name.toUpperCase()} — UNLOCKED` : '';
  $('rAch').innerHTML = achievements.map((a) => `<div><b>🏆 ${a.name}</b> ${a.desc}</div>`).join('');
  $('rLines').innerHTML = award.lines.map(([txt, cr]) => `<div><span>${txt}</span><b>+${cr.toLocaleString()} CR</b></div>`).join('');
  $('rTotal').textContent = '+' + award.total.toLocaleString() + ' CR';
  $('rNext').textContent = trial ? 'CONTINUE' : place <= 2 && ev.n < EVENTS.length ? 'NEXT LEVEL' : 'CONTINUE';
  for (const a of achievements.slice(0, 2)) achPop(a);
}

function hideResults(next) {
  $('results').classList.remove('show');
  st.paused = false;
  if (next && !trial && (Save.d.stars[ev.id] || 0) >= 1 && ev.n < EVENTS.length) {
    quitRace(false);
    startEvent(EVENTS.indexOf(ev) + 1, false);
  } else {
    quitRace(true);
    go('events');
  }
  Save.save();
  menuChips();
}

// ----------------------------------------------------------- camera
function updateCamera(dt) {
  const p = race.player, M = cam.mode;
  const wink = clamp(p.speed * 0.018, 0, 2.2) + (p.boostLevel ? 0.9 : 0);
  const dist = [10.8, 6.6, -0.4][M] + wink, up = [3.0, 2.2, 1.25][M], ahead = [4.2, 3.2, 9][M];
  const h = p.h + cam.look;
  const dir = cam.back ? -1 : 1;
  const tX = p.x - Math.sin(h) * dist * dir, tZ = p.z - Math.cos(h) * dist * dir;
  const gy = Math.max(p.y + up + clamp(cam.lift * 3, 0, 4), world ? world.groundAt(tX, tZ) + 0.5 : 0);
  const tgt = V3(tX, gy, tZ);
  camera.position.lerp(tgt, 1 - Math.exp(-(M === 2 ? 20 : 9) * dt));
  if (cam.shake > 0.01) {
    camera.position.x += (Math.random() - 0.5) * cam.shake;
    camera.position.y += (Math.random() - 0.5) * cam.shake * 0.7;
    cam.shake = Math.max(0, cam.shake - dt * 2.4);
  }
  const lookTgt = V3(p.x + Math.sin(h) * ahead * dir, p.y + (M === 2 ? 1.0 : 1.7), p.z + Math.cos(h) * ahead * dir);
  camera.lookAt(lookTgt);
  camera.fov = 62 + (p.boostLevel ? 5 + cam.mode : 0) + (p.superT > 0 ? 4 : 0);
  camera.updateProjectionMatrix();
}

// ----------------------------------------------------------- per-frame glue
function loop(t) {
  requestAnimationFrame(loop);
  if (crashed) return;
  const dt = Math.min(0.1, (t - lastT) / 1000 || 0.016); lastT = t;
  frames++; ST_frame = frames; ST_t = t / 1000;
  if (settings().fps && t - fpsT > 500) { $('fps').textContent = Math.round(frames / ((t - fpsT) / 1000)) + ' FPS'; frames = 0; fpsT = t; }
  // pad focus ring follows screen changes
  if (nav && nav.layer !== navLayer()) { nav.show(false); }
  if (nav) { const L = navLayer(); if (L && L !== nav.layer && (st.mode !== 'race' || st.paused)) nav.show(true); nav.update(); }
  if (pads) {
    if (pads.connected) {
      // right stick: look back hold handled by B; swing + lift
      const lookT = Math.abs(pads.rx) > 0.25 && st.mode === 'race' ? (pads.rx < 0 ? -1 : 1) * Math.PI : 0;
      cam.look = HR.U.dampAngle(cam.look, lookT, 6, dt);
      cam.lift = HR.U.damp(cam.lift, clamp(-pads.ry || 0, 0, 1) * (pads.ry < -0.25 ? 1 : 0), 6, dt);
      if (cam.back) cam.look = Math.PI;
    }
  }
  if (tutorial.active) {
    const v = analogState();
    tutorial.update(dt, v);
    if (shown('hud')) raceFrame(dt, v);
    return;
  }
  if (st.mode === 'race' && race) {
    if (!st.paused) raceFrame(dt);
    else { renderFrame(dt, true); }
  } else if (st.mode === 'title') {
    idle(dt);
  }
}

function analogState() {
  const steper = (keyPressed('left') ? -1 : 0) + (keyPressed('right') ? 1 : 0);
  const steer = clamp(steper + (pads && pads.connected ? pads.steer : 0) + touch.steer(), -1, 1);
  const kAuto = settings().keyThrottle === 'auto';
  const gas = Math.max(kAuto ? 1 : (keyPressed('throttle') ? 1 : 0), pads && pads.connected ? (settings().padThrottle === 'auto' ? 1 : pads.throttle) : 0, touch.mode && !touch.brake ? 1 : 0);
  const brake = Math.min(1, (keyPressed('brake') ? 1 : 0) + (pads && pads.connected && settings().padThrottle === 'trigger' ? pads.brake : 0) + (touch.brake ? 1 : 0));
  return { steer, gas, brake };
}

function raceFrame(dt, tut) {
  const inp = {};
  if (tut) { inp.steer = 0; inp.throttle = 1; inp.brake = 0; inp.brakeTap = false; inp.nitroTap = false; }
  else {
    const out = analogState();
    inp.steer = out.steer; inp.throttle = out.gas; inp.brake = out.brake;
    const kbAuto = settings().keyThrottle === 'auto';
    if (kbAuto && keyPressed('throttle')) { inp.nitroTap = true; }
    if (pads && pads.connected && settings().padThrottle === 'auto' && (race.player.boostLevel === 0 || race.player.beatPhase > HR.CarSim.PERFECT_LO)) {
      if (pads.throttle > 0.5 && (race.player.boostLevel === 0)) inp.nitroTap = true;
    }
    inp.brakeTap = inp.brakeTap || false;
  }
  race.update(dt, inp);
  if (recorder && race.state === 'racing' && !race.player.finished) recorder.update(race.raceTime, race.player);
  renderFrame(dt, false);
}

// everything visible: cars, fx, hud, audio, camera, post
function renderFrame(dt, frozen) {
  if (!race || !models) return;
  const p = race.player, frame = ST_frame;
  for (let i = 0; i < race.cars.length; i++) {
    const c = race.cars[i];
    models[i].update({
      x: c.x, y: c.y, z: c.z, h: c.h, spin: c.spin || 0, pitch: c.pitch || 0, roll: c.roll || 0,
      vF: c.vF || 0, latAcc: c.latAcc || 0, steerVis: c.steerVis || 0, wheelF: c.wheelF || 0, wheelR: c.wheelR || 0,
      grounded: c.grounded, landImpulse: c.landImpulse,
    }, frozen ? 0.016 : dt);
    c.landImpulse = 0;
  }
  if (ghost) { ghost.update(clamp(race.raceTime, 0, ghost.time + 1), dt, p); if (race.raceTime > ghost.time + 1.5) { ghost.model.root.visible = false; } }
  if (!frozen) consumeEvents();
  if (!frozen) carEffects(dt);
  if (weapons) weapons.update(frozen ? 0 : dt, camera);
  updateCamera(frozen ? 0.016 : dt);
  world.update(camera, p, frame, ST_t);
  smoke.update(frozen ? 0 : dt); dust.update(frozen ? 0 : dt); flames.update(frozen ? 0 : dt); sparks.update(frozen ? 0 : dt);
  if (!frozen) skidFrame();
  hudTiming(dt);
  hud.update(frozen ? 0.0001 : dt, {
    race, track, camera, cps, cpNext, frame, W: innerWidth, H: innerHeight,
    rpm: engineRpm().rpm, gear: engineRpm().gear,
  });
  if (st.mode === 'race' && !frozen) audioFrame();
  const fast = (p.speed / p.topSpeed) > 0.85;
  post.render(scene, camera, frozen ? 0 : clamp((fast - 0.85) * 4 + (p.boostLevel ? 0.3 : 0) + (p.superT > 0 ? 0.2 : 0), 0, 1), p.superT > 0 ? 1 : 0);
}

function hudTiming(dt) {
  const p = race.player;
  cpNext = 0;
  while (cpNext < cps.length && cps[cpNext] < p.prog) cpNext++;
  // the live +/- delta against your best run (split times)
  let delta = null, lapLine = '';
  if (trial) {
    if (ghostTrace && ghostTrace.splits) {
      const ref = timeAt(ghostTrace.splits, recorder.dist(p));
      if (ref != null) delta = race.raceTime - ref;
    }
  } else if (ghostTrace && ghostTrace.splits) {
    const ref = timeAt(ghostTrace.splits, recorder.dist(p));
    if (ref != null) delta = race.raceTime - ref;
  }
  if (track.closed && p.lapClock != null && race.raceTime) lapLine = `L ${fmt(Math.max(0, race.raceTime - p.lapClock))}`;
  hud.timing(delta, lapLine);
}

function consumeEvents() {
  const p = race.player;
  for (const e of race.events) {
    const t = e.type, other = e.car && !e.car.isPlayer;
    switch (t) {
      case 'count':
        hud.big(String(e.data));
        world.setStartLights(4 - e.data);
        sfx('beep');
        break;
      case 'go':
        world.setStartLights('go');
        hud.big('GO!');
        sfx('go');
        if (REGIONS[ev.region].stadium || REGIONS[ev.region].city) sfx('crowd');
        Audio.setMusic('race', stationIndex(), 0);
        break;
      case 'perfectStart':
        sfx('nitro'); hud.pop('PERFECT START', 'lime'); pads.rumble(0.8, 0.5, 400);
        break;
      case 'lap': {
        if (e.data !== undefined && e.data !== null) {
          const lapNo = e.data;
          const lapT = race.raceTime - (p.lapClock || 0);
          if (lapNo > 0 && track.closed || (lapNo === undefined)) {
            p.lapClock = race.raceTime;
            const best = Save.d.bestLap[ev.id];
            Save.d.bestLap[ev.id] = best == null ? lapT : Math.min(best, lapT);
            hud.pop(`LAP ${clamp(lapNo + 1, 1, race.laps)}/${race.laps}`, 'grey');
            if (best == null || lapT < best) hud.pop('FASTEST LAP ' + fmt(lapT), 'purple');
          }
          race.musicFlash = race.laps > 1 && lapNo >= race.laps - 1;
          Audio.setMusic('race', stationIndex(), race.musicFlash ? 1 : 0);
          sfx('lap');
        }
        break;
      }
      case 'noNitro': sfx('noNitro'); hud.pop('NO NITRO', 'red'); break;
      case 'boost': sfx('nitro'); pads.rumble(0.45, 0.8, 300); break;
      case 'perfect': sfx('perfect'); hud.pop('PERFECT!  +10% NITRO', 'lime'); pads.rumble(0.25, 0.9, 180); break;
      case 'hyper': sfx('hyper'); hud.pop('HYPER NITRO', 'pink'); pads.rumble(1, 1, 520); break;
      case 'miss': sfx('miss'); hud.pop('MISSED THE BEAT', 'red'); break;
      case 'boostEnd': hud.pop('NITRO OVER', 'grey'); Audio.setMusic('race', stationIndex(), race.musicFlash ? 1 : 0); break;
      case 'super': sfx('super'); hud.pop('SPEED BOOST!', 'purple'); pads.rumble(0.4, 1, 500); break;
      case 'superEnd': sfx('superEnd'); hud.pop('SPEED BOOST ENDED', 'grey'); break;
      case 'driftStart': sfx('drift'); break;
      case 'driftEnd': {
        const d = e.data;
        if (d && d.tier) { hud.pop(`${d.tier} DRIFT +${Math.round(d.nitro * 100)}% NITRO`, 'blue'); sfx('driftReward'); }
        break;
      }
      case 'driftFail': hud.pop('DRIFT LOST', 'red'); break;
      case 'launch': sfx('tick'); break;
      case 'land': sfx('land'); pads.rumble(0.45, 0.45, 220); landDust(e.car, e.data); break;
      case 'trickStart': sfx('tick'); break;
      case 'trick': sfx('trick'); hud.pop(`TRICK ×${e.data.n}  +${Math.round(e.data.n * 22)}% NITRO`, 'blue'); break;
      case 'sloppy': sfx('sloppy'); hud.pop('SLOPPY LANDING', 'red'); break;
      case 'wall': {
        const v = e.data;
        sfx(v > 8 ? 'impact' : 'wall');
        pads.rumble(clamp(v / 12, 0.1, 1), 0.3, 260);
        if (e.car.isPlayer) cam.shake = Math.min(0.45, v * 0.03);
        wallSparks(e.car, v);
        break;
      }
      case 'bump': sfx('bump'); pads.rumble(0.35, 0.2, 160); break;
      case 'pickup': {
        if (!e.car.isPlayer) break;
        const it = e.data;
        if (it.kind === 'super') sfx('super');
        else if (it.kind !== 'gun') sfx('pickup', it.kind === 'green' ? 1 : it.kind === 'yellow' ? 0.6 : 0.3);
        hud.nitroGain(clamp(p.nitro - (it.kind === 'red' ? 0.1 : it.kind === 'yellow' ? 0.25 : it.kind === 'green' ? 0.5 : 0), 0, 1), p.nitro);
        if (it.kind === 'red') hud.pop('+10% NITRO', 'red');
        if (it.kind === 'yellow') hud.pop('+25% NITRO', 'yellow');
        if (it.kind === 'green') hud.pop('+50% NITRO', 'green');
        break;
      }
      case 'gun': sfx('gun'); hud.pop('MINIGUN ARMED', 'orange'); break;
      case 'gunEnd': sfx('gunEnd'); break;
      case 'repair': sfx('repair'); hud.pop('ARMOUR +50%', 'blue'); break;
      case 'takedown':
        sfx('takedown');
        hud.pop(e.data && e.data.name ? `TAKEDOWN: ${e.data.name.toUpperCase()}` : 'TAKEDOWN!', 'red2');
        pads.rumble(0.9, 0.4, 300);
        break;
      case 'wrecked':
        hud.wrecked(true, e.data && e.data.name);
        sfx('explode'); cam.shake = 0.85; pads.rumble(1, 1, 900);
        break;
      case 'respawn': hud.wrecked(false); sfx('recover'); break;
      case 'hurt': if (e.car.isPlayer) pads.rumble(0.2, 0.5, 90); break;
      case 'recover': if (e.car.isPlayer) sfx('recover'); break;
      case 'finish': hud.big(e.car.isPlayer ? 'FINISH!' : ''); sfx('finish'); finishRace(); break;
    }
  }
  race.events.length = 0;
  race.fx.length > 400 && race.fx.splice(0, race.fx.length - 400);
}

function landDust(c, impact) {
  const n = Math.round(16 * clamp(impact || 0.6, 0.3, 1.4));
  for (const sd of [-1, 1]) {
    dust.emit({ x: c.x - Math.cos(c.h) * sd * 0.9, y: c.y + 0.1, z: c.z + Math.sin(c.h) * sd * 0.9, vx: 0, vy: 0.8, vz: 0, spread: 1.7, life: 0.8, size: 1.2, grow: 1.5, alpha: 0.22, color: [0.6, 0.5, 0.36] }, n / 2);
  }
}

function wallSparks(c, v) {
  const side = Math.sign(c.q.lat);
  const rx = -c.q.tz, rz = c.q.tx;
  sparks.emit({ x: c.x + rx * side * 1.15, y: c.y + 0.45, z: c.z + rz * side * 1.15, vx: -rx * side * 6, vy: 1.6, vz: -rz * side * 6, spread: 2.6, life: 0.4, size: 0.4, drag: 2.6, color: () => [1, 0.55 + Math.random() * 0.45, 0.08] }, Math.round(clamp(v, 2, 16) * 2.6));
}

function carEffects(dt) {
  for (let i = 0; i < race.cars.length; i++) {
    const c = race.cars[i];
    if (c.wreckT > 0) {                                     // burning wreck
      if (Math.random() < dt * 30) smoke.emit({ x: c.x, y: c.y + 0.6, z: c.z, vx: c.vx * 0.2, vy: 2, vz: c.vz * 0.2, spread: 1.2, life: 1.6, size: 1, grow: 1.7, alpha: 0.5, color: [0.09, 0.09, 0.1] }, 1);
      if (Math.random() < dt * 16) flames.emit({ x: c.x, y: c.y + 0.5, z: c.z, vx: 0, vy: 1.4, vz: 0, spread: 1, life: 0.35, size: 0.8, color: () => [1, 0.35 + Math.random() * 0.4, 0.05] }, 1);
      continue;
    }
    if (race.combat && c.hp < 0.4 && Math.random() < dt * (c.hp < 0.2 ? 20 : 7)) {
      smoke.emit({ x: c.x + Math.sin(c.h) * 1.7, y: c.y + 0.7, z: c.z + Math.cos(c.h) * 1.7, vx: 0, vy: 1.5, vz: 0, spread: 0.7, life: 1.3, size: 0.7, grow: 1.5, alpha: 0.4, color: c.hp < 0.2 ? [0.12, 0.12, 0.13] : [0.4, 0.4, 0.42] }, 1);
    }
    const slide = c.drift || c.offRoad || (c.grounded && Math.abs(c.latAcc) > 15 && c.speed > 15) || (c.grounded && c.vF < -1 && c.speed > 8);
    for (const w of models[i].wheels) {
      if (!slide) continue;
      const lx = w.side * 0.85, lz = w.front ? 1.4 : -1.45;
      const rx = Math.cos(c.h), rz = -Math.sin(c.h);
      const x = c.x + Math.sin(c.h) * lz + rx * lx, z = c.z + Math.cos(c.h) * lz + rz * lx;
      if (w.front === false || c.drift) {
        if (c.drift) smoke.emit({ x, y: c.y + 0.12, z, vx: c.vx * 0.15, vy: 0.9, vz: c.vz * 0.15, spread: 0.7, life: 1, size: 0.55, grow: 2, alpha: 0.35, color: [0.82, 0.82, 0.85] }, 1);
        if (c.offRoad) dust.emit({ x, y: c.y + 0.1, z, vx: c.vx * 0.12, vy: 0.55, vz: c.vz * 0.12, spread: 1, life: 0.9, size: 0.5, grow: 1.7, alpha: 0.45, color: [0.55, 0.46, 0.3] }, 1);
      }
    }
    if (c.boostLevel > 0 || c.superT > 0) {
      const bx = c.x - Math.sin(c.h) * 2.3, bz = c.z - Math.cos(c.h) * 2.3;
      flames.emit({ x: bx, y: c.y + 0.5, z: bz, vx: c.vx * 0.5 - Math.sin(c.h) * 7, vy: 0.2, vz: c.vz * 0.5 - Math.cos(c.h) * 7, spread: 1, life: 0.3, size: 0.6, color: () => c.boostLevel >= 3 ? [1, 0.3, 0.85] : [1, 0.5, 0.1] }, 3);
    }
  }
}

function skidFrame() {
  const p = race.player, m = models[0];
  const on = p.grounded && (p.drift || p.offRoad || (Math.abs(p.latAcc) > 13 && p.speed > 15));
  if (!m || !m.wheels) return;
  for (const w of m.wheels) {
    const rx = -p.q.tz, rz = p.q.tx;
    const key = 'p' + (w.side > 0 ? 'r' : 'l') + (w.front ? 'f' : 'r');
    skids.mark(key, w.spin.getWorldPosition(SKID_V).x, SKID_V.y, SKID_V.z, rx, rz, p.drift && on, 0.4 + Math.min(0.15, p.speed * 0.003));
  }
}
const SKID_V = new THREE.Vector3();

// ----------------------------------------------------------- audio frames
function engineRpm() {
  const p = race.player, top = p.stats.speed;
  const v = clamp(p.vF, 0, top);
  const gear = p.vF < 0.5 && race.state !== 'racing' ? 0 : 1 + Math.min(6, Math.floor(v / top * 6.999));
  const inGear = gear ? (v - (gear - 1) * top / 7) / (top / 7) : 0;
  const load = clamp(0.3 + (p.vF > 1 ? 0.6 : 0.05) + (p.boostLevel ? 0.2 : 0), 0, 1);
  return { rpm: clamp(inGear * (0.45 + 0.55 * load) + 0.1 + (p.boostLevel ? 0.12 : 0), 0, 1), gear: gear || 1, load };
}

function audioFrame() {
  const p = race.player, r = engineRpm();
  if (race.state === 'countdown') {
    Audio.engine({ rpm: 0.5 + Math.sin(ST_t * 9) * 0.2, load: 0.6, active: true });
    return;
  }
  Audio.engine({ rpm: p.finished || p.wreckT > 0 ? 0.2 : r.rpm, load: r.load, active: true });
  Audio.foley({ speed: p.speed, drift: p.drift, offRoad: p.offRoad, brake: p.vF < 0 });
}

// cover
function idle(dt) { /* the title backdrop is the browser page itself: dark gradient in CSS */ }

// ----------------------------------------------------------- SR_DEBUG (testing hooks)
window.SR_DEBUG = {
  get mode() { return st.mode; },
  get race() { return race; },
  get paused() { return st.paused; },
  get device() { return st.device; },
  get input() { const a = analogState(); return { steer: a.steer, throttle: a.gas, brake: a.brake, get raw() { return a; } }; },
  get pad() { return { get index() { return pads ? (pads.index == null ? -1 : pads.index) : -1; }, get connected() { return !!pads && pads.connected; }, get steer() { return pads ? pads.steer : 0; }, get throttle() { return pads ? pads.throttle : 0; }, get name() { return pads ? pads.name : ''; }, get twin() { return pads ? pads.twin : false; }, get labels() { return pads ? pads.labels : {}; } }; },
  get cam() { return cam; },
  get tut() { return tutorial; },
  get autopilot() { return autopilot; },
  set autopilot(v) { autopilot = !!v; },
  go: (name) => go(name),
  startEvent: (i, tt) => startEvent(i, !!tt),
  finish: () => { if (race) finishRace(); },
  station: (i) => { settings().station = String(i); Save.save(); },
};

try {
  main();
} catch (e) { reportCrash(e); }
