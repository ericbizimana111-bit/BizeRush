// menunav.js -- spatial focus navigation for the DOM menus, so a controller
// (or the arrow keys) can drive every screen. Directions move the highlight to
// the nearest visible, enabled button that way on screen; confirm clicks it,
// which runs exactly the same handler as a mouse / touch click.
const usable = (b) => b && b.isConnected && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && b.getClientRects().length > 0;

export class MenuNav {
  // getLayer(): the element whose buttons are navigable now (screen or modal), or null
  // defaultFor(layer): the button to highlight first on that layer
  constructor(getLayer, defaultFor) {
    this.getLayer = getLayer; this.defaultFor = defaultFor;
    this.layer = null; this.el = null; this.key = null;
    this.visible = false; this.changedAt = 0;
  }
  buttons(layer) { return [...layer.querySelectorAll('button, [data-nav-action]')].filter(usable); }

  // a key that survives the menu being rebuilt (innerHTML) so focus stays put
  keyOf(el) {
    if (el.id) return '#' + el.id;
    const host = el.parentElement.closest('[id]');
    return host.id + ':' + this.buttons(host).indexOf(el);
  }
  fromKey(layer, key) {
    if (!key) return null;
    if (key[0] === '#') { const e = document.getElementById(key.slice(1)); return layer.contains(e) && usable(e) ? e : null; }
    const [hid, i] = key.split(':'), host = document.getElementById(hid);
    const e = host && layer.contains(host) ? this.buttons(host)[+i] : null;
    return usable(e) ? e : null;
  }

  set(el) {
    if (this.el) this.el.classList.remove('navfocus');
    this.el = el || null;
    if (!el) return;
    this.key = this.keyOf(el);
    if (this.visible) { el.classList.add('navfocus'); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  }
  show(on) {
    if (this.visible === on) return;
    this.visible = on;
    if (!on) { if (this.el) this.el.classList.remove('navfocus'); return; }
    this.update(true);
    if (this.el) this.set(this.el);
  }
  // once per frame: follow screen changes and rebuilt / disabled buttons
  update(force) {
    const layer = this.getLayer();
    if (layer !== this.layer) {
      this.layer = layer; this.key = null; this.changedAt = performance.now();
      this.set(null);
    }
    if (!layer || !this.visible) return;
    if (force || !usable(this.el) || !layer.contains(this.el)) {
      const e = (usable(this.el) && layer.contains(this.el) && this.el) || this.fromKey(layer, this.key) || this.defaultFor(layer);
      this.set(usable(e) ? e : this.buttons(layer)[0]);
    } else if (!this.el.classList.contains('navfocus')) this.el.classList.add('navfocus');
  }

  move(dir) {
    this.update();
    const layer = this.layer; if (!layer) return false;
    if (!this.el) { this.set(this.defaultFor(layer) || this.buttons(layer)[0]); return true; }
    const [dx, dy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
    const r = this.el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let best = null, bestS = Infinity;
    for (const b of this.buttons(layer)) {
      if (b === this.el) continue;
      const q = b.getBoundingClientRect();
      const vx = q.left + q.width / 2 - cx, vy = q.top + q.height / 2 - cy;
      const along = vx * dx + vy * dy;
      // must lie in that direction: past our edge, not just a nudged centre
      const edge = dx ? (dx > 0 ? q.left - r.right : r.left - q.right) : (dy > 0 ? q.top - r.bottom : r.top - q.bottom);
      if (along <= 0 || edge < -Math.min(r.width, r.height, q.width, q.height) * 0.5) continue;
      const s = along + Math.abs(vx * dy - vy * dx) * 2.2;
      if (s < bestS) { bestS = s; best = b; }
    }
    if (best) { this.set(best); return true; }
    return false;
  }
  confirm() {
    this.update();
    if (!usable(this.el)) return false;
    this.el.click();
    return true;
  }
}
