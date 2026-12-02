"""process_cars.py -- turn the raw AI-generated car GLBs (~50 MB, 500k tris,
wheels fused into the body, random axes) into clean game assets.

For each car:
  1. rotate into the game frame: +Z forward, +Y up, ground at y=0, centred,
     scaled to a real 4.5 m length (fixes the "cars face the camera" bug)
  2. cut out the fused wheels (the game builds real spinning wheels instead)
     and, for car 1, the scissor doors that were modelled wide open
  3. shrink the textures (PNG 4096 -> JPEG 2048/1024)
  4. write an intermediate GLB, then gltfpack decimates it into
     LOD0 (~60k tris) and LOD1 (~12k tris) + a JSON with wheel hub positions

    python tools/process_cars.py
"""
import io
import json
import os
import struct
import subprocess
import sys

import numpy as np
from PIL import Image
from pygltflib import GLTF2

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'sol_rush', 'assets', 'cars')
TMP = os.path.join(ROOT, 'tools', '_tmp')
LENGTH = 4.5

CARS = [
    # src file, forward axis, raw wheel radius, rigged file (for hub centres)
    dict(id='veloce', src='96f7c32e-5076-4a3c-92ab-72022d00b907_0.glb', fwd=(0, 1, 0), wheel_r=0.078),
    dict(id='toro', src='0d319986-3aec-4548-9908-967c2b1364f5_0.glb', fwd=(-1, 0, 0), wheel_r=0.070, doors=True),
    dict(id='corsa', src='9080c51c-f74d-49fd-8ec2-71a1cf3e3140_0.glb', fwd=(-1, 0, 0), wheel_r=0.075),
]
UP = np.array([0, 0, -1.0])


def read_acc(g, blob, idx):
    a = g.accessors[idx]
    bv = g.bufferViews[a.bufferView]
    comp = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}[a.componentType]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a.type]
    off = (bv.byteOffset or 0) + (a.byteOffset or 0)
    arr = np.frombuffer(blob, dtype=comp, count=a.count * n, offset=off)
    return arr.reshape(a.count, n) if n > 1 else arr


def image_bytes(g, blob, i):
    bv = g.bufferViews[g.images[i].bufferView]
    return blob[(bv.byteOffset or 0):(bv.byteOffset or 0) + bv.byteLength]


def hubs_from_rigged(path):
    """Hub centres (raw model coords) from the earlier rig attempt's pivot nodes."""
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + n])
    return [np.array(nd['translation']) for nd in j['nodes'] if nd.get('name', '').startswith('Wheel_') and 'translation' in nd]


def write_glb(path, pos, nrm, uv, tris, imgs):
    """Minimal single-mesh GLB writer (positions/normals/uvs/indices + 3 JPEG textures)."""
    chunks, views, accs = [], [], []
    def add(data, target=None):
        off = sum(len(c) for c in chunks)
        pad = (-len(data)) % 4
        chunks.append(data + b'\0' * pad)
        v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target: v['target'] = target
        views.append(v)
        return len(views) - 1
    def acc(arr, typ, target):
        arr = np.ascontiguousarray(arr)
        v = add(arr.tobytes(), target)
        a = {'bufferView': v, 'componentType': 5126 if arr.dtype == np.float32 else 5125, 'count': len(arr), 'type': typ}
        if typ == 'VEC3': a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        accs.append(a)
        return len(accs) - 1
    ip = acc(pos.astype(np.float32), 'VEC3', 34962)
    inn = acc(nrm.astype(np.float32), 'VEC3', 34962)
    iu = acc(uv.astype(np.float32), 'VEC2', 34962)
    ii = acc(tris.reshape(-1).astype(np.uint32), 'SCALAR', 34963)
    images = [{'bufferView': add(im), 'mimeType': 'image/jpeg'} for im in imgs]
    gj = {
        'asset': {'version': '2.0', 'generator': 'process_cars.py'},
        'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'name': 'Body', 'mesh': 0}],
        'meshes': [{'primitives': [{'attributes': {'POSITION': ip, 'NORMAL': inn, 'TEXCOORD_0': iu}, 'indices': ii, 'material': 0}]}],
        'materials': [{'name': 'paint', 'doubleSided': True, 'normalTexture': {'index': 0},
                       'pbrMetallicRoughness': {'baseColorTexture': {'index': 1}, 'metallicRoughnessTexture': {'index': 2}}}],
        'textures': [{'source': i, 'sampler': 0} for i in range(3)],
        'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}],
        'images': images, 'accessors': accs, 'bufferViews': views,
        'buffers': [{'byteLength': sum(len(c) for c in chunks)}],
    }
    js = json.dumps(gj, separators=(',', ':')).encode()
    js += b' ' * ((-len(js)) % 4)
    bin_ = b''.join(chunks)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)))
        f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II', len(bin_), 0x004E4942)); f.write(bin_)


def jpeg(raw, size, q):
    im = Image.open(io.BytesIO(raw)).convert('RGB')
    im = im.resize((size, size), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, 'JPEG', quality=q, optimize=True)
    return b.getvalue()


def process(c):
    print('==', c['id'])
    g = GLTF2().load(os.path.join(ROOT, c['src']))
    blob = g.binary_blob()
    prim = g.meshes[0].primitives[0]
    pos = read_acc(g, blob, prim.attributes.POSITION).astype(np.float64)
    nrm = read_acc(g, blob, prim.attributes.NORMAL).astype(np.float64)
    uv = read_acc(g, blob, prim.attributes.TEXCOORD_0).astype(np.float64)
    tris = read_acc(g, blob, prim.indices).astype(np.int64).reshape(-1, 3)
    mat = g.materials[0]

    # --- 1. game frame: rows of R are the new x (left), y (up), z (forward) axes
    F = np.array(c['fwd'], float)
    X = np.cross(UP, F)
    R = np.stack([X, UP, F])
    P = pos @ R.T
    N = nrm @ R.T
    mn, mx = P.min(0), P.max(0)
    centre = np.array([(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2])
    s = LENGTH / (mx[2] - mn[2])
    P = (P - centre) * s
    r = c['wheel_r'] * s * 1.22    # the old rig measured only the rim; the tyre is ~22% larger
    # --- find the wheels from the geometry itself: the tyres are the lowest
    # points of the car, one contact patch per half (front / rear)
    half_w = np.abs(P[:, 0]).max()
    outer = np.abs(P[:, 0]) > 0.6 * half_w
    low = outer & (P[:, 1] < 0.04)
    hz_f = np.median(P[low & (P[:, 2] > 0), 2])
    hz_r = np.median(P[low & (P[:, 2] < 0), 2])
    hy = r
    band = outer & (np.abs(P[:, 1] - r) < 0.08) & ((np.abs(P[:, 2] - hz_f) < r * 0.6) | (np.abs(P[:, 2] - hz_r) < r * 0.6))
    tyre_outer = np.percentile(np.abs(P[band, 0]), 98)
    hx = tyre_outer - 0.14
    print(f'  length {mx[2]-mn[2]:.3f} raw -> {LENGTH} m  width {(mx[0]-mn[0])*s:.2f}  height {(mx[1]-mn[1])*s:.2f}  wheel r {r:.3f}')
    print(f'  hubs: x ±{hx:.3f}  y {hy:.3f}  z front {hz_f:.3f} rear {hz_r:.3f}')

    # --- 2. cut fused wheels: triangles inside each wheel's cylinder, outboard part only
    cen = P[tris].mean(1)
    keep = np.ones(len(tris), bool)
    for hz in (hz_f, hz_r):
        for side in (-1, 1):
            d = np.hypot(cen[:, 1] - hy, cen[:, 2] - hz)
            lateral = cen[:, 0] * side
            inside = (d < r * 1.06) & (lateral > hx - 0.30)
            keep &= ~inside
    if c.get('doors'):
        # scissor doors stick up above the roofline in the middle of the car
        H_ = (mx[1] - mn[1]) * s
        roof = np.percentile(cen[np.abs(cen[:, 0]) < 0.3][:, 1], 99.0)
        door = (cen[:, 1] > roof + 0.02) & (np.abs(cen[:, 2]) < 1.3)
        door |= (np.abs(cen[:, 0]) > 1.05) & (cen[:, 1] > 0.75 * H_)      # door panels splayed out sideways
        print(f'  door cut: roof {roof:.2f} m, removed {door.sum()} tris')
        keep &= ~door
    print(f'  wheel/door cut removed {len(tris) - keep.sum()} of {len(tris)} tris')
    tris = tris[keep]
    used = np.unique(tris)
    remap = -np.ones(len(P), np.int64); remap[used] = np.arange(len(used))
    P, N, U, T = P[used], N[used], uv[used], remap[tris]

    # --- 3. textures
    ni = mat.normalTexture.index
    bi = mat.pbrMetallicRoughness.baseColorTexture.index
    mi = mat.pbrMetallicRoughness.metallicRoughnessTexture.index
    src = lambda t: g.textures[t].source
    imgs = [jpeg(image_bytes(g, blob, src(ni)), 1024, 90),
            jpeg(image_bytes(g, blob, src(bi)), 2048, 88),
            jpeg(image_bytes(g, blob, src(mi)), 1024, 88)]
    os.makedirs(TMP, exist_ok=True); os.makedirs(OUT, exist_ok=True)
    mid = os.path.join(TMP, c['id'] + '_mid.glb')
    write_glb(mid, P, N, U, T, imgs)
    print(f'  intermediate {os.path.getsize(mid) / 1e6:.1f} MB')

    # --- 4. decimate (meshoptimizer via gltfpack): LOD0 + LOD1
    npx = 'npx.cmd' if os.name == 'nt' else 'npx'
    for name, ratio in (('', 0.13), ('_lod1', 0.025)):
        o = os.path.join(OUT, c['id'] + name + '.glb')
        cmd = [npx, '-y', 'gltfpack', '-i', mid, '-o', o, '-si', str(ratio), '-kn']
        if name: cmd += ['-sa']
        subprocess.run(cmd, check=True)
        print(f'  -> {os.path.basename(o)} {os.path.getsize(o) / 1e6:.2f} MB')
    return {'id': c['id'], 'wheelR': round(r, 4), 'hubX': round(hx, 4), 'hubY': round(hy, 4),
            'hubZf': round(hz_f, 4), 'hubZr': round(hz_r, 4),
            'width': round((mx[0] - mn[0]) * s, 3), 'height': round((mx[1] - mn[1]) * s, 3), 'length': LENGTH}


if __name__ == '__main__':
    only = sys.argv[1:]
    meta = {}
    mpath = os.path.join(OUT, 'cars.json')
    if os.path.exists(mpath): meta = json.load(open(mpath))
    for c in CARS:
        if only and c['id'] not in only: continue
        meta[c['id']] = process(c)
    json.dump(meta, open(mpath, 'w'), indent=1)
    print(json.dumps(meta, indent=1))
