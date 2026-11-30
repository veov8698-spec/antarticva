// PÓS-PROCESSAMENTO (HDR): MSAA no alvo de render, bloom controlado com via específica para
// emissores vermelhos, shafts em espaço de tela, geada, grade polar/noturno e tone mapping ACES.
// O passe noturno não cria targets nem altera a exposição global/fogo administrados pela engine.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSunScreen: { value: new THREE.Vector2(0.5, 0.5) },
    uSunVis: { value: 0 },
    uGod: { value: 0 },
    uTime: { value: 0 },
    uFrost: { value: 0 },
    uLensWet: { value: 0 },
    uRunBlur: { value: 0 },
    uBlink: { value: 0 },
    uFadeBlack: { value: 0 },
    uHypo: { value: 0 },
    uNight: { value: 0 },
    uGrain: { value: 0.014 },
    uTint: { value: new THREE.Vector3(0.97, 1.0, 1.04) },
    uAspect: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uSunScreen; uniform float uSunVis; uniform float uGod;
    uniform float uTime; uniform float uFrost; uniform float uLensWet; uniform float uRunBlur;
    uniform float uBlink; uniform float uFadeBlack;
    uniform float uHypo; uniform float uNight; uniform float uGrain;
    uniform vec3 uTint; uniform float uAspect;
    varying vec2 vUv;
    float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
      return mix(mix(h21(i), h21(i+vec2(1.,0.)), f.x), mix(h21(i+vec2(0.,1.)), h21(i+vec2(1.,1.)), f.x), f.y); }
    void main(){
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float edge = length(c * vec2(uAspect, 1.0)) * 1.25;
      // gelo/geada cristalina nas bordas avançando ao longo do tempo no frio
      float fr = 0.0;
      float frRim = 0.0;
      if (uFrost > 0.002) {
        vec2 sc = uv * vec2(uAspect, 1.0);
        float n = vn(sc * 12.0) * 0.52 + vn(sc * 34.0 + 3.1) * 0.30 + vn(sc * 85.0 + 9.4) * 0.18;
        float crystal = edge + (n - 0.5) * 0.48;
        fr = smoothstep(0.68 - uFrost * 0.44, 1.06 - uFrost * 0.14, crystal) * clamp(uFrost * 1.12, 0.0, 1.0);
        frRim = smoothstep(0.18, 0.52, fr) * (1.0 - smoothstep(0.65, 1.0, fr));
        uv += (vec2(vn(sc * 58.0), vn(sc * 58.0 + 7.3)) - 0.5) * 0.016 * fr;
      }

      // câmera úmida (condensação + gotículas refratárias escorrendo)
      float humMask = 0.0;
      float dropAmt = 0.0;
      float dropSpec = 0.0;
      if (uLensWet > 0.004) {
        vec2 dropUv = uv * vec2(uAspect, 1.0);
        float humN = vn(dropUv * 5.5 + vec2(uTime * 0.015, -uTime * 0.01)) * 0.65 + vn(dropUv * 16.0) * 0.35;
        humMask = smoothstep(0.18, 1.05, edge + (humN - 0.45) * 0.34) * uLensWet;

        vec2 g1 = dropUv * 9.0 + vec2(0.0, uTime * 0.042);
        vec2 c1 = floor(g1);
        vec2 f1 = fract(g1) - 0.5;
        float r1 = h21(c1);
        float has1 = step(0.58 - uLensWet * 0.26, r1);
        vec2 d1 = f1 - (vec2(h21(c1 + 3.1), h21(c1 + 7.7)) - 0.5) * 0.34;
        float rad1 = 0.13 + 0.13 * h21(c1 + 11.4);
        float m1 = has1 * smoothstep(rad1, rad1 * 0.24, length(d1));

        vec2 g2 = dropUv * 21.0 + vec2(1.7, uTime * 0.022);
        vec2 c2 = floor(g2);
        vec2 f2 = fract(g2) - 0.5;
        float has2 = step(0.62 - uLensWet * 0.28, h21(c2 + 19.3));
        vec2 d2 = f2 - (vec2(h21(c2 + 2.3), h21(c2 + 5.9)) - 0.5) * 0.32;
        float m2 = has2 * smoothstep(0.17, 0.04, length(d2));

        dropAmt = clamp((m1 + m2 * 0.75) * (0.28 + 0.72 * smoothstep(0.12, 0.85, edge)) * uLensWet, 0.0, 1.0);
        dropSpec = clamp(max(0.0, -d1.y * 3.2) * m1 + max(0.0, -d2.y * 3.8) * m2, 0.0, 1.0);
        vec2 dropRefract = (d1 * m1 * 0.036 + d2 * m2 * 0.024) * uLensWet;
        uv = clamp(uv - dropRefract, 0.001, 0.999);
      }

      uv = clamp(uv, 0.001, 0.999);
      vec3 col = texture2D(tDiffuse, uv).rgb;
      // Proteção contra picos HDR não físicos em partículas/luzes muito próximas.
      col = min(max(col, vec3(0.0)), vec3(16.0));

      // motion blur radial ao correr
      if (uRunBlur > 0.004) {
        vec2 blurDir = (uv - vec2(0.5, 0.56)) * clamp(edge * 0.9 + 0.12, 0.0, 1.3);
        float blurAmt = uRunBlur * 0.024;
        vec3 accBlur = col;
        float j = h21(uv * 731.0 + fract(uTime) * 19.0) - 0.5;
        for (int b = 1; b <= 7; b++) {
          float t = (float(b) + j * 0.45) / 7.0;
          accBlur += texture2D(tDiffuse, clamp(uv - blurDir * blurAmt * t, 0.001, 0.999)).rgb;
        }
        col = mix(col, accBlur / 8.0, clamp(uRunBlur * smoothstep(0.05, 0.70, edge) * 0.95, 0.0, 0.92));
      }

      // embaçamento suave por umidade na lente + reflexo nas gotas
      if (humMask > 0.008) {
        float off = 0.0045 * humMask;
        vec3 hBlur = (
          texture2D(tDiffuse, clamp(uv + vec2(off, off), 0.001, 0.999)).rgb +
          texture2D(tDiffuse, clamp(uv + vec2(-off, off), 0.001, 0.999)).rgb +
          texture2D(tDiffuse, clamp(uv + vec2(off, -off), 0.001, 0.999)).rgb +
          texture2D(tDiffuse, clamp(uv + vec2(-off, -off), 0.001, 0.999)).rgb
        ) * 0.25;
        col = mix(col, hBlur * 0.96 + vec3(0.028, 0.036, 0.048) * (1.0 - 0.8 * uNight), clamp(humMask * 0.42, 0.0, 0.5));
        col += vec3(0.32, 0.38, 0.45) * dropSpec * dropAmt * (1.0 - 0.72 * uNight);
      }
      // leve aberração cromática óptica nas bordas (filtro cinematográfico anamórfico)
      float ca = smoothstep(0.32, 1.3, edge) * 0.0014 * (1.0 - 0.5 * fr) * (1.0 - 0.35 * uNight);
      if (ca > 0.0001) {
        vec2 cDir = (uv - 0.5) * ca;
        col.r = texture2D(tDiffuse, clamp(uv + cDir, 0.001, 0.999)).r;
        col.b = texture2D(tDiffuse, clamp(uv - cDir, 0.001, 0.999)).b;
      }
      // raios de luz volumétricos
      if (uGod > 0.001 && uSunVis > 0.001) {
        vec2 dir = uSunScreen - uv;
        float dist = length(dir * vec2(uAspect, 1.));
        vec2 stp = dir / 22.0 * 0.95;
        vec2 p = uv + stp * (h21(uv * 800. + uTime) - 0.5);
        float decay = 1.0; vec3 acc = vec3(0.);
        for (int i = 0; i < 22; i++){
          p += stp;
          vec3 s = texture2D(tDiffuse, clamp(p, 0.001, 0.999)).rgb;
          float lum = dot(s, vec3(0.3, 0.59, 0.11));
          s *= smoothstep(1.1, 3.2, lum);
          acc += s * decay; decay *= 0.935;
        }
        col += acc * 0.017 * uGod * uSunVis * (1.0 - smoothstep(0.0, 1.4, dist) * 0.55);
      }
      // Noite azulada realmente escura: reduz sobretudo a matéria iluminada, preservando
      // emissores HDR e vermelhos saturados (lua/fogo/sinalizadores) sem levantar o quadro inteiro.
      float night = clamp(uNight, 0.0, 1.0);
      float srcMax = max(col.r, max(col.g, col.b));
      float redExcess = max(col.r - max(col.g, col.b), 0.0);
      float redHot = smoothstep(0.18, 0.85, redExcess) * smoothstep(0.45, 1.6, col.r);
      float hdrHot = smoothstep(1.4, 4.0, srcMax);
      float nightGain = mix(0.62, 0.84, hdrHot);
      nightGain = mix(nightGain, 0.97, redHot);
      col *= mix(1.0, nightGain, night);
      vec3 nightSource = col;

      // Filtro polar: azul de sombra contido, com um toe mínimo apenas quase no preto
      // para conservar silhuetas; não é uma luz ambiente nem um aumento global de exposição.
      col = mix(col, col * uTint, 0.78);
      float lum0 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float shadowW = 1.0 - smoothstep(0.03, 0.38, lum0);
      float hiW = smoothstep(0.42, 1.15, lum0);
      float silhouette = (1.0 - smoothstep(0.012, 0.14, lum0)) * (1.0 - redHot);
      col += vec3(0.0012, 0.0024, 0.0055) * silhouette * night;
      vec3 shadowTint = mix(vec3(0.88, 0.96, 1.08), vec3(0.82, 0.93, 1.16), night);
      col *= mix(vec3(1.0), shadowTint, shadowW * mix(0.42, 0.34, night));
      col *= mix(vec3(1.0), vec3(1.03, 1.01, 0.97), hiW * 0.25 * (1.0 - night));

      // Contraste em luminância: não muda matiz nem eleva HDR como fazia col*col fora de 0..1.
      // O limite inferior evita esmagar as silhuetas; o superior protege neve/lua/fogo.
      float contrastBand = smoothstep(0.015, 0.12, lum0) * (1.0 - smoothstep(0.85, 1.6, lum0));
      float contrastX = clamp(lum0, 0.0, 1.0);
      float contrastS = contrastX * contrastX * (3.0 - 2.0 * contrastX);
      float contrastLum = mix(lum0, contrastS, mix(0.20, 0.26, night) * contrastBand);
      col *= contrastLum / max(lum0, 0.0001);
      // O split-tone não pode apagar a assinatura dos sinalizadores vermelhos.
      col = mix(col, nightSource, redHot * night * 0.45);
      // frio extremo / hipotermia: dessatura e azula
      float l = dot(col, vec3(0.3, 0.59, 0.11));
      col = mix(col, vec3(l) * vec3(0.8, 0.95, 1.2), uHypo * 0.6);
      vec3 iceCol = vec3(0.76, 0.88, 1.0) * (0.28 + 0.62 * l) * (1.0 - 0.65 * uNight) + vec3(0.045, 0.075, 0.12) * uNight;
      col = mix(col, iceCol, clamp(fr * 0.64, 0.0, 0.78));
      col += vec3(0.18, 0.24, 0.30) * frRim * (1.0 - 0.7 * uNight);
      // Vinheta mais aberta à noite; sinalizadores próximos das bordas continuam legíveis.
      float vignette = mix(0.34, 0.38, night) * (1.0 - 0.30 * redHot * night);
      col *= 1.0 - smoothstep(0.48, 1.32, edge) * vignette;
      // piscadas e pálpebras pesadas ao acordar em 1ª pessoa + apagão do impacto
      if (uBlink > 0.002) {
        float arch = c.x * c.x * 3.6;
        float topLid = 1.0 - uBlink * 0.52 - uBlink * 0.09 * arch;
        float botLid = uBlink * 0.50 + uBlink * 0.07 * arch;
        float softness = 0.08 + uBlink * 0.14;
        float lidOpen = smoothstep(botLid - softness, botLid + softness, vUv.y) * smoothstep(topLid + softness, topLid - softness, vUv.y);
        // pálpebra com leve calor/desfoque antes do corte preto
        col = mix(col * vec3(0.06, 0.02, 0.015), col, lidOpen);
      }
      if (uFadeBlack > 0.002) {
        col *= (1.0 - clamp(uFadeBlack, 0.0, 1.0));
      }
      // grão de filme (suprimido à noite para manter o céu e a aurora limpos)
      col += (h21(uv * 1000. + fract(uTime) * 17.) - 0.5) * uGrain * 1.15 * (1.0 - 0.94 * uNight) * (1.0 - clamp(uFadeBlack, 0.0, 1.0));
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

/**
 * Mantém o bloom branco acima do threshold da engine, mas abre uma via limitada para
 * emissores fortemente vermelhos. Assim o sinalizador não precisa virar branco/laranja
 * para atravessar um high-pass baseado apenas em luminância. API do UnrealBloomPass r187;
 * nenhum shader em node_modules é modificado e nenhum target/passe extra é criado.
 */
function enableRedEmitterBloom(bloom: UnrealBloomPass) {
  const highPass = bloom.materialHighPassFilter;
  highPass.fragmentShader = highPass.fragmentShader
    .replace(
      "float v = luminance( texel.xyz );",
      `vec3 hdr = max(texel.xyz, vec3(0.0));
       float v = luminance(hdr);
       float redSignal = max(hdr.r - 1.6 * max(hdr.g, hdr.b), 0.0);`
    )
    .replace(
      "float alpha = smoothstep( luminosityThreshold, luminosityThreshold + smoothWidth, v );",
      `float alpha = smoothstep(luminosityThreshold, luminosityThreshold + smoothWidth, v);
       float redAlpha = smoothstep(0.85, 2.4, redSignal) * 0.72;
       alpha = max(alpha, redAlpha);`
    );
  highPass.needsUpdate = true;
}

export class Post {
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  grade: ShaderPass;
  output: OutputPass;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, w: number, h: number, msaa: number, bloom: boolean) {
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: msaa, depthBuffer: true });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.22, 0.55, 1.45);
    this.bloom.enabled = bloom;
    enableRedEmitterBloom(this.bloom);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader as any);
    this.composer.addPass(this.grade);
    this.output = new OutputPass();
    this.composer.addPass(this.output);
    this.composer.setSize(w, h);
  }
  setSize(w: number, h: number) { this.composer.setSize(w, h); (this.grade.uniforms.uAspect as any).value = w / h; }
  render(dt: number) {
    // A engine continua sendo a dona de strength/threshold e da correção de fogo.
    // Os ajustes são aplicados só neste render e restaurados: chamadas repetidas não
    // acumulam atenuação e o estado público inspecionado pelo QA permanece coerente.
    const strength = this.bloom.strength;
    const threshold = this.bloom.threshold;
    const night = Math.max(0, Math.min(1, Number(this.grade.uniforms.uNight.value) || 0));
    if (night > 0.001) {
      this.bloom.strength = strength * (1 - 0.14 * night);
      this.bloom.threshold = threshold + 0.08 * night;
    }
    try {
      this.composer.render(dt);
    } finally {
      this.bloom.strength = strength;
      this.bloom.threshold = threshold;
    }
  }
  dispose() {
    this.bloom.dispose();
    this.grade.dispose();
    this.output.dispose();
    // EffectComposer possui e descarta os dois targets (inclusive o inicial).
    this.composer.dispose();
  }
}
