// serialpad.js -- home-made USB joysticks that talk over a serial (COM) port,
// e.g. an Arduino Uno with two thumbstick modules. Those don't show up as game
// controllers, so we read them with Web Serial (Chrome / Edge): find the baud
// rate, pull the numbers out of every text line the board prints, and map them
// to two sticks + two stick-clicks through a one-time calibration (the player
// pushes each stick when asked, so any wiring / print format works).
// The result is exposed as a Gamepad-shaped object (mapping 'twin') that
// gamepad.js polls exactly like a real controller.
const BAUDS = [115200, 9600, 57600, 38400, 19200, 250000, 31250];
const STALE_MS = 350;          // no line for this long: report the sticks centred (never leave a stale steer / gas applied)
const LOST_MS = 2500;          // no line for this long while live: the board hung or reset -> reopen the port
const KEY = 'solRush.serialPad.v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class SerialPad {
  constructor(key = KEY) {
    this.key = key;
    this.supported = !!(navigator.serial && window.isSecureContext);
    this.port = null; this.reader = null; this.loopP = null; this.closing = false;
    this.state = 'off';               // off | probing | live | nodata | busy
    this.calibrating = false;
    this.v = []; this.same = 0; this.nf = 0; this.lines = 0; this.lastLine = ''; this.lastT = 0; this.odd = 0; this.retries = 0;
    this.btnOn = [false, false];
    this.name = 'USB Joystick';
    this.cfg = null;
    try { this.cfg = JSON.parse(localStorage.getItem(key)) || null; } catch (_) {}
    this.onStatus = () => {};         // (state) whenever state changes
    this._gp = { id: 'USB Joystick (serial)', index: 8, connected: true, mapping: 'twin', timestamp: 0,
      axes: [0, 0, 0, 0], buttons: [{ pressed: false, value: 0 }, { pressed: false, value: 0 }] };
    this._listen();
    // watchdog: a live joystick that stops talking gets its port reopened
    setInterval(() => {
      if (this.state === 'live' && !this.calibrating && performance.now() - this.lastT > LOST_MS) this._reopen('stalled');
    }, 500);
  }
  _listen() {
    if (!this.supported) return;
    navigator.serial.addEventListener('connect', (e) => { if (!this.port) this.open(e.target); });
    navigator.serial.addEventListener('disconnect', (e) => { if (e.target === this.port) { this.unplugged = true; this._lost(); } });
  }
  get live() { return this.state === 'live'; }
  get calibrated() { return !!(this.cfg && this.cfg.map); }
  _save() { try { localStorage.setItem(this.key, JSON.stringify(this.cfg)); } catch (_) {} }
  _set(s) { this.state = s; this.onStatus(s); }

  // ports the player allowed before reconnect by themselves (no prompt): the one
  // used last time first (same USB ids), then any other until one sends data
  async autoConnect() {
    if (!this.supported || this.port) return;
    try {
      const ps = await navigator.serial.getPorts(), c = this.cfg || {};
      const same = (p) => { const i = p.getInfo ? p.getInfo() : {}; return c.vid != null && i.usbVendorId === c.vid && i.usbProductId === c.pid; };
      ps.sort((a, b) => same(b) - same(a));
      for (const p of ps) { if (this.port) break; if (await this.open(p)) break; }
    } catch (_) {}
  }
  // needs a click / key press (browser rule): shows Chrome's port picker
  async request() {
    if (!this.supported) return false;
    const p = await navigator.serial.requestPort();
    return this.open(p);
  }

  async open(port) {
    if (this.port) return false;
    this.port = port;
    const info = port.getInfo ? port.getInfo() : {};
    this.name = [0x2341, 0x2a03, 0x1a86, 0x10c4, 0x0403].includes(info.usbVendorId) ? 'Arduino USB Joystick' : 'USB Joystick';
    this._gp.id = this.name + ' (serial)';
    this._set('probing');
    const order = [...new Set([this.cfg && this.cfg.baud, ...BAUDS].filter(Boolean))];
    for (const baud of order) {
      if (this.port !== port) return false;
      try { await port.open({ baudRate: baud }); }
      catch (e) { this.port = null; this._set(/already open|in use|Failed to open/i.test(e.message) ? 'busy' : 'off'); return false; }
      this.same = 0; this.nf = 0; this.lines = 0;
      this.loopP = this._loop(port);
      // an Uno reboots when the port opens (~1.5 s) before its sketch prints anything
      const t0 = performance.now();
      while (performance.now() - t0 < 3000 && this.same < 4 && this.port === port) await sleep(50);
      if (this.same >= 4) { this.cfg = Object.assign({}, this.cfg, { baud, vid: info.usbVendorId, pid: info.usbProductId }); this._save(); this.retries = 0; this.unplugged = false; this._set('live'); return true; }
      await this._close(port);
    }
    if (this.port === port) { this.port = null; this._set('nodata'); }
    return false;
  }
  async _close(port) {
    this.closing = true;
    try { if (this.reader) await this.reader.cancel(); } catch (_) {}
    try { await this.loopP; } catch (_) {}
    try { await port.close(); } catch (_) {}
    this.closing = false;
  }
  async disconnect() { const p = this.port; if (!p) return; this.port = null; await this._close(p); this._set('off'); }
  _lost() {
    if (!this.port) return;
    const p = this.port; this.port = null; this.reader = null; this._set('off');
    // a read error / hung board (not an unplug): close it properly and try again a few times
    if (!this.unplugged && this.retries < 5) { this.retries++; setTimeout(async () => { try { await p.close(); } catch (_) {} if (!this.port) this.open(p); }, 600 * this.retries); }
  }
  async _reopen(why) {
    const p = this.port; if (!p) return;
    this.port = null; this._set(why || 'off');
    await this._close(p);
    if (this.retries++ < 5) setTimeout(() => { if (!this.port) this.open(p); }, 400);
  }

  async _loop(port) {
    const dec = new TextDecoder(); let buf = '';
    while (port.readable && this.port === port && !this.closing) {
      const reader = port.readable.getReader(); this.reader = reader;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          // lines may end in \n, \r\n or a bare \r (depends on the sketch)
          let i;
          while ((i = buf.search(/[\r\n]/)) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l) this._line(l); }
          if (buf.length > 2048) buf = '';
        }
      } catch (_) { /* framing / break errors are recoverable: get a new reader */ }
      finally { try { reader.releaseLock(); } catch (_) {} }
    }
    if (!this.closing && this.port === port) this._lost();     // unplugged
  }
  _line(s) {
    s = s.replace(/\r/g, '');
    if (s.includes('�')) { this.same = 0; return; }       // wrong baud rate -> garbage
    // numbers not glued to a letter ("X1:512" -> 512), so labels don't count as data
    const m = s.match(/(?<![\w.])-?\d+(?:\.\d+)?/g);
    if (!m || m.length < 2) return;
    const nums = m.map(Number);
    if (this.state === 'live' && this.nf && nums.length !== this.nf) {
      // a truncated / garbled line while driving: drop it (don't flick the sticks to 0), unless
      // the new field count keeps coming (the sketch was changed)
      if (++this.odd < 12) return;
      this._auto = null;
    }
    this.odd = 0;
    if (nums.length === this.nf) this.same++; else { this.nf = nums.length; this.same = 0; }
    this.v = nums; this.lines++; this.lastLine = s; this.lastT = performance.now();
  }

  // ---- Gamepad-shaped view for gamepad.js
  get gamepad() {
    if (this.state !== 'live') return null;
    const g = this._gp, v = this.v, now = performance.now();
    // stale data (board stopped sending): centre everything rather than hold the last values
    const M = this.calibrating || now - this.lastT > STALE_MS ? null : (this.cfg && this.cfg.map) || this._autoMap();
    g.timestamp = now;
    const ax = (a) => (a && v[a.i] != null ? clamp(a.sign * (v[a.i] - a.c) / a.span, -1, 1) : 0);
    // stick-clicks with hysteresis: press past the threshold, release under 60 % of it (no chatter)
    const bt = (b, k) => { if (!b || v[b.i] == null) return (this.btnOn[k] = false); const d = Math.abs(v[b.i] - b.rest); return (this.btnOn[k] = this.btnOn[k] ? d > b.th * 0.6 : d > b.th); };
    g.axes[0] = M ? ax(M.lx) : 0; g.axes[1] = M ? ax(M.ly) : 0; g.axes[2] = M ? ax(M.rx) : 0; g.axes[3] = M ? ax(M.ry) : 0;
    for (let i = 0; i < 2; i++) { const p = M ? bt(M[i ? 'b2' : 'b1'], i) : (this.btnOn[i] = false); g.buttons[i].pressed = p; g.buttons[i].value = p ? 1 : 0; }
    return g;
  }
  // before calibration: guess "lx,ly,rx,ry,button,button" (the most common sketch)
  _autoMap() {
    if (this._auto && this._auto.n === this.v.length) return this._auto.map;
    const v = this.v, an = [], bi = [];
    v.forEach((x, i) => (x === 0 || x === 1 ? bi : an).push(i));
    const sc = Math.max(...an.map((i) => v[i]), 0) > 1100 ? 2048 : 512;
    const A = (k, sign) => (an[k] != null ? { i: an[k], c: v[an[k]], sign, span: sc * 0.9 } : null);
    const B = (k) => (bi[k] != null ? { i: bi[k], rest: v[bi[k]], th: 0.5 } : null);
    const map = { lx: A(0, 1), ly: A(1, 1), rx: A(2, 1), ry: A(3, 1), b1: B(0), b2: B(1) };
    this._auto = { n: v.length, map };
    return map;
  }

  // ---- guided calibration. show(text, stepIndex, stepCount) updates the UI.
  cancelCal() { this._calStop = 'cancel'; }
  skipStep() { this._calStop = 'skip'; }
  async calibrate(show) {
    if (!this.live) return false;
    this.calibrating = true; this._calStop = null;
    const STEPS = [['lx', 'Push the LEFT stick all the way RIGHT', 1], ['ly', 'Push the LEFT stick all the way UP', -1],
      ['rx', 'Push the RIGHT stick all the way RIGHT', 1], ['ry', 'Push the RIGHT stick all the way UP', -1],
      ['b1', 'CLICK the LEFT stick (press it down) and hold', 0], ['b2', 'CLICK the RIGHT stick (press it down) and hold', 0]];
    const N = STEPS.length + 1;
    try {
      // rest pose: mean + noise per field (unused analog pins float and jitter)
      show('Let go of both sticks…', 0, N); await sleep(700);
      const rest = await this._sample(900);
      const n = rest.mean.length, scale = Math.max(...rest.mean) > 1100 ? 2048 : 512;
      const map = {}, used = new Set();
      for (let s = 0; s < STEPS.length; s++) {
        const [key, text, dir] = STEPS[s];
        show(text, s + 1, N);
        const isBtn = dir === 0;
        const min = isBtn ? 0.5 : scale * 0.3;
        let hit = null, since = 0, peak = 0;
        this._calStop = this._calStop === 'cancel' ? 'cancel' : null;
        while (!this._calStop) {
          await sleep(25);
          let best = -1, bd = 0;
          for (let i = 0; i < n; i++) {
            if (used.has(i) || this.v[i] == null) continue;
            const d = Math.abs(this.v[i] - rest.mean[i]);
            if (d > Math.max(min, rest.noise[i] * 3 + 0.5) && d > bd) { bd = d; best = i; }
          }
          if (best < 0) { hit = null; since = 0; peak = 0; continue; }
          if (!hit || hit.i !== best) { hit = { i: best }; since = performance.now(); peak = 0; }
          const d = this.v[best] - rest.mean[best];
          if (Math.abs(d) > Math.abs(peak)) peak = d;
          if (performance.now() - since > 350) break;
        }
        if (this._calStop === 'cancel') return false;
        if (this._calStop === 'skip' || !hit) { this._calStop = null; continue; }
        used.add(hit.i);
        map[key] = isBtn ? { i: hit.i, rest: rest.mean[hit.i], th: Math.abs(peak) / 2 }
          : { i: hit.i, c: rest.mean[hit.i], sign: dir * Math.sign(peak), span: Math.max(40, Math.abs(peak) * 0.92) };
        show('Good! Now let go…', s + 1, N);
        const t0 = performance.now();                    // wait for the stick / button to return
        while (!this._calStop && performance.now() - t0 < 4000 && Math.abs(this.v[hit.i] - rest.mean[hit.i]) > Math.max(min * 0.5, rest.noise[hit.i] * 3 + 0.5)) await sleep(25);
        await sleep(250);
        if (this._calStop === 'cancel') return false;
        this._calStop = null;
      }
      this.cfg = Object.assign({}, this.cfg, { map, fields: n }); this._save();
      show('Done — your joystick is ready!', N, N);
      return true;
    } finally { this.calibrating = false; }
  }
  async _sample(ms) {
    const acc = [], mn = [], mx = [], t0 = performance.now(); let k = 0;
    while (performance.now() - t0 < ms) {
      this.v.forEach((x, i) => { acc[i] = (acc[i] || 0) + x; mn[i] = Math.min(mn[i] ?? x, x); mx[i] = Math.max(mx[i] ?? x, x); });
      k++; await sleep(20);
    }
    return { mean: acc.map((a) => a / Math.max(1, k)), noise: mx.map((x, i) => x - mn[i]) };
  }
}
