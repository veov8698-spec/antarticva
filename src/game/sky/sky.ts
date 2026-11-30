// CÉU — domo procedural: gradiente atmosférico, sol, lua com fases, estrelas em 3 magnitudes,
// Via Láctea, nuvens iluminadas pelo sol, AURORA AUSTRAL (cortinas volumétricas animadas) e
// 4 camadas de silhuetas de cordilheiras extremamente distantes com perspectiva atmosférica.
import * as THREE from "three";
import { U, GLSL_COMMON } from "../render/atmosphere";

const DOME_V = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = position;
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;

const DOME_F = /* glsl */ `
${GLSL_COMMON}
varying vec3 vDir;
uniform mat3 uStarRot;
void main(){
  vec3 d = normalize(vDir);
  vec3 col = skyGradient(d);

  // ---- estrelas + Via Láctea ----
  if (uNight > 0.02 && d.y > -0.12){
    vec3 sd = uStarRot * d;
    vec3 stars = vec3(0.);
    for (int k = 0; k < 3; k++){
      float scl = k == 0 ? 60. : (k == 1 ? 140. : 320.);
      vec3 p = sd * scl;
      vec3 cell = floor(p);
      vec3 h = hs33(cell + float(k) * 13.1);
      vec3 c = cell + 0.25 + 0.5 * h;
      float dd = length(p - c);
      float thr = k == 0 ? 0.972 : (k == 1 ? 0.982 : 0.988);
      float sz = k == 0 ? 0.09 : (k == 1 ? 0.075 : 0.06);
      float s = step(thr, h.x) * smoothstep(sz, 0., dd) * (0.35 + 1.4 * h.y * h.y);
      s *= 0.78 + 0.22 * sin(uTime * (2. + 3. * h.z) + h.x * 60.);
      vec3 tint = mix(vec3(0.65, 0.78, 1.), vec3(1., 0.84, 0.66), h.z);
      stars += tint * s * (k == 0 ? 3.2 : (k == 1 ? 1.8 : 1.1));
    }
    vec3 gn = normalize(vec3(0.35, 0.85, 0.25));
    vec3 gc = normalize(vec3(0.85, -0.35, -0.2));
    float gl = dot(sd, gn);
    float band = exp(-pow(gl / 0.2, 2.));
    vec2 uv = vec2(atan(sd.z, sd.x) * 2., sd.y * 4.);
    float coreAng = acos(clamp(dot(sd, gc), -1., 1.));
    float mw = band * (0.3 + 1.0 * fb2(uv * 3.5 + 2.));
    mw *= 1. - 0.65 * smoothstep(0.45, 0.72, fb2(uv * 6.5 + 9.)) * band;
    mw *= 0.55 + 1.5 * exp(-pow(coreAng * 1.8, 2.));
    vec3 mwc = mix(vec3(0.3, 0.36, 0.55), vec3(0.85, 0.66, 0.5), exp(-pow(coreAng * 2.0, 2.)));
    stars += mwc * mw * 0.16 + vec3(0.02, 0.03, 0.05) * band * 0.5;
    col += stars * uNight * smoothstep(-0.05, 0.12, d.y) * (1. - 0.9 * uOvercast);
  }

  // ---- lua com fases ----
  float mc = dot(d, uMoonDir);
  float MR = 0.0105;
  if (mc > cos(MR * 1.05) && uMoonDir.y > -0.15){
    vec3 right = normalize(cross(vec3(0., 1., 0.), uMoonDir));
    vec3 up = cross(uMoonDir, right);
    vec2 q = vec2(dot(d, right), dot(d, up)) / sin(MR);
    float r2 = dot(q, q);
    if (r2 < 1.){
      float z = sqrt(1. - r2);
      vec3 n = right * q.x + up * q.y + uMoonDir * z;
      float lit = clamp(dot(n, uSunDir) * 4. + 0.1, 0., 1.);
      float tex = 0.78 + 0.22 * fb2(q * 3.2 + 1.) - 0.35 * smoothstep(0.55, 0.72, fb2(q * 2.1 + 4.)) + 0.1 * fb2(q * 9.);
      vec3 mcol = vec3(0.92, 0.93, 1.0) * tex * lit * 2.6 + vec3(0.012, 0.016, 0.03) * z;
      col = mix(col, mcol, smoothstep(1., 0.94, r2));
    }
  }
  col += vec3(0.5, 0.6, 0.85) * pow(max(mc, 0.), 400.) * 0.4 * uNight * uMoonIllum;

  // ---- disco solar ----
  float sdot = dot(d, uSunDir);
  float disc = smoothstep(cos(0.0105), cos(0.0085), sdot);
  col += uSunColor * disc * 35. * uDay * (1. - uOvercast * 0.9);

  // ---- nuvens ----
  vec4 cl = cloudLayer(d);
  col = mix(col, cl.rgb, cl.a);

  // ---- aurora austral ----
  col += auroraColor(d, 28.) * (1. - cl.a * 0.85);

  // ---- véus de neve no horizonte: reduzem visibilidade sem apagar toda a silhueta ----
  if (uSnowFog > 0.004){
    float az = atan(d.z, d.x);
    float gw = vn2(vec2(az * 2.8 - uTime * 0.12, d.y * 5.0 - uTime * 0.04));
    float horizonFog = exp(-max(d.y, 0.) * mix(13., 2.1, uSnowFog)) * (0.55 + 0.65 * gw);
    float whiteout = clamp(uSnowFog * 0.82 * clamp(horizonFog + uSnowFog * 0.30, 0., 1.), 0., 0.86);
    vec3 stormSky = uFogColor * (0.82 + 0.12 * gw) + uZenithColor * 0.18;
    col = mix(col, stormSky, whiteout);
  }

  gl_FragColor = vec4(col, 1.);
}
`;

const RING_V = /* glsl */ `
varying vec3 vW;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const RING_F = /* glsl */ `
${GLSL_COMMON}
varying vec3 vW;
float ridge(float a, float l){
  vec2 c = vec2(cos(a), sin(a));
  float h = fb2(c * (5. + 2.5 * l) + l * 7.3);
  float sharp = abs(fb3(c * (22. + 6. * l) + l * 3.1) - 0.5) * 2.;
  return 0.006 + (0.05 - 0.008 * l) * pow(h, 1.5) * (0.65 + 0.7 * (1. - sharp));
}
void main(){
  vec3 d = normalize(vW - uCamPos);
  float a = atan(d.z, d.x);
  float vis = clamp(uFogLen / 32000., 0., 1.);
  vec3 outc = vec3(0.); float hit = 0.;
  // Camadas de trás para frente. A névoa cresce com a distância, não com a proximidade.
  for (int i = 3; i >= 0; i--){
    float l = float(i);
    float layer = l / 3.;
    float hr = ridge(a + l * 1.9, l);
    if (d.y < hr){
      float t = clamp(d.y / hr, 0., 1.);
      float lightTop = smoothstep(0.35, 1., t) * (0.7 + 0.3 * vn2(vec2(a * 40., l)));
      vec3 rockC = mix(vec3(0.16, 0.2, 0.28), vec3(0.3, 0.35, 0.44), 0.5) * (0.25 + 0.75 * uDay) + vec3(0.004, 0.006, 0.012);
      rockC *= 1. - 0.25 * uOvercast;
      vec3 snowC = (vec3(0.82, 0.88, 0.96) * uDay * 0.9 + uSunColor * 0.25 * max(dot(vec3(d.x, 0., d.z), uSunDir) * 0.5 + 0.5, 0.) * uDay + vec3(0.01, 0.015, 0.03)) * (1. - uOvercast * 0.5);
      vec3 c = mix(rockC, snowC, lightTop);
      float base = mix(0.14, 0.58, layer);
      float fogMix = clamp(base + (1. - vis) * mix(0.36, 0.22, layer), 0., 0.90);
      fogMix *= mix(1.06, 0.88, t); // vales mais velados, cristas ainda legíveis
      float veil = vn2(vec2(a * 3.1 - uTime * 0.015, l * 4.7));
      float snowTarget = mix(0.58, 0.84, layer) * (0.94 + 0.08 * veil);
      fogMix = mix(fogMix, snowTarget, clamp(uSnowFog * 0.82, 0., 0.82));
      vec3 fc = mix(uFogColor, uZenithColor * 0.78 + uHorizonColor * 0.22, 0.12 + 0.28 * layer);
      fc += uSunColor * pow(max(dot(d, uSunDir), 0.), 4.) * 0.12 * uDay * (1. - 0.85 * uOvercast);
      c = mix(c, fc, clamp(fogMix, 0., 0.90));
      outc = c; hit = 1.;
    }
  }
  if (hit < 0.5 && d.y > 0.0) discard;
  if (hit < 0.5) outc = mix(uFogColor, uHorizonColor, 0.25);
  gl_FragColor = vec4(outc, 1.);
}
`;

export class Sky {
  group = new THREE.Group();
  private dome: THREE.Mesh;
  private ring: THREE.Mesh;
  private domeMat: THREE.ShaderMaterial;
  private rot = new THREE.Matrix4();
  private rot3 = new THREE.Matrix3();

  constructor() {
    this.group.name = "sky";
    this.domeMat = new THREE.ShaderMaterial({
      vertexShader: DOME_V, fragmentShader: DOME_F, side: THREE.BackSide, depthWrite: false, depthTest: false,
      uniforms: { ...U, uStarRot: { value: new THREE.Matrix3() } },
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 32), this.domeMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    this.group.add(this.dome);

    const ringMat = new THREE.ShaderMaterial({
      vertexShader: RING_V, fragmentShader: RING_F, side: THREE.BackSide, depthWrite: false, depthTest: false,
      uniforms: { ...U },
    });
    this.ring = new THREE.Mesh(new THREE.CylinderGeometry(170000, 170000, 30000, 96, 1, true), ringMat);
    this.ring.frustumCulled = false;
    this.ring.renderOrder = -8;
    this.group.add(this.ring);
  }

  update(cam: THREE.Vector3, latDeg: number, hour: number, doy: number, moonIllum: number) {
    this.ring.position.set(cam.x, 0, cam.z);
    this.domeMat.uniforms.uMoonIllum.value = moonIllum;
    const lat = Math.abs(latDeg) * Math.PI / 180;
    const pole = new THREE.Vector3(0, Math.sin(lat), Math.cos(lat)).normalize();
    const theta = (hour / 24) * Math.PI * 2 + (doy / 365.25) * Math.PI * 2;
    this.rot.makeRotationAxis(pole, -theta);
    this.rot3.setFromMatrix4(this.rot);
    (this.domeMat.uniforms.uStarRot.value as THREE.Matrix3).copy(this.rot3);
  }
}
