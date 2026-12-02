// trackside.js -- circuit dressing built from the track + region flags:
// kerbs, safety barriers (ad walls / armco), starting-grid boxes, start lights,
// and for stadium levels grandstands with crowds, roofs, light towers, pit
// building and big screen; floodlight lamps for night levels; a city skyline.
// Everything is merged or instanced: a handful of draw calls in total.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Tex } from './tex.js';

// vertex at lateral offset `lat`, height `h` above the road centreline of sample i
const at = (T, lat, h) => (i, o) => o.set(T.P[i * 3] - T.T[i * 2 + 1] * lat, T.P[i * 3 + 1] + h, T.P[i * 3 + 2] + T.T[i * 2] * lat);
const idxOf = (T, s) => Math.round(s / T.ds);

// contiguous sample ranges where pred(i) holds, grown by `pad` samples
function ranges(T, pred, pad = 0) {
  const n = T.N, on = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (pred(i)) for (let k = -pad; k <= pad; k++) { const j = T.closed ? (i + k + n) % n : i + k; if (j >= 0 && j < n) on[j] = 1; }
  const out = []; let a = -1;
  for (let i = 0; i <= n; i++) { if (i < n && on[i]) { if (a < 0) a = i; } else if (a >= 0) { out.push([a, i - 1]); a = -1; } }
  // closed track: join a range running over the start line
  if (T.closed && out.length > 1 && out[0][0] === 0 && out[out.length - 1][1] === n - 1) { const f = out.shift(); out[out.length - 1][1] = n + f[1]; }
  return out.filter(([x, y]) => y - x >= 2);
}
function mesh(geos, mat, { cast = false, recv = true } = {}) {
  if (!geos.length) return null;
  const m = new THREE.Mesh(geos.length === 1 ? geos[0] : mergeGeometries(geos), mat);
  m.castShadow = cast; m.receiveShadow = recv; return m;
}

export function buildTrackside(W) {
  const T = W.track, R = W.R, sc = W.scene, rH = T.roadHalf, hw = T.halfW;
  const rib = (i0, i1, fa, fb, uvf) => W._ribbon(i0, i1, fa, fb, uvf);
  const add = (m) => { if (m) sc.add(m); return m; };
  const last = T.closed ? T.N : T.N - 1;

  // infield direction: +1 if lat>0 points at the middle of the circuit
  let cx = 0, cz = 0; for (let i = 0; i < T.N; i++) { cx += T.P[i * 3]; cz += T.P[i * 3 + 2]; } cx /= T.N; cz /= T.N;
  const inside = (i) => Math.sign((cx - T.P[i * 3]) * -T.T[i * 2 + 1] + (cz - T.P[i * 3 + 2]) * T.T[i * 2]) || 1;

  // ---------------------------------------------------------- kerbs on every corner
  const curbGeos = [];
  for (const [i0, i1] of ranges(T, (i) => Math.abs(T.K[i]) > 1 / 230, 6)) for (const sd of [-1, 1]) {
    // u across, v along (4 m per red+white pair); keep the text-free texture unflipped
    curbGeos.push(rib(i0, i1, at(T, sd * (rH - 0.2), 0.05), at(T, sd * (rH + 1.25), 0.035), (s) => [0, s / 4, 1, s / 4]));
  }
  add(mesh(curbGeos, new THREE.MeshStandardMaterial({ map: Tex.curb(), roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3 })));

  // ---------------------------------------------------------- safety barriers
  const full = !!(R.stadium || R.barriers);
  const barrierLat = hw + 0.3;
  if (R.streets) {
    // street circuit: concrete walls with a chain-link catch fence on top, all the way round
    const walls = [], tops = [], fences = [];
    for (const sd of [-1, 1]) {
      walls.push(rib(0, last, at(T, sd * barrierLat, -0.3), at(T, sd * barrierLat, 1.05), (s) => [-sd * s / 12, 0, -sd * s / 12, 1]));
      tops.push(rib(0, last, at(T, sd * barrierLat, 1.05), at(T, sd * (barrierLat + 0.45), 1.05), (s) => [0, 0, 0, 0]));
      fences.push(rib(0, last, at(T, sd * (barrierLat + 0.2), 1.05), at(T, sd * (barrierLat + 0.2), 4.2), (s) => [s / 2.4, 0, s / 2.4, 1.3]));
    }
    const conc = new THREE.MeshStandardMaterial({ map: Tex.concrete(), roughness: 0.9, side: THREE.DoubleSide });
    add(mesh(walls, conc, { cast: true })); add(mesh(tops, conc));
    add(mesh(fences, new THREE.MeshStandardMaterial({ map: Tex.fence(), alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5 })));
    // fence posts every 4 m
    const posts = []; for (let i = 0; i < last; i += 2) for (const sd of [-1, 1]) { const p = new THREE.Vector3(); at(T, sd * (barrierLat + 0.22), 0.9)(T.closed ? i % T.N : i, p); posts.push(p); }
    const pg = new THREE.CylinderGeometry(0.05, 0.05, 3.4, 6); pg.translate(0, 1.7, 0);
    const pim = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0x8d9298, metalness: 0.7, roughness: 0.4 }), posts.length), d = new THREE.Object3D();
    posts.forEach((p, k) => { d.position.copy(p); d.updateMatrix(); pim.setMatrixAt(k, d.matrix); });
    sc.add(pim);
  } else if (R.stadium) {
    // advertising walls all the way round, both sides
    const geos = [];
    for (const sd of [-1, 1]) geos.push(rib(0, last, at(T, sd * barrierLat, -0.4), at(T, sd * barrierLat, 1.15), (s) => [-sd * s / 24, 0, -sd * s / 24, 1]));
    add(mesh(geos, new THREE.MeshStandardMaterial({ map: Tex.adboard(), roughness: 0.55, side: THREE.DoubleSide }), { cast: true }));
  } else {
    // armco guard rail: all the way round on barrier levels, else on the outside of corners
    const spans = [];
    if (full) { spans.push([0, last, -1], [0, last, 1]); }
    else for (const [i0, i1] of ranges(T, (i) => Math.abs(T.K[i]) > 1 / 200, 10)) {
      const mid = T.closed ? (Math.floor((i0 + i1) / 2)) % T.N : Math.floor((i0 + i1) / 2);
      spans.push([i0, Math.min(i1, last), T.K[mid] > 0 ? 1 : -1]);
    }
    const beams = [], posts = [];
    for (const [i0, i1, sd] of spans) {
      if (!full && W.inTown && (W.inTown(i0 * T.ds) || W.inTown(i1 * T.ds))) continue;
      beams.push(rib(i0, i1, at(T, sd * barrierLat, 0.42), at(T, sd * barrierLat, 0.82), (s) => [s / 4, 0, s / 4, 1]));
      for (let i = i0; i <= i1; i += 2) { const j = T.closed ? i % T.N : i, p = new THREE.Vector3(); at(T, sd * (barrierLat + 0.12), 0)(j, p); posts.push(p); }
    }
    add(mesh(beams, new THREE.MeshStandardMaterial({ color: 0xc4c8ce, metalness: 0.85, roughness: 0.32, side: THREE.DoubleSide }), { cast: true }));
    if (posts.length) {
      const g = new THREE.BoxGeometry(0.12, 0.85, 0.12); g.translate(0, 0.42, 0);
      const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x8b9096, metalness: 0.6, roughness: 0.5 }), posts.length), d = new THREE.Object3D();
      posts.forEach((p, k) => { d.position.copy(p); d.updateMatrix(); im.setMatrixAt(k, d.matrix); });
      sc.add(im);
    }
  }

  // ---------------------------------------------------------- starting grid + start lights
  const slots = HR.Race.gridSlots(T, 3);
  slots.forEach(({ s, lat }, k) => {
    const g = new THREE.PlaneGeometry(3.4, 6.8); g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: Tex.gridBox(k + 1), transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }));
    const ss = ((s % T.L) + T.L) % T.L, p = T.pointAt(ss + 1.6, lat);
    m.position.set(p.x, p.y + 0.045, p.z); m.rotation.y = T.headingAt(ss) + Math.PI;   // bracket ahead of the car, number reads from the cockpit
    m.receiveShadow = true; sc.add(m);
  });
  const lineS = T.closed ? 0.5 : T.startS + 6;
  const gantry = new THREE.Group(), gp = T.pointAt(lineS, 0);
  gantry.position.copy(gp); gantry.rotation.y = T.headingAt(lineS);
  const box = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.3, 0.5), new THREE.MeshStandardMaterial({ color: 0x15151a, roughness: 0.5 }));
  box.position.set(0, 7.4, -0.3); gantry.add(box);
  const lampGeo = new THREE.CircleGeometry(0.42, 20);
  const lamps = [];
  for (let k = 0; k < 5; k++) {
    const l = new THREE.Mesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0x2a0606 }));
    l.position.set(-2.8 + k * 1.4, 7.4, -0.56); l.rotation.y = Math.PI; gantry.add(l); lamps.push(l);
  }
  sc.add(gantry);
  // n = lamps lit red (0..5); 'go' = all green
  W.setStartLights = (n) => lamps.forEach((l, k) => l.material.color.setHex(n === 'go' ? 0x2dff5a : k < n ? 0xff1a1a : 0x2a0606));

  if (R.stadium) stadium(W, T, inside, rib, add);
  if (R.lamps) nightLamps(W, T, R.lamps, !!R.night);
  if (R.city) skyline(W, T);
  if (R.streets) streets(W, T, rib, add);
  if (!R.stadium) roadDetails(W, T);
}

// ------------------------------------------------------------ real-road details
// Reflective road studs on the lane lines (they glow in the headlights at night),
// white reflector posts along the verges, and yellow chevron boards on the outside
// of every tight corner, facing the traffic. Instanced: 4 draw calls.
function roadDetails(W, T) {
  const sc = W.scene, R = W.R, hw = T.halfW, rH = T.roadHalf, d = new THREE.Object3D(), last = T.closed ? T.N : T.N - 1;
  const circuit = T.closed && !R.streets;
  // studs: lane lines at +-4 m (white) and the centre (amber) on public roads; edge lines on circuits
  const studs = [];
  for (let s = 6; s < T.L - 6; s += 12) {
    const lats = circuit ? [-rH + 0.4, rH - 0.4] : [-rH / 2, 0, rH / 2];
    for (const lat of lats) { const p = T.pointAt(s, lat); p.y += 0.035; studs.push([p, T.headingAt(s), lat === 0]); }
  }
  if (studs.length) {
    const g = new THREE.BoxGeometry(0.14, 0.03, 0.1);
    const mW = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, emissive: 0xfff4e0, emissiveIntensity: R.night ? 0.9 : 0.05, roughness: 0.3, metalness: 0.2 });
    const mA = new THREE.MeshStandardMaterial({ color: 0xffb020, emissive: 0xff9a00, emissiveIntensity: R.night ? 0.9 : 0.05, roughness: 0.3, metalness: 0.2 });
    for (const [amber, mat] of [[false, mW], [true, mA]]) {
      const list = studs.filter((x) => x[2] === amber); if (!list.length) continue;
      const im = new THREE.InstancedMesh(g, mat, list.length);
      list.forEach(([p, h], k) => { d.position.copy(p); d.rotation.set(0, h, 0); d.updateMatrix(); im.setMatrixAt(k, d.matrix); });
      sc.add(im);
    }
  }
  // reflector posts on the verges (not where walls / towns already line the road)
  if (!R.streets && !R.barriers) {
    const posts = [];
    for (let s = 10; s < T.L - 10; s += 28) {
      if (W.inTown && W.inTown(s)) continue;
      for (const sd of [-1, 1]) {
        const p = T.pointAt(s, sd * (hw + 0.9)), n = W.nearRoad(p.x, p.z); if (!n || n.d < hw + 0.5) continue;
        p.y = Math.max(W.groundAt(p.x, p.z), T.heightAt(s) - 0.15); posts.push([p, T.headingAt(s) + (sd > 0 ? 0 : Math.PI)]);
      }
    }
    if (posts.length) {
      const pg = new THREE.BoxGeometry(0.1, 1.05, 0.1); pg.translate(0, 0.52, 0);
      const bg = new THREE.BoxGeometry(0.105, 0.14, 0.105); bg.translate(0, 0.86, 0);
      const pim = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0xf0f0ec, roughness: 0.6 }), posts.length);
      const bim = new THREE.InstancedMesh(bg, new THREE.MeshStandardMaterial({ color: 0x151515, emissive: 0xff8a2a, emissiveIntensity: R.night ? 0.8 : 0.15, roughness: 0.4 }), posts.length);
      posts.forEach(([p, h], k) => { d.position.copy(p); d.rotation.set(0, h, 0); d.updateMatrix(); pim.setMatrixAt(k, d.matrix); bim.setMatrixAt(k, d.matrix); });
      pim.castShadow = true; sc.add(pim, bim);
    }
  }
  // chevron boards on the outside of tight corners
  const chev = [];
  let lastS = -99;
  for (let s = 40; s < T.L - 40; s += 6) {
    const k = T.curvAt(s); if (Math.abs(k) < 1 / 115 || s - lastS < 13) continue;
    const out = k > 0 ? 1 : -1;                                  // outside of the turn (turning left = heading increasing)
    const p = T.pointAt(s, out * (hw + (R.streets ? 0.75 : 1.8)));
    if (!R.streets) { const n = W.nearRoad(p.x, p.z); if (!n || n.d < hw + 1) continue; p.y = Math.max(W.groundAt(p.x, p.z), T.heightAt(s)); }
    else p.y = T.heightAt(s) + 1.1;
    chev.push([p, T.headingAt(s) + Math.PI, out]); lastS = s;
  }
  if (chev.length) {
    const board = new THREE.PlaneGeometry(1.1, 1.1); board.translate(0, R.streets ? 0.75 : 1.35, 0);
    const pole = new THREE.CylinderGeometry(0.04, 0.04, 1, 5); pole.translate(0, 0.5, 0);
    const bm = new THREE.InstancedMesh(board, new THREE.MeshStandardMaterial({ map: Tex.chevron(), roughness: 0.5, emissive: 0x3a2c00, emissiveIntensity: R.night ? 1 : 0, side: THREE.DoubleSide }), chev.length);
    const pm = R.streets ? null : new THREE.InstancedMesh(pole, new THREE.MeshStandardMaterial({ color: 0x777b80, metalness: 0.6, roughness: 0.5 }), chev.length);
    // the board faces oncoming cars; arrows point into the turn (mirrored with a negative x scale)
    chev.forEach(([p, h, out], k) => { d.position.copy(p); d.rotation.set(0, h, 0); d.scale.set(-out, 1, 1); d.updateMatrix(); bm.setMatrixAt(k, d.matrix); if (pm) { d.scale.set(1, 1, 1); d.updateMatrix(); pm.setMatrixAt(k, d.matrix); } });
    d.scale.set(1, 1, 1);
    sc.add(bm); if (pm) sc.add(pm);
  }
}

// ------------------------------------------------------------ downtown streets
// Pavements behind the walls, office towers along both sides (one merged mesh,
// windows scaled to real size, lit at night), traffic lights on gantries over the
// road and zebra crossings under them.
function streets(W, T, rib, add) {
  const sc = W.scene, R = W.R, hw = T.halfW, rng = W.rng, last = T.closed ? T.N : T.N - 1, night = !!R.night;
  const walk0 = hw + 0.75, walk1 = hw + 6.5;
  // pavement slabs at kerb height
  const walks = [];
  for (const sd of [-1, 1]) walks.push(rib(0, last, at(T, sd * walk0, 0.16), at(T, sd * walk1, 0.18), (s) => [0, s / 6, 1, s / 6]));
  add(mesh(walks, new THREE.MeshStandardMaterial({ map: Tex.pavement(), roughness: 0.92 })));
  // towers: walk along each side, placing buildings whose footprint stays clear of every part of the road
  const boxes = [], v = new THREE.Vector3(), q = new THREE.Vector3();
  const TINTS = [[0.95, 0.93, 0.9], [0.78, 0.84, 0.95], [0.9, 0.78, 0.7], [0.7, 0.72, 0.76], [0.96, 0.9, 0.8], [0.62, 0.7, 0.8]];
  for (const sd of [-1, 1]) {
    let s = 10;
    while (s < T.L - 10) {
      const w = 14 + rng() * 22, dpt = 14 + rng() * 18, h = 12 + Math.pow(rng(), 1.6) * 70, set = walk1 + 0.5 + rng() * 2;
      const sm = s + w / 2, hd = T.headingAt(sm);
      T.pointAt(sm, sd * (set + dpt / 2), v);
      // the four corners must all be well away from the road (inside of curves, other parts of the track)
      const fx = Math.sin(hd), fz = Math.cos(hd), rx = -fz, rz = fx;
      let ok = true;
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        q.set(v.x + fx * a * w / 2 + rx * b * dpt / 2 * sd, 0, v.z + fz * a * w / 2 + rz * b * dpt / 2 * sd);
        const n = W.nearRoad(q.x, q.z); if (n && n.d < walk1 + 0.3) { ok = false; break; }
      }
      if (ok) { boxes.push({ x: v.x, z: v.z, y: W.groundAt(v.x, v.z) - 0.5, w, d: dpt, h, rot: hd, tint: TINTS[Math.floor(rng() * TINTS.length)] }); s += w + 1 + rng() * 4; }
      else s += 6;
    }
  }
  if (boxes.length) {
    const geos = [];
    for (const b of boxes) {
      const g = new THREE.BoxGeometry(b.w, b.h + 0.5, b.d).toNonIndexed();
      const uv = g.attributes.uv, n = g.attributes.normal, col = new Float32Array(uv.count * 3);
      // windows at real size: the facade texture is 12 m wide x 24 m tall per repeat; roofs dark
      for (let i = 0; i < uv.count; i++) {
        const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
        if (ny > 0.5) uv.setXY(i, 0.02, 0.98);
        else uv.setXY(i, uv.getX(i) * (nx > 0.5 ? b.d : b.w) / 12, uv.getY(i) * (b.h + 0.5) / 24);
        col[i * 3] = b.tint[0]; col[i * 3 + 1] = b.tint[1]; col[i * 3 + 2] = b.tint[2];
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.translate(0, (b.h + 0.5) / 2, 0); g.rotateY(b.rot); g.translate(b.x, b.y, b.z);
      geos.push(g);
    }
    const win = Tex.windows();
    const m = new THREE.MeshStandardMaterial({ map: win, emissiveMap: win, emissive: 0xffffff, emissiveIntensity: night ? 0.9 : 0.02, vertexColors: true, roughness: 0.35, metalness: 0.45 });
    const bm = new THREE.Mesh(mergeGeometries(geos), m); bm.castShadow = true; bm.receiveShadow = true; sc.add(bm);
    // neon / billboard boards on some roofs
    const ads = boxes.filter((b, i) => i % 3 === 0 && b.h > 20);
    if (ads.length) {
      const g = new THREE.PlaneGeometry(12, 3); g.translate(0, 1.5, 0);
      const am = new THREE.MeshStandardMaterial({ map: Tex.adboard(), emissiveMap: Tex.adboard(), emissive: 0xffffff, emissiveIntensity: night ? 1.2 : 0.1, side: THREE.DoubleSide, roughness: 0.5 });
      const im = new THREE.InstancedMesh(g, am, ads.length), d = new THREE.Object3D();
      ads.forEach((b, k) => { d.position.set(b.x, b.y + b.h + 0.5, b.z); d.rotation.set(0, b.rot + Math.PI / 2, 0); d.updateMatrix(); im.setMatrixAt(k, d.matrix); });
      sc.add(im);
    }
  }
  // traffic lights on a gantry over the road every ~220 m on straight-ish bits, with a zebra crossing
  const lights = [];
  for (let s = 120; s < T.L - 80; s += 20) {
    if (Math.abs(T.curvAt(s)) > 1 / 300 || (lights.length && s - lights[lights.length - 1] < 220)) continue;
    lights.push(s);
  }
  if (lights.length) {
    const d = new THREE.Object3D(), N = lights.length;
    const poleG = new THREE.CylinderGeometry(0.16, 0.2, 6.2, 8); poleG.translate(0, 3.1, 0);
    const armG = new THREE.BoxGeometry(0.16, 0.16, 1); armG.translate(0, 0, 0.5);
    const headG = new THREE.BoxGeometry(0.42, 1.2, 0.34); headG.translate(0, -0.55, 0);
    const lampG = new THREE.CircleGeometry(0.12, 12);
    const dark = new THREE.MeshStandardMaterial({ color: 0x1c1d20, metalness: 0.6, roughness: 0.5 });
    const poles = new THREE.InstancedMesh(poleG, dark, N * 2), arms = new THREE.InstancedMesh(armG, dark, N * 2), heads = new THREE.InstancedMesh(headG, dark, N * 4);
    const lampM = [0xff2a2a, 0xffb000, 0x2dff6a].map((c, i) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: i === 2 ? 1 : 0.25 }));
    const lamps = lampM.map((m) => new THREE.InstancedMesh(lampG, m, N * 4));
    const cw = new THREE.PlaneGeometry(1, 1); cw.rotateX(-Math.PI / 2);
    const cwm = new THREE.InstancedMesh(cw, new THREE.MeshStandardMaterial({ map: Tex.crosswalk(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, roughness: 0.7 }), N);
    let hi = 0;
    lights.forEach((s, k) => {
      const h = T.headingAt(s), fx = Math.sin(h), fz = Math.cos(h);
      for (const sd of [-1, 1]) {
        const p = T.pointAt(s, sd * (hw + 1.4)); p.y = T.heightAt(s) + 0.16;
        d.position.copy(p); d.rotation.set(0, h, 0); d.scale.set(1, 1, 1); d.updateMatrix(); poles.setMatrixAt(k * 2 + (sd > 0 ? 1 : 0), d.matrix);
        // arm reaching over the road
        d.position.set(p.x, p.y + 6, p.z); d.rotation.set(0, h + (sd > 0 ? -Math.PI / 2 : Math.PI / 2), 0); d.scale.set(1, 1, hw * 0.75); d.updateMatrix(); arms.setMatrixAt(k * 2 + (sd > 0 ? 1 : 0), d.matrix);
        // two heads per arm, facing oncoming traffic
        for (const f of [0.35, 0.7]) {
          const hp = T.pointAt(s, sd * (hw + 1.4) - sd * hw * f); hp.y = p.y + 6;
          d.position.copy(hp); d.rotation.set(0, h + Math.PI, 0); d.scale.set(1, 1, 1); d.updateMatrix(); heads.setMatrixAt(hi, d.matrix);
          [-0.2, -0.55, -0.9].forEach((dy, li) => { d.position.set(hp.x - fx * 0.18, hp.y + dy, hp.z - fz * 0.18); d.updateMatrix(); lamps[li].setMatrixAt(hi, d.matrix); });
          hi++;
        }
      }
      const c = T.pointAt(s + 6, 0); c.y = T.heightAt(s + 6) + 0.045;
      d.position.copy(c); d.rotation.set(0, h, 0); d.scale.set(T.roadHalf * 2, 1, 4); d.updateMatrix(); cwm.setMatrixAt(k, d.matrix);
    });
    poles.castShadow = true;
    sc.add(poles, arms, heads, cwm, ...lamps);
  }
}

// ------------------------------------------------------------ stadium
function stadium(W, T, inside, rib, add) {
  const sc = W.scene, hw = T.halfW, night = !!W.R.night;
  const seat = new THREE.MeshStandardMaterial({ color: 0x8e95a0, roughness: 0.85, side: THREE.DoubleSide });
  const riserM = new THREE.MeshStandardMaterial({ color: 0x3b4150, roughness: 0.8, side: THREE.DoubleSide });
  const crowdM = new THREE.MeshStandardMaterial({ map: Tex.crowd(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 });
  const roofM = new THREE.MeshStandardMaterial({ color: 0xe8e8ec, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide });
  const adM = new THREE.MeshStandardMaterial({ map: Tex.adboard(), roughness: 0.55, side: THREE.DoubleSide });
  const treads = [], risers = [], crowd = [], roofs = [], fronts = [], cols = [];
  const stand = (i0, i1, sd, rows) => {
    const base = hw + 4.5, dp = 0.95, rise = 0.55, h0 = 1.4, top = h0 + rows * rise;
    const L = (x) => sd * (base + x);
    fronts.push(rib(i0, i1, at(T, L(0), -1.8), at(T, L(0), h0), (s) => [-sd * s / 24, 0, -sd * s / 24, 1]));
    for (let r = 0; r < rows; r++) {
      const h = h0 + r * rise;
      treads.push(rib(i0, i1, at(T, L(r * dp), h), at(T, L((r + 1) * dp), h), (s) => [0, 0, 0, 0]));
      risers.push(rib(i0, i1, at(T, L((r + 1) * dp), h), at(T, L((r + 1) * dp), h + rise), (s) => [0, 0, 0, 0]));
      crowd.push(rib(i0, i1, at(T, L(r * dp + 0.35), h), at(T, L(r * dp + 0.35), h + 0.95), (s) => [sd * s / 16 + r * 0.37, 0, sd * s / 16 + r * 0.37, 1]));
    }
    risers.push(rib(i0, i1, at(T, L(rows * dp), -1.8), at(T, L(rows * dp), top + 5), (s) => [0, 0, 0, 0]));     // back wall
    roofs.push(rib(i0, i1, at(T, L(-1.2), top + 5.8), at(T, L(rows * dp + 0.4), top + 5), (s) => [0, 0, 0, 0]));
    for (let i = i0; i <= i1; i += 8) { const p = new THREE.Vector3(); at(T, L(rows * dp - 0.2), -1)((T.closed ? i % T.N : i), p); cols.push([p, top + 6]); }
  };
  // main grandstand on the outside of the start straight, a second one opposite over the pit
  const N = T.N, w = Math.round(125 / T.ds);
  const out0 = -inside(0);
  stand(N - w, N + w, out0, 14);
  // more stands along the other straightest stretches of the lap
  const win = Math.round(70 / T.ds), cand = [];
  for (let i = 0; i < N; i += 5) { let k = 0; for (let j = -win; j <= win; j++) k += Math.abs(T.K[(i + j + N) % N]); cand.push([i, k]); }
  cand.sort((a, b) => a[1] - b[1]);
  const used = [0];
  for (const [i] of cand) {
    if (used.length >= 4) break;
    if (used.some((u) => Math.min(Math.abs(u - i), N - Math.abs(u - i)) < Math.round(420 / T.ds))) continue;
    used.push(i); stand(i - win, i + win, -inside(i), 9);
  }
  add(mesh(treads, seat)); add(mesh(risers, riserM)); add(mesh(crowd, crowdM)); add(mesh(roofs, roofM, { cast: true })); add(mesh(fronts, adM));
  if (cols.length) {
    const g = new THREE.BoxGeometry(0.5, 1, 0.5); g.translate(0, 0.5, 0);
    const im = new THREE.InstancedMesh(g, riserM, cols.length), d = new THREE.Object3D();
    cols.forEach(([p, h], k) => { d.position.copy(p); d.scale.set(1, h + 1, 1); d.updateMatrix(); im.setMatrixAt(k, d.matrix); });
    sc.add(im);
  }
  // pit building on the inside of the start straight
  const inS = inside(0), pa = N - Math.round(110 / T.ds), pb = N + Math.round(40 / T.ds);
  const glass = new THREE.MeshStandardMaterial({ map: Tex.windows(), emissiveMap: Tex.windows(), emissive: night ? 0xffffff : 0x000000, emissiveIntensity: 0.5, roughness: 0.2, metalness: 0.5, side: THREE.DoubleSide });
  add(mesh([rib(pa, pb, at(T, inS * (hw + 7), -1), at(T, inS * (hw + 7), 7.5), (s) => [s / 30, 0, s / 30, 1])], glass));
  add(mesh([rib(pa, pb, at(T, inS * (hw + 6), 7.5), at(T, inS * (hw + 24), 7.5), (s) => [0, 0, 0, 0])], roofM, { cast: true }));
  // big screen on the infield, facing the cars as they come down the straight
  const bs = new THREE.Group(), sp = T.pointAt(70, inS * (hw + 16));
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(16, 9), new THREE.MeshBasicMaterial({ map: Tex.screen(W.levelName || 'GRAND PRIX', 'LIVE · STADIUM'), toneMapped: false }));
  scr.position.y = 13; scr.rotation.y = Math.PI;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(17, 10, 0.6), riserM); frame.position.set(0, 13, 0.35);
  const post = new THREE.Mesh(new THREE.BoxGeometry(1, 9, 1), riserM); post.position.y = 4.5;
  bs.add(scr, frame, post); bs.position.copy(sp); bs.position.y = W.groundAt(sp.x, sp.z); bs.rotation.y = T.headingAt(70) + inS * 0.35;
  sc.add(bs);
  // light towers around the circuit (bright heads at night)
  const towers = [], nT = Math.max(6, Math.round(T.L / 260));
  for (let k = 0; k < nT; k++) { const s = (k + 0.5) * T.L / nT, i = idxOf(T, s) % N, p = T.pointAt(s, -inside(i) * (hw + 16)); p.y = W.groundAt(p.x, p.z); towers.push([p, T.headingAt(s), -inside(i)]); }
  const pole = new THREE.CylinderGeometry(0.35, 0.6, 34, 8); pole.translate(0, 17, 0);
  const head = new THREE.BoxGeometry(6, 3.2, 0.6); head.translate(0, 34.5, 0);
  const poleIm = new THREE.InstancedMesh(pole, riserM, towers.length);
  const headIm = new THREE.InstancedMesh(head, new THREE.MeshStandardMaterial({ color: 0xf0f0e8, emissive: 0xfff6e0, emissiveIntensity: night ? 2.2 : 0.15 }), towers.length);
  const d = new THREE.Object3D();
  towers.forEach(([p, h], k) => { d.position.copy(p); d.rotation.set(0, h + Math.PI / 2, 0); d.updateMatrix(); poleIm.setMatrixAt(k, d.matrix); headIm.setMatrixAt(k, d.matrix); });
  poleIm.castShadow = true; sc.add(poleIm, headIm);
}

// ------------------------------------------------------------ night lamps
// Street-light poles with glowing heads and a soft additive light pool on the
// road under each one: reads as a lit road for the cost of 3 draw calls.
function nightLamps(W, T, spacing, night = true) {
  const sc = W.scene, hw = T.halfW, items = [];
  let k = 0;
  for (let s = 20; s < T.L - 10; s += spacing, k++) {
    const sd = k % 2 ? 1 : -1, p = T.pointAt(s, sd * (hw + 1.6));
    items.push({ p, h: T.headingAt(s), sd, pool: T.pointAt(s, sd * (hw - 5.5)) });
  }
  const pole = new THREE.CylinderGeometry(0.1, 0.16, 9, 6); pole.translate(0, 4.5, 0);
  const arm = new THREE.BoxGeometry(2.6, 0.12, 0.12); arm.translate(-1.3, 8.9, 0);
  const poleGeo = mergeGeometries([pole, arm]);
  const headGeo = new THREE.BoxGeometry(1.1, 0.22, 0.45); headGeo.translate(-2.4, 8.78, 0);
  const poolGeo = new THREE.PlaneGeometry(19, 19); poolGeo.rotateX(-Math.PI / 2);
  const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x3a3d44, metalness: 0.6, roughness: 0.5 }), items.length);
  const heads = new THREE.InstancedMesh(headGeo, night ? new THREE.MeshBasicMaterial({ color: 0xfff1cf }) : new THREE.MeshStandardMaterial({ color: 0xcfd2d6, roughness: 0.3, metalness: 0.4 }), items.length);
  const pools = new THREE.InstancedMesh(poolGeo, new THREE.MeshBasicMaterial({ map: Tex.blob(), color: 0xffd9a0, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4 }), items.length);
  const d = new THREE.Object3D();
  items.forEach((it, i) => {
    d.position.copy(it.p); d.position.y = W.groundAt(it.p.x, it.p.z); d.rotation.set(0, it.h + (it.sd > 0 ? Math.PI / 2 : -Math.PI / 2), 0); d.scale.setScalar(1); d.updateMatrix();
    poles.setMatrixAt(i, d.matrix); heads.setMatrixAt(i, d.matrix);
    d.position.copy(it.pool); d.position.y += 0.07; d.rotation.set(0, it.h, 0); d.updateMatrix(); pools.setMatrixAt(i, d.matrix);
  });
  poles.castShadow = true; pools.renderOrder = 2;
  sc.add(poles, heads); if (night) sc.add(pools);
}

// ------------------------------------------------------------ city skyline
function skyline(W, T) {
  const B = T.bounds, rng = W.rng, list = [];
  for (let tries = 0; tries < 900 && list.length < 170; tries++) {
    const x = B.minX - 500 + rng() * (B.maxX - B.minX + 1000), z = B.minZ - 500 + rng() * (B.maxZ - B.minZ + 1000);
    const f = W._farRoad(x, z);
    if (f.d < T.halfW + 75 || f.d > 900) continue;
    if (list.some((b) => Math.abs(b.x - x) < 34 && Math.abs(b.z - z) < 34)) continue;
    const far = Math.min(1, (f.d - 75) / 500);
    list.push({ x, z, y: W.groundAt(x, z) - 1, w: 18 + rng() * 26, dpt: 18 + rng() * 26, h: 25 + rng() * (60 + far * 120), rot: rng() * 3 });
  }
  if (!list.length) return;
  const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0);
  const win = Tex.windows();
  const m = new THREE.MeshStandardMaterial({ map: win, emissiveMap: win, emissive: 0xffffff, emissiveIntensity: W.R.night ? 1.1 : 0.05, color: 0x9aa2b4, roughness: 0.4, metalness: 0.4 });
  const im = new THREE.InstancedMesh(g, m, list.length), d = new THREE.Object3D();
  list.forEach((b, k) => { d.position.set(b.x, b.y, b.z); d.rotation.set(0, b.rot, 0); d.scale.set(b.w, b.h, b.dpt); d.updateMatrix(); im.setMatrixAt(k, d.matrix); });
  im.receiveShadow = true;
  W.scene.add(im);
}
