// PEGADAS / DEFORMAÇÃO DE NEVE — mapa de profundidade toroidal (40 m x 40 m, 7,8 cm/texel)
// que acompanha o jogador. O shader do terreno e do gelo coberto de neve lê este mapa e deriva
// normal, oclusão e tom azulado (bordas suaves + sombra própria). O vento preenche as marcas com o tempo.
import * as THREE from "three";

const RES = 1024;
export const FOOT_SIZE = 32;
const TEXEL = FOOT_SIZE / RES;

export class FootprintField {
  data = new Uint8Array(RES * RES);
  tex: THREE.DataTexture;
  uFoot: { value: THREE.Texture };
  uFootRect = { value: new THREE.Vector3(0, 0, FOOT_SIZE) };
  private dirty = false;
  private lastTx = 0; private lastTz = 0; private init = false;
  private decayRow = 0;

  constructor() {
    this.tex = new THREE.DataTexture(this.data, RES, RES, THREE.RedFormat, THREE.UnsignedByteType);
    this.tex.wrapS = this.tex.wrapT = THREE.RepeatWrapping;
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = false;
    this.tex.needsUpdate = true;
    this.uFoot = { value: this.tex };
  }

  /** acompanha o jogador: limpa o que entra na janela pelo lado oposto */
  follow(x: number, z: number) {
    const tx = Math.floor(x / TEXEL), tz = Math.floor(z / TEXEL);
    if (!this.init || Math.abs(tx - this.lastTx) > RES / 2 || Math.abs(tz - this.lastTz) > RES / 2) {
      this.data.fill(0); this.init = true; this.dirty = true;
      this.lastTx = tx; this.lastTz = tz; return;
    }
    const half = RES / 2;
    const clearCol = (c: number) => { const cc = ((c % RES) + RES) % RES; for (let j = 0; j < RES; j++) this.data[j * RES + cc] = 0; };
    const clearRow = (r: number) => { const rr = ((r % RES) + RES) % RES; this.data.fill(0, rr * RES, rr * RES + RES); };
    if (tx > this.lastTx) for (let c = this.lastTx + half + 1; c <= tx + half; c++) clearCol(c);
    if (tx < this.lastTx) for (let c = tx - half; c < this.lastTx - half; c++) clearCol(c);
    if (tz > this.lastTz) for (let r = this.lastTz + half + 1; r <= tz + half; r++) clearRow(r);
    if (tz < this.lastTz) for (let r = tz - half; r < this.lastTz - half; r++) clearRow(r);
    if (tx !== this.lastTx || tz !== this.lastTz) this.dirty = true;
    this.lastTx = tx; this.lastTz = tz;
  }

  /** carimba uma bota: depth em metros, length = comprimento total, yaw = direção do passo */
  stamp(x: number, z: number, yaw: number, depth: number, length = 0.3, width = 0.115) {
    const d255 = Math.min(255, (depth / 0.34) * 255);
    if (d255 < 2) return;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw); // frente (câmera olha para -z com yaw 0)
    const rx = -fz, rz = fx;
    const ext = Math.max(length, width) * 1.1;
    const x0 = Math.floor((x - ext) / TEXEL), x1 = Math.floor((x + ext) / TEXEL);
    const z0 = Math.floor((z - ext) / TEXEL), z1 = Math.floor((z + ext) / TEXEL);
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) {
      const wx = (tx + 0.5) * TEXEL - x, wz = (tz + 0.5) * TEXEL - z;
      const u = (wx * fx + wz * fz) / (length * 0.5); // -1 calcanhar .. +1 ponta
      const v = (wx * rx + wz * rz) / width; // largura lateral (parâmetro é meia-largura)
      // Sola com arco mais estreito e ponta levemente mais larga; treads suaves
      // ficam submersos na profundidade, sem aparência de elipse genérica.
      const arch = 1.0 - 0.18 * Math.exp(-((u + 0.12) * (u + 0.12)) / 0.16);
      const toe = 1.0 + Math.max(0, u - 0.35) * 0.16;
      const wv = v / (arch * toe);
      const r2 = u * u + wv * wv;
      if (r2 >= 1) continue;
      const tread = 0.90 + 0.10 * (0.5 + 0.5 * Math.cos(u * 24.0)) * (0.90 + 0.10 * Math.cos(v * 6.0));
      const prof = Math.pow(1 - r2, 0.55) * (0.75 + 0.25 * Math.max(0, u)) * (u < -0.55 ? 1.1 : 1) * tread;
      const val = d255 * prof;
      const ix = ((tx % RES) + RES) % RES, iz = ((tz % RES) + RES) % RES;
      const k = iz * RES + ix;
      const nv = Math.min(255, this.data[k] + val * (this.data[k] > 0 ? 0.55 : 1));
      if (nv > this.data[k]) this.data[k] = nv;
    }
    this.dirty = true;
  }

  /** profundidade (m) sob um ponto, para afundar a câmera */
  depthAt(x: number, z: number): number {
    const ix = (((Math.floor(x / TEXEL)) % RES) + RES) % RES, iz = (((Math.floor(z / TEXEL)) % RES) + RES) % RES;
    return (this.data[iz * RES + ix] / 255) * 0.34;
  }

  /** o vento suaviza e preenche as marcas lentamente */
  decay(wind01: number, snowfall: number) {
    const p = 0.05 + wind01 * 0.28 + snowfall * 0.38;
    let changed = false;
    for (let n = 0; n < 12; n++) {
      const r = this.decayRow; this.decayRow = (this.decayRow + 1) % RES;
      const base = r * RES;
      for (let i = 0; i < RES; i++) {
        const v = this.data[base + i];
        if (v > 0 && Math.random() < p) {
          this.data[base + i] = v - 1;
          changed = true;
        }
      }
    }
    if (changed) this.dirty = true;
  }

  flush() {
    if (this.dirty) { this.tex.needsUpdate = true; this.dirty = false; }
  }
}
