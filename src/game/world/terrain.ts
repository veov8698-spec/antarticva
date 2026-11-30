// TERRAIN STREAMING — quadtree de LOD contínuo (clipmap por nós) alimentado pelo heightfield.
//  • raiz de 262 km, nós de 64 m até 262 km (12 níveis) => horizonte contínuo sem "limite de chunk";
//  • um nó só é trocado por seus 4 filhos quando todos estão prontos (sem buracos nem pop de vazio);
//  • construção incremental com orçamento de ms por frame; fila priorizada por distância;
//  • skirts escondem frestas entre LODs vizinhos; nós distantes não usados são descarregados (dispose);
//  • frustum culling do three por nó (bounding sphere calculada com a faixa real de altura).
import * as THREE from "three";
import { sampleHeight, S } from "./heightfield";
import { noise, clamp, smoothstep } from "../core/noise";

const N = 48;
const PAD = 3;
const P = N + 1 + PAD * 2;
const ROOT_SIZE = 262144;
const MIN_SIZE = 64;
const MS = 8;

const enum St { New, Queued, Ready }

class TNode {
  state: St = St.New;
  row = 0;
  hs: Float32Array | null = null;
  ms: Float32Array | null = null;
  mesh: THREE.Mesh | null = null;
  children: TNode[] | null = null;
  lastUsed = 0;
  reqFrame = 0;
  minY = 0;
  maxY = 0;
  constructor(
    public parent: TNode | null,
    public level: number,
    public cx: number,
    public cz: number,
    public size: number
  ) {}
}

function buildSharedIndex(): THREE.BufferAttribute {
  const idx: number[] = [];
  const W = N + 1;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const base = W * W;
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < N; i++) {
      let t0: number, t1: number;
      if (side === 0) { t0 = i; t1 = i + 1; }
      else if (side === 1) { t0 = N * W + i; t1 = N * W + i + 1; }
      else if (side === 2) { t0 = i * W; t1 = (i + 1) * W; }
      else { t0 = i * W + N; t1 = (i + 1) * W + N; }
      const k0 = base + side * W + i, k1 = k0 + 1;
      if (side === 0 || side === 3) idx.push(t0, t1, k0, t1, k1, k0);
      else idx.push(t0, k0, t1, t1, k0, k1);
    }
  }
  return new THREE.BufferAttribute(new Uint16Array(idx), 1);
}

export class Terrain {
  group = new THREE.Group();
  private root: TNode;
  private queue: TNode[] = [];
  private drawn: TNode[] = [];
  private frame = 0;
  private index = buildSharedIndex();
  private frustum = new THREE.Frustum();
  private projScreen = new THREE.Matrix4();
  private tmpBox = new THREE.Box3();
  private camPos = new THREE.Vector3();
  private camFwd = new THREE.Vector3(0, 0, -1);
  nodeCount = 0;
  drawnCount = 0;
  pending = 0;
  lodK = 1.7;
  maxDist = 45000;

  constructor(private material: THREE.Material) {
    this.group.name = "terrain";
    this.root = new TNode(null, 0, 0, 0, ROOT_SIZE);
    // raiz e nível 1 construídos de imediato (cobertura mínima garantida)
    this.buildNow(this.root);
  }

  private buildNow(n: TNode) {
    while (!this.step(n, 1e12));
  }

  private boxDist(n: TNode, cx: number, cy: number, cz: number): number {
    const h = n.size / 2;
    const dx = Math.max(Math.abs(cx - n.cx) - h, 0);
    const dz = Math.max(Math.abs(cz - n.cz) - h, 0);
    // Altitude da câmera não é distância vertical quando ela está sobre um cume. Usar sempre
    // cy-60 degradava injustamente o LOD nas montanhas; filhos herdam limites conservadores.
    let dy = Math.max(cy - 60, 0) * 0.35;
    if (n.state === St.Ready) dy = Math.max(n.minY - cy, cy - n.maxY, 0);
    else if (n.parent?.state === St.Ready) dy = Math.max(n.parent.minY - cy, cy - n.parent.maxY, 0);
    return Math.sqrt(dx * dx + dz * dz + dy * dy);
  }

  private ensureChildren(n: TNode) {
    if (n.children) return;
    const q = n.size / 4, s = n.size / 2;
    n.children = [
      new TNode(n, n.level + 1, n.cx - q, n.cz - q, s),
      new TNode(n, n.level + 1, n.cx + q, n.cz - q, s),
      new TNode(n, n.level + 1, n.cx - q, n.cz + q, s),
      new TNode(n, n.level + 1, n.cx + q, n.cz + q, s),
    ];
  }

  private request(n: TNode) {
    n.reqFrame = this.frame;
    if (n.state === St.New) { n.state = St.Queued; this.queue.push(n); }
  }

  private dispose(n: TNode) {
    if (n.children) for (const c of n.children) this.dispose(c);
    n.children = null;
    if (n.mesh) {
      this.group.remove(n.mesh);
      n.mesh.geometry.dispose();
      n.mesh = null;
      this.nodeCount--;
    }
    n.hs = null; n.ms = null;
    n.state = St.New;
  }

  private inViewOrNear(n: TNode, dist: number): { visible: boolean; inCone: boolean } {
    if (dist < 115) return { visible: true, inCone: true };
    const h = n.size * 0.5;
    if (n.state === St.Ready) {
      this.tmpBox.min.set(n.cx - h, n.minY - 8, n.cz - h);
      this.tmpBox.max.set(n.cx + h, n.maxY + 8, n.cz + h);
      const vis = this.frustum.intersectsBox(this.tmpBox);
      return { visible: vis, inCone: vis };
    }
    const dx = n.cx - this.camPos.x, dz = n.cz - this.camPos.z;
    const len = Math.hypot(dx, dz) || 1;
    const dot = (dx * this.camFwd.x + dz * this.camFwd.z) / len;
    const inCone = dot > -0.15 || len < n.size * 0.85;
    return { visible: inCone, inCone };
  }

  private select(n: TNode, cx: number, cy: number, cz: number, forceAll: boolean) {
    n.lastUsed = this.frame;
    const dist = this.boxDist(n, cx, cy, cz);
    if (dist > this.maxDist) return;
    const view = forceAll ? { visible: true, inCone: true } : this.inViewOrNear(n, dist);
    // Fora do campo de visão e além da zona de sombras próximas (>115m): evita subdivisão pesada e oculta o nó
    const effLodK = view.inCone ? this.lodK : Math.min(this.lodK, 0.72);
    const split = n.size > MIN_SIZE && dist < n.size * effLodK;
    if (split) {
      this.ensureChildren(n);
      let ready = true;
      for (const c of n.children!) if (c.state !== St.Ready) { ready = false; this.request(c); }
      if (ready) { for (const c of n.children!) this.select(c, cx, cy, cz, forceAll); return; }
    } else if (n.children) {
      let stale = true;
      for (const c of n.children) if (this.frame - c.lastUsed < 600) { stale = false; break; }
      if (stale) for (const c of n.children) this.dispose(c);
      if (stale) n.children = null;
    }
    if (n.state === St.Ready && n.mesh) {
      if (view.visible) {
        n.mesh.visible = true;
        this.drawn.push(n);
      }
    } else this.request(n);
  }

  update(camOrPos: THREE.PerspectiveCamera | THREE.Vector3, budgetMs: number, forceAll = false) {
    this.frame++;
    for (const n of this.drawn) if (n.mesh) n.mesh.visible = false;
    this.drawn.length = 0;

    if ((camOrPos as THREE.PerspectiveCamera).isCamera) {
      const cam = camOrPos as THREE.PerspectiveCamera;
      cam.updateMatrixWorld();
      this.projScreen.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.projScreen);
      this.camPos.copy(cam.position);
      cam.getWorldDirection(this.camFwd);
      this.camFwd.y = 0;
      if (this.camFwd.lengthSq() > 1e-5) this.camFwd.normalize();
    } else {
      this.camPos.copy(camOrPos as THREE.Vector3);
      forceAll = true;
    }

    this.select(this.root, this.camPos.x, this.camPos.y, this.camPos.z, forceAll);
    this.drawnCount = this.drawn.length;

    // processa a fila por prioridade (nós dentro do frustum da câmera têm prioridade 2.2× maior)
    const deadline = performance.now() + budgetMs;
    let guard = 0;
    while (this.queue.length && performance.now() < deadline && guard++ < 64) {
      let best = -1, bd = Infinity;
      for (let i = 0; i < this.queue.length; i++) {
        const q = this.queue[i];
        if (this.frame - q.reqFrame > 4) { q.state = St.New; this.queue.splice(i, 1); i--; continue; }
        let d = this.boxDist(q, this.camPos.x, this.camPos.y, this.camPos.z) + q.level * -2;
        if (!forceAll && d > 115 && !this.inViewOrNear(q, d).inCone) d *= 2.3;
        if (d < bd) { bd = d; best = i; }
      }
      if (best < 0) break;
      const n = this.queue[best];
      if (this.step(n, deadline)) this.queue.splice(best, 1);
    }
    this.pending = this.queue.length;
  }

  /** avança a construção de um nó; retorna true quando concluído */
  private step(n: TNode, deadline: number): boolean {
    const size = n.size, step = size / N;
    if (!n.hs) { n.hs = new Float32Array(P * P); n.ms = new Float32Array(P * P * 8); n.row = 0; }
    const hs = n.hs, ms = n.ms!;
    const x0 = n.cx - size / 2 - PAD * step, z0 = n.cz - size / 2 - PAD * step;
    const minWL = step * 2.2;
    while (n.row < P) {
      const j = n.row;
      const z = z0 + j * step;
      for (let i = 0; i < P; i++) {
        const x = x0 + i * step;
        const o = j * P + i;
        hs[o] = sampleHeight(x, z, minWL);
        const m = o * MS;
        ms[m] = S.ice; ms[m + 1] = S.iceWall; ms[m + 2] = S.carve; ms[m + 3] = S.lake;
        ms[m + 4] = S.coastal; ms[m + 5] = S.rocky; ms[m + 6] = S.crater; ms[m + 7] = S.mount;
      }
      n.row++;
      if (performance.now() > deadline) return false;
    }
    this.finalize(n);
    return true;
  }

  private finalize(n: TNode) {
    const size = n.size, step = size / N, W = N + 1;
    const hs = n.hs!, ms = n.ms!;
    const nv = W * W + 4 * W;
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
    const s1 = new Float32Array(nv * 4), s2 = new Float32Array(nv * 4);
    // As cristas macro sobrevivem ao LOD; skirts maiores somente em nós grossos cobrem a
    // diferença residual das oitavas finas sem aumentar vértices, texturas ou draw calls.
    const skirt = Math.min(180, step * 0.5 + 2);
    let minY = 1e9, maxY = -1e9;
    const K = 3;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const gi = i + PAD, gj = j + PAD, o = gj * P + gi, m = o * MS;
      const h = hs[o];
      const hl = hs[o - 1], hr = hs[o + 1], hd = hs[o - P], hu = hs[o + P];
      let nx = hl - hr, ny = 2 * step, nz = hd - hu;
      const nl = Math.hypot(nx, ny, nz);
      nx /= nl; ny /= nl; nz /= nl;
      const avg = (hs[o - K] + hs[o + K] + hs[o - K * P] + hs[o + K * P]) * 0.25;
      const conc = (avg - h) / (K * step);
      const ao = 1 - clamp(conc * 0.75, 0, 0.62);
      const wx = n.cx - size / 2 + i * step, wz = n.cz - size / 2 + j * step;
      const slope = 1 - ny;
      let powder = clamp(0.52 + conc * 1.3 - slope * 1.3 + 0.32 * noise(wx / 190 + 3, wz / 190), 0, 1);
      powder = clamp(powder + 0.12 * ms[m + 7], 0, 1);
      const scour = smoothstep(0.66, 0.82, noise(wx / 700 + 3, wz / 700 - 8) * 0.5 + 0.5);
      let ice = Math.max(ms[m], scour * 0.5 * (1 - ms[m + 4] * 0.6));
      ice = clamp(ice, 0, 1);
      const moss = clamp(ms[m + 5] * 1.3, 0, 1) * smoothstep(260, 40, h) * (0.35 + 0.65 * (noise(wx / 300, wz / 300) * 0.5 + 0.5));
      const litho = clamp((noise(wx / 4200 + 5, wz / 4200 - 3) * 0.5 + 0.5) * 0.55 + ms[m + 5] * 0.3 + 0.45 * smoothstep(0.5, 0.75, noise(wx / 6000 + 9, wz / 6000) * 0.5 + 0.5), 0, 1);
      const v = j * W + i;
      const lx = -size / 2 + i * step, lz = -size / 2 + j * step;
      pos[v * 3] = lx; pos[v * 3 + 1] = h; pos[v * 3 + 2] = lz;
      nor[v * 3] = nx; nor[v * 3 + 1] = ny; nor[v * 3 + 2] = nz;
      col[v * 3] = ao; col[v * 3 + 1] = clamp(ms[m + 2] / 55, 0, 1); col[v * 3 + 2] = 0;
      s1[v * 4] = powder; s1[v * 4 + 1] = ice; s1[v * 4 + 2] = moss; s1[v * 4 + 3] = litho;
      s2[v * 4] = ms[m + 4]; s2[v * 4 + 1] = ms[m + 1]; s2[v * 4 + 2] = ms[m + 3]; s2[v * 4 + 3] = ms[m + 6];
      if (h < minY) minY = h;
      if (h > maxY) maxY = h;
    }
    // skirts
    for (let side = 0; side < 4; side++) for (let k = 0; k <= N; k++) {
      let src: number;
      if (side === 0) src = k; else if (side === 1) src = N * W + k; else if (side === 2) src = k * W; else src = k * W + N;
      const dst = W * W + side * W + k;
      pos[dst * 3] = pos[src * 3]; pos[dst * 3 + 1] = pos[src * 3 + 1] - skirt; pos[dst * 3 + 2] = pos[src * 3 + 2];
      for (let q = 0; q < 3; q++) { nor[dst * 3 + q] = nor[src * 3 + q]; col[dst * 3 + q] = col[src * 3 + q]; }
      for (let q = 0; q < 4; q++) { s1[dst * 4 + q] = s1[src * 4 + q]; s2[dst * 4 + q] = s2[src * 4 + q]; }
    }
    minY -= skirt;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aSurf", new THREE.BufferAttribute(s1, 4));
    g.setAttribute("aSurf2", new THREE.BufferAttribute(s2, 4));
    g.setIndex(this.index);
    const r = Math.hypot(size * 0.7072, (maxY - minY) * 0.5 + 1);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (minY + maxY) / 2, 0), r);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(-size / 2, minY, -size / 2), new THREE.Vector3(size / 2, maxY, size / 2));
    const mesh = new THREE.Mesh(g, this.material);
    mesh.position.set(n.cx, 0, n.cz);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.visible = false;
    mesh.castShadow = size <= 256;
    mesh.receiveShadow = size <= 512;
    n.mesh = mesh;
    n.minY = minY; n.maxY = maxY;
    n.state = St.Ready;
    n.hs = null; n.ms = null;
    this.group.add(mesh);
    this.nodeCount++;
  }

  /** Quantos nós de alta prioridade ainda faltam (usado na tela de carregamento). */
  get busy() { return this.queue.length; }

  disposeAll() {
    this.dispose(this.root);
  }
}
