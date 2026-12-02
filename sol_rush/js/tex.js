// tex.js -- every environment texture is painted procedurally on a canvas at
// load time (no image files): asphalt + normal map, sand, grass detail,
// concrete festival barriers, house facades, thatch, bark, alpha-tested
// foliage cards, shop signs, festival banners.
import * as THREE from 'three';

const cache = {};
function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// textures made for one race (not cached): World.dispose() frees them
const perRace = (t) => { t.userData.perRace = true; return t; };
function tex(c, { repeat = true, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}
// value noise painted as blurred blobs at several scales -> natural variation
function noiseLayer(g, w, h, r, scale, alpha, dark) {
  const n = Math.round((w * h) / (scale * scale) * 1.4);
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = r() * h, s = scale * (0.5 + r());
    const v = r();
    g.fillStyle = (dark ? v < 0.5 : v < 0.5) ? `rgba(0,0,0,${alpha * r()})` : `rgba(255,255,255,${alpha * r()})`;
    g.beginPath(); g.ellipse(x, y, s, s * (0.5 + r()), r() * 3, 0, 7); g.fill();
    // wrap so the texture tiles seamlessly
    if (x < s) { g.beginPath(); g.ellipse(x + w, y, s, s, 0, 0, 7); g.fill(); }
    if (y < s) { g.beginPath(); g.ellipse(x, y + h, s, s, 0, 0, 7); g.fill(); }
  }
}
function speckle(g, w, h, r, n, a) {
  for (let i = 0; i < n; i++) {
    const v = r();
    g.fillStyle = v < 0.5 ? `rgba(0,0,0,${a * r()})` : `rgba(255,255,255,${a * r()})`;
    const s = 1 + r() * 2; g.fillRect(r() * w, r() * h, s, s);
  }
}
// height (luminance) canvas -> tangent-space normal map
function normalFrom(c, strength) {
  const w = c.width, h = c.height, src = c.getContext('2d').getImageData(0, 0, w, h).data;
  const [o, g] = cv(w, h), img = g.createImageData(w, h), d = img.data;
  const L = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (L(x + 1, y) - L(x - 1, y)) * strength, dy = (L(x, y + 1) - L(x, y - 1)) * strength;
    const len = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    d[i] = (-dx / len * 0.5 + 0.5) * 255; d[i + 1] = (dy / len * 0.5 + 0.5) * 255; d[i + 2] = (1 / len * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return tex(o, { srgb: false });
}

export const Tex = {
  // road: u = across 16 m of asphalt (edge line to edge line), v = 32 m along.
  //   'road'    public highway: 4 lanes (dashed white lane lines), double yellow centre,
  //             solid white edges, tar-sealed cracks, patches, oil drips in each lane
  //   'street'  downtown: the same markings, darker and more patched, manhole covers
  //   'circuit' race track: dashed white centre, bright edge lines, rubbered-in racing line
  // Returns { map, normalMap, roughnessMap }: the polished wheel tracks are smoother,
  // so they catch the sun like real worn asphalt.
  hires: false,
  asphalt(style = 'road') {
    const key = 'asphalt_' + style + (this.hires ? '_hi' : '');
    if (cache[key]) return cache[key];
    const K = this.hires ? 2 : 1, W = 512 * K, H = 1024 * K, r = rng(style === 'street' ? 5 : 3);
    const [c, g] = cv(W, H);
    g.fillStyle = style === 'circuit' ? '#1f2023' : style === 'street' ? '#232427' : '#27282b'; g.fillRect(0, 0, W, H);
    noiseLayer(g, W, H, r, 70 * K, 0.06); noiseLayer(g, W, H, r, 12 * K, 0.05);
    // fine aggregate: 1 px grains at low contrast, a few lighter stones
    const img = g.getImageData(0, 0, W, H), px = img.data;
    for (let i = 0; i < px.length; i += 4) { const v = (r() - 0.5) * 34 + (r() < 0.012 ? 38 : 0); px[i] += v; px[i + 1] += v; px[i + 2] += v; }
    g.putImageData(img, 0, 0);
    speckle(g, W, H, r, 9000 * K * K, 0.12);
    // roughness canvas drawn alongside (grey = 0.9 matt; darker = smoother)
    const [rc, rg] = cv(W / 2, H / 2); rg.fillStyle = 'rgb(230,230,230)'; rg.fillRect(0, 0, W / 2, H / 2);
    // polished wheel tracks in each lane (and the racing line on a circuit)
    const tracks = style === 'circuit' ? [0.3, 0.42, 0.58, 0.7] : [0.08, 0.2, 0.3, 0.42, 0.58, 0.7, 0.8, 0.92];
    for (const u of tracks) {
      const gr = g.createLinearGradient((u - 0.045) * W, 0, (u + 0.045) * W, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, style === 'circuit' ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect((u - 0.045) * W, 0, 0.09 * W, H);
      const rgr = rg.createLinearGradient((u - 0.045) * W / 2, 0, (u + 0.045) * W / 2, 0);
      rgr.addColorStop(0, 'rgba(120,120,120,0)'); rgr.addColorStop(0.5, 'rgba(120,120,120,0.55)'); rgr.addColorStop(1, 'rgba(120,120,120,0)');
      rg.fillStyle = rgr; rg.fillRect((u - 0.045) * W / 2, 0, 0.09 * W / 2, H / 2);
    }
    // oil drips down the middle of each lane
    if (style !== 'circuit') for (const u of [0.125, 0.375, 0.625, 0.875]) {
      for (let i = 0; i < 60 * K; i++) { g.fillStyle = `rgba(8,8,10,${0.08 + r() * 0.12})`; g.beginPath(); g.ellipse((u + (r() - 0.5) * 0.05) * W, r() * H, (2 + r() * 6) * K, (3 + r() * 10) * K, 0, 0, 7); g.fill(); }
    }
    // tar-sealed cracks (long, meandering, glossy) + rectangular repair patches with hard edges
    g.lineCap = 'round';
    for (let i = 0; i < (style === 'circuit' ? 5 : 14); i++) {
      let x = r() * W, y = r() * H; const w = (1.2 + r() * 2.2) * K;
      g.strokeStyle = 'rgba(12,12,14,0.45)'; g.lineWidth = w * 0.7; g.beginPath(); g.moveTo(x, y);
      rg.strokeStyle = 'rgb(90,90,90)'; rg.lineWidth = w; rg.beginPath(); rg.moveTo(x / 2, y / 2);
      const along = r() < 0.6;
      for (let k = 0; k < 10; k++) { x += (along ? (r() - 0.5) * 18 : 12 + r() * 20) * K * (r() < 0.5 ? 1 : -1) * (along ? 1 : 0.6); y += (along ? 14 + r() * 26 : (r() - 0.5) * 16) * K; g.lineTo(x, y); rg.lineTo(x / 2, y / 2); }
      g.stroke(); rg.stroke();
    }
    const patches = style === 'street' ? 12 : style === 'circuit' ? 2 : 6;
    for (let i = 0; i < patches; i++) {
      const pw = (40 + r() * 110) * K, ph = (40 + r() * 200) * K, x = r() * (W - pw), y = r() * H, lighter = r() < 0.5;
      g.fillStyle = lighter ? 'rgba(90,90,92,0.18)' : 'rgba(8,8,10,0.3)'; g.fillRect(x, y, pw, ph);
      g.strokeStyle = 'rgba(5,5,6,0.55)'; g.lineWidth = 2 * K; g.strokeRect(x, y, pw, ph);
      rg.fillStyle = lighter ? 'rgb(245,245,245)' : 'rgb(200,200,200)'; rg.fillRect(x / 2, y / 2, pw / 2, ph / 2);
    }
    if (style === 'street') for (let i = 0; i < 2; i++) {                       // manhole covers in the lanes
      const x = [0.125, 0.875][i] * W, y = (0.25 + i * 0.5) * H, R = 22 * K;
      g.fillStyle = '#1a1a1c'; g.beginPath(); g.arc(x, y, R, 0, 7); g.fill();
      g.strokeStyle = 'rgba(120,120,125,0.5)'; g.lineWidth = 2 * K; for (let k = 4; k < R; k += 5 * K) { g.beginPath(); g.arc(x, y, k, 0, 7); g.stroke(); }
      rg.fillStyle = 'rgb(140,140,140)'; rg.beginPath(); rg.arc(x / 2, y / 2, R / 2, 0, 7); rg.fill();
    }
    const height = document.createElement('canvas'); height.width = W; height.height = H; height.getContext('2d').drawImage(c, 0, 0);
    // painted lines, worn at the edges and in the wheel tracks
    const line = (u, col, wpx, y0 = 0, y1 = 1) => {
      g.fillStyle = col; g.fillRect(u * W - wpx / 2, y0 * H, wpx, (y1 - y0) * H);
      g.fillStyle = 'rgba(60,60,62,0.4)'; for (let i = 0; i < 260 * K * (y1 - y0) + 20; i++) g.fillRect(u * W - wpx / 2 + r() * wpx, (y0 + r() * (y1 - y0)) * H, 2 * K, (2 + r() * 4) * K);
      rg.fillStyle = 'rgb(175,175,175)'; rg.fillRect((u * W - wpx / 2) / 2, y0 * H / 2, wpx / 2, (y1 - y0) * H / 2);
    };
    const WHITE = '#e9e9e2', YEL = '#e2b42a';
    line(0.025, WHITE, 8 * K); line(0.975, WHITE, 8 * K);
    if (style === 'circuit') {                                 // dashed centre: 6 m paint, 10 m gap (32 m per tile)
      for (const [y0, y1] of [[0, 0.1875], [0.5, 0.6875]]) line(0.5, '#e4e4de', 6 * K, y0, y1);
    } else {
      line(0.492, YEL, 5 * K); line(0.508, YEL, 5 * K);          // double yellow centre
      for (const u of [0.25, 0.75]) for (const y0 of [0, 0.5]) line(u, WHITE, 5 * K, y0, y0 + 0.094);   // lane lines: 3 m dash, 13 m gap
    }
    const map = tex(c), normalMap = normalFrom(height, 3.2), roughnessMap = tex(rc, { srgb: false });
    return (cache[key] = { map, normalMap, roughnessMap });
  },
  // downtown pavement: 1.5 m concrete slabs with joints and stains (u across, v along, 6 m per tile)
  pavement() {
    if (cache.pavement) return cache.pavement;
    const [c, g] = cv(256, 256), r = rng(51);
    g.fillStyle = '#9d9a94'; g.fillRect(0, 0, 256, 256);
    noiseLayer(g, 256, 256, r, 14, 0.1); speckle(g, 256, 256, r, 9000, 0.18);
    g.strokeStyle = 'rgba(40,38,36,0.55)'; g.lineWidth = 2;
    for (let k = 0; k <= 256; k += 64) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 256); g.stroke(); g.beginPath(); g.moveTo(0, k); g.lineTo(256, k); g.stroke(); }
    for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(30,28,26,${0.08 + r() * 0.12})`; g.beginPath(); g.ellipse(r() * 256, r() * 256, 4 + r() * 12, 3 + r() * 8, r() * 3, 0, 7); g.fill(); }
    return (cache.pavement = tex(c));
  },
  // corner warning sign: black arrows on yellow (points right; mirrored for left turns)
  chevron() {
    if (cache.chevron) return cache.chevron;
    const [c, g] = cv(128, 128);
    g.fillStyle = '#f2c417'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#111';
    for (const x0 of [18, 62]) { g.beginPath(); g.moveTo(x0, 20); g.lineTo(x0 + 22, 20); g.lineTo(x0 + 52, 64); g.lineTo(x0 + 22, 108); g.lineTo(x0, 108); g.lineTo(x0 + 30, 64); g.closePath(); g.fill(); }
    g.strokeStyle = '#111'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 122);
    return (cache.chevron = tex(c, { repeat: false }));
  },
  // street-circuit catch fence: chain link (alpha tested) with a top rail
  fence() {
    if (cache.fence) return cache.fence;
    const [c, g] = cv(128, 128);
    g.clearRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(190,195,200,1)'; g.lineWidth = 2.2;
    for (let k = -128; k < 256; k += 16) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 128, 128); g.stroke(); g.beginPath(); g.moveTo(k + 128, 0); g.lineTo(k, 128); g.stroke(); }
    g.fillStyle = 'rgba(160,165,170,1)'; g.fillRect(0, 0, 128, 7); g.fillRect(0, 0, 6, 128);
    const t = tex(c); t.colorSpace = THREE.SRGBColorSpace; return (cache.fence = t);
  },
  // zebra crossing across the full road width (u across 16 m)
  crosswalk() {
    if (cache.crosswalk) return cache.crosswalk;
    const [c, g] = cv(512, 64), r = rng(61);
    g.clearRect(0, 0, 512, 64);
    for (let x = 16; x < 500; x += 40) { g.fillStyle = '#eceae2'; g.fillRect(x, 0, 22, 64); }
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(0,0,0,${0.3 + r() * 0.6})`; g.fillRect(r() * 512, r() * 64, 2, 2 + r() * 4); }
    g.globalCompositeOperation = 'source-over';
    return (cache.crosswalk = tex(c, { repeat: false }));
  },
  sand(tint) {
    const key = 'sand' + tint;
    if (cache[key]) return cache[key];
    const [c, g] = cv(256, 256), r = rng(5);
    g.fillStyle = tint || '#c9b38a'; g.fillRect(0, 0, 256, 256);
    noiseLayer(g, 256, 256, r, 20, 0.12); speckle(g, 256, 256, r, 16000, 0.3);
    for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(90,80,60,${0.3 * r()})`; g.beginPath(); g.arc(r() * 256, r() * 256, 1 + r() * 2.5, 0, 7); g.fill(); }
    return (cache[key] = tex(c));
  },
  // grey-ish detail texture multiplied with terrain vertex colours
  ground() {
    if (cache.ground) return cache.ground;
    const [c, g] = cv(512, 512), r = rng(9);
    g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, 512, 512);
    noiseLayer(g, 512, 512, r, 50, 0.12); noiseLayer(g, 512, 512, r, 10, 0.1);
    for (let i = 0; i < 9000; i++) {                         // grass blade strokes
      const x = r() * 512, y = r() * 512, l = 3 + r() * 6, a = (r() - 0.5) * 0.8;
      g.strokeStyle = r() < 0.5 ? `rgba(0,0,0,${0.18 * r()})` : `rgba(255,255,255,${0.2 * r()})`;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.sin(a) * l, y - Math.cos(a) * l); g.stroke();
    }
    return (cache.ground = tex(c));
  },
  concrete() {           // jersey barrier, 12 m of length per texture repeat, festival stencils
    if (cache.concrete) return cache.concrete;
    const [c, g] = cv(1024, 128), r = rng(12);
    g.fillStyle = '#a9a8a3'; g.fillRect(0, 0, 1024, 128);
    noiseLayer(g, 1024, 128, r, 16, 0.12); speckle(g, 1024, 128, r, 14000, 0.25);
    g.fillStyle = 'rgba(60,55,50,0.35)'; g.fillRect(0, 100, 1024, 28);            // road grime at the base
    for (let x = 0; x < 1024; x += 341) { g.fillStyle = 'rgba(40,40,40,0.5)'; g.fillRect(x, 0, 3, 128); } // segment joints
    g.save(); g.font = 'italic 900 44px Bahnschrift, "Arial Narrow", Arial, sans-serif'; g.fillStyle = '#2b2a2c';
    g.fillText('SOL', 60, 58); g.font = 'italic 700 30px Bahnschrift, "Arial Narrow", Arial, sans-serif'; g.fillText('FESTIVAL', 60, 90);
    g.fillStyle = '#e8337a'; g.beginPath(); g.arc(165, 42, 13, 0, 7); g.fill();
    g.restore();
    return (cache.concrete = tex(c));
  },
  // one 4 m x 3.4 m wall bay of Mexican plaster with a barred window; tinted per house by vertex colour
  facade() {
    if (cache.facade) return cache.facade;
    const W = 512, H = 512, r = rng(21);
    const [c, g] = cv(W, H);
    // left half: window bay, right half: door bay
    g.fillStyle = '#efece6'; g.fillRect(0, 0, W, H);
    noiseLayer(g, W, H, r, 30, 0.08); speckle(g, W, H, r, 12000, 0.12);
    for (let i = 0; i < 25; i++) { g.fillStyle = `rgba(120,100,80,${0.08 * r()})`; g.fillRect(r() * W, r() * H * 0.3 + H * 0.7, 20 + r() * 60, 8 + r() * 30); } // damp stains
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, H - 40, W, 40);                 // painted plinth band
    const win = (x, y, w, h) => {
      g.fillStyle = '#e0dcd2'; g.fillRect(x - 8, y - 8, w + 16, h + 16);           // frame
      const gr = g.createLinearGradient(x, y, x + w, y + h); gr.addColorStop(0, '#26303a'); gr.addColorStop(1, '#4a5866');
      g.fillStyle = gr; g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + 4, y + 4, w * 0.35, h - 8);
      g.fillStyle = '#1e1e1e'; for (let k = 1; k < 5; k++) g.fillRect(x + (k * w) / 5 - 2, y, 4, h);  // iron bars
      g.fillRect(x, y + h / 2 - 2, w, 4);
    };
    win(60, 150, 140, 170);
    g.fillStyle = '#e0dcd2'; g.fillRect(310, 110, 150, 362);                          // door
    g.fillStyle = '#6b4a2e'; g.fillRect(322, 122, 126, 350);
    g.fillStyle = 'rgba(0,0,0,0.25)'; for (let k = 0; k < 6; k++) g.fillRect(322, 130 + k * 57, 126, 3);
    g.fillStyle = '#c9a44a'; g.beginPath(); g.arc(430, 300, 5, 0, 7); g.fill();
    // top-left 32px: plain plaster used for roofs / plain walls
    return (cache.facade = tex(c));
  },
  thatch() {
    if (cache.thatch) return cache.thatch;
    const [c, g] = cv(256, 256), r = rng(31);
    g.fillStyle = '#8a6d3e'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      const x = r() * 256, y = r() * 256, l = 10 + r() * 26;
      g.strokeStyle = `rgba(${170 + r() * 60},${130 + r() * 50},${70 + r() * 30},${0.5 + r() * 0.5})`;
      g.lineWidth = 1 + r();
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 4, y + l); g.stroke();
    }
    g.fillStyle = 'rgba(40,25,10,0.35)'; for (let y = 0; y < 256; y += 32) g.fillRect(0, y, 256, 5);
    return (cache.thatch = tex(c));
  },
  bark(color) {
    const key = 'bark' + color;
    if (cache[key]) return cache[key];
    const [c, g] = cv(128, 256), r = rng(41);
    g.fillStyle = color; g.fillRect(0, 0, 128, 256);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(0,0,0,${0.25 * r()})`; g.fillRect(r() * 128, r() * 256, 2 + r() * 3, 10 + r() * 40); }
    for (let y = 0; y < 256; y += 18 + r() * 6) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, y, 128, 3); } // palm rings
    return (cache[key] = tex(c));
  },
  rock(color) {
    const key = 'rock' + color;
    if (cache[key]) return cache[key];
    const [c, g] = cv(256, 256), r = rng(51);
    g.fillStyle = color; g.fillRect(0, 0, 256, 256);
    noiseLayer(g, 256, 256, r, 26, 0.18); noiseLayer(g, 256, 256, r, 8, 0.15); speckle(g, 256, 256, r, 9000, 0.25);
    g.strokeStyle = 'rgba(0,0,0,0.3)';
    for (let i = 0; i < 30; i++) { g.lineWidth = 1 + r() * 2; let x = r() * 256, y = r() * 256; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 40; y += (r() - 0.3) * 20; g.lineTo(x, y); } g.stroke(); }
    return (cache[key] = tex(c));
  },
  // ---- alpha-tested foliage cards ----
  leaves(hue) {          // broadleaf canopy cluster
    const key = 'leaves' + hue;
    if (cache[key]) return cache[key];
    const [c, g] = cv(256, 256), r = rng(61 + hue);
    for (let i = 0; i < 520; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 110;
      const x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d * 0.9;
      const l = 30 + r() * 30, s = 38 + r() * 25;
      g.fillStyle = `hsl(${hue + (r() - 0.5) * 18},${s}%,${26 + r() * 28 - d * 0.07}%)`;
      g.save(); g.translate(x, y); g.rotate(r() * 7); g.beginPath(); g.ellipse(0, 0, 5 + r() * 4, 10 + r() * 6, 0, 0, 7); g.fill(); g.restore();
    }
    const t = tex(c, { repeat: false }); t.generateMipmaps = true;
    return (cache[key] = t);
  },
  frond() {              // palm frond: central rib + drooping leaflets, length along v
    if (cache.frond) return cache.frond;
    const [c, g] = cv(128, 512), r = rng(71);
    g.lineCap = 'round';
    for (let y = 20; y < 500; y += 7) {
      const t = y / 512, len = 58 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 6;
      for (const side of [-1, 1]) {
        g.strokeStyle = `hsl(${88 + (r() - 0.5) * 16},${40 + r() * 20}%,${22 + r() * 16}%)`;
        g.lineWidth = 3 + r() * 2;
        g.beginPath(); g.moveTo(64, y); g.quadraticCurveTo(64 + side * len * 0.5, y + 6, 64 + side * len, y + 22 + r() * 8); g.stroke();
      }
    }
    g.strokeStyle = '#6d7a3a'; g.lineWidth = 4; g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 512); g.stroke();
    return (cache.frond = tex(c, { repeat: false }));
  },
  pine() {
    if (cache.pine) return cache.pine;
    const [c, g] = cv(256, 256), r = rng(81);
    for (let i = 0; i < 1800; i++) {
      const x = 128 + (r() - 0.5) * 230 * (1 - r() * 0.3), y = 20 + r() * 220;
      if (Math.abs(x - 128) > (y - 10) * 0.55) continue;           // triangular branch silhouette
      g.strokeStyle = `hsl(${120 + (r() - 0.5) * 20},${30 + r() * 20}%,${12 + r() * 16}%)`;
      g.lineWidth = 1.5 + r();
      const a = (r() - 0.5) * 1.2 + Math.PI / 2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 12, y + Math.sin(a) * 12); g.stroke();
    }
    return (cache.pine = tex(c, { repeat: false }));
  },
  grass(hue, light) {
    const key = 'grass' + hue + light;
    if (cache[key]) return cache[key];
    const [c, g] = cv(128, 128), r = rng(91);
    for (let i = 0; i < 90; i++) {
      const x = 6 + r() * 116, h = 50 + r() * 74, lean = (r() - 0.5) * 30;
      g.fillStyle = `hsl(${hue + (r() - 0.5) * 20},${35 + r() * 20}%,${light + r() * 18}%)`;
      g.beginPath(); g.moveTo(x - 2.5, 128); g.quadraticCurveTo(x + lean * 0.3, 128 - h * 0.6, x + lean, 128 - h); g.lineTo(x + 2.5, 128); g.fill();
    }
    return (cache[key] = tex(c, { repeat: false }));
  },
  // shop signs atlas: 4 x 2 signs of 256x96
  signs() {
    if (cache.signs) return cache.signs;
    const [c, g] = cv(1024, 192);
    const S = [['TACOS', '#c0392b', '#fff'], ['FARMACIA', '#1e8449', '#fff'], ['MERCADO', '#f4d03f', '#222'], ['HOTEL SOL', '#2e86c1', '#fff'],
      ['CERVEZA', '#e67e22', '#fff'], ['TORTILLERIA', '#8e44ad', '#fff'], ['PANADERIA', '#d35400', '#fff'], ['TALLER', '#34495e', '#fff']];
    S.forEach(([t, bg, fg], i) => {
      const x = (i % 4) * 256, y = Math.floor(i / 4) * 96;
      g.fillStyle = bg; g.fillRect(x + 4, y + 4, 248, 88);
      g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(x + 4, y + 4, 248, 10);
      g.fillStyle = fg; g.font = 'italic 800 40px Bahnschrift, "Arial Narrow", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(t, x + 128, y + 50, 230);
    });
    return (cache.signs = tex(c, { repeat: false }));
  },
  banner(text, sub) {    // festival gate banner (pink / white graphic)
    const [c, g] = cv(1024, 192);
    const gr = g.createLinearGradient(0, 0, 1024, 0); gr.addColorStop(0, '#ff2e88'); gr.addColorStop(0.5, '#b21f8c'); gr.addColorStop(1, '#ff2e88');
    g.fillStyle = gr; g.fillRect(0, 0, 1024, 192);
    g.fillStyle = 'rgba(255,255,255,0.9)';
    for (let x = -200; x < 1100; x += 90) { g.beginPath(); g.moveTo(x, 192); g.lineTo(x + 40, 192); g.lineTo(x + 140, 0); g.lineTo(x + 100, 0); g.fill(); }
    g.fillStyle = '#fff'; g.fillRect(260, 30, 504, 132);
    g.fillStyle = '#1a1030'; g.font = 'italic 900 78px Bahnschrift, "Arial Narrow", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 512, 88, 480);
    g.font = 'italic 600 28px Bahnschrift, Arial, sans-serif'; g.fillStyle = '#e8337a'; g.fillText(sub || 'FESTIVAL MÉXICO', 512, 140);
    return perRace(tex(c, { repeat: false }));
  },
  checkpoint() {         // tall inflatable pillar, text runs vertically
    if (cache.cp) return cache.cp;
    const [c, g] = cv(128, 1024);
    const gr = g.createLinearGradient(0, 0, 128, 0); gr.addColorStop(0, '#b8e000'); gr.addColorStop(0.5, '#e4ff3a'); gr.addColorStop(1, '#a8cc00');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 1024);
    g.save(); g.translate(64, 512); g.rotate(-Math.PI / 2);
    g.fillStyle = '#1a2a00'; g.font = 'italic 900 70px Bahnschrift, "Arial Narrow", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('CHECKPOINT', 0, 4); g.restore();
    return (cache.cp = tex(c, { repeat: false }));
  },
  checker() {
    if (cache.checker) return cache.checker;
    const [c, g] = cv(256, 32);
    for (let x = 0; x < 32; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4'; g.fillRect(x * 8, y * 8, 8, 8); }
    const t = tex(c); t.magFilter = THREE.NearestFilter; return (cache.checker = t);
  },
  // red / white kerb: u across (1.4 m), v along; one red + one white block per 4 m
  curb() {
    if (cache.curb) return cache.curb;
    const [c, g] = cv(64, 128);
    g.fillStyle = '#d92b2b'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#f3f3ef'; g.fillRect(0, 64, 64, 64);
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, 0, 6, 128); g.fillRect(58, 0, 6, 128);
    return (cache.curb = tex(c));
  },
  // grandstand crowd: rows of spectators (alpha-tested), u = 16 m along the stand
  crowd() {
    if (cache.crowd) return cache.crowd;
    const [c, g] = cv(1024, 64), r = rng(31);
    const shirts = ['#ff2e88', '#39d7ff', '#ffd23f', '#ffffff', '#2a2a38', '#ff6b3d', '#7bdc5a', '#b04dff', '#e03a3a', '#3a6ee0'];
    const skin = ['#f1c9a5', '#d9a47a', '#a8744e', '#6e4a30', '#e8b890'];
    for (let x = 4; x < 1020; x += 13 + r() * 6) {
      const w = 11 + r() * 5, top = 18 + r() * 8, arms = r() < 0.18;
      g.fillStyle = shirts[Math.floor(r() * shirts.length)];
      g.beginPath(); g.roundRect(x - w / 2, top + 10, w, 64 - top - 10, 4); g.fill();
      if (arms) { g.fillRect(x - w / 2 - 3, top - 8, 3, 20); g.fillRect(x + w / 2, top - 8, 3, 20); }
      g.fillStyle = skin[Math.floor(r() * skin.length)]; g.beginPath(); g.arc(x, top + 4, 5.5, 0, 7); g.fill();
      if (r() < 0.25) { g.fillStyle = shirts[Math.floor(r() * shirts.length)]; g.fillRect(x - 6, top - 3, 12, 4); }   // caps
      if (r() < 0.04) { g.fillStyle = r() < 0.5 ? '#ff2e88' : '#39d7ff'; g.fillRect(x + 6, 0, 2, 26); g.fillRect(x + 8, 0, 16, 10); } // flags
    }
    const t = tex(c); return (cache.crowd = t);
  },
  // trackside advertising boards, u = 24 m along
  adboard() {
    if (cache.ad) return cache.ad;
    const [c, g] = cv(1024, 64);
    const ads = [['SOL RUSH', '#ff2e88', '#fff'], ['NITRO', '#111', '#39d7ff'], ['GRAND PRIX', '#fff', '#1a1030'], ['TURBO', '#ffd23f', '#1a1030'], ['SOL RUSH', '#1a1030', '#ff2e88'], ['RACING', '#39d7ff', '#111']];
    ads.forEach(([t, bg, fg], i) => {
      const x = (i * 1024) / ads.length, w = 1024 / ads.length;
      g.fillStyle = bg; g.fillRect(x, 0, w, 64);
      g.fillStyle = fg; g.font = 'italic 900 40px Bahnschrift, "Arial Narrow", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(t, x + w / 2, 34, w - 16);
    });
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, 58, 1024, 6);
    return (cache.ad = tex(c));
  },
  // starting-grid box painted on the tarmac: bracket + slot number
  gridBox(n) {
    const [c, g] = cv(128, 256);
    g.strokeStyle = '#f2f2ee'; g.lineWidth = 10;
    g.beginPath(); g.moveTo(10, 60); g.lineTo(10, 10); g.lineTo(118, 10); g.lineTo(118, 60); g.stroke();
    g.fillStyle = '#f2f2ee'; g.font = 'italic 900 64px Bahnschrift, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('P' + n, 64, 120);
    return perRace(tex(c, { repeat: false }));
  },
  // office-tower facade: lit windows (also used as the emissive map at night)
  windows() {
    if (cache.windows) return cache.windows;
    const [c, g] = cv(256, 512), r = rng(41);
    g.fillStyle = '#20232b'; g.fillRect(0, 0, 256, 512);
    for (let y = 8; y < 512; y += 16) for (let x = 6; x < 256; x += 12) {
      const on = r() < 0.45, v = on ? 170 + r() * 85 : 30 + r() * 25;
      g.fillStyle = on ? `rgb(${v},${v * 0.9},${v * 0.65})` : `rgb(${v},${v},${v + 10})`; g.fillRect(x, y, 8, 10);
    }
    return (cache.windows = tex(c));
  },
  // stadium big screen
  screen(title, sub) {
    const [c, g] = cv(512, 288);
    const gr = g.createLinearGradient(0, 0, 512, 288); gr.addColorStop(0, '#1a1030'); gr.addColorStop(1, '#3a0f3a');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 288);
    g.font = 'italic 900 96px Bahnschrift, "Arial Narrow", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#fff'; g.fillText('SOL', 190, 110); g.fillStyle = '#ff2e88'; g.fillText('RUSH', 370, 110, 220);
    g.fillStyle = '#39d7ff'; g.font = 'italic 700 34px Bahnschrift, Arial, sans-serif'; g.fillText(title, 256, 196, 480);
    g.fillStyle = 'rgba(255,255,255,.7)'; g.font = '600 22px Bahnschrift, Arial, sans-serif'; g.fillText(sub, 256, 240, 480);
    return perRace(tex(c, { repeat: false }));
  },
  blob() {               // soft shadow / smoke puff
    if (cache.blob) return cache.blob;
    const [c, g] = cv(64, 64);
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return (cache.blob = tex(c, { repeat: false }));
  },
};
