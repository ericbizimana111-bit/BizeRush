// veg.js -- vegetation & prop geometry. Foliage uses alpha-tested "cards"
// (quads with a painted leaf texture) whose normals point away from the canopy
// centre, which gives soft, volumetric-looking lighting for very few polygons.
// Each kind returns {hi:[{geo,mat}], lo:[{geo,mat}]} for 2-level LOD.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Tex } from './tex.js';

const mats = {};
function mat(key, make) { return mats[key] || (mats[key] = make()); }
const foliage = (key, map) => mat(key, () => new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide }));

function clean(g) {                                   // uniform attribute set for merging
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  return g;
}
const merge = (list) => mergeGeometries(list.map(clean));

// a card: quad centred at c, facing direction n, size w x h; normals bent outward from `centre`
function card(c, yaw, pitch, w, h, centre, bend) {
  const g = new THREE.PlaneGeometry(w, h);
  g.rotateX(pitch); g.rotateY(yaw); g.translate(c.x, c.y, c.z);
  if (centre) {
    const p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).sub(centre).normalize();
      v.y = v.y * 0.6 + (bend || 0.4);
      v.normalize(); n.setXYZ(i, v.x, v.y, v.z);
    }
  }
  return g;
}

function trunk(h, r0, r1, bendX, seg) {
  const g = new THREE.CylinderGeometry(r1, r0, h, seg || 8, 8, true);
  g.translate(0, h / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / h; p.setX(i, p.getX(i) + bendX * y * y); }
  g.computeVertexNormals();
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * h / 2);
  return g;
}

export const Kinds = {
  palm(rnd) {
    const bark = mat('palmBark', () => new THREE.MeshLambertMaterial({ map: Tex.bark('#8a7456') }));
    const fm = foliage('frond', Tex.frond());
    const build = (fronds, seg) => {
      const H = 8.5, bend = 1.4;
      const top = new THREE.Vector3(bend, H, 0);
      const leaves = [];
      for (let k = 0; k < fronds; k++) {
        const g = new THREE.PlaneGeometry(1.5, 4.6, 1, seg);
        g.rotateX(-Math.PI / 2); g.translate(0, 0, 2.3);            // lies along +z from origin
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) { const z = p.getZ(i); p.setY(i, 0.9 * z - 0.24 * z * z); p.setX(i, p.getX(i) * (1 - z / 6)); }
        g.computeVertexNormals();
        const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setY(i, Math.abs(n.getY(i)) + 0.3);
        g.rotateY((k / fronds) * Math.PI * 2 + (k % 2) * 0.2);
        g.translate(top.x, top.y, top.z);
        leaves.push(g);
      }
      return [{ geo: merge([trunk(H, 0.3, 0.2, bend, seg > 3 ? 8 : 5)]), mat: bark, shadow: true }, { geo: merge(leaves), mat: fm, shadow: true }];
    };
    return { hi: build(12, 6), lo: build(7, 2) };
  },
  tree(rnd, hue) {
    const bark = mat('treeBark', () => new THREE.MeshLambertMaterial({ map: Tex.bark('#5a4633') }));
    const lm = foliage('leaves' + hue, Tex.leaves(hue));
    const build = (n) => {
      const cen = new THREE.Vector3(0, 6.2, 0), cards = [];
      const r = mulberry(n * 7 + hue);
      for (let i = 0; i < n; i++) {
        const u = r() * Math.PI * 2, v = Math.acos(2 * r() - 1);
        const p = new THREE.Vector3(Math.sin(v) * Math.cos(u) * 3.4, Math.cos(v) * 2.4, Math.sin(v) * Math.sin(u) * 3.4).add(cen);
        cards.push(card(p, r() * 6.3, (r() - 0.5) * 1.2, 3.4, 3.4, cen));
      }
      const t = [trunk(5.2, 0.32, 0.2, 0.3, n > 10 ? 8 : 5)];
      if (n > 10) { const b = trunk(2.6, 0.14, 0.08, 1.2, 5); b.rotateZ(0.6); b.translate(0, 3.6, 0); t.push(b); const b2 = trunk(2.4, 0.13, 0.07, 1.0, 5); b2.rotateZ(-0.7); b2.rotateY(2); b2.translate(0, 3.9, 0); t.push(b2); }
      return [{ geo: merge(t), mat: bark, shadow: true }, { geo: merge(cards), mat: lm, shadow: true }];
    };
    return { hi: build(26), lo: build(8) };
  },
  pine() {
    const bark = mat('pineBark', () => new THREE.MeshLambertMaterial({ map: Tex.bark('#4b3a2c') }));
    const pm = foliage('pine', Tex.pine());
    const build = (layers, per) => {
      const cards = [];
      for (let l = 0; l < layers; l++) {
        const y = 2.5 + (l / layers) * 10, w = 5.2 * (1 - l / layers) + 1.2;
        const cen = new THREE.Vector3(0, y + 1.5, 0);
        for (let k = 0; k < per; k++) {
          const a = (k / per) * Math.PI * 2 + l;
          const c = new THREE.Vector3(Math.sin(a) * w * 0.35, y, Math.cos(a) * w * 0.35);
          cards.push(card(c, a, -0.5, w * 0.8, w * 0.7, cen, 0.5));
        }
      }
      return [{ geo: merge([trunk(12, 0.3, 0.08, 0, per > 4 ? 7 : 4)]), mat: bark, shadow: true }, { geo: merge(cards), mat: pm, shadow: true }];
    };
    return { hi: build(8, 6), lo: build(4, 3) };
  },
  bush(rnd, hue) {
    const lm = foliage('leaves' + hue, Tex.leaves(hue));
    const build = (n) => {
      const cen = new THREE.Vector3(0, 0.3, 0), r = mulberry(n + hue), cards = [];
      for (let i = 0; i < n; i++) cards.push(card(new THREE.Vector3((r() - 0.5) * 1.4, 0.8 + r() * 0.5, (r() - 0.5) * 1.4), r() * 6.3, (r() - 0.5) * 0.6, 2.2, 1.8, cen, 0.6));
      return [{ geo: merge(cards), mat: lm }];
    };
    return { hi: build(7), lo: build(3) };
  },
  grass(rnd, hue, light) {
    const gm = foliage('grass' + hue + light, Tex.grass(hue, light));
    const cards = [];
    for (let k = 0; k < 3; k++) { const g = new THREE.PlaneGeometry(1.4, 0.9); g.translate(0, 0.45, 0); g.rotateY((k / 3) * Math.PI); const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); cards.push(g); }
    return { hi: [{ geo: merge(cards), mat: gm }], lo: [] };
  },
  cactus() {
    const m = mat('cactus', () => new THREE.MeshLambertMaterial({ color: 0x4f7a3a }));
    const c = (r, h, x, y, z, rz) => { const g = new THREE.CapsuleGeometry(r, h, 4, 10); g.rotateZ(rz || 0); g.translate(x, y, z); return g; };
    const hi = merge([c(0.35, 4.5, 0, 2.5, 0), c(0.22, 1.4, 0.75, 3.1, 0), c(0.22, 1.0, 0.45, 2.3, 0, Math.PI / 2), c(0.2, 1.2, -0.7, 3.5, 0), c(0.2, 0.8, -0.4, 2.9, 0, Math.PI / 2)]);
    return { hi: [{ geo: hi, mat: m, shadow: true }], lo: [{ geo: merge([c(0.35, 4.5, 0, 2.5, 0)]), mat: m }] };
  },
  rock(rnd, color) {
    const m = mat('rock' + color, () => new THREE.MeshStandardMaterial({ map: Tex.rock(color), roughness: 0.95 }));
    const build = (detail) => {
      const g = new THREE.IcosahedronGeometry(1, detail);
      const p = g.attributes.position, r = mulberry(5), v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 0.75 + 0.35 * Math.sin(v.x * 3.1 + 1) * Math.cos(v.z * 2.7) + r() * 0.08; p.setXYZ(i, v.x * k * 1.3, Math.max(-0.2, v.y * k * 0.8), v.z * k); }
      g.computeVertexNormals();
      return g;
    };
    return { hi: [{ geo: build(2), mat: m, shadow: true }], lo: [{ geo: build(0), mat: m }] };
  },
};

function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---- houses: one merged mesh per town chunk (walls tinted by vertex colour) ----
const HOUSE_COLORS = [0xf2a0b5, 0x4fc3b5, 0xf4d35e, 0xee964b, 0x6aa6e0, 0xf5f0e6, 0x8fd18a, 0xe86a5c, 0xc7a4e8, 0xffffff];
export function houseMaterials() {
  return {
    wall: mat('wall', () => new THREE.MeshStandardMaterial({ map: Tex.facade(), vertexColors: true, roughness: 0.92 })),
    thatch: mat('thatch', () => new THREE.MeshStandardMaterial({ map: Tex.thatch(), roughness: 1 })),
    metal: mat('metal', () => new THREE.MeshStandardMaterial({ color: 0x8d9296, roughness: 0.55, metalness: 0.6 })),
    sign: mat('sign', () => new THREE.MeshStandardMaterial({ map: Tex.signs(), roughness: 0.6 })),
  };
}
// returns {walls:[geo], thatch:[geo], metal:[geo], signs:[geo]} in world space
export function buildHouse(r, pos, yaw, out) {
  const w = 6 + r() * 7, d = 7 + r() * 4, floors = r() < 0.3 ? 2 : 1, h = floors * 3.3 + 0.3;
  const col = new THREE.Color(HOUSE_COLORS[Math.floor(r() * HOUSE_COLORS.length)]);
  const m = new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
  const box = (bw, bh, bd, x, y, z, uvScale) => {
    const g = new THREE.BoxGeometry(bw, bh, bd); g.translate(x, y + bh / 2, z);
    const uv = g.attributes.uv, n = g.attributes.normal;
    for (let i = 0; i < uv.count; i++) {
      if (Math.abs(n.getY(i)) > 0.5 || !uvScale) { uv.setXY(i, 0.02 + uv.getX(i) * 0.04, 0.9 + uv.getY(i) * 0.05); continue; }  // plain plaster corner
      const horiz = Math.abs(n.getX(i)) > 0.5 ? bd : bw;
      uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(horiz / 4)) * 0.5 * uvScale, uv.getY(i) * Math.max(1, Math.round(bh / 3.4)));
    }
    return tint(g.applyMatrix4(m), col);
  };
  out.walls.push(box(w, h, d, 0, 0, 0, 1));
  out.walls.push(box(w + 0.3, 0.5, d + 0.3, 0, h, 0, 0));                       // parapet cap
  const kind = r();
  if (kind < 0.3 && floors === 1) {                                              // palapa (thatched) roof on posts
    const g = new THREE.ConeGeometry(Math.max(w, d) * 0.78, 2.6, 4, 1); g.rotateY(Math.PI / 4); g.scale(w / Math.max(w, d), 1, d / Math.max(w, d)); g.translate(0, h + 0.5 + 1.3, 0);
    out.thatch.push(g.applyMatrix4(m));
  } else if (kind < 0.55) {                                                      // corrugated metal awning over the street side
    const g = new THREE.BoxGeometry(w * 0.8, 0.08, 2.2); g.rotateX(0.18); g.translate(0, 2.9, d / 2 + 1.0); out.metal.push(g.applyMatrix4(m));
    for (const sx of [-1, 1]) { const p = new THREE.CylinderGeometry(0.06, 0.06, 2.8, 6); p.translate(sx * w * 0.38, 1.4, d / 2 + 2); out.metal.push(p.applyMatrix4(m)); }
  }
  if (r() < 0.45) {                                                              // shop sign
    const k = Math.floor(r() * 8), g = new THREE.PlaneGeometry(3.2, 1.2);
    const uv = g.attributes.uv, u0 = (k % 4) / 4, v0 = 1 - (Math.floor(k / 4) + 1) / 2;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) / 4, v0 + uv.getY(i) / 2);
    g.translate(0, Math.min(h - 0.8, 3.6), d / 2 + 0.05);
    out.signs.push(g.applyMatrix4(m));
  }
  return { w, d };
}
function tint(g, c) {
  g = g.index ? g.toNonIndexed() : g;
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
export { merge, mulberry };
