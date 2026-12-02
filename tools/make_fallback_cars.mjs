// make_fallback_cars.mjs -- rebuilds the car .glb files that were lost in the
// Google Drive transfer. The game loads assets/cars/<id>.glb + <id>_lod1.glb
// for every id in assets/cars/cars.json; only veloce_lod1.glb survived.
//
// The original source models (source_art/) were lost too, so these fallbacks
// simple procedural silhouettes (boxes + roof wedges) sized from each car's
// cars.json metadata. They load with the game's own GLTFLoader and keep the
// playfields identical (wheels, dimensions, paints). Replace them with real
// models converted by tools/process_cars.py as soon as the source art is back.
//
// Usage:  node tools/make_fallback_cars.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = join(dirname(fileURLToPath(import.meta.url)), '..', 'sol_rush');
const META = JSON.parse(readFileSync(join(GAME, 'assets', 'cars', 'cars.json'), 'utf8'));

// per-car paint tint (the game repaints with hue rotation, so any saturated base works)
const COLOR = {
  veloce: [1.0, 0.3, 0.26, 1],
  toro:   [1.0, 0.74, 0.15, 1],
  corsa:  [0.32, 0.6, 1.0, 1],
};

const pad4 = (n) => (n % 4 ? n + 4 - (n % 4) : n);

function box(cx, cy, cz, rx, ry, rz) {
  const p = [
    [-rx, -ry, -rz], [rx, -ry, -rz], [rx, ry, -rz], [-rx, ry, -rz],
    [-rx, -ry, rz], [rx, -ry, rz], [rx, ry, rz], [-rx, ry, rz],
  ].map(([x, y, z]) => [x + cx, y + cy, z + cz]);
  const faces = [
    [[4, 5, 6, 7], [0, 0, 1]], [[1, 2, 3, 0], [0, 0, -1]],
    [[5, 6, 2, 1], [1, 0, 0]], [[0, 3, 7, 4], [-1, 0, 0]],
    [[7, 6, 2, 3], [0, 1, 0]], [[0, 1, 5, 4], [0, -1, 0]],
  ];
  const pos = [], nrm = [];
  const idx = []; let base = 0;
  for (const [q, n] of faces) {
    for (const i of q) { const [x, y, z] = p[i]; pos.push(x, y, z); nrm.push(n[0], n[1], n[2]); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    base += 4;
  }
  return { pos, nrm, idx };
}

function wedge(cx, cy, cz, rx, ryF, ryB, rz, forward) {
  // tapered cabin: 6 faces, front edge height ryF, rear edge ryB
  const y0 = Math.min(ryF, ryB) * 0, h0 = cy;
  const p = [
    [cx - rx, cy + y0, cz - rz], [cx + rx, cy + y0, cz - rz],
    [cx + rx, cy + ryF, cz - rz], [cx - rx, cy + ryF, cz - rz],
    [cx - rx, cy + y0, cz + rz], [cx + rx, cy + y0, cz + rz],
    [cx + rx, cy + ryB, cz + rz], [cx - rx, cy + ryB, cz + rz],
  ];
  const pos = [], nrm = [];
  const idx = [];
  const faces = [
    [[0, 3, 2, 1], [0, 0, -1]], [[4, 5, 6, 7], [0, 0, 1]],
    [[1, 2, 6, 5], [1, 0, 0]], [[0, 4, 7, 3], [-1, 0, 0]],
    [[3, 7, 6, 2], [0, 1, forward ? 0.35 : -0.35]],
  ];
  let base = 0;
  for (const [q, n] of faces) {
    for (const i of q) { const [x, y, z] = p[i]; pos.push(x, y, z); nrm.push(n[0], n[1], n[2]); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    base += 4;
  }
  return { pos, nrm, idx };
}

function mergeParts(parts) {
  const pos = [], nrm = [], idx = []; let base = 0;
  for (const g of parts) {
    pos.push(...g.pos); nrm.push(...g.nrm);
    for (const i of g.idx) idx.push(i + base);
    base += g.pos.length / 3;
  }
  return { pos, nrm, idx };
}

function shapes(id, M) {
  const w = M.width / 2, L = M.length / 2, h = M.height;
  const y = M.hubY;                       // wheel radius = ride height reference
  const body = box(0, y + h * 0.15, 0, w * 0.94, h * 0.28, L * 0.95);
  if (id === 'toro') {                    // Furia Roadster: open top, low hump
    return mergeParts([
      body,
      wedge(0, y + h * 0.42, -0.1, w * 0.6, h * 0.16, -h * 0.06, 0.45, true),
      box(0, y + h * 0.34, L * 0.75, w * 0.5, h * 0.09, 0.14),
    ]);
  }
  if (id === 'corsa') {                   // Lince GT: mid cabin, long deck
    return mergeParts([
      body,
      wedge(0, y + h * 0.4, M.hubZf * -0.28, w * 0.74, h * 0.2, h * 0.4, 1.05, true),
      box(0, y + h * 0.33, -L * 0.66, w * 0.86, h * 0.16, 0.62),
    ]);
  }
  // veloce hypercar: long nose, mid cockpit, high tail
  return mergeParts([
    box(0, y + h * 0.12, L * 0.58, w * 0.8, h * 0.22, L * 0.42),
    wedge(0, y + h * 0.4, -0.1, w * 0.78, h * 0.22, h * 0.5, 1.15, true),
    box(0, y + h * 0.32, -L * 0.66, w * 0.88, h * 0.2, 0.55),
  ]);
}

function buildGlb(pos, nrm, idx, color) {
  const posB = new Float32Array(pos), nrmB = new Float32Array(nrm), idxB = new Uint16Array(idx);
  const minmax = [Infinity, Infinity, Infinity], maxv = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < posB.length; i += 3) {
    for (let k = 0; k < 3; k++) { minmax[k] = Math.min(minmax[k], posB[i + k]); maxv[k] = Math.max(maxv[k], posB[i + k]); }
  }
  const views = [{}, {}, {}];
  const bin = new Uint8Array(pad4(posB.byteLength) + pad4(nrmB.byteLength) + pad4(idxB.byteLength));
  let o = 0;
  const put = (arr, v) => { bin.set(new Uint8Array(arr.buffer, 0, arr.byteLength), o); v.buffer = 0; v.byteOffset = o; v.byteLength = arr.byteLength; o = pad4(o + arr.byteLength); };
  put(posB, views[0]); put(nrmB, views[1]); put(idxB, views[2]);
  const gltf = {
    asset: { version: '2.0', generator: 'sol-rush fallback car builder' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'body' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0, mode: 4 }] }],
    materials: [{ name: 'paint', pbrMetallicRoughness: { baseColorFactor: color, metallicFactor: 0.7, roughnessFactor: 0.4 } }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: posB.length / 3, type: 'VEC3', min: minmax, max: maxv },
      { bufferView: 1, componentType: 5126, count: nrmB.length / 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: idxB.length, type: 'SCALAR' },   // Uint16 = UNSIGNED_SHORT
    ],
    bufferViews: views,
    buffers: [{ byteLength: bin.length }],
  };
  const json = Buffer.from(JSON.stringify(gltf));
  const jsonPad = Buffer.alloc(pad4(json.length), 0x20); json.copy(jsonPad);   // pad with spaces per spec
  const out = Buffer.alloc(12 + 8 + jsonPad.length + 8 + bin.length);
  out.write('glTF', 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(jsonPad.length, 12); out.write('JSON', 16); jsonPad.copy(out, 20);
  const bOff = 20 + jsonPad.length;
  out.writeUInt32LE(bin.length, bOff); out.write('BIN\x00', bOff + 4);
  Buffer.from(bin.buffer, bin.byteOffset, bin.length).copy(out, bOff + 8);
  return out;
}

for (const id of Object.keys(META)) {
  const sh = shapes(id, META[id]);
  for (const lod of ['', '_lod1']) {
    const glb = buildGlb(sh.pos, sh.nrm, sh.idx, COLOR[id]);
    writeFileSync(join(GAME, 'assets', 'cars', `${id}${lod}.glb`), glb);
    console.log(`wrote assets/cars/${id}${lod}.glb (${glb.length} bytes, ${(sh.idx.length / 3)} tris)`);
  }
}
console.log('fallback car models written. NOTE: replace with real models (tools/process_cars.py) when the source art is recovered.');
