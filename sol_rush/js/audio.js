// audio.js -- everything you hear. Fully synthesized (no audio files):
//   * a live-sequenced soundtrack: "Palm Avenue" in the menus (lo-fi West Coast
//     hip-hop; Rhodes chords, swung drums, sub bass, vinyl crackle) and three
//     race stations -- "Overdrive" (drift phonk), "Midnight Pursuit" (dark
//     synthwave), "Street Heat" (trap). Every level has its own station; M in a
//     race switches (or turns it off). `assets/music/menu.mp3` / `race.mp3`
//     replace the built-in song when present.
//   * the V8 engine: an AudioWorklet (js/engine-worklet.js) firing every
//     cylinder; falls back to a stack of oscillators (engineKind = 'osc').
//   * sfx: Audio.play(name), see SFX below.
// Volumes come from the save: settings.vol { music, sfx, engine } (0..1).
import { Save } from './data.js';

const NAMES = {
  menu: 'PALM AVENUE',
  race0: 'OVERDRIVE',
  race1: 'MIDNIGHT PURSUIT',
  race2: 'STREET HEAT',
};

const SFX = ['click', 'tick', 'beep', 'checkpoint', 'impact', 'nitro', 'perfect', 'miss', 'finish', 'pickup', 'super', 'superEnd', 'drift', 'driftReward', 'go', 'crowd', 'gun', 'gunEnd', 'hit', 'explode', 'repair', 'takedown', 'wall', 'land'];

let ctx = null, master = null, sfxBus = null, musicBus = null, engineBus = null;
let kind = 'osc', engineNode = null, ramVal = 0;
let music = { on: false, scene: '', station: 0, flash: 0 };
let started = false;
const listeners = { station: [] };

function now() { return ctx.currentTime; }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// ------------------------------------------------------------- init
export const Audio = {
  get suspended() { return !ctx || ctx.state !== 'running'; },
  get engineKind() { return kind; },
  get station() { return music.on ? (music.scene === 'menu' ? NAMES.menu : NAMES['race' + music.station]) : 'OFF'; },
  onStation(f) { listeners.station.push(f); },

  // must be called from a user gesture the first time
  async init() {
    if (started) { if (ctx.state === 'suspended') await ctx.resume(); return; }
    started = true;
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    master = ctx.createGain(); master.gain.value = 1; master.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.connect(master);
    engineBus = ctx.createGain(); engineBus.connect(master);
    this.applyVolumes();
    // the V8 in an AudioWorklet if the browser has one, oscillators otherwise
    try {
      await ctx.audioWorklet.addModule('/js/engine-worklet.js');
      engineNode = new AudioWorkletNode(ctx, 'v8-engine', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
      kind = 'worklet';
    } catch (e) { kind = 'osc'; }
    if (kind === 'osc') engineNode = this._oscEngine();
    engineNode.connect(engineBus);
    // vinyl crackle + stadium ambience run quietly whenever the sound is on
    this._crackle();
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (_) {} }
  },

  applyVolumes() {
    const v = (Save.d.settings && Save.d.settings.vol) || { music: 0.6, sfx: 0.9, engine: 0.8 };
    if (musicBus) musicBus.gain.value = v.music * 0.55;
    if (sfxBus) sfxBus.gain.value = 0.28 + v.sfx * 0.72;
    if (engineBus) engineBus.gain.value = v.engine * 0.5;
  },

  // ------------------------------------------------------- music
  // scene: 'menu' | 'race'. The litFM music lifts on the final lap (flash 1).
  setMusic(scene, station, flash) {
    music.scene = scene; music.station = station == null ? music.station : station;
    music.flash = flash == null ? music.flash : flash;
    const key = scene === 'menu' ? 'menu' : 'race' + music.station;
    const v = (Save.d.settings.vol || {}).music;
    const want = v > 0 && (scene === 'menu' ? true : Save.d.settings.station !== 'off');
    if (want && (!music.on || key !== music.key)) { this._stopTracks(); this._startTracks(scene, key); }
    else if (!want && music.on) this._stopTracks();
    else if (music.on && music.flash != null) musicBus.gain.value = v * 0.55 * (1 + (flash || 0) * 0.5);
    for (const f of listeners.station) f(this.station);
  },
  musicOff() { music.stationOff = true; this._stopTracks(); for (const f of listeners.station) f('OFF'); },

  // ------------------------------------------------------- engine
  // v: { rpm 0..1, load 0..1, blip 0..1, bang 0..1, active }
  engine(v) {
    if (!engineNode) return;
    if (!v || !v.active) { if (engineBus) engineBus.gain.value = ((Save.d.settings.vol || {}).engine || 0.8) * 0.5 * 0.25; return; }
    engineBus.gain.value = ((Save.d.settings.vol || {}).engine || 0.8) * 0.5;
    if (kind === 'worklet') {
      engineNode.port.postMessage({ rpm: v.rpm, load: v.load, blip: v.blip || 0, bang: (v.bang || 0) - ((engineNode.__bang || 0)) });
      engineNode.__bang = v.bang || 0;
    } else {
      engineNode.__u.rpm.v = clamp(v.rpm, 0, 1);
      engineNode.__u.load.v = clamp(v.load, 0, 1);
    }
  },

  // ------------------------------------------------------- one-shot sfx
  play(name, ...a) {
    if (!ctx) return;
    const bus = sfxBus;
    const t = now();
    const g = ctx.createGain(); g.connect(bus);
    const env = (a0, d, end = 0.0001) => { g.gain.setValueAtTime(a0, t); g.gain.exponentialRampToValueAtTime(Math.max(end, 0.0001), t + d); };
    const tone = (type, f0, f1, dur, gain0, when = 0) => {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f0 * (a[0] || 1), t + when);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * (a[0] || 1)), t + when + dur);
      o.connect(g); o.start(t + when); o.stop(t + when + dur + 0.05);
      return o;
    };
    const hiss = (dur, hp, gain0, when = 0) => {
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur)), b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ctx.createBufferSource(); src.buffer = b;
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
      src.connect(f); f.connect(g); src.start(t + when);
    };
    switch (name) {
      case 'click': tone('square', 900, 700, 0.05, 1); env(0.12, 0.06); break;
      case 'tick': tone('square', 1400, 1200, 0.03, 1); env(0.07, 0.04); break;
      case 'beep': tone('sine', 700, 700, 0.28, 1); env(0.25, 0.3); break;                        // start light
      case 'checkpoint': tone('sine', 900, 1300, 0.12, 1); tone('sine', 1350, 1800, 0.15, 1, 0.09); env(0.2, 0.35); break;
      case 'nitro': case 'super': { tone('sawtooth', 220, 900, 0.5, 1); env(0.35, 0.55); hiss(0.5, 2000, 1); break; }
      case 'perfect': { tone('square', 740, 1480, 0.3, 1); tone('sine', 110, 110, 0.12, 1); env(0.3, 0.4); break; }
      case 'hyper': { tone('square', 660, 1900, 0.45, 1); env(0.35, 0.55); hiss(0.4, 3000, 1); break; }
      case 'miss': tone('triangle', 300, 180, 0.18, 1); env(0.18, 0.2); break;
      case 'noNitro': tone('triangle', 240, 160, 0.12, 1); env(0.1, 0.14); break;
      case 'boostEnd': tone('triangle', 500, 250, 0.25, 1); env(0.15, 0.3); break;
      case 'go': { tone('sine', 880, 880, 0.5, 1); tone('sine', 1320, 1320, 0.5, 0.6); env(0.35, 0.6); break; }
      case 'finish': { [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.35, 1, i * 0.12)); env(0.3, 0.9); break; }
      case 'pickup': { tone('sine', 900 + (a[0] || 1) * 250, 1700 + (a[0] || 1) * 300, 0.18, 1); env(0.22, 0.22); break; }   // bigger bottle = bigger chime
      case 'superEnd': tone('triangle', 800, 300, 0.4, 1); env(0.2, 0.5); break;
      case 'drift': hiss(0.35, 900, 1); env(0.25, 0.35); break;                                   // tyre squeal burst
      case 'driftReward': { [0, 0.09, 0.18].forEach((w, i) => tone('sine', 700 + i * 300, 700 + i * 300, 0.16, 1, w)); env(0.25, 0.4); break; }
      case 'crowd': { hiss(1.6, 300, 1); tone('sawtooth', 180, 90, 1.6, 0.35); env(0.5, 1.8); break; }
      case 'gun': { hiss(0.2, 400, 1); tone('square', 120, 90, 0.25, 1); env(0.3, 0.3); break; }   // turret mounts
      case 'gunEnd': tone('square', 160, 80, 0.3, 1); env(0.2, 0.35); break;
      case 'shot': { hiss(0.07, 1500, 1); tone('square', 300, 120, 0.06, 1); env(0.4, 0.08); break; }
      case 'hit': { tone('square', 400, 200, 0.08, 1); hiss(0.08, 800, 1); env(0.35, 0.1); break; }
      case 'takedown': { tone('sine', 300, 150, 0.5, 1); tone('sine', 90, 60, 0.9, 1, 0.05); hiss(0.8, 120, 1); env(0.5, 1.1); break; }
      case 'explode': { tone('sine', 120, 38, 1.2, 1); hiss(1.4, 100, 1.4); tone('sawtooth', 220, 60, 0.9, 0.6); env(0.9, 1.5); break; }
      case 'repair': { [880, 1175, 1568].forEach((f, i) => tone('sine', f, f, 0.14, 1, i * 0.08)); env(0.2, 0.45); break; }
      case 'impact': hiss(0.25, 200, 1.2); tone('sine', 140, 60, 0.25, 1); env(0.5, 0.3); break;
      case 'wall': hiss(0.15, 500, 0.8); tone('square', 200, 110, 0.12, 0.6); env(0.3, 0.2); break;
      case 'land': hiss(0.2, 150, 0.7); env(0.35, 0.25); break;
      case 'bump': tone('sine', 200, 90, 0.12, 1); env(0.25, 0.15); break;
      case 'lap': { tone('sine', 987, 1319, 0.2, 1); env(0.25, 0.3); break; }
      case 'count': tone('sine', 660, 660, 0.16, 1); env(0.25, 0.2); break;                        // 3..2..1 (go = higher)
      case 'recover': hiss(0.25, 300, 0.6); env(0.2, 0.3); break;
      case 'trick': { [0, 0.1].forEach((w, i) => tone('triangle', 900 + i * 400, 1400 + i * 500, 0.15, 1, w)); env(0.3, 0.35); break; }
      case 'sloppy': tone('triangle', 420, 160, 0.3, 1); env(0.2, 0.35); break;
      default: break;
    }
  },

  // ------------------------------------------------------- internals
  _oscEngine() {                                  // fallback: stacked saws + throttle noise
    const g = ctx.createGain(); g.gain.value = 0.5; g.connect(engineBus);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800; lp.connect(g);
    const u = { rpm: { v: 0.12 }, load: { v: 0.3 } };
    const oscs = [];
    for (const [f, a] of [[1, 0.55], [2, 0.32], [3, 0.16]]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 70 * f;
      const og = ctx.createGain(); og.gain.value = a;
      o.connect(og); og.connect(lp); o.start(); oscs.push([o, f]);
    }
    const nzGain = ctx.createGain(); nzGain.gain.value = 0; nzGain.connect(lp);
    const upd = () => {
      const t = now();
      const hz = 45 + u.rpm.v * 420;                // "firing frequency" feel from idle to redline
      for (const [o, f] of oscs) o.frequency.setTargetAtTime(hz * f, t, 0.05);
      lp.frequency.setTargetAtTime(500 + u.load.v * 3200, t, 0.08);
      nzGain.gain.setTargetAtTime(0.02 + u.load.v * 0.12, t, 0.1);
      requestAnimationFrame(upd);
    };
    requestAnimationFrame(upd);
    const node = {};
    node.__u = u;
    node.connect = (dst) => { g.connect(dst); return g; };
    return node;
  },

  _crackle() {                                    // vinyl crackle bed (menus) + stadium ambience hook
    const len = Math.floor(ctx.sampleRate * 2), b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() < 0.0007 ? (Math.random() * 2 - 1) * (0.4 + Math.random() * 0.6) : 0;
    const src = ctx.createBufferSource(); src.buffer = b; src.loop = true;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(g); g.connect(musicBus); src.start();
    this._crackleGain = g;
  },

  _stopTracks() {
    clearInterval(this._seq);
    if (this._tracks) for (const t of this._tracks) { try { t.stop(); } catch (_) {} }
    this._tracks = null; music.on = false;
  },

  _startTracks(scene, key) {
    music.key = key; music.on = true;
    // an mp3 the player dropped in overrides the built-in song
    const custom = scene === 'menu' ? 'assets/music/menu.mp3' : 'assets/music/race.mp3';
    if (this._tryMp3(custom, scene)) return;
    this._seq = setInterval(() => this._stepMusic(), 60000 / (scene === 'menu' ? 100 : 126) / 4);
    this._beat = 0;
  },

  async _tryMp3(url, scene) {
    try {
      const r = await fetch(url); if (!r.ok) return false;
      const buf = await r.arrayBuffer();
      const src = ctx.createBufferSource(); src.buffer = await ctx.decodeAudioData(buf); src.loop = true;
      src.connect(musicBus); src.start(); this._tracks = [src];
      return true;
    } catch (_) { return false; }
  },

  // one 16th of the sequencer: bass + chord stabs + drums per station
  _stepMusic() {
    if (!music.on) return;
    const b = (this._beat = (this._beat + 1) % 16);
    const M = musicBus, t = now();
    const note = (h) => 440 * Math.pow(2, (h - 57) / 12);      // MIDI -> Hz
    const blip = (type, f, dur, gain, when = 0) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(gain, t + when); g.gain.exponentialRampToValueAtTime(0.001, t + when + dur);
      o.connect(g); g.connect(M); o.start(t + when); o.stop(t + when + dur + 0.03);
    };
    const hat = (when, gain = 1) => {
      const src = ctx.createBufferSource();
      if (!this._hatBuf) { const len = 2000, bb = ctx.createBuffer(1, len, ctx.sampleRate), dd = bb.getChannelData(0); for (let i = 0; i < len; i++) dd[i] = (Math.random() * 2 - 1) * (1 - i / len); this._hatBuf = bb; }
      src.buffer = this._hatBuf;
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
      const g = ctx.createGain(); g.gain.value = gain * 0.5;
      src.connect(f); f.connect(g); g.connect(M); src.start(t + when);
    };
    const kick = (when) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(160, t + when); o.frequency.exponentialRampToValueAtTime(42, t + when + 0.12);
      g.gain.setValueAtTime(0.9, t + when); g.gain.exponentialRampToValueAtTime(0.001, t + when + 0.25);
      o.connect(g); g.connect(M); o.start(t + when); o.stop(t + when + 0.3);
    };
    if (music.scene === 'menu') {
      // lo-fi: swung hat, Rhodes-ish chord stabs, sub bass on the downbeats
      if (b % 4 === 0) kick(0);
      if (b % 2 === 1) hat(b === 7 | b === 15 ? 0.03 : 0, 0.5);
      if (b === 0) blip('sine', note(38 - 12), 0.5, 0.5);                   // sub root
      const CH = music.flash ? [[57, 60, 64], [53, 57, 60]][b >= 8 ? 1 : 0] : [[57, 60, 64], [55, 59, 62]][b >= 8 ? 1 : 0];
      if (b === 0 || b === 6 || b === 11) for (const n of CH) blip('triangle', note(n), 0.4, 0.12);
      if (this._crackleGain) this._crackleGain.gain.value = 0.06;
    } else {
      this._crackleGain && (this._crackleGain.gain.value = 0);
      const st = music.station, boost = music.flash ? 1.35 : 1;
      if (st === 0) {                                                       // Overdrive: drift phonk
        if (b % 4 === 0) kick(0);
        if (b === 2 || b === 7 || b === 10 || b === 14) hat(0, 0.4);
        if (b % 4 === 2) blip('square', 620, 0.08, 0.3);                    // cowbell riff
        if (b % 8 === 0) { blip('sawtooth', note(33 - 12), 0.45, 0.6 * boost); }
        if (b % 8 === 5) blip('sawtooth', note(31 - 12), 0.4, 0.55 * boost);
      } else if (st === 1) {                                                // Midnight Pursuit: dark synthwave
        if (b % 4 === 0) kick(0);
        if (b % 2 === 0) hat(0, 0.3);
        if (b % 4 === 0) blip('sawtooth', note(28 - 12), 0.5, 0.5 * boost);
        if (b === 0 || b === 8) for (const n of [57, 62, 66]) blip('triangle', note(n), 0.5, 0.1);
      } else {                                                              // Street Heat: trap
        if (b === 0 || b === 6 || b === 10) kick(0);
        if (b % 4 === 2) hat(0, 0.5);
        if (b % 8 === 0) blip('sine', note(31 - 12), 0.6, 0.65 * boost);
        if (b === 4 || b === 12) for (const n of [61, 64, 68]) blip('triangle', note(n), 0.3, 0.09);
      }
    }
  },

  // per-frame tyre/wind foley the engine sim asks for (v: {drift, speed, offRoad, brake})
  foley(v) {
    if (!ctx || !v) return;
    // a quiet hiss whose pitch follows speed: wind + gravel
    const t = now();
    if (!this._foley) {
      const g = ctx.createGain(); g.gain.value = 0;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.6;
      const src = ctx.createBufferSource();
      const len = ctx.sampleRate, b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
      let last = 0; for (let i = 0; i < len; i++) { last = last * 0.94 + (Math.random() * 2 - 1) * 0.06; d[i] = last; }
      src.buffer = b; src.loop = true; src.connect(f); f.connect(g); g.connect(engineBus); src.start();
      this._foley = { g, f };
    }
    const w = this._foley;
    const loud = clamp((v.speed || 0) / 60, 0, 1) * 0.16 + (v.drift ? 0.35 : 0) + (v.offRoad ? 0.4 : 0);
    w.g.gain.setTargetAtTime(loud * 0.4, t, 0.1);
    w.f.frequency.setTargetAtTime(v.drift ? 900 : v.offRoad ? 500 : 300 + (v.speed || 0) * 12, t, 0.15);
  },
};
