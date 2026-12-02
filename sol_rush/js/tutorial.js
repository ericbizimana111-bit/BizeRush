// tutorial.js -- first-launch interactive tutorial. Each step shows the keys /
// controller buttons for the device you're using and waits until you actually
// do it (steer both ways, hold gas, brake, drift, nitro, pause). Pickups is an
// info card. main.js forwards driving actions + analog values while it's open.
const $ = (id) => document.getElementById(id);
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const key = (t, lit) => `<span class="key${lit ? ' lit' : ''}">${escapeHtml(t)}</span>`;
const btn = (t, lit) => `<span class="key pad${lit ? ' lit' : ''}">${escapeHtml(t)}</span>`;

// kind: 'steer' (both directions), 'hold' (hold for `need` s), 'press' (one tap), 'info'
const STEPS = [
  { id: 'steer', kind: 'steer', title: 'STEER', text: 'A small input is a gentle turn, a full input is full lock (a controller stick is fully analog). Try both directions.' },
  { id: 'gas', kind: 'hold', need: 1, act: 'gas', title: 'ACCELERATE', text: 'Hold to accelerate. The harder you squeeze the trigger, the more power.' },
  { id: 'brake', kind: 'hold', need: 0.6, act: 'brake', title: 'BRAKE', text: 'Brake before a corner, not in it. Hold longer to reverse.' },
  { id: 'drift', kind: 'press', act: 'drift', title: 'DRIFT', text: 'While turning at speed, tap DRIFT to slide. Longer, faster, cleaner drifts charge NITRO (capped per drift, bonus on a clean exit).' },
  { id: 'nitro', kind: 'press', act: 'nitro', title: 'NITRO', text: 'Fire NITRO for a big push. Tap again just as the ring closes for PERFECT → HYPER boost. The meter shows how much is left.' },
  { id: 'pickups', kind: 'info', title: 'PICKUPS', text: 'Drive through bottles to refill nitro. The purple bolt is rare: a 5-second SPECIAL SPEED BOOST.' },
  { id: 'pause', kind: 'press', act: 'pause', title: 'PAUSE', text: 'Pause any time to restart or quit. A stuck car is put back on the road automatically (or press reset).' },
];

export class Tutorial {
  // deps: { labels(): pad labels, keys(): keyboard labels, device(): 'kb' | 'pad' | 'touch', twin(): bool, onDone(completed) }
  constructor(deps) {
    this.deps = deps; this.active = false;
    $('tSkip').onclick = () => this.close(false);
    $('tNext').onclick = () => this.next();
  }
  open() {
    this.active = true; this.i = 0; this._enter();
    $('tutorial').classList.add('show');
  }
  close(completed) {
    if (!this.active) return;
    this.active = false; clearTimeout(this.t);
    $('tutorial').classList.remove('show');
    this.deps.onDone(completed);
  }
  next() {
    if (!this.active) return;
    if (this.i >= STEPS.length - 1) { this.close(true); return; }
    this.i++; this._enter();
  }
  get step() { return STEPS[this.i]; }
  _enter() {
    clearTimeout(this.t);
    this.prog = 0; this.l = false; this.r = false; this.done = false; this.lit = null;
    $('tSteps').innerHTML = STEPS.map((s, k) => `<i class="${k < this.i ? 'done' : k === this.i ? 'on' : ''}"></i>`).join('');
    $('tTitle').textContent = this.step.title;
    $('tText').textContent = this.step.text;
    $('tNext').textContent = this.i === STEPS.length - 1 ? 'START RACING' : this.step.kind === 'info' ? 'NEXT' : 'SKIP STEP';
    this._render(); this._progress();
  }
  // the glyphs for this step on the current device
  _render() {
    const s = this.step, dev = this.deps.device(), L = this.deps.labels(), K = this.deps.keys ? this.deps.keys() : {}, twin = this.deps.twin(), lit = this.lit;
    this.dev = dev;
    const pad = dev === 'pad', touch = dev === 'touch';
    const mapped = (action, active = lit) => (K[action] || []).map((code) => key(code, active)).join('<span class="or">OR</span>');
    let h = '';
    switch (s.id) {
      case 'steer':
        h = pad ? `<span class="arrow">←</span><div class="tcol">${btn(twin ? 'L' : 'LS', lit)}<span>${twin ? 'LEFT STICK' : 'LEFT STICK'}</span></div><span class="arrow">→</span>`
          : touch ? `${key('◀')}${key('▶')}` : `${mapped('left', this.l)}<span class="or">AND</span>${mapped('right', this.r)}`;
        h += `<div style="flex-basis:100%"><div class="steerbar"><b id="tSteer"></b></div></div>`;
        break;
      case 'gas': h = pad ? `<div class="tcol">${btn(L.RT, lit)}<span>${twin ? 'RIGHT STICK UP' : 'RIGHT TRIGGER'}</span></div>` : touch ? `<span class="or">GAS IS AUTOMATIC ON TOUCH</span>` : mapped('throttle'); break;
      case 'brake': h = pad ? `<div class="tcol">${btn(L.LT, lit)}<span>${twin ? 'RIGHT STICK DOWN' : 'LEFT TRIGGER'}</span></div>` : touch ? key('BRAKE', lit) : mapped('brake'); break;
      case 'drift': h = pad ? `<div class="tcol">${btn(L.X, lit)}<span>DRIFT</span></div><span class="or">OR</span><div class="tcol">${btn(L.LB, lit)}<span>&nbsp;</span></div>` : touch ? `${key('TAP BRAKE WHILE TURNING', lit)}` : `${mapped('drift')}<span class="or">WHILE TURNING</span>`; break;
      case 'nitro': h = pad ? `<div class="tcol">${btn(L.A, lit)}<span>NITRO</span></div><span class="or">OR</span><div class="tcol">${btn(L.RB, lit)}<span>&nbsp;</span></div>` : touch ? key('NITRO', lit) : mapped('nitro'); break;
      case 'pickups':
        h = `<div class="bottles"><div style="color:#ff3344"><i></i><span>RED +10%</span></div><div style="color:#ffc81e"><i></i><span>YELLOW +25%</span></div><div style="color:#2dff6a"><i></i><span>GREEN +50%</span></div><div style="color:#c070ff"><i style="width:26px;clip-path:polygon(55% 0,10% 55%,45% 55%,30% 100%,90% 42%,55% 42%)"></i><span>SPECIAL BOOST</span></div></div>`;
        break;
      case 'pause': h = pad ? `<div class="tcol">${btn(L.START, lit)}<span>PAUSE</span></div>` : touch ? key('❚❚', lit) : `${mapped('pause')}<span class="or">OR</span>${key('ESC', lit)}`; break;
    }
    $('tVis').innerHTML = h;
    const hint = { steer: 'Try it: steer left and right', gas: 'Try it: hold to accelerate', brake: 'Try it: hold to brake', drift: 'Try it: press DRIFT', nitro: 'Try it: press NITRO', pause: 'Try it: press PAUSE', pickups: '' }[s.id];
    $('tHint').textContent = this.done ? '✓ GREAT!' : touch && s.kind !== 'info' ? 'Tap NEXT to continue' : hint;
  }
  _progress() { $('tProg').style.width = (this.step.kind === 'info' ? 100 : this.prog * 100) + '%'; }
  _complete() {
    if (this.done) return;
    this.done = true; this.prog = 1; this._progress(); this._render();
    this.deps.onStep && this.deps.onStep();
    this.t = setTimeout(() => this.next(), 750);
  }
  // a driving action from keyboard / controller (down edges only)
  action(a) {
    if (!this.active || this.done) return;
    const s = this.step;
    if (s.kind === 'info') { if (a === 'nitro' || a === 'confirm' || a === 'pause') this.next(); return; }
    if (s.kind === 'press' && a === s.act) { this.lit = true; this._complete(); }
  }
  // every frame: analog state {steer -1..1, gas 0..1, brake 0..1}
  update(dt, v) {
    if (!this.active) return;
    if (this.deps.device() !== this.dev) this._render();
    const s = this.step;
    if (s.id === 'steer') {
      const b = $('tSteer'); if (b) b.style.left = (50 + v.steer * 48) + '%';
      if (this.done) return;
      if (v.steer < -0.5 && !this.l) { this.l = true; this._render(); }
      if (v.steer > 0.5 && !this.r) { this.r = true; this._render(); }
      this.prog = (this.l ? 0.5 : 0) + (this.r ? 0.5 : 0); this._progress();
      if (this.l && this.r) this._complete();
    } else if (s.kind === 'hold' && !this.done) {
      const amt = s.act === 'gas' ? v.gas : v.brake, on = amt > 0.3;
      if (on !== !!this.lit) { this.lit = on; this._render(); }
      if (on) { this.prog = Math.min(1, this.prog + (dt * amt) / s.need); this._progress(); if (this.prog >= 1) this._complete(); }
    }
  }
}
