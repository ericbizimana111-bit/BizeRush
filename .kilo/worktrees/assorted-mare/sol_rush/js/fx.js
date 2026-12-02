// fx.js -- particles (tyre smoke, dust, sparks, nitro flame, confetti),
// persistent skid marks, and a speed-blur post pass. All pooled: fixed
// buffers, one draw call per system, nothing allocated per frame.
import * as THREE from 'three';

export class Particles {
  constructor(max, additive) {
    this.max = max; this.n = 0;
    const A = (k) => new Float32Array(max * k);
    Object.assign(this, { pos: A(3), vel: A(3), col: A(3), size: A(1), alpha: A(1), life: A(1), maxLife: A(1), grav: A(1), s0: A(1), grow: A(1), a0: A(1), dragK: A(1) });
    const g = new THREE.BufferGeometry();
    for (const [n, arr, k] of [['position', this.pos, 3], ['color', this.col, 3], ['size', this.size, 1], ['alpha', this.alpha, 1]]) g.setAttribute(n, new THREE.BufferAttribute(arr, k).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 500 } },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; uniform float uScale; varying vec3 vC; varying float vA;
        #include <fog_pars_vertex>
        void main(){ vC = color; vA = alpha; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * uScale / max(0.1, -mvPosition.z); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `varying vec3 vC; varying float vA;
        #include <fog_pars_fragment>
        void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard;
          gl_FragColor = vec4(vC, vA * smoothstep(0.5, 0.1, d));
          #include <fog_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, fog: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mat.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, this.mat.uniforms]);
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
  }
  setViewport(hpx, fov) { this.mat.uniforms.uScale.value = hpx / (2 * Math.tan((fov * Math.PI) / 360)); }
  // o: {x,y,z, vx,vy,vz, spread, jitter, color:[r,g,b] | () => [r,g,b], life, size, grow, grav, alpha, drag}
  // Callers may reuse one options object: nothing here keeps a reference to it.
  emit(o, count) {
    const P = this.pos, V = this.vel, C = this.col, sp = o.spread || 0, jit = o.jitter || 0;
    for (let k = 0; k < (count || 1); k++) {
      if (this.n >= this.max) return;
      const i = this.n++, i3 = i * 3;
      P[i3] = o.x + (Math.random() - 0.5) * jit; P[i3 + 1] = o.y; P[i3 + 2] = o.z + (Math.random() - 0.5) * jit;
      V[i3] = (o.vx || 0) + (Math.random() - 0.5) * sp; V[i3 + 1] = (o.vy || 0) + (Math.random() - 0.5) * sp; V[i3 + 2] = (o.vz || 0) + (Math.random() - 0.5) * sp;
      const c = typeof o.color === 'function' ? o.color() : o.color;
      C[i3] = c[0]; C[i3 + 1] = c[1]; C[i3 + 2] = c[2];
      this.life[i] = this.maxLife[i] = (o.life || 0.6) * (0.7 + Math.random() * 0.6);
      this.s0[i] = o.size || 0.3; this.grow[i] = o.grow || 0; this.grav[i] = o.grav || 0; this.a0[i] = o.alpha == null ? 1 : o.alpha;
      this.dragK[i] = o.drag == null ? 1.5 : o.drag;
    }
  }
  update(dt) {
    const P = this.pos, V = this.vel, C = this.col, L = this.life, ML = this.maxLife, S0 = this.s0, GR = this.grow, GV = this.grav, A0 = this.a0, DK = this.dragK;
    let i = 0;
    while (i < this.n) {
      L[i] -= dt;
      if (L[i] <= 0) {                                   // swap the last live particle into this slot
        const j = --this.n, i3 = i * 3, j3 = j * 3;
        P[i3] = P[j3]; P[i3 + 1] = P[j3 + 1]; P[i3 + 2] = P[j3 + 2];
        V[i3] = V[j3]; V[i3 + 1] = V[j3 + 1]; V[i3 + 2] = V[j3 + 2];
        C[i3] = C[j3]; C[i3 + 1] = C[j3 + 1]; C[i3 + 2] = C[j3 + 2];
        L[i] = L[j]; ML[i] = ML[j]; S0[i] = S0[j]; GR[i] = GR[j]; GV[i] = GV[j]; A0[i] = A0[j]; DK[i] = DK[j];
        continue;
      }
      const i3 = i * 3, drag = Math.exp(-DK[i] * dt);
      V[i3 + 1] -= GV[i] * dt;
      V[i3] *= drag; V[i3 + 1] *= drag; V[i3 + 2] *= drag;
      P[i3] += V[i3] * dt; P[i3 + 1] += V[i3 + 1] * dt; P[i3 + 2] += V[i3 + 2] * dt;
      const t = L[i] / ML[i];
      this.alpha[i] = A0[i] * Math.min(1, t * 2);
      this.size[i] = S0[i] * (1 + GR[i] * (1 - t));
      i++;
    }
    this.geo.setDrawRange(0, this.n);
    const at = this.geo.attributes;
    at.position.needsUpdate = true; at.color.needsUpdate = true; at.size.needsUpdate = true; at.alpha.needsUpdate = true;
  }
  clear() { this.n = 0; this.geo.setDrawRange(0, 0); }
}

// Skid marks: a ring buffer of dark quads laid on the road behind sliding tyres
export class Skids {
  constructor(max) {
    this.max = max; this.i = 0;
    const pos = new Float32Array(max * 4 * 3), alpha = new Float32Array(max * 4), idx = new Uint32Array(max * 6);
    for (let q = 0; q < max; q++) { const v = q * 4; idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], q * 6); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(0.03, 0.03, 0.035, vA); }',
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
    }));
    this.mesh.frustumCulled = false;
    this.last = new Map();       // key -> {x,y,z,rx,rz}
  }
  // key: unique per wheel; (x,y,z) contact point; (rx,rz) car right vector; on: sliding?
  // one reusable record per wheel key (no per-frame allocation); .on = a mark is in progress
  mark(key, x, y, z, rx, rz, on, strength) {
    let L = this.last.get(key);
    if (!on) { if (L) L.on = false; return; }
    const w = 0.14, cy = y + 0.035;
    if (!L) { L = { on: false, x: 0, y: 0, z: 0, rx: 0, rz: 0 }; this.last.set(key, L); }
    if (L.on && (x - L.x) ** 2 + (z - L.z) ** 2 > 0.8) {
      const q = this.i++ % this.max, P = this.geo.attributes.position, A = this.geo.attributes.alpha, v = q * 4;
      P.setXYZ(v, L.x - L.rx * w, L.y, L.z - L.rz * w); P.setXYZ(v + 1, L.x + L.rx * w, L.y, L.z + L.rz * w);
      P.setXYZ(v + 2, x - rx * w, cy, z - rz * w); P.setXYZ(v + 3, x + rx * w, cy, z + rz * w);
      const a = Math.min(0.55, strength);
      for (let k = 0; k < 4; k++) A.setX(v + k, a);
      P.needsUpdate = true; A.needsUpdate = true;
    } else if (L.on) return;
    L.on = true; L.x = x; L.y = cy; L.z = z; L.rx = rx; L.rz = rz;
  }
  clear() { this.geo.attributes.alpha.array.fill(0); this.geo.attributes.alpha.needsUpdate = true; this.last.clear(); }
}

// Radial speed blur + vignette. Only runs above ~85% of top speed or on nitro;
// otherwise the scene goes straight to the screen at zero extra cost.
export class Post {
  constructor(renderer, samples) {
    this.r = renderer;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: samples || 0 });
    this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: this.rt.texture }, uBlur: { value: 0 }, uAspect: { value: 1 }, uTint: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uBlur, uAspect, uTint; varying vec2 vUv;
        void main(){
          vec2 c = vec2(0.5, 0.52), dir = vUv - c;
          float r = length(dir * vec2(uAspect, 1.0));
          vec3 acc = vec3(0.0); float tot = 0.0;
          for (int i = 0; i < 10; i++) { float t = float(i) / 9.0; float w = 1.0 - t * 0.5; acc += texture2D(tDiffuse, vUv - dir * t * uBlur * 0.06).rgb * w; tot += w; }
          vec3 base = texture2D(tDiffuse, vUv).rgb;
          vec3 col = mix(base, acc / tot, smoothstep(0.12, 0.55, r));
          col *= mix(vec3(1.0), vec3(1.05, 1.0, 1.1), uTint);
          col *= 1.0 - 0.35 * smoothstep(0.55, 1.1, r) * (0.4 + uBlur);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthTest: false, depthWrite: false,
    });
    this.mat.toneMapped = true;
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat));
    this.enabled = true;
  }
  setSize(w, h, pr) { this.rt.setSize(Math.floor(w * pr), Math.floor(h * pr)); this.mat.uniforms.uAspect.value = w / h; }
  render(scene, camera, blur, tint) {
    if (!this.enabled || blur < 0.02) { this.r.setRenderTarget(null); this.r.render(scene, camera); return; }
    this.r.setRenderTarget(this.rt); this.r.render(scene, camera);
    this.r.setRenderTarget(null);
    this.mat.uniforms.uBlur.value = blur; this.mat.uniforms.uTint.value = tint || 0;
    this.r.render(this.scene, this.cam);
  }
}
