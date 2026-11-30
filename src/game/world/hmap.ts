// Mapa de altura global de baixa resolução (R16F, 96 km) — usado no shader para projetar
// sombras longas das montanhas sobre vales/planícies (ray-march) e como base do minimapa.
import * as THREE from "three";
import { sampleHeight } from "./heightfield";
import { U } from "../render/atmosphere";

export const HM_SIZE = 96000;
export const HM_RES = 512;
export const HM_ORIGIN = -HM_SIZE / 2;

export class GlobalHeightMap {
  data = new Uint16Array(HM_RES * HM_RES);
  heights = new Float32Array(HM_RES * HM_RES);
  tex: THREE.DataTexture;
  row = 0;
  done = false;
  constructor() {
    this.tex = new THREE.DataTexture(this.data, HM_RES, HM_RES, THREE.RedFormat, THREE.HalfFloatType);
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.tex.generateMipmaps = false;
    this.tex.needsUpdate = true;
    U.uHm.value = this.tex;
  }
  /** gera linhas dentro do orçamento; retorna progresso 0..1 */
  step(budgetMs: number): number {
    const end = performance.now() + budgetMs;
    const cell = HM_SIZE / HM_RES;
    while (this.row < HM_RES && performance.now() < end) {
      const z = HM_ORIGIN + (this.row + 0.5) * cell;
      for (let i = 0; i < HM_RES; i++) {
        const x = HM_ORIGIN + (i + 0.5) * cell;
        const h = Math.max(sampleHeight(x, z, 260), 0);
        this.heights[this.row * HM_RES + i] = h;
        this.data[this.row * HM_RES + i] = THREE.DataUtils.toHalfFloat(h);
      }
      this.row++;
    }
    if (this.row >= HM_RES && !this.done) {
      this.done = true;
      this.tex.needsUpdate = true;
      U.uHmRect.value.set(HM_ORIGIN, HM_ORIGIN, HM_SIZE, 1);
    }
    return this.row / HM_RES;
  }
}
