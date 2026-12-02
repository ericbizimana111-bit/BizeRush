// sky.js -- physically-flavoured procedural sky: gradient + sun disc/halo +
// two layers of fbm clouds. The same shader is rendered once into a PMREM
// cube map, so the cars' clear-coat reflects the actual sky and clouds.
import * as THREE from 'three';

const frag = `
  uniform vec3 uZenith, uHorizon, uGround, uSunDir, uSunColor;
  uniform float uCloud, uTime, uStars, uCloudLum;
  varying vec3 vDir;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 6; i++){ v += a*noise(p); p = p*2.03 + 17.1; a *= 0.5; } return v; }
  void main(){
    vec3 d = normalize(vDir);
    float y = d.y;
    vec3 col = mix(uHorizon, uZenith, pow(clamp(y, 0.0, 1.0), 0.45));
    col = mix(col, uGround, smoothstep(0.0, -0.08, y));
    float sd = max(dot(d, uSunDir), 0.0);
    col += uSunColor * (pow(sd, 12.0) * 0.35 + pow(sd, 2.0) * 0.08);          // halo / Mie glow
    // clouds: project on a flat layer above the camera
    if (y > 0.0) {
      vec2 uv = d.xz / (y + 0.12) * 0.9 + vec2(uTime * 0.004, uTime * 0.002);
      float n = fbm(uv * 1.3);
      float cov = smoothstep(1.0 - uCloud, 1.0 - uCloud + 0.32, n);
      float detail = fbm(uv * 4.0 + 3.0);
      vec3 lit = mix(vec3(0.62, 0.64, 0.68), vec3(1.05, 1.03, 1.0), clamp(detail * 1.2 + sd * 0.4, 0.0, 1.0)) * uCloudLum;
      lit += uSunColor * pow(sd, 6.0) * 0.4 * (1.0 - cov);                      // silver lining
      cov *= smoothstep(0.0, 0.18, y);
      col = mix(col, lit * (0.85 + 0.25 * uCloud), cov * 0.92);
    }
    if (uStars > 0.0 && y > 0.0) {                                              // night: star field
      vec2 g = floor(d.xz / (y + 0.35) * 260.0);
      float h = hash(g);
      col += vec3(0.9, 0.92, 1.0) * step(0.9975, h) * (0.5 + 0.5 * hash(g + 3.1)) * uStars * smoothstep(0.02, 0.3, y);
    }
    col += uSunColor * smoothstep(0.9993, 0.9997, sd) * 12.0 * (1.0 - smoothstep(0.0, 1.0, uCloud) * 0.5); // sun disc
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
const vert = `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); p.z = p.w * 0.99995; gl_Position = p; }   // pinned to the far plane`;

export function makeSky(sky) {
  const el = sky.sunElev, az = sky.sunAz;
  const sunDir = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
  const c = (h) => new THREE.Color(h);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uZenith: { value: c(sky.zenith) }, uHorizon: { value: c(sky.horizon) }, uGround: { value: c(sky.ground || '#6d6a62') },
      uSunDir: { value: sunDir }, uSunColor: { value: c(sky.sunColor).multiplyScalar(1.4) },
      uCloud: { value: sky.cloud }, uTime: { value: 0 }, uStars: { value: sky.stars || 0 }, uCloudLum: { value: sky.stars ? 0.14 : 1 },
    },
    vertexShader: vert, fragmentShader: frag, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  mesh.scale.setScalar(5000);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return { mesh, mat, sunDir };
}

export function skyEnvironment(renderer, mat) {
  const scene = new THREE.Scene();
  const m = new THREE.Mesh(new THREE.SphereGeometry(40, 48, 24), mat);
  scene.add(m);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(scene, 0.02, 0.1, 100);
  pm.dispose();
  m.geometry.dispose();
  return rt.texture;
}
