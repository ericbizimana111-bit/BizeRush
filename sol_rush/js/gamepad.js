// gamepad.js -- controller support via the browser Gamepad API. Device layer
// only: detects pads (hot-plug), picks which one drives the player, reads
// sticks with a radial dead zone, triggers as analog 0..1, and turns buttons,
// D-pad / hat and stick flicks into edge-triggered named buttons (directions
// auto-repeat for menus). main.js maps those names to the same actions the
// keyboard and touch buttons use, and reads steer / throttle / brake / rx / ry.
//
// Button names follow the W3C "standard" layout (Xbox positions):
//   A B X Y  LB RB  LT RT  BACK START  LS RS  UP DOWN LEFT RIGHT
// plus virtual LS_UP / LS_DOWN / LS_LEFT / LS_RIGHT for the left stick.
const NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'BACK', 'START', 'LS', 'RS', 'UP', 'DOWN', 'LEFT', 'RIGHT'];
const DIRS = new Set(['UP', 'DOWN', 'LEFT', 'RIGHT', 'LS_UP', 'LS_DOWN', 'LS_LEFT', 'LS_RIGHT']);
const REPEAT_DELAY = 0.38, REPEAT_RATE = 0.12;
const ON = 0.55, OFF = 0.35;                               // hysteresis for digital stick / trigger edges
const MISSING_POLLS = 15;                                  // ~120 ms: a pad that vanishes for a moment (driver hiccup) is not "disconnected"

const LABELS = {
  xbox: { A: 'A', B: 'B', X: 'X', Y: 'Y', LB: 'LB', RB: 'RB', LT: 'LT', RT: 'RT', START: '☰', BACK: '⧉', RS: 'RS' },
  ps: { A: '✕', B: '○', X: '□', Y: '△', LB: 'L1', RB: 'R1', LT: 'L2', RT: 'R2', START: 'OPTIONS', BACK: 'SHARE', RS: 'R3' },
  nin: { A: 'B', B: 'A', X: 'Y', Y: 'X', LB: 'L', RB: 'R', LT: 'ZL', RT: 'ZR', START: '+', BACK: '−', RS: 'RS' },
  twin: { A: 'R-CLICK', B: 'R-STICK ←', X: 'L-CLICK', Y: 'R-STICK →', LB: 'L-CLICK', RB: 'R-CLICK', LT: 'R-STICK ↓', RT: 'R-STICK ↑', START: 'BOTH CLICKS', BACK: 'BOTH CLICKS', RS: 'R-STICK ←' },
};
// "twin" = two thumbsticks + two stick-clicks and nothing else (DIY Arduino
// joysticks, or tiny HID pads). Remapped so every action is still reachable:
//   L stick: steer / menu move (and up = gas, down = brake)
//   R stick: up = gas (RT), down = brake (LT), right = camera (Y), left = look back / menu back (B)
//   L click = X (select / drift)   R click = A (select / nitro)   both clicks = START (pause)
const isTwin = (gp) => gp.mapping === 'twin' || (gp.mapping !== 'standard' && gp.buttons.length <= 4 && gp.axes.length >= 4);

function niceName(id) {
  let s = String(id || '').replace(/\(.*?\)/g, '').replace(/Vendor:.*$/i, '').replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '').trim();
  return s.length > 2 ? s.slice(0, 36) : 'Gamepad';
}
function family(id) {
  const s = String(id).toLowerCase();
  if (/xbox|xinput|045e/.test(s)) return 'xbox';
  if (/054c|playstation|dualshock|dualsense|wireless controller/.test(s)) return 'ps';
  if (/057e|nintendo|pro controller|joy-con/.test(s)) return 'nin';
  return 'xbox';
}
// radial dead zone, rescaled so output still spans 0..1 outside the zone
function radial(x, y, dz) {
  const m = Math.hypot(x, y);
  if (m < dz) return [0, 0];
  const k = Math.min(1, (m - dz) / (1 - dz)) / m;
  return [x * k, y * k];
}
const axial = (v, dz) => (Math.abs(v) < dz ? 0 : Math.sign(v) * Math.min(1, (Math.abs(v) - dz) / (1 - dz)));

export class Gamepads {
  constructor() {
    this.supported = typeof navigator.getGamepads === 'function';
    this.known = new Map();          // index -> { id, prev: {name: bool}, rep: {name: seconds held} }
    this.index = null;               // pad that controls the player
    this.deadzone = 0.15;
    this.rumbleOn = true;
    this.steer = 0; this.throttle = 0; this.brake = 0; this.rx = 0; this.ry = 0;
    this.activity = false;           // set when the player pad is used; main.js reads and clears it
    this.onButton = () => {};        // (name, down, repeat)
    this.onConnect = () => {};       // (name, becamePlayer)
    this.onDisconnect = () => {};    // (name, wasPlayer)
    this.onSwitch = () => {};        // (name) another pad took over
    this.allowSwitch = () => true;
    this.extra = [];
    if (!this.supported) return;
    addEventListener('gamepadconnected', (e) => this._add(e.gamepad));
    addEventListener('gamepaddisconnected', (e) => this._remove(e.gamepad.index));
    // poll on a ~120 Hz timer rather than per rendered frame, so quick taps are
    // never missed when the frame rate drops (slow GPU, heavy scene)
    this._t = performance.now();
    setInterval(() => { const n = performance.now(); this.poll(Math.min(0.1, (n - this._t) / 1000)); this._t = n; }, 8);
  }
  get connected() { return this.index != null; }
  get count() { return this.known.size; }
  get name() { const k = this.known.get(this.index); return k ? niceName(k.id) : ''; }
  get labels() { const k = this.known.get(this.index); return LABELS[k ? k.fam : 'xbox']; }
  get twin() { const k = this.known.get(this.index); return !!k && k.fam === 'twin'; }

  // browser controllers + extra sources (serialpad.js) that expose a Gamepad-shaped .gamepad
  _pads() {
    let l = [];
    try { l = [...(navigator.getGamepads() || [])]; } catch (_) {}
    for (const x of this.extra) { const g = x.gamepad; if (g) l.push(g); }
    return l;
  }
  _add(gp) {
    if (!gp || this.known.has(gp.index)) return;
    const trig = [];
    if (gp.mapping !== 'standard' && !isTwin(gp)) gp.axes.forEach((v, i) => { if (Math.abs(v) > 0.9 && i >= 2) trig.push({ i, rest: Math.sign(v) }); });
    this.known.set(gp.index, { id: gp.id, fam: isTwin(gp) ? 'twin' : family(gp.id), prev: {}, rep: {}, miss: 0, trig });
    this.known.get(gp.index).prev = this._read(gp).btn;
    const first = this.index == null;
    if (first) this.index = gp.index;
    this.onConnect(niceName(gp.id), first);
  }
  _remove(i) {
    const k = this.known.get(i); if (!k) return;
    this.known.delete(i);
    const was = this.index === i;
    if (was) {
      this.index = this.known.size ? this.known.keys().next().value : null;
      this.steer = this.throttle = this.brake = this.rx = this.ry = 0; this.activity = false;
      for (const n in k.prev) if (k.prev[n]) this.onButton(n, false, false);   // release anything held
    }
    this.onDisconnect(niceName(k.id), was);
  }
  _take(i) {
    const old = this.known.get(this.index);
    if (old) for (const n in old.prev) if (old.prev[n]) this.onButton(n, false, false);
    this.index = i; this.onSwitch(this.name);
  }

  // raw pad -> { btn: {name: bool}, lx, ly, rx, ry, lt, rt }
  _read(gp) {
    const b = gp.buttons, ax = gp.axes, std = gp.mapping === 'standard', k = this.known.get(gp.index);
    const val = (i) => (b[i] ? (typeof b[i] === 'object' ? b[i].value : b[i]) : 0);
    const pr = (i) => !!(b[i] && (typeof b[i] === 'object' ? b[i].pressed || b[i].value > 0.5 : b[i] > 0.5));
    const btn = {};
    NAMES.forEach((n, i) => (btn[n] = pr(i)));
    let lx = ax[0] || 0, ly = ax[1] || 0, rx = ax[2] || 0, ry = ax[3] || 0;
    let tl = 0, tr = 0;
    if (!std) {
      // generic DirectInput pads / joysticks: right stick is often on Z/Rz, the hat on axis 9
      if (ax.length > 5) ry = ax[5];
      // triggers reported as axes that rest at -1 (or +1): 0..1, and not a stick
      if (k && k.trig.length) {
        const val = (t) => Math.max(0, Math.min(1, ((ax[t.i] || 0) - t.rest) / (-2 * t.rest)));
        const T = k.trig; tl = val(T[0]); if (T[1]) tr = val(T[1]);
        const used = new Set(T.map((t) => t.i));
        const free = []; for (let i = 2; i < Math.min(ax.length, 6); i++) if (!used.has(i)) free.push(i);
        rx = free[0] != null ? ax[free[0]] : 0; ry = free[1] != null ? ax[free[1]] : 0;
      }
      const h = ax.length > 9 ? ax[9] : null;
      if (h != null && h >= -1.01 && h <= 1.01) {
        const k = Math.round((h + 1) * 3.5) % 8;             // 0 up, clockwise in 45° steps
        btn.UP ||= k === 7 || k <= 1; btn.RIGHT ||= k >= 1 && k <= 3; btn.DOWN ||= k >= 3 && k <= 5; btn.LEFT ||= k >= 5 && k <= 7;
      }
    }
    if (isTwin(gp)) {
      const c0 = pr(0), c1 = pr(1), both = c0 && c1;
      for (const n of NAMES) btn[n] = false;
      btn.X = c0 && !both; btn.A = c1 && !both; btn.START = both;          // L click = X (drift), R click = A (nitro)
      btn.Y = rx > 0.6; btn.B = rx < -0.6;
      const r = axial(ry, this.deadzone);
      return { btn, lx, ly, rx: 0, ry: 0, lt: Math.max(0, r), rt: Math.max(0, -r) };
    }
    const lt = Math.max(axial(val(6), 0.06), axial(tl, 0.06)), rt = Math.max(axial(val(7), 0.06), axial(tr, 0.06));
    return { btn, lx, ly, rx, ry, lt, rt };
  }

  poll(dt) {
    if (!this.supported) return;
    const pads = this._pads(), seen = this._seen || (this._seen = new Set());
    seen.clear();
    for (const gp of pads) if (gp && gp.connected !== false) { seen.add(gp.index); if (!this.known.has(gp.index)) this._add(gp); }
    // only drop a pad that has been gone for several polls (the explicit
    // gamepaddisconnected event still removes it at once)
    for (const [i, k] of this.known) { if (seen.has(i)) k.miss = 0; else if (++k.miss >= MISSING_POLLS) this._remove(i); }
    if (this.index == null) return;

    for (const gp of pads) {
      if (!gp || !this.known.has(gp.index)) continue;
      const k = this.known.get(gp.index), s = this._read(gp);
      const dz = this.deadzone;
      const [lx, ly] = radial(s.lx, s.ly, dz);
      // virtual stick directions with hysteresis so a stick resting near the edge doesn't chatter
      const was = k.prev, st = s.btn;
      st.LS_LEFT = lx < -(was.LS_LEFT ? OFF : ON); st.LS_RIGHT = lx > (was.LS_RIGHT ? OFF : ON);
      st.LS_UP = ly < -(was.LS_UP ? OFF : ON); st.LS_DOWN = ly > (was.LS_DOWN ? OFF : ON);
      st.LT = s.lt > (was.LT ? 0.3 : 0.5); st.RT = s.rt > (was.RT ? 0.3 : 0.5);

      if (gp.index !== this.index) {
        // a second pad takes over by pressing A or START (only where main.js allows it)
        if (((st.A && !was.A) || (st.START && !was.START)) && this.allowSwitch()) { k.prev = st; this._take(gp.index); return; }
        k.prev = st; continue;
      }

      const [rx, ry] = radial(s.rx, s.ry, dz);
      this.steer = Math.sign(lx) * Math.pow(Math.abs(lx), 1.25);    // gentle curve: finer control near centre
      const up = axial(-ly, 0.3), dn = axial(ly, 0.3);                // stick Y needs a clear push (no brake while steering)
      this.throttle = Math.max(s.rt, up > 0 ? up : 0);
      this.brake = Math.max(s.lt, dn > 0 ? dn : 0);
      this.rx = rx; this.ry = ry;

      for (const n in st) {
        if (st[n] !== !!was[n]) { k.rep[n] = 0; this.onButton(n, st[n], false); this.activity = true; }
        else if (st[n] && DIRS.has(n)) {
          const t0 = k.rep[n] || 0, t1 = t0 + dt;
          k.rep[n] = t1;
          if (t1 >= REPEAT_DELAY && Math.floor((t1 - REPEAT_DELAY) / REPEAT_RATE) !== Math.floor((t0 - REPEAT_DELAY) / REPEAT_RATE)) this.onButton(n, true, true);
        }
      }
      k.prev = st;
      if (Math.abs(lx) + Math.abs(ly) + Math.abs(rx) + Math.abs(ry) > 0.25 || s.lt + s.rt > 0.1) this.activity = true;
    }
  }

  // dual-motor rumble on the player pad (Chrome / Edge: vibrationActuator; Firefox: hapticActuators)
  rumble(strong, weak, ms) {
    if (!this.rumbleOn || this.index == null) return;
    // find the player's pad by its index (array position != index once pads come and go, or for the USB joystick)
    let gp = null; for (const g of this._pads()) if (g && g.index === this.index) { gp = g; break; }
    if (!gp) return;
    try {
      const va = gp.vibrationActuator;
      if (va && va.playEffect) {
        if (ms <= 0) { if (va.reset) va.reset().catch(() => {}); return; }
        va.playEffect('dual-rumble', { startDelay: 0, duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) }).catch(() => {});
      } else if (gp.hapticActuators && gp.hapticActuators[0] && ms > 0) gp.hapticActuators[0].pulse(Math.min(1, Math.max(strong, weak)), ms);
    } catch (_) {}
  }
}
