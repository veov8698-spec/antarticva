// ATMOSFERA — uniforms compartilhados e biblioteca GLSL usada por TODOS os materiais
// (terreno, gelo, oceano, rochas, céu). Garante coerência: a névoa, o reflexo do céu no gelo
// e o próprio domo do céu usam exatamente as mesmas funções.
import * as THREE from "three";

const half = new Uint16Array([0]);
const dummyHm = new THREE.DataTexture(half, 1, 1, THREE.RedFormat, THREE.HalfFloatType);
dummyHm.needsUpdate = true;

export const U = {
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
  uMoonIllum: { value: 0.5 },
  uKeyDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Vector3(1, 0.95, 0.85) },
  uHorizonColor: { value: new THREE.Vector3(0.55, 0.7, 0.85) },
  uZenithColor: { value: new THREE.Vector3(0.1, 0.25, 0.6) },
  uFogColor: { value: new THREE.Vector3(0.6, 0.72, 0.85) },
  uFogLen: { value: 30000 },
  uFogHeightDens: { value: 2e-5 },
  uFogHeightBase: { value: 450 },
  uNight: { value: 0 },
  uDay: { value: 1 },
  uOvercast: { value: 0 },
  uTime: { value: 0 },
  uCloud: { value: 0.3 },
  uAuroraAmt: { value: 0 },
  uWindAmt: { value: 0.3 },
  uCamPos: { value: new THREE.Vector3() },
  uWindOffs: { value: new THREE.Vector2() },
  uHm: { value: dummyHm as THREE.Texture },
  uHmRect: { value: new THREE.Vector4(0, 0, 1, 0) },
  uSnowCover: { value: 0.2 },
  uWet: { value: 0 },
  uSnowFog: { value: 0 },
  uWindDir: { value: new THREE.Vector2(1, 0) },
};

export const GLSL_COMMON = /* glsl */ `
uniform vec3 uSunDir; uniform vec3 uMoonDir; uniform vec3 uKeyDir; uniform vec3 uSunColor;
uniform float uMoonIllum;
uniform vec3 uHorizonColor; uniform vec3 uZenithColor; uniform vec3 uFogColor;
uniform float uFogLen; uniform float uFogHeightDens; uniform float uFogHeightBase;
uniform float uNight; uniform float uDay; uniform float uOvercast; uniform float uTime;
uniform float uCloud; uniform float uAuroraAmt; uniform float uWindAmt;
uniform vec3 uCamPos; uniform vec2 uWindOffs; uniform vec2 uWindDir;
uniform sampler2D uHm; uniform vec4 uHmRect;
uniform float uSnowCover; uniform float uWet; uniform float uSnowFog;

float hs21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec3 hs33(vec3 p3){ p3 = fract(p3*vec3(.1031,.1030,.0973)); p3 += dot(p3,p3.yxz+33.33); return fract((p3.xxy+p3.yxx)*p3.zyx); }
float vn2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hs21(i),hs21(i+vec2(1.,0.)),f.x), mix(hs21(i+vec2(0.,1.)),hs21(i+vec2(1.,1.)),f.x), f.y); }
float fb2(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*vn2(p); p=mat2(1.6,-1.2,1.2,1.6)*p+3.1; a*=.5; } return s; }
float fb3(vec2 p){ float s=0., a=.5; for(int i=0;i<3;i++){ s+=a*vn2(p); p=mat2(1.6,-1.2,1.2,1.6)*p+3.1; a*=.5; } return s; }

// ---------- nuvens (camada alta) ----------
vec4 cloudLayer(vec3 d){
  if (d.y < 0.015) return vec4(0.);
  float storm = max(uOvercast, smoothstep(0.58, 0.96, uCloud) * 0.75);
  float layerHeight = mix(5200., 3400., storm);
  float s = layerHeight / (d.y + 0.07);
  vec2 p = d.xz * s + uWindOffs;
  float n = fb2(p*0.00017);
  float c0 = 0.80 - uCloud*0.5;
  float dens = smoothstep(c0, c0 + mix(0.2, 0.13, storm), n);
  dens *= 0.7 + 0.5*vn2(p*0.0011);
  dens = clamp(dens * mix(1.0, 1.12, storm), 0., 1.);
  vec2 sp = p + uKeyDir.xz * 700.;
  float n2 = fb2(sp*0.00017);
  float shade = clamp((n - n2)*3.5 + 0.55, 0., 1.);
  float moonUp = smoothstep(-0.08, 0.18, uMoonDir.y);
  vec3 amb = mix(uZenithColor, uHorizonColor, 0.55) * mix(0.85, 0.48, storm);
  amb += vec3(0.02) * mix(1.0, 0.18, uNight);
  vec3 lit = uSunColor * uDay * (0.28 + 0.78*shade) * (1. - 0.58*uOvercast);
  vec3 moonLit = vec3(0.32, 0.44, 0.68) * uNight * uMoonIllum * moonUp * (0.08 + 0.22*shade) * (1. - 0.55*storm);
  float rim = pow(max(dot(d, uSunDir),0.), 8.) * (1. - dens);
  float moonRim = pow(max(dot(d, uMoonDir),0.), 12.) * (1. - dens);
  vec3 col = amb + lit * 0.68 + moonLit;
  col += uSunColor*rim*0.25*uDay*(1. - 0.8*uOvercast);
  col += vec3(0.20, 0.28, 0.44)*moonRim*0.10*uNight*uMoonIllum*moonUp;
  float core = smoothstep(0.42, 1., dens) * (1. - shade*0.35);
  col = mix(col, col*mix(0.62, 0.32, storm), core);
  return vec4(max(col, vec3(0.)), dens * smoothstep(0.015, 0.16, d.y));
}

// ---------- aurora austral/boreal: cortinas suaves e contínuas sem ruído granular ----------
float auroraNoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.); // quintic C2 para transições perfeitamente lisas
  return mix(
    mix(hs21(i), hs21(i + vec2(1., 0.)), f.x),
    mix(hs21(i + vec2(0., 1.)), hs21(i + vec2(1., 1.)), f.x),
    f.y
  );
}

vec3 auroraColor(vec3 d, float steps){
  if (uAuroraAmt < 0.01 || d.y < 0.025) return vec3(0.);
  vec3 acc = vec3(0.);
  float t = uTime * 0.45;
  // Inclinação geomagnética sutil das linhas de campo com a altitude
  vec2 magTilt = vec2(0.09, -0.06);
  for (int i = 0; i < 32; i++){
    if (float(i) >= steps) break;
    float f = (float(i) + 0.5) / steps;
    float alt = mix(92., 265., f);
    float s = alt / max(d.y, 0.055);
    vec2 p = d.xz * s + magTilt * alt * 0.6;
    float sum = 0.;
    for (int k = 0; k < 2; k++){
      float fk = float(k);
      float off = k == 0 ? -245. : -110.;
      // Dobras fluidas de grande escala da cortina auroral
      float bend = 68. * auroraNoise(vec2(p.x * 0.0045 + t * 0.03 + fk * 4.1, fk * 3.7 + t * 0.015))
                 + 28. * sin(p.x * 0.0085 + t * 0.08 + fk * 2.1)
                 + 14. * sin(p.x * 0.019 - t * 0.11 + fk * 1.3);
      float dd = p.y - off - (bend - 34.);
      float thick = 24. + 10. * sin(p.x * 0.007 + t * 0.06 + fk * 2.5);
      // Envoltória gaussiana suave (sobreposição contínua entre fatias => zero bandas)
      float curtain = exp(-(dd * dd) / (thick * thick));
      // Raios verticais sedosos ao longo da cortina (sem ruído pixelado)
      float arcCoord = p.x * 0.048 + bend * 0.018;
      float r1 = auroraNoise(vec2(arcCoord + fk * 7.0, t * 0.18 + f * 0.18));
      float r2 = auroraNoise(vec2(arcCoord * 2.3 - t * 0.14 + fk * 3.0, t * 0.11 + f * 0.12));
      float rays = 0.38 + 0.85 * pow(0.65 * r1 + 0.35 * r2, 1.8);
      // Ondas viajantes suaves de brilho ao longo do arco
      float shimmer = 0.65 + 0.35 * sin(p.x * 0.009 - t * 0.32 + fk * 2.4);
      sum += curtain * rays * shimmer * (k == 0 ? 1.0 : 0.72);
    }
    // Perfil físico vertical: borda inferior verde intensa (~105 km) + cauda alta violeta/carmesim
    float lowerEdge = smoothstep(0.0, 0.14, f);
    float vertGlow = lowerEdge * exp(-f * 2.15) * 1.85 + lowerEdge * 0.18 * (1.0 - f);
    vec3 col = mix(vec3(0.08, 1.0, 0.44), vec3(0.08, 0.86, 0.78), smoothstep(0.16, 0.42, f));
    col = mix(col, vec3(0.52, 0.18, 0.96), smoothstep(0.40, 0.76, f));
    col = mix(col, vec3(0.90, 0.14, 0.40), smoothstep(0.74, 1.0, f) * 0.65);
    acc += col * sum * vertGlow;
  }
  float horizonFade = smoothstep(0.025, 0.22, d.y);
  float zenithFade = 1.0 - smoothstep(0.88, 1.0, d.y) * 0.35;
  return acc * (2.55 / steps) * uAuroraAmt * horizonFade * zenithFade * uNight;
}

// ---------- gradiente do céu (física simplificada: horizonte pálido, zênite profundo, glow de Mie) ----------
vec3 skyGradient(vec3 d){
  float y = d.y;
  float t = pow(clamp(y, 0., 1.), 0.42);
  vec3 col = mix(uHorizonColor, uZenithColor, t);
  float sd = max(dot(d, uSunDir), 0.);
  float glow = pow(sd, 5.) * 0.2 + pow(sd, 48.) * 0.5 + pow(sd, 900.) * 8.;
  col += uSunColor * glow * uDay * (1. - 0.65*uOvercast);
  float md = max(dot(d, uMoonDir), 0.);
  col += vec3(0.5,0.6,0.8) * pow(md, 60.) * 0.08 * uNight;
  col = mix(col, uHorizonColor, exp(-max(y,0.)*10.) * 0.3);
  if (uSnowFog > 0.004) {
    float skySnow = clamp(uSnowFog * 0.62 * exp(-max(y, 0.) * mix(11., 2.2, uSnowFog)), 0., 0.78);
    col = mix(col, uFogColor * 0.94 + uZenithColor * 0.06, skySnow);
  }
  if (y < 0.) col = mix(uHorizonColor, uFogColor, clamp(-y*5., 0., 1.));
  return col;
}

vec3 skyReflect(vec3 d){
  vec3 c = skyGradient(d);
  vec4 cl = cloudLayer(d);
  c = mix(c, cl.rgb, cl.a);
  c += auroraColor(d, 10.) * 0.8 * (1. - cl.a * 0.85);
  return c;
}

// ---------- névoa atmosférica (perspectiva aérea + neblina densa de neve + in-scatter solar) ----------
vec3 applyAtmos(vec3 col, vec3 wp){
  vec3 rv = wp - uCamPos;
  float dist = length(rv);
  vec3 vd = rv / max(dist, 1e-3);

  // A dispersão de longo alcance progride sem transformar a primeira cadeia montanhosa
  // em uma mancha branca. Perto da câmera, a névoa de altitude/neve domina a visibilidade.
  float farLen = max(uFogLen * 1.38, 1.0);
  float a = 1. - exp(-pow(max(dist - 12.0, 0.0) / farLen, 1.32));
  a *= smoothstep(18.0, 160.0, dist);
  float k = 0.0021;
  float y0 = uCamPos.y - uFogHeightBase, y1 = wp.y - uFogHeightBase;
  float dy = y1 - y0;
  float avg = abs(dy*k) < 0.02 ? exp(-k*y0) : (exp(-k*y0) - exp(-k*y1)) / (k*dy);
  vec3 mid = (uCamPos + wp) * 0.5;
  float mist = 0.65 + 0.7 * vn2(mid.xz*0.00032 + vec2(uTime*0.004, -uTime*0.003));
  float heightScale = mix(0.58, 0.34, uSnowFog);
  float hf = 1. - exp(-uFogHeightDens * dist * min(avg, 4.) * mist * heightScale);
  hf *= smoothstep(6.0, 45.0, dist);
  a = 1. - (1. - a) * (1. - hf);

  // Neve soprada: forte no próximo/intermediário, mas com véus distantes irregulares.
  // A atenuação no longo alcance evita que todos os relevos convirjam para a mesma cor.
  float sf = 0.0;
  float snowBank = 0.5;
  if (uSnowFog > 0.004) {
    vec2 snowWind = uWindDir * (uTime * 8.5) + uWindOffs * 0.45;
    snowBank = vn2(wp.xz * 0.015 - snowWind * 0.045) * 0.62 + vn2(wp.xz * 0.048 - snowWind * 0.10 + vec2(4.1, 7.3)) * 0.38;
    float lowBand = 0.35 + 0.65 * exp(-max(wp.y - uCamPos.y + 3.5, 0.0) * 0.042);
    float nearMask = smoothstep(2.0, 22.0, dist);
    float dens = mix(0.0022, 0.018, uSnowFog * uSnowFog) * (0.45 + 0.95 * snowBank) * lowBand;
    sf = (1.0 - exp(-dist * dens)) * mix(0.32, 1.0, nearMask) * clamp(uSnowFog * 1.05, 0.0, 0.94);
    sf *= mix(1.0, 0.48, smoothstep(300.0, 6500.0, dist));
    a = 1.0 - (1.0 - a) * (1.0 - sf);
  }
  vec3 fc = uFogColor;
  float sg = pow(max(dot(vd, uSunDir), 0.), 4.);
  fc += uSunColor * sg * 0.20 * uDay * (1. - uOvercast*0.85);
  float moonUp = smoothstep(-0.08, 0.18, uMoonDir.y);
  float mg = pow(max(dot(vd, uMoonDir), 0.), 6.);
  fc += vec3(0.12, 0.17, 0.25) * mg * 0.18 * uNight * uMoonIllum * moonUp;
  // Perspectiva aérea fria e com energia conservada; nunca mais clara que o horizonte.
  vec3 aerial = uZenithColor*0.78 + uHorizonColor*0.22;
  fc = mix(fc, aerial, clamp(dist/70000., 0., 0.45));
  if (sf > 0.002) {
    vec3 snowLit = vec3(0.62, 0.69, 0.78) * (0.10 + 0.72*uDay) * (1.0 - 0.22*uOvercast);
    snowLit += vec3(0.012, 0.018, 0.032) * uNight;
    vec3 snowMistCol = mix(uFogColor, snowLit, 0.38);
    snowMistCol *= 0.90 + 0.16 * snowBank;
    fc = mix(fc, snowMistCol, clamp(sf * 0.62, 0.0, 0.68));
  }
  // Reserva contraste residual para silhuetas distantes mesmo no pior whiteout.
  float distant = smoothstep(900.0, 9000.0, dist);
  float storm = max(uSnowFog, uOvercast * 0.65);
  float maxA = mix(0.995, 0.985 - 0.060*storm, distant);
  return mix(col, fc, clamp(min(a, maxA), 0., 1.));
}

// ---------- sombra de montanhas (ray-march no mapa de altura global) ----------
float terrainShadow(vec3 wp, vec3 L){
  if (uHmRect.w < 0.5 || L.y > 0.8 || L.y < 0.005) return 1.;
  float sh = 1.; float t = 260.;
  for (int i = 0; i < 16; i++){
    vec3 p = wp + L * t;
    vec2 uv = (p.xz - uHmRect.xy) / uHmRect.z;
    if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1. || p.y > 5400.) break;
    float h = texture2D(uHm, uv).r;
    sh = min(sh, smoothstep(-35., 110. + t * 0.08, p.y - h));
    t *= 1.28;
  }
  return sh;
}

// ---------- oceano ----------
vec3 waveNormal(vec2 p, float dist){
  float t = uTime;
  float fade = 1. / (1. + dist*0.0016);
  vec2 g = vec2(0.);
  vec2 d1 = normalize(vec2(1., 0.35)); float k1 = 0.05;
  g += d1 * (0.9*cos(dot(p,d1)*k1 + t*0.8));
  vec2 d2 = normalize(vec2(-0.4, 1.)); float k2 = 0.12;
  g += d2 * (0.5*cos(dot(p,d2)*k2 + t*1.3 + 1.7));
  vec2 d3 = normalize(vec2(0.8, -0.6)); float k3 = 0.31;
  g += d3 * (0.28*cos(dot(p,d3)*k3 + t*1.9 + 4.));
  float e = 0.35;
  vec2 q = p*0.9 + vec2(t*0.25, -t*0.18);
  float c = vn2(q*1.7);
  g += vec2(vn2(q*1.7 + vec2(e,0.)) - c, vn2(q*1.7 + vec2(0.,e)) - c) / e * 0.18;
  g *= (0.035 + 0.05*uWindAmt) * fade * 2.0;
  return normalize(vec3(-g.x, 1., -g.y));
}

vec3 oceanColor(vec3 P0, vec3 vd, float depth, vec3 seabed){
  float dist = length(P0 - uCamPos);
  vec3 n = waveNormal(P0.xz, dist);
  n = normalize(mix(n, vec3(0.,1.,0.), clamp(dist/25000., 0., 0.75)));
  vec3 r = reflect(vd, n); r.y = abs(r.y) + 0.002;
  float cosT = clamp(dot(-vd, n), 0., 1.);
  float F = 0.02 + 0.98 * pow(1. - cosT, 5.);
  vec3 refl = skyReflect(normalize(r));
  float light = uDay * (1. - 0.6*uOvercast) + 0.015;
  vec3 deep = vec3(0.004, 0.026, 0.045) * (0.35 + 0.65*light) + vec3(0.001,0.002,0.004);
  vec3 shallow = vec3(0.03, 0.17, 0.2) * (0.18 + 0.82*light);
  vec3 body = mix(deep, shallow, exp(-depth*0.1) * 0.85);
  body = mix(body, seabed * (0.35 + 0.65*light) * vec3(0.5,0.75,0.85), exp(-depth*0.5));
  vec3 col = mix(body, refl, F);
  float glint = pow(max(dot(normalize(r), uSunDir), 0.), 700.) * 10. * uDay * (1. - uOvercast);
  col += uSunColor * glint;
  // espuma nas bordas e cristas
  float foamT = 1. - smoothstep(0.02, 2.4, depth);
  float fn = vn2(P0.xz*0.6 + uTime*0.2)*0.55 + vn2(P0.xz*2.4 - uTime*0.3)*0.45;
  float surge = 0.5 + 0.5*sin(uTime*1.1 + P0.x*0.07 + P0.z*0.05 + fn*5.);
  float foam = foamT * smoothstep(0.3, 0.62, fn + foamT*0.55 + surge*0.2 - 0.15);
  foam += (1. - smoothstep(0.0, 0.25, depth)) * 0.7;
  foam += smoothstep(0.8, 0.95, vn2(P0.xz*0.35 + uTime*0.12)) * 0.22 * uWindAmt * smoothstep(60., 10., dist*0.02+depth*.0);
  col = mix(col, vec3(0.8, 0.87, 0.92) * (0.12 + 0.9*light), clamp(foam, 0., 1.));
  return col;
}
`;

/** Injeta uniforms + GLSL comuns e substitui a névoa do three pela atmosfera própria. */
export function patchAtmosphere(shader: any) {
  Object.assign(shader.uniforms, U);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vWP;")
    .replace(
      "#include <project_vertex>",
      `#include <project_vertex>
       vec4 wpA = vec4(transformed, 1.0);
       #ifdef USE_INSTANCING
         wpA = instanceMatrix * wpA;
       #endif
       vWP = (modelMatrix * wpA).xyz;`
    );
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vWP;\n" + GLSL_COMMON)
    .replace("#include <fog_fragment>", "gl_FragColor.rgb = applyAtmos(gl_FragColor.rgb, vWP);");
}
