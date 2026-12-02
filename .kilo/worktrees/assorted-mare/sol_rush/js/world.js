// world.js -- builds everything you see around the road from the track + a
// region preset: sky & lighting, sculpted terrain (mountains, cliffs, sea),
// road surface/shoulders/embankments, towns, festival barriers, power lines,
// vegetation (instanced, chunked, 2-level LOD), checkpoints and gates.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Tex } from './tex.js';
import { Kinds, buildHouse, houseMaterials, merge, mulberry } from './veg.js';
import { makeSky, skyEnvironment } from './sky.js';
import { buildTrackside } from './trackside.js';

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
// small value-noise fbm (deterministic)
function hash2(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, oct) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < (oct || 5); i++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; } return s; }

const QUALITY = {
  low: { cell: 26, veg: 0.35, grass: 0, shadow: 0, hiDist: 110 },
  medium: { cell: 18, veg: 0.65, grass: 0.5, shadow: 1024, hiDist: 150 },
  high: { cell: 13, veg: 1, grass: 1, shadow: 2048, hiDist: 190 },
};

export class World {
  constructor(renderer, track, region, quality, seed, opts) {
    this.renderer = renderer; this.track = track; this.R = region;
    this.levelName = opts && opts.levelName;
    this.Q = QUALITY[quality] || QUALITY.medium; this.quality = quality;
    this.rng = mulberry(seed ^ 0x5eed);
    this.scene = new THREE.Scene();
    this.cells = [];
    this.disposables = [];
    this._sky();
    this._roadHash();
    this._terrain();
    this._road();
    this._towns();
    this._vegetation();
    this._gates();
    buildTrackside(this);
    if (this.R.sea) this._sea();
    if (this.R.snow) this._snow();
  }

  // ------------------------------------------------------------ falling snow
  // flakes live in a 140 m box that wraps around the camera; all motion is in the
  // vertex shader (time + camera uniforms), so it costs no CPU per frame
  _snow() {
    const N = { low: 1200, medium: 2500, high: 4000 }[this.quality] || 2500, B = 140;
    const pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) { pos[i * 3] = this.rng() * B; pos[i * 3 + 1] = this.rng() * B * 0.5; pos[i * 3 + 2] = this.rng() * B; seed[i] = this.rng(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uScale: { value: 400 } }]),
      vertexShader: `attribute float seed; uniform float uTime, uScale; uniform vec3 uCam; varying float vA;
        #include <fog_pars_vertex>
        void main(){
          vec3 box = vec3(${B}.0, ${B * 0.5}.0, ${B}.0);
          vec3 p = position + vec3(sin(uTime * 0.7 + seed * 40.0) * 1.2 + uTime * 1.5, -uTime * (2.2 + seed * 1.6), cos(uTime * 0.5 + seed * 30.0) * 1.2);
          p = mod(p - uCam + box * 0.5, box) + uCam - box * 0.5;
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (0.07 + seed * 0.06) * uScale / max(0.1, -mvPosition.z);
          vA = 0.85 * smoothstep(0.0, 6.0, -mvPosition.z);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `varying float vA;
        #include <fog_pars_fragment>
        void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vec3(1.0), vA * smoothstep(0.5, 0.15, d));
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: false, fog: true,
    });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 3;
    this.scene.add(pts); this.snow = m;
  }

  // ------------------------------------------------------------ sky & light
  _sky() {
    const R = this.R;
    const { mesh, mat, sunDir } = makeSky(R.sky);
    this.skyMesh = mesh; this.skyMat = mat; this.sunDir = sunDir;
    this.scene.add(mesh);
    this.scene.environment = skyEnvironment(this.renderer, mat);
    this.scene.environmentIntensity = R.night ? 0.6 : 0.9;
    this.scene.fog = new THREE.FogExp2(R.fog.color, R.fog.density);
    // night: cool moonlight + floodlight fill instead of the sun
    // (a floodlit city stadium is much brighter than the moonlit canyon)
    this.hemi = R.night ? new THREE.HemisphereLight(0x8a98c8, 0x3a3440, R.city ? 1.25 : 0.95) : new THREE.HemisphereLight(0xdfe9f5, 0x6b6450, 1.1);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(new THREE.Color(R.night && R.city ? '#fff4e6' : R.sky.sunColor), R.night ? (R.city ? 2.4 : 1.6) : 3.0);
    sun.position.copy(sunDir).multiplyScalar(200);
    if (this.Q.shadow) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(this.Q.shadow, this.Q.shadow);
      const c = sun.shadow.camera; c.left = -55; c.right = 55; c.top = 55; c.bottom = -55; c.near = 10; c.far = 420;
      sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
    }
    this.sun = sun;
    this.scene.add(sun, sun.target);
  }

  // ------------------------------------------------------------ distance to road
  // exact nearest-sample lookup near the road (spatial hash) + a coarse
  // brute-force grid for far away (used only for the terrain shape)
  _roadHash() {
    const T = this.track, C = 40;
    this.hc = C; this.hash = new Map();
    for (let i = 0; i < T.N; i++) {
      const k = Math.floor(T.P[i * 3] / C) + ',' + Math.floor(T.P[i * 3 + 2] / C);
      (this.hash.get(k) || this.hash.set(k, []).get(k)).push(i);
    }
  }
  nearRoad(x, z) {           // {d, i, y} if within ~40 m of a road sample, else null
    const T = this.track, C = this.hc, cx = Math.floor(x / C), cz = Math.floor(z / C);
    let best = -1, bd = Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = this.hash.get((cx + a) + ',' + (cz + b)); if (!l) continue;
      for (const i of l) { const dx = x - T.P[i * 3], dz = z - T.P[i * 3 + 2], d = dx * dx + dz * dz; if (d < bd) { bd = d; best = i; } }
    }
    return best < 0 ? null : { d: Math.sqrt(bd), i: best, y: T.P[best * 3 + 1] };
  }
  _farRoad(x, z) {
    const T = this.track; let bd = Infinity, bi = 0;
    for (let i = 0; i < T.N; i += 6) { const dx = x - T.P[i * 3], dz = z - T.P[i * 3 + 2], d = dx * dx + dz * dz; if (d < bd) { bd = d; bi = i; } }
    return { d: Math.sqrt(bd), y: T.P[bi * 3 + 1], i: bi };
  }

  // ------------------------------------------------------------ terrain
  // towns and the start/finish festival area sit on flat ground level with the road
  flatZone(s) {
    const T = this.track;
    if (this.inTown(s)) return true;
    return T.closed ? (s < 220 || s > T.L - 120) : (s < T.startS + 260 || s > T.finishS - 150);
  }
  _naturalHeight(x, z, d, ry, flat) {
    const R = this.R, T = this.track;
    const n = fbm(x * 0.0035, z * 0.0035, 5), n2 = fbm(x * 0.0011 + 7, z * 0.0011 - 3, 4);
    let nat = (n - 0.5) * R.hills * 5 + R.mountains * smooth((d - 380) / 1100) * (0.3 + 0.9 * n2);
    if (R.cliffs) {                      // red-rock walls & mesas close to the road
      const m = fbm(x * 0.006 + 3, z * 0.006, 4);
      nat += R.cliffs * 55 * smooth((d - 45) / 30) * smooth((m - 0.42) / 0.08);
    }
    if (R.sea) {                         // the coast drops into the sea on one side
      const s = (x - this.seaO.x) * this.seaDir.x + (z - this.seaO.z) * this.seaDir.z;
      nat -= 40 * smooth(s / 350);
    }
    const nearF = smooth((d - (T.halfW + 45)) / 80), hFlat = ry - 0.18 * (1 - nearF) + nat * nearF;
    const near = smooth((d - (T.halfW + 5)) / 75), hCut = ry - 1.25 * (1 - near) + nat * near;
    return hCut + (hFlat - hCut) * flat;
  }
  _terrain() {
    const T = this.track, B = T.bounds, R = this.R, margin = 1600, cell = this.Q.cell;
    if (R.sea) {                         // sea lies perpendicular to the overall route direction, beyond its extent
      const dx = T.P[(T.N - 1) * 3] - T.P[0], dz = T.P[(T.N - 1) * 3 + 2] - T.P[2];
      const len = Math.hypot(dx, dz) || 1;
      this.seaDir = { x: -dz / len, z: dx / len };
      let mx = -Infinity; for (let i = 0; i < T.N; i += 4) mx = Math.max(mx, T.P[i * 3] * this.seaDir.x + T.P[i * 3 + 2] * this.seaDir.z);
      this.seaO = { x: this.seaDir.x * (mx + 140), z: this.seaDir.z * (mx + 140) };
      this.seaY = B.minY - 6;
    }
    const x0 = B.minX - margin, z0 = B.minZ - margin, x1 = B.maxX + margin, z1 = B.maxZ + margin;
    const nx = Math.ceil((x1 - x0) / cell) + 1, nz = Math.ceil((z1 - z0) / cell) + 1;
    // coarse far-distance grid (bilinear) to avoid a full search per vertex
    const cc = 64, cnx = Math.ceil((x1 - x0) / cc) + 2, cnz = Math.ceil((z1 - z0) / cc) + 2;
    const cd = new Float32Array(cnx * cnz), cy = new Float32Array(cnx * cnz), cf = new Float32Array(cnx * cnz);
    for (let j = 0; j < cnz; j++) for (let i = 0; i < cnx; i++) {
      const f = this._farRoad(x0 + i * cc, z0 + j * cc), k = j * cnx + i;
      cd[k] = f.d; cy[k] = f.y; cf[k] = this.flatZone(f.i * T.ds) ? 1 : 0;
    }
    const coarse = (x, z) => {
      const fx = (x - x0) / cc, fz = (z - z0) / cc, i = Math.min(cnx - 2, Math.floor(fx)), j = Math.min(cnz - 2, Math.floor(fz)), u = fx - i, v = fz - j;
      const L = (a) => a[j * cnx + i] * (1 - u) * (1 - v) + a[j * cnx + i + 1] * u * (1 - v) + a[(j + 1) * cnx + i] * (1 - u) * v + a[(j + 1) * cnx + i + 1] * u * v;
      return { d: L(cd), y: L(cy), flat: L(cf) };
    };
    // near the road use the exact sample, blending into the coarse field by 40 m
    this.distAt = (x, z) => {
      const n = this.nearRoad(x, z);
      if (n && n.d < 30) { n.flat = this.flatZone(n.i * T.ds) ? 1 : 0; return n; }
      const c = coarse(x, z);
      if (n && n.d < 40) { const t = (n.d - 30) / 10, f = this.flatZone(n.i * T.ds) ? 1 : 0; return { d: n.d, y: n.y + (c.y - n.y) * t, flat: f + (c.flat - f) * t }; }
      return c;
    };

    const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2), dist = new Float32Array(nx * nz);
    const heights = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + i * cell, z = z0 + j * cell, k = j * nx + i;
      const r = this.distAt(x, z);
      const h = this._naturalHeight(x, z, r.d, r.y, r.flat);
      heights[k] = h; dist[k] = r.d;
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      uv[k * 2] = x / 7; uv[k * 2 + 1] = z / 7;
    }
    const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
    let o = 0;
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    // colour by slope / height / distance-to-road / noise
    const col = new Float32Array(nx * nz * 3), nrm = g.attributes.normal;
    const P = this.palette = {
      grass: new THREE.Color(R.ground.grass), dry: new THREE.Color(R.ground.dry), sand: new THREE.Color(R.ground.sand),
      rock: new THREE.Color(R.ground.rock), road: new THREE.Color(R.ground.road),
    };
    const tmp = new THREE.Color();
    this.groundColor = (x, z, h, d, ny) => {
      const n = fbm(x * 0.012, z * 0.012, 3), n2 = fbm(x * 0.0025 + 9, z * 0.0025, 3);
      tmp.copy(P.grass).lerp(P.dry, smooth((n * 0.6 + n2 * 0.6 - 0.45) / 0.3));
      tmp.multiplyScalar(0.8 + 0.35 * fbm(x * 0.03, z * 0.03, 2));
      tmp.lerp(P.road, 1 - smooth((d - T.halfW - 2) / 22));
      if (this.seaY != null) tmp.lerp(P.sand, 1 - smooth((h - this.seaY - 1) / 5));
      tmp.lerp(P.rock, smooth(((1 - ny) - 0.28) / 0.15));
      return tmp;
    };
    for (let k = 0; k < nx * nz; k++) {
      const c = this.groundColor(pos[k * 3], pos[k * 3 + 2], heights[k], dist[k], nrm.getY(k));
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: Tex.ground(), roughness: 1, metalness: 0 });
    const mesh = new THREE.Mesh(g, this.terrainMat);
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.grid = { x0, z0, nx, nz, cell, heights };
  }
  groundAt(x, z) {                       // bilinear sample of the rendered terrain
    const G = this.grid, fx = (x - G.x0) / G.cell, fz = (z - G.z0) / G.cell;
    const i = Math.max(0, Math.min(G.nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(G.nz - 2, Math.floor(fz))), u = fx - i, v = fz - j, H = G.heights;
    return H[j * G.nx + i] * (1 - u) * (1 - v) + H[j * G.nx + i + 1] * u * (1 - v) + H[(j + 1) * G.nx + i] * (1 - u) * v + H[(j + 1) * G.nx + i + 1] * u * v;
  }

  // ------------------------------------------------------------ road surface
  _ribbon(i0, i1, fa, fb, uvf) {
    const T = this.track, n = i1 - i0 + 1;
    const pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), idx = [];
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      const i = T.closed ? (i0 + k) % T.N : Math.min(i0 + k, T.N - 1), s = (i0 + k) * T.ds;
      fa(i, a); fb(i, b);
      pos.set([a.x, a.y, a.z, b.x, b.y, b.z], k * 6);
      const [ua, va, ub, vb] = uvf(s, a, b);
      uv.set([ua, va, ub, vb], k * 4);
      if (k < n - 1) { const o = k * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  }
  _road() {
    const T = this.track, P = T.P, TT = T.T, rH = T.roadHalf, W = T.halfW;
    const at = (lat, dy, f) => (i, o) => o.set(P[i * 3] - TT[i * 2 + 1] * lat, (f ? f(i, lat) : P[i * 3 + 1]) + dy, P[i * 3 + 2] + TT[i * 2] * lat);
    const asphalt = Tex.asphalt(this.R.streets ? 'street' : T.closed || this.R.stadium ? 'circuit' : 'road');
    const mRoad = new THREE.MeshStandardMaterial({ map: asphalt.map, normalMap: asphalt.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughnessMap: asphalt.roughnessMap, roughness: 0.96, metalness: 0 });
    const sandTex = Tex.sand(this.R.ground.road);
    const mShoulder = new THREE.MeshStandardMaterial({ map: sandTex, roughness: 1 });
    const mBank = new THREE.MeshStandardMaterial({ vertexColors: true, map: Tex.ground(), roughness: 1 });
    const ground = (i, lat) => {
      const x = P[i * 3] - TT[i * 2 + 1] * lat, z = P[i * 3 + 2] + TT[i * 2] * lat;
      return this.groundAt(x, z);
    };
    const CH = 50, last = T.closed ? T.N : T.N - 1;
    for (let c0 = 0; c0 < last; c0 += CH) {
      const c1 = Math.min(c0 + CH, last);
      const road = new THREE.Mesh(this._ribbon(c0, c1, at(-rH, 0.03), at(rH, 0.03), (s) => [0, s / 32, 1, s / 32]), mRoad);
      const sh = [-1, 1].map((sd) => new THREE.Mesh(this._ribbon(c0, c1, at(sd * rH, 0.02), at(sd * (W + 1.5), -0.12), (s) => [0, s / 5, 1.3, s / 5]), mShoulder));
      const banks = [-1, 1].map((sd) => {
        const g = this._ribbon(c0, c1, at(sd * (W + 1.5), -0.12), at(sd * (W + 16), 0.08, ground), (s, a, b) => [a.x / 7, a.z / 7, b.x / 7, b.z / 7]);
        // colour: dirt at the shoulder edge blending into the terrain colour
        const p = g.attributes.position, col = new Float32Array(p.count * 3);
        for (let v = 0; v < p.count; v++) {
          const c = v % 2 === 0 ? this.palette.road : this.groundColor(p.getX(v), p.getZ(v), p.getY(v), W + 16, 1);
          col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b;
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        return new THREE.Mesh(g, mBank);
      });
      for (const m of [road, ...sh, ...banks]) { m.receiveShadow = true; this.scene.add(m); }
    }
    // finish / start line
    const line = (s, tex) => {
      const g = new THREE.PlaneGeometry(2 * rH, 2.4); g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
      const p = T.pointAt(s, 0); m.position.set(p.x, p.y + 0.05, p.z); m.rotation.y = T.headingAt(s);
      m.receiveShadow = true; this.scene.add(m);
    };
    line(T.closed ? 0.5 : T.finishS, Tex.checker());
    if (!T.closed) line(T.startS + 6, Tex.checker());
  }

  // ------------------------------------------------------------ towns, barriers, poles
  inTown(s) { if (this.R.streets) return true; const f = s / this.track.L; return this.R.towns.some(([a, b]) => f >= a && f <= b); }
  _towns() {
    const T = this.track, r = this.rng, W = T.halfW;
    const hm = houseMaterials();
    const out = { walls: [], thatch: [], metal: [], signs: [] };
    const tmp = new THREE.Vector3();
    // houses along both sides of each town stretch, facing the road
    for (const [a, b] of this.R.towns) {
      for (const side of [-1, 1]) {
        let s = a * T.L + 20;
        while (s < b * T.L - 10) {
          const lat = side * (W + 4 + r() * 4);
          if (Math.abs(T.curvAt(s)) < 1 / 120) {
            const setback = 5 + r() * 3;
            T.pointAt(s, lat + side * setback, tmp);
            const near = this.nearRoad(tmp.x, tmp.z);
            if (near && near.d > W + 4) {
              tmp.y = T.heightAt(s) - 0.15;
              const size = buildHouse(r, tmp.clone(), T.headingAt(s) + (side > 0 ? -Math.PI / 2 : Math.PI / 2), out);
              s += size.w + 1.5 + r() * 5;
              continue;
            }
          }
          s += 8;
        }
      }
    }
    const add = (list, mat, shadow) => { if (!list.length) return; const m = new THREE.Mesh(list === out.walls ? mergeGeometries(list) : merge(list), mat); m.castShadow = !!shadow; m.receiveShadow = true; this.scene.add(m); };
    add(out.walls, hm.wall, true); add(out.thatch, hm.thatch, true); add(out.metal, hm.metal); add(out.signs, hm.sign);

    // concrete festival barriers through towns + near start/finish
    const prof = [[0, 0], [0.06, 0.08], [0.22, 0.32], [0.27, 0.84], [0.43, 0.84], [0.48, 0.32], [0.64, 0.08], [0.7, 0]];
    const mBar = new THREE.MeshStandardMaterial({ map: Tex.concrete(), roughness: 0.9 });
    const barrierRanges = this.R.towns.map(([a, b]) => [a * T.L, b * T.L]);
    if (this.R.stadium || this.R.barriers) { /* full-length barriers come from trackside.js */ }
    else if (!T.closed) { barrierRanges.push([T.startS - 150, T.startS + 250]); barrierRanges.push([T.finishS - 250, T.finishS + 150]); }
    else barrierRanges.push([T.L - 200, T.L], [0, 200]);
    const geos = [];
    for (const [sa, sb] of barrierRanges) {
      const i0 = Math.max(0, Math.floor(sa / T.ds)), i1 = Math.min(T.N - 1, Math.floor(sb / T.ds));
      if (i1 - i0 < 2) continue;
      for (const side of [-1, 1]) {
        for (let p = 0; p < prof.length - 1; p++) {
          const [l0, h0] = prof[p], [l1, h1] = prof[p + 1];
          const f = (l, h) => (i, o) => { const lat = side * (W + 0.1 + l); o.set(T.P[i * 3] - T.T[i * 2 + 1] * lat, T.P[i * 3 + 1] + h, T.P[i * 3 + 2] + T.T[i * 2] * lat); };
          const g = this._ribbon(i0, i1, f(l0, h0), f(l1, h1), (s) => [-s / 12 * side, p / 7, -s / 12 * side, (p + 1) / 7]);
          geos.push(g);
        }
      }
    }
    if (geos.length) { const m = new THREE.Mesh(merge(geos), mBar); m.material.side = THREE.DoubleSide; m.castShadow = true; m.receiveShadow = true; this.scene.add(m); }

    // wooden power poles + sagging wires along the right side of the route
    const poleGeo = merge([(() => { const g = new THREE.CylinderGeometry(0.12, 0.17, 9.5, 6); g.translate(0, 4.75, 0); return g; })(),
      (() => { const g = new THREE.BoxGeometry(2.4, 0.14, 0.14); g.translate(0, 8.8, 0); return g; })()]);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x5b4a3a, roughness: 0.95 });
    const poles = [];
    if (!this.R.stadium && !this.R.night && !this.R.streets) for (let s = 40; s < T.L - 20; s += 55) {
      const lat = W + 6 + (this.inTown(s) ? 0 : 3);
      const p = T.pointAt(s, lat);
      const near = this.nearRoad(p.x, p.z);
      if (!near || near.d < W + 4) continue;
      p.y = this.groundAt(p.x, p.z);
      poles.push({ p, h: T.headingAt(s) });
    }
    if (poles.length) {
      const im = new THREE.InstancedMesh(poleGeo, poleMat, poles.length), d = new THREE.Object3D();
      poles.forEach((q, k) => { d.position.copy(q.p); d.rotation.set(0, q.h, 0); d.updateMatrix(); im.setMatrixAt(k, d.matrix); });
      im.castShadow = true; this.scene.add(im);
      const wires = [];
      for (let k = 0; k < poles.length - 1; k++) {
        const A = poles[k], Bp = poles[k + 1];
        if (A.p.distanceTo(Bp.p) > 80) continue;
        for (const off of [-1.1, 0, 1.1]) {
          const a = new THREE.Vector3(Math.cos(A.h) * off, 8.95, -Math.sin(A.h) * off).add(A.p);
          const b = new THREE.Vector3(Math.cos(Bp.h) * off, 8.95, -Math.sin(Bp.h) * off).add(Bp.p);
          let prev = a;
          for (let t = 1; t <= 8; t++) {
            const q = a.clone().lerp(b, t / 8); q.y -= Math.sin((t / 8) * Math.PI) * 1.1;
            wires.push(prev.x, prev.y, prev.z, q.x, q.y, q.z); prev = q;
          }
        }
      }
      const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
      this.scene.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x2a2a2a })));
    }
  }

  // ------------------------------------------------------------ vegetation
  _vegetation() {
    const T = this.track, R = this.R, V = R.veg, r = this.rng, Q = this.Q, W = T.halfW;
    const kinds = {
      palm: Kinds.palm(r), tree: Kinds.tree(r, R.leafHue), pine: Kinds.pine(r), bush: Kinds.bush(r, R.leafHue + 6),
      grass: Kinds.grass(r, R.grassHue, R.grassLight), cactus: Kinds.cactus(r), rock: Kinds.rock(r, R.ground.rock),
    };
    const CELL = 260, cells = new Map();
    const put = (kind, x, z, scale, rot) => {
      const key = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
      let c = cells.get(key);
      if (!c) { c = { cx: (Math.floor(x / CELL) + 0.5) * CELL, cz: (Math.floor(z / CELL) + 0.5) * CELL, items: {} }; cells.set(key, c); }
      (c.items[kind] || (c.items[kind] = [])).push({ x, y: this.groundAt(x, z), z, scale, rot, tint: 0.82 + r() * 0.3 });
    };
    const clear = (x, z, rad) => { const n = this.nearRoad(x, z); return !n || n.d > W + 2.5 + rad; };
    const tmp = new THREE.Vector3();
    const dens = Q.veg;
    const pickTree = () => {
      const tot = V.palm + V.tree + V.pine + V.cactus; let q = r() * tot;
      if ((q -= V.palm) < 0) return 'palm'; if ((q -= V.tree) < 0) return 'tree'; if ((q -= V.pine) < 0) return 'pine'; return 'cactus';
    };
    for (let s = 0; s < T.L; s += 20) {
      const town = this.inTown(s);
      for (const side of [-1, 1]) {
        // roadside band: bushes, grass, rocks, the odd tree
        const nearN = Math.round((town ? 0.3 : 1) * dens * (V.bush * 2 + V.rock * 0.6 + 1.2));
        for (let k = 0; k < nearN; k++) {
          const lat = side * (W + 3 + r() * 30);
          T.pointAt(s + r() * 20, lat, tmp);
          const q = r() * (V.bush + V.rock + 0.8);
          const kind = q < V.bush ? 'bush' : q < V.bush + V.rock ? 'rock' : pickTree();
          if (clear(tmp.x, tmp.z, kind === 'rock' ? 2 : 1)) put(kind, tmp.x, tmp.z, kind === 'rock' ? 0.6 + r() * 1.8 : 0.8 + r() * 0.6, r() * 6.3);
        }
        if (Q.grass) {
          const gN = Math.round(Q.grass * V.grass * (town ? 1 : 5));
          for (let k = 0; k < gN; k++) {
            T.pointAt(s + r() * 20, side * (W + 1.8 + r() * 22), tmp);
            if (clear(tmp.x, tmp.z, 0)) put('grass', tmp.x, tmp.z, 0.8 + r() * 0.7, r() * 6.3);
          }
        }
        if (town) { if (V.palm && r() < 0.35) { T.pointAt(s, side * (W + 2.5), tmp); if (clear(tmp.x, tmp.z, 0)) put('palm', tmp.x, tmp.z, 0.9 + r() * 0.3, r() * 6.3); } continue; }
        // forest / scattered trees further out, clumped by noise
        const farN = Math.round(dens * (V.palm + V.tree + V.pine + V.cactus) * 12);
        for (let k = 0; k < farN; k++) {
          const lat = side * (W + 8 + Math.pow(r(), 1.7) * 650);
          T.pointAt(s + r() * 20, lat, tmp);
          if (fbm(tmp.x * 0.004, tmp.z * 0.004, 3) < 0.4 && Math.abs(lat) > 60) { if (r() < 0.5 && clear(tmp.x, tmp.z, 1)) put(V.bush > 0.8 ? 'bush' : 'rock', tmp.x, tmp.z, 1 + r(), r() * 6.3); continue; }
          if (!clear(tmp.x, tmp.z, 3)) continue;
          if (this.seaY != null && this.groundAt(tmp.x, tmp.z) < this.seaY + 1.5) continue;
          const kind = pickTree();
          put(kind, tmp.x, tmp.z, (kind === 'pine' ? 0.8 : 0.85) + r() * 0.55, r() * 6.3);
        }
      }
    }
    // build instanced meshes per cell / kind / LOD
    const d = new THREE.Object3D(), col = new THREE.Color();
    for (const c of cells.values()) {
      const cell = { x: c.cx, z: c.cz, hi: [], lo: [], grass: [] };
      for (const kind of Object.keys(c.items)) {
        const list = c.items[kind], K = kinds[kind];
        for (const lod of ['hi', 'lo']) {
          for (const part of K[lod]) {
            const im = new THREE.InstancedMesh(part.geo, part.mat, list.length);
            list.forEach((p, k) => {
              d.position.set(p.x, p.y - 0.1, p.z); d.rotation.set(0, p.rot, 0); d.scale.setScalar(p.scale); d.updateMatrix();
              im.setMatrixAt(k, d.matrix);
              im.setColorAt(k, col.setScalar(p.tint));
            });
            im.computeBoundingSphere();
            im.castShadow = lod === 'hi' && !!part.shadow && this.quality === 'high';
            im.receiveShadow = lod === 'hi';
            im.visible = false;
            (kind === 'grass' ? cell.grass : cell[lod]).push(im);
            this.scene.add(im);
          }
        }
      }
      this.cells.push(cell);
    }
  }

  // ------------------------------------------------------------ gates & checkpoints
  _gates() {
    const T = this.track, W = T.halfW;
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 });
    const pink = new THREE.MeshStandardMaterial({ color: 0xff2e88, roughness: 0.5 });
    const arch = (s, title, sub) => {
      const g = new THREE.Group(), p = T.pointAt(s, 0);
      for (const sd of [-1, 1]) {
        const pil = new THREE.Mesh(new THREE.BoxGeometry(1.4, 10, 1.4), sd < 0 ? pink : white);
        pil.position.set(sd * (W + 1.6), 5, 0); pil.castShadow = true; g.add(pil);
      }
      const bm = new THREE.MeshStandardMaterial({ map: Tex.banner(title, sub), roughness: 0.6 });
      const banner = new THREE.Mesh(new THREE.BoxGeometry(2 * W + 4.6, 2.6, 0.5), [pink, pink, pink, pink, bm, bm]);
      banner.position.y = 9.4; banner.castShadow = true; g.add(banner);
      g.position.copy(p); g.rotation.y = T.headingAt(s);
      this.scene.add(g);
    };
    if (T.closed) arch(0.5, 'SOL RUSH', 'START / FINISH');
    else { arch(T.startS + 6, 'SOL RUSH', 'START'); arch(T.finishS, 'FINISH', 'FESTIVAL MÉXICO'); }
    // festival tents near the start
    const tentMat = [white, pink];
    for (let k = 0; k < (this.R.stadium || this.R.night || this.R.streets ? 0 : 8); k++) {
      const side = k % 2 ? 1 : -1, s = (T.closed ? 30 : T.startS) + 25 + Math.floor(k / 2) * 22;
      const p = T.pointAt(s, side * (W + 9));
      const n = this.nearRoad(p.x, p.z); if (!n || n.d < W + 6) continue;
      const tent = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(6, 2.6, 6), tentMat[0]); base.position.y = 1.3;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.6, 2.6, 4), tentMat[1]); roof.rotation.y = Math.PI / 4; roof.position.y = 3.9;
      tent.add(base, roof); tent.traverse((o) => { o.castShadow = true; });
      tent.position.set(p.x, this.groundAt(p.x, p.z), p.z); tent.rotation.y = T.headingAt(s);
      this.scene.add(tent);
    }
    // inflatable checkpoint pillars (not at the finish, which has the arch)
    const cpMat = new THREE.MeshStandardMaterial({ map: Tex.checkpoint(), roughness: 0.5, emissive: 0x2a3300 });
    const cpGeo = new THREE.CapsuleGeometry(0.75, 9, 6, 16); cpGeo.translate(0, 5.2, 0);
    this.checkpointMeshes = [];
    for (const s of T.checkpoints) {
      if (Math.abs(s - T.finishS) < 5 && !T.closed) continue;
      if (T.closed && s >= T.L - 1) continue;
      for (const sd of [-1, 1]) {
        const p = T.pointAt(s, sd * (W + 1.4));
        const m = new THREE.Mesh(cpGeo, cpMat); m.position.copy(p); m.rotation.y = T.headingAt(s) + Math.PI / 2 * sd; m.castShadow = true;
        this.scene.add(m); this.checkpointMeshes.push(m);
      }
    }
    // traffic cones on the inside of tight corners
    const coneGeo = merge([(() => { const g = new THREE.ConeGeometry(0.22, 0.75, 10); g.translate(0, 0.37, 0); return g; })()]);
    const cm = new THREE.MeshStandardMaterial({ color: 0xff5a1a, roughness: 0.6 });
    const cones = [];
    for (let s = 100; s < T.L - 100; s += 14) {
      const k = T.curvAt(s);
      if (Math.abs(k) < 1 / 130) continue;
      const side = k > 0 ? -1 : 1;                   // inside of the turn (turning left = heading increasing)
      cones.push(T.pointAt(s, side * (T.roadHalf + 1.5)));
    }
    if (cones.length) {
      const im = new THREE.InstancedMesh(coneGeo, cm, cones.length), d = new THREE.Object3D();
      cones.forEach((p, i) => { d.position.copy(p); d.updateMatrix(); im.setMatrixAt(i, d.matrix); });
      im.castShadow = true; this.scene.add(im);
    }
  }

  _sea() {
    const g = new THREE.PlaneGeometry(12000, 12000); g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x1d5f78, roughness: 0.06, metalness: 0.1, envMapIntensity: 1.4 }));
    m.position.set(this.track.bounds.minX, this.seaY, this.track.bounds.minZ);
    this.scene.add(m);
  }

  // ------------------------------------------------------------ per frame
  update(camera, focus, frame, t) {
    this.skyMesh.position.copy(camera.position);
    this.skyMat.uniforms.uTime.value = t;
    if (this.snow) { const u = this.snow.uniforms; u.uTime.value = t; u.uCam.value.copy(camera.position); u.uScale.value = this.renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360)); }
    // the shadow frustum follows the player
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 200);
    if (frame % 10 === 0) {
      const cx = camera.position.x, cz = camera.position.z, HI = this.Q.hiDist;
      for (const c of this.cells) {
        const d = Math.hypot(c.x - cx, c.z - cz);
        const hi = d < HI, show = d < 1500;
        for (const m of c.hi) m.visible = hi;
        for (const m of c.lo) m.visible = show && !hi;
        for (const m of c.grass) m.visible = d < HI * 0.7;
      }
    }
  }

  dispose() {
    const mats = new Set();
    this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => mats.add(m)); });
    for (const m of mats) for (const k of ['map', 'emissiveMap']) if (m[k] && m[k].userData.perRace) m[k].dispose();
    if (this.scene.environment) this.scene.environment.dispose();
    this.scene.traverse((o) => { if (o.isLight && o.shadow && o.shadow.map) { o.shadow.map.dispose(); o.shadow.map = null; } });
  }
}
