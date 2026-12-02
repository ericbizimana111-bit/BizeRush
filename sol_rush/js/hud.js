// hud.js -- Forza-style race HUD. DOM for text (crisp at any resolution),
// a 2D canvas for the rotating minimap, SVG arcs for rpm / nitro.
import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const DISPLAY = 3.6 * 1.25;                    // m/s -> displayed km/h (arcade hypercar scale)
const ord = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

function arcPath(cx, cy, r, a0, a1) {
  const p = (a) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}
const A0 = Math.PI * 0.75, A1 = Math.PI * 2.25;   // 270-degree dial

export class Hud {
  constructor() {
    this.cache = {};
    this.v = new THREE.Vector3();
    $('rpmBg').setAttribute('d', arcPath(110, 110, 92, A0, A1));
    $('rpmRed').setAttribute('d', arcPath(110, 110, 92, A0 + (A1 - A0) * 0.86, A1));
    $('nitroBg').setAttribute('d', arcPath(110, 110, 80, A0, A0 + (A1 - A0) * 0.6));
    this.mini = $('mini').getContext('2d');
  }
  set(id, v, html) { if (this.cache[id] === v) return; this.cache[id] = v; if (html) $(id).innerHTML = v; else $(id).textContent = v; }

  // speed display unit: 'kmh' or 'mph'
  setUnits(u) { this.mph = u === 'mph'; $('hUnit').textContent = this.mph ? 'MPH' : 'KM/H'; this.cache.hSpeed = null; }

  start(race, track, ev, touch, opts) {
    opts = opts || {};
    this.cache = {};
    this.race = race; this.track = track; this.ev = ev; this.trial = !!opts.trial; this.gapT = 0;
    $('hLevel').textContent = `SOL RUSH · LEVEL ${String(ev.n).padStart(2, '0')}${this.trial ? ' · TIME TRIAL' : opts.diffName ? ' · ' + opts.diffName : ''}`;
    $('hEvent').textContent = ev.name.toUpperCase();
    $('iLv').textContent = `LEVEL ${String(ev.n).padStart(2, '0')}${this.trial ? ' · TIME TRIAL' : ''}`; $('iName').textContent = ev.name; $('iLoc').textContent = ev.loc;
    $('intro').classList.add('show');
    $('hud').classList.toggle('trial', this.trial);
    $('hTrialBest').textContent = opts.best ? 'PB ' + window.HR.U.fmtTime(opts.best) : 'NO RECORD YET';
    $('hDelta').textContent = ''; $('hLapT').textContent = ''; $('hGap').innerHTML = '';
    // name tags: rivals in their team colour, you with a marker arrow
    for (const id of ['tagYou', 'tagR1', 'tagR2']) $(id).style.display = 'none';
    this.tags = race.cars.map((c) => {
      const el = c.isPlayer ? $('tagYou') : $(c.tag === 'R2' ? 'tagR2' : 'tagR1');
      if (!c.isPlayer) { el.innerHTML = `${c.name.toUpperCase()}<s><i></i></s>`; el.style.color = c.css || '#fff'; el.className = 'ctag'; }
      el.style.display = 'none';
      return { c, el, on: false, bar: c.isPlayer ? null : el.querySelector('s i'), hp: -1, cls: '' };
    });
    this.weapons = !!opts.weapons;
    $('armour').style.display = this.weapons ? '' : 'none';
    $('weapon').classList.remove('on', 'empty'); $('lock').style.display = 'none'; $('dmg').style.opacity = 0;
    this.wrecked(false);
    $('wrong').classList.remove('show'); $('hud').classList.remove('super'); $('power').classList.remove('on');
    this.shownNitro = -1;
    $('touch').style.display = touch ? '' : 'none';
    $('keys').style.display = touch ? 'none' : '';
    $('keys').textContent = opts.hints || '';
    $('pops').innerHTML = ''; $('radio').classList.remove('show'); $('tip').classList.remove('show');
    this.tipList = []; this.lastPlace = 99;
  }
  tips(list) { this.tipList = list.slice(); }
  pop(text, cls) {
    const box = $('pops'); while (box.children.length > 2) box.firstChild.remove();
    const el = document.createElement('div'); el.className = 'pop ' + (cls || ''); el.textContent = text; box.appendChild(el);
    setTimeout(() => el.remove(), 1600);
  }
  // flash the nitro bar and show the part that was just added
  nitroGain(before, after) {
    const u = $('nGain');
    u.style.left = (before * 100).toFixed(1) + '%'; u.style.width = Math.max(0, (after - before) * 100).toFixed(1) + '%';
    u.classList.remove('go'); void u.offsetWidth; u.classList.add('go');
    const m = $('nitroMeter'); m.classList.remove('flash'); void m.offsetWidth; m.classList.add('flash');
  }
  // live timing: delta (s, + = slower than your best, null = none) and the lap line
  timing(delta, lapLine) {
    const d = delta == null ? '' : (delta < 0 ? '−' : '+') + Math.abs(delta).toFixed(2);
    if (this.cache.delta !== d) { this.cache.delta = d; const el = $('hDelta'); el.textContent = d; el.className = delta == null ? '' : delta < 0 ? 'ahead' : 'behind'; }
    this.set('hLapT', lapLine || '');
  }
  big(text) { const el = $('big'); el.textContent = text; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); }
  radio(text) { $('radioTxt').textContent = text; $('radio').classList.add('show'); clearTimeout(this.rt); this.rt = setTimeout(() => $('radio').classList.remove('show'), 5000); }

  update(dt, o) {
    const { race, track, camera, cps, cpNext, frame, W, H } = o, p = race.player;
    // position
    const place = race.playerPlace, n = race.cars.length;
    this.set('hPos', `${place}<small>/${n}</small>`, true);
    if (this.cache.ord !== place) { this.cache.ord = place; const o = $('hPosOrd'); o.textContent = ord(place).toUpperCase(); o.className = 'p' + place; }
    if (race.state === 'racing' && race.raceTime > 0.5 && this.cache.intro !== 0) { this.cache.intro = 0; $('intro').classList.remove('show'); }
    if (race.state === 'racing' && this.lastPlace !== 99 && place !== this.lastPlace) {
      $('hPosBox').classList.remove('up', 'down'); void $('hPosBox').offsetWidth; $('hPosBox').classList.add(place < this.lastPlace ? 'up' : 'down');
    }
    this.lastPlace = place;
    this.set('hTime', window.HR.U.fmtTime(race.raceTime));
    // time gap to the car just ahead (or, when leading, just behind), 4x a second
    if ((this.gapT -= dt) < 0 && !this.trial) {
      this.gapT = 0.25;
      const st = race.standings(), i = st.indexOf(p), other = race.state === 'racing' && !p.finished ? st[i - 1] || st[i + 1] : null;
      let html = '';
      if (other && !other.finished) {
        const gap = Math.abs(other.prog - p.prog) / Math.max(15, p.speed), ahead = i > 0;
        html = `<span style="color:${other.css || '#fff'}">${ahead ? '▲' : '▼'} ${other.name.toUpperCase()}</span> ${ahead ? '+' : '−'}${gap.toFixed(1)}s`;
      }
      this.set('hGap', html, true);
    }
    // checkpoint distance + world marker
    const target = cpNext < cps.length ? cps[cpNext] : null;
    const mk = $('marker');
    if (target != null && !p.finished) {
      const dist = Math.max(0, target - p.prog), last = cpNext === cps.length - 1;
      this.set('hCpDist', `${Math.round(dist)} M`);
      this.set('hCpLbl', last ? 'FINISH' : 'CHECKPOINT');
      const s = track.closed ? target % track.L : target;
      track.pointAt(s, 0, this.v); this.v.y += 13;
      this.v.project(camera);
      if (this.v.z < 1 && Math.abs(this.v.x) < 1.2 && Math.abs(this.v.y) < 1.2 && dist > 40) {
        mk.style.display = '';
        mk.style.transform = `translate(${((this.v.x + 1) / 2 * W).toFixed(0)}px, ${((1 - this.v.y) / 2 * H).toFixed(0)}px)`;
        this.set('mTxt', `${Math.round(dist)} M`);
      } else mk.style.display = 'none';
    } else { mk.style.display = 'none'; this.set('hCpDist', ''); this.set('hCpLbl', ''); }
    this.set('hLap', track.closed ? `LAP ${Math.min(race.laps, Math.max(1, p.lap + 1))}/${race.laps}` : '');
    // speedo
    const kmh = Math.round(p.speed * DISPLAY / (this.mph ? 1.609344 : 1));
    this.set('hSpeed', String(kmh).padStart(3, '0'), false);
    const rpm = o.rpm != null ? o.rpm : Math.min(1, p.speed / p.stats.speed);
    const gear = o.gear != null ? o.gear : 1;
    this.set('hGear', p.speed < 0.5 && race.state !== 'racing' ? 'N' : String(gear));
    const ra = A0 + (A1 - A0) * Math.max(0.02, Math.min(1, rpm));
    if (frame % 2 === 0) {
      $('rpmArc').setAttribute('d', arcPath(110, 110, 92, A0, ra));
      $('rpmArc').classList.toggle('red', rpm > 0.86);
      const na = A0 + (A1 - A0) * 0.6 * Math.max(0.001, p.nitro);
      $('nitroArc').setAttribute('d', arcPath(110, 110, 80, A0, na));
    }
    const speedo = $('speedo');
    const lvl = 'b' + p.boostLevel;
    if (this.cache.lvl !== lvl) { this.cache.lvl = lvl; speedo.dataset.boost = p.boostLevel; $('tNitro').dataset.boost = p.boostLevel; }
    // nitro rhythm ring (closes onto the gear circle every beat)
    const rings = [$('beat'), $('tBeat')].filter(Boolean);
    if (p.boostLevel > 0) {
      const ph = p.beatPhase, sc = 2.2 - 1.2 * Math.min(ph, 1.1);
      const hot = ph >= window.HR.CarSim.PERFECT_LO && ph <= window.HR.CarSim.PERFECT_HI;
      for (const r of rings) if (r) { r.style.opacity = 1; r.style.transform = `translate(-50%,-50%) scale(${sc.toFixed(3)})`; r.classList.toggle('hot', hot); }
    } else for (const r of rings) if (r) r.style.opacity = 0;
    this.set('hDrift', p.drift ? `DRIFT ${Math.round(p.driftDist || 0)} M · +${Math.round((p.driftGain || 0) * 100)}% NITRO` : '');
    // nitro meter (bar + %), updated only when the value visibly changes
    const np = Math.round(p.nitro * 100);
    if (np !== this.shownNitro) {
      this.shownNitro = np;
      $('nFill').style.width = (p.nitro * 100).toFixed(1) + '%'; $('nPct').textContent = np + '%';
      $('nitroMeter').classList.toggle('empty', p.nitro < 0.12);
    }
    if (this.cache.nb !== p.boostLevel) { this.cache.nb = p.boostLevel; $('nitroMeter').dataset.boost = p.boostLevel; }
    // power-up indicator: READY-state text, live countdown bar while the special boost runs
    const sup = p.superT > 0;
    if (sup) { $('pwFill').style.width = (p.superT / window.HR.CarSim.SUPER.time * 100).toFixed(1) + '%'; this.set('pwTxt', `SPEED BOOST ${p.superT.toFixed(1)}s`); }
    else this.set('pwTxt', p.boostLevel ? ['', 'NITRO', 'NITRO ×2', 'HYPER NITRO'][p.boostLevel] : p.nitro >= 0.12 ? 'NITRO READY' : 'NITRO EMPTY');
    if (this.cache.sup !== sup) { this.cache.sup = sup; $('power').classList.toggle('on', sup); $('hud').classList.toggle('super', sup); if (!sup) $('pwFill').style.width = '0'; }
    if (this.cache.ww !== !!p.wrongWay) { this.cache.ww = !!p.wrongWay; $('wrong').classList.toggle('show', !!p.wrongWay); }
    if (this.weapons) this.combat(dt, p, camera, W, H);
    // name tags above the cars (YOU only around the start so it never clutters the view)
    for (const t of this.tags) {
      const c = t.c, showYou = race.state !== 'racing' || race.raceTime < 3;
      let vis = false;
      if (c.isPlayer ? showYou : !c.finished) {
        this.v.set(c.x, c.y + (c.isPlayer ? 2.6 : 2.1), c.z).project(camera);
        const dist = Math.hypot(c.x - camera.position.x, c.z - camera.position.z);
        vis = this.v.z < 1 && Math.abs(this.v.x) < 1.05 && Math.abs(this.v.y) < 1.05 && dist < 220 && dist > 4;
        if (vis) t.el.style.transform = `translate(-50%, -100%) translate(${((this.v.x + 1) / 2 * W).toFixed(0)}px, ${((1 - this.v.y) / 2 * H).toFixed(0)}px) scale(${Math.max(0.65, Math.min(1.1, 30 / dist)).toFixed(2)})`;
      }
      if (vis !== t.on) { t.on = vis; t.el.style.display = vis ? 'block' : 'none'; }
      if (t.bar && vis) {                                   // rival armour under the name tag
        const hp = Math.round(c.hp * 50) / 50, cls = `ctag${c.hp < 0.3 ? ' crit' : c.hp < 0.6 ? ' hurt' : ''}${c.gunT > 0 ? ' armed' : ''}`;
        if (hp !== t.hp) { t.hp = hp; t.bar.style.width = (hp * 100).toFixed(0) + '%'; }
        if (cls !== t.cls) { t.cls = cls; t.el.className = cls; }
      }
    }
    // minimap every 3 frames
    if (frame % 3 === 0) this.minimap(race, track, cps, cpNext);
    // tutorial tips
    if (this.tipList.length && race.state === 'racing' && race.raceTime > this.tipList[0][0]) {
      const t = this.tipList.shift()[1]; $('tip').textContent = t; $('tip').classList.add('show');
      clearTimeout(this.tt); this.tt = setTimeout(() => $('tip').classList.remove('show'), 5500);
    }
  }

  // armour bar, weapon panel, lock-on reticle over your target, damage vignette, WRECKED countdown
  combat(dt, p, camera, W, H) {
    const hp = Math.round(p.hp * 100);
    if (hp !== this.cache.hp) {
      this.cache.hp = hp;
      $('arFill').style.width = hp + '%'; $('arLoss').style.width = hp + '%'; $('arPct').textContent = hp + '%';
      $('armour').className = hp < 30 ? 'low' : hp < 60 ? 'mid' : '';
    }
    const armed = p.gunT > 0 && p.wreckT <= 0;
    if (armed !== this.cache.armed) { this.cache.armed = armed; $('weapon').classList.toggle('on', armed); }
    if (armed) {
      this.set('wpAmmo', String(p.ammo));
      $('wpFill').style.width = (Math.min(p.gunT / window.HR.Combat.GUN.time, p.ammo / window.HR.Combat.GUN.ammo) * 100).toFixed(1) + '%';
      $('weapon').classList.toggle('empty', p.ammo < 15);
    }
    const lk = $('lock'), t = armed ? p.target : null;
    let show = false;
    if (t) {
      this.v.set(t.x, t.y + 0.9, t.z).project(camera);
      show = this.v.z < 1 && Math.abs(this.v.x) < 1 && Math.abs(this.v.y) < 1;
      if (show) lk.style.transform = `translate(${((this.v.x + 1) / 2 * W).toFixed(0)}px, ${((1 - this.v.y) / 2 * H).toFixed(0)}px)`;
    }
    if (show !== this.cache.lock) { this.cache.lock = show; lk.style.display = show ? 'block' : 'none'; }
    // red edges when hit, a slow pulse when the armour is low
    const pulse = p.hp < 0.3 && p.wreckT <= 0 ? 0.25 + 0.2 * Math.sin(performance.now() / 180) : 0;
    const dmg = Math.max(pulse, p.hitT > 0 ? Math.min(1, p.hitT * 4) * 0.9 : 0);
    const dv = dmg.toFixed(2);
    if (dv !== this.cache.dmg) { this.cache.dmg = dv; $('dmg').style.opacity = dv; }
    if (p.wreckT > 0) this.set('wastedT', `BACK ON THE ROAD IN ${Math.ceil(p.wreckT)}`);
  }
  wrecked(on, by) {
    $('wasted').classList.toggle('show', !!on); $('c').classList.toggle('wasted', !!on);
    $('wastedBy').textContent = on ? (by ? `TAKEN OUT BY ${by.toUpperCase()}` : 'YOUR CAR IS DESTROYED') : '';
  }

  minimap(race, track, cps, cpNext) {
    const g = this.mini, S = g.canvas.width, C = S / 2, R = C - 4, p = race.player;
    const sc = 0.13, fx = Math.sin(p.h), fz = Math.cos(p.h), rx = -fz, rz = fx;
    const map = (x, z) => { const dx = x - p.x, dz = z - p.z; return [C - (dx * rx + dz * rz) * sc, C - (dx * fx + dz * fz) * sc]; };
    g.clearRect(0, 0, S, S);
    g.save(); g.beginPath(); g.arc(C, C, R, 0, 7); g.clip();
    g.fillStyle = 'rgba(12,14,22,0.62)'; g.fillRect(0, 0, S, S);
    const P = track.P, N = track.N, pi = p.q.i;
    const range = Math.ceil(R / sc / track.ds) + 4;
    const stroke = (i0, i1, col, w) => {
      g.strokeStyle = col; g.lineWidth = w; g.lineJoin = g.lineCap = 'round'; g.beginPath();
      let first = true;
      for (let i = i0; i <= i1; i += 2) {
        const k = track.closed ? ((i % N) + N) % N : Math.max(0, Math.min(N - 1, i));
        const [x, y] = map(P[k * 3], P[k * 3 + 2]);
        if (first) { g.moveTo(x, y); first = false; } else g.lineTo(x, y);
      }
      g.stroke();
    };
    stroke(pi - range, pi + range, 'rgba(255,255,255,0.55)', 7);        // road
    const finishI = track.closed ? pi + range : Math.round(track.finishS / track.ds);
    stroke(pi, Math.min(pi + range, finishI), '#39d7ff', 5);             // route ahead
    // next checkpoint dot
    if (cpNext < cps.length) {
      const s = track.closed ? cps[cpNext] % track.L : cps[cpNext], k = Math.round(s / track.ds) % N;
      const [x, y] = map(P[k * 3], P[k * 3 + 2]);
      g.fillStyle = '#d4ff2a'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill();
    }
    for (const c of race.cars) {
      if (c.isPlayer) continue;
      const [x, y] = map(c.x, c.z);
      if (c.wreckT > 0) { g.strokeStyle = '#ff5a3a'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x - 4, y - 4); g.lineTo(x + 4, y + 4); g.moveTo(x + 4, y - 4); g.lineTo(x - 4, y + 4); g.stroke(); continue; }
      if (c.gunT > 0) { g.strokeStyle = '#ff8a1a'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 7, 0, 7); g.stroke(); }
      g.fillStyle = c.css || '#ff5470'; g.beginPath(); g.arc(x, y, 4.2, 0, 7); g.fill();
    }
    // weapon crates / repair kits that are available, as small squares
    if (track.items) for (const it of track.items) {
      if ((it.kind !== 'gun' && it.kind !== 'repair') || it.takenUntil > race.raceTime) continue;
      const [x, y] = map(it.x, it.z); if ((x - C) * (x - C) + (y - C) * (y - C) > R * R) continue;
      g.fillStyle = it.kind === 'gun' ? '#ff8a1a' : '#2fd0ff'; g.fillRect(x - 3, y - 3, 6, 6);
    }
    g.restore();
    // player arrow + ring + north
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(C, C - 9); g.lineTo(C + 6.5, C + 7); g.lineTo(C, C + 3.5); g.lineTo(C - 6.5, C + 7); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2; g.beginPath(); g.arc(C, C, R, 0, 7); g.stroke();
    const [nx, ny] = map(p.x, p.z - 1e5), a = Math.atan2(ny - C, nx - C);
    g.fillStyle = '#fff'; g.font = 'bold 13px Bahnschrift, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('N', C + Math.cos(a) * (R - 11), C + Math.sin(a) * (R - 11));
  }
}
export { ord };
