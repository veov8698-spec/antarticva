// Materiais de água corrente sem texturas ou render targets adicionais.
// Usa a mesma atmosfera, o mesmo céu analítico e os mesmos uniforms U dos lagos/oceano.
import * as THREE from "three";
import { U, GLSL_COMMON } from "../render/atmosphere";

const RIVER_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform float uTime;
uniform float uWindAmt;
attribute float aAcross;
attribute float aDepth;
attribute float aSlope;
attribute vec2 aFlowDir;
varying vec3 vWP;
varying float vAcross;
varying float vDepth;
varying float vSlope;
varying vec2 vFlowDir;

void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float water = 1.0 - smoothstep(0.90, 1.04, abs(aAcross));
  float travel = dot(wp.xz, aFlowDir);
  float ripple = sin(travel * 1.45 - uTime * 2.8) * 0.009
               + sin(travel * 0.63 - uTime * 1.7 + 1.4) * 0.014;
  wp.y += ripple * water * (0.55 + 0.45 * uWindAmt);
  vWP = wp.xyz;
  vAcross = aAcross;
  vDepth = aDepth;
  vSlope = aSlope;
  vFlowDir = aFlowDir;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}
`;

const RIVER_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${GLSL_COMMON}
varying vec3 vWP;
varying float vAcross;
varying float vDepth;
varying float vSlope;
varying vec2 vFlowDir;

vec3 riverNormal(vec2 p, vec2 flow, float dist){
  vec2 f = normalize(flow + vec2(1e-5));
  vec2 side = vec2(-f.y, f.x);
  float along = dot(p, f);
  float across = dot(p, side);
  float speed = 1.4 + vSlope * 8.0;
  float fade = 1.0 / (1.0 + dist / 95.0);
  float a = along * 0.72 - uTime * speed;
  float b = along * 1.83 - uTime * speed * 1.55;
  vec2 g = f * (cos(a + across * 0.19) * 0.032 + cos(b - across * 0.37) * 0.014);
  vec2 q = vec2(along * 0.75 - uTime * speed * 0.42, across * 1.9);
  float n = vn2(q);
  float e = 0.08;
  vec2 ng = vec2(vn2(q + vec2(e, 0.0)) - n, vn2(q + vec2(0.0, e)) - n) / e;
  g += (f * ng.x + side * ng.y) * 0.018;
  g *= fade * (0.8 + uWindAmt * 0.45 + vSlope * 1.8);
  return normalize(vec3(-g.x, 1.0, -g.y));
}

void main(){
  #include <logdepthbuf_fragment>
  float across = abs(vAcross);
  float waterMask = 1.0 - smoothstep(0.93, 1.055, across);
  float bankMask = smoothstep(0.86, 1.04, across) * (1.0 - smoothstep(1.22, 1.65, across));
  float dist = length(uCamPos - vWP);
  vec3 V = (uCamPos - vWP) / max(dist, 0.001);
  vec3 N = riverNormal(vWP.xz, vFlowDir, dist);
  vec2 f = normalize(vFlowDir + vec2(1e-5));
  vec2 side = vec2(-f.y, f.x);
  float along = dot(vWP.xz, f);
  float crossFlow = dot(vWP.xz, side);
  float light = uDay * (1.0 - 0.55 * uOvercast) + 0.015;

  // Absorção espectral: vermelho desaparece primeiro; o centro fica azul-escuro, não ciano.
  float bedNoise = vn2(vWP.xz * 0.42) * 0.65 + vn2(vWP.xz * 1.7) * 0.35;
  vec3 bed = mix(vec3(0.035, 0.042, 0.045), vec3(0.085, 0.09, 0.082), bedNoise);
  vec3 deep = vec3(0.0025, 0.018, 0.032) * (0.32 + 0.68 * light);
  vec3 shallow = vec3(0.015, 0.072, 0.083) * (0.22 + 0.78 * light);
  vec3 body = mix(deep, shallow, exp(-vDepth * 1.25));
  vec3 extinction = exp(-max(vDepth, 0.0) * vec3(1.1, 0.58, 0.36));
  body += bed * extinction * (0.22 + 0.78 * light) * 0.62;

  vec3 R = reflect(-V, N);
  R.y = abs(R.y) + 0.003;
  float F = 0.02 + 0.98 * pow(1.0 - max(dot(V, N), 0.0), 5.0);
  vec3 col = mix(body, skyReflect(normalize(R)), F);
  col += uSunColor * pow(max(dot(normalize(R), uSunDir), 0.0), 420.0)
       * 5.0 * uDay * (1.0 - uOvercast);

  // Espuma advectada no sentido do fluxo, concentrada em margens e trechos íngremes.
  float speed = 1.4 + vSlope * 8.0;
  vec2 q = vec2(along * 0.44 - uTime * speed * 0.35, crossFlow * 1.35);
  float foamN = vn2(q) * 0.62 + vn2(q * 2.7 + 7.1) * 0.38;
  float edgeFoam = smoothstep(0.60, 0.98, across) * (1.0 - smoothstep(0.98, 1.07, across));
  float riffle = smoothstep(0.025, 0.20, vSlope) * smoothstep(0.48, 0.73, foamN);
  float streaks = smoothstep(0.66, 0.86, foamN) * (0.14 + 0.30 * uWindAmt);
  float foam = clamp(edgeFoam * smoothstep(0.28, 0.67, foamN) + riffle * 0.72 + streaks, 0.0, 0.88) * waterMask;
  vec3 foamCol = vec3(0.72, 0.82, 0.88) * (0.16 + 0.84 * light);
  col = mix(col, foamCol, foam);

  // Saia de margem úmida: fecha visualmente o encontro com a neve/rocha sem esculpir o mapa.
  float slush = smoothstep(0.54, 0.79, vn2(vWP.xz * 0.7 + vec2(uTime * 0.025, 3.0)));
  vec3 wetBank = mix(vec3(0.018, 0.024, 0.028), vec3(0.065, 0.085, 0.092), bedNoise);
  wetBank *= 0.24 + 0.76 * light;
  wetBank = mix(wetBank, vec3(0.29, 0.39, 0.45) * (0.2 + 0.8 * light), slush * 0.34);
  col = mix(col, wetBank, bankMask * 0.88);

  float alpha = max(waterMask, bankMask * 0.76) * (1.0 - smoothstep(1.42, 1.65, across));
  col = applyAtmos(col, vWP);
  gl_FragColor = vec4(col, alpha);
}
`;

/** Material compartilhável por todos os cursos; o tempo vem de U.uTime. */
export function createRiverMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "polar-river-water",
    vertexShader: RIVER_VERT,
    fragmentShader: RIVER_FRAG,
    uniforms: { ...U },
    transparent: true,
    depthWrite: true,
    depthTest: true,
    side: THREE.DoubleSide,
  });
}
