import * as THREE from "three";
import { ringPos, ringTable } from "./geometry";
import type { Mats } from "./materials";

interface Vert {
  px: number; py: number; pz: number;
  nx: number; ny: number; nz: number;
  u: number; v: number;
  r: number; g: number; b: number;
}

function readVert(
  pos: THREE.BufferAttribute,
  nor: THREE.BufferAttribute | undefined,
  uv: THREE.BufferAttribute | undefined,
  col: THREE.BufferAttribute | undefined,
  i: number,
  mat: THREE.Matrix4,
  nMat: THREE.Matrix3,
): Vert {
  const p = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mat);
  const n = nor ? new THREE.Vector3().fromBufferAttribute(nor, i).applyMatrix3(nMat).normalize() : new THREE.Vector3(0, 1, 0);
  return {
    px: p.x, py: p.y, pz: p.z,
    nx: n.x, ny: n.y, nz: n.z,
    u: uv ? uv.getX(i) : 0,
    v: uv ? uv.getY(i) : 0,
    r: col ? col.getX(i) : 1,
    g: col ? col.getY(i) : 1,
    b: col ? col.getZ(i) : 1,
  };
}

function lerpVert(a: Vert, b: Vert, t: number): Vert {
  const nx = a.nx + (b.nx - a.nx) * t;
  const ny = a.ny + (b.ny - a.ny) * t;
  const nz = a.nz + (b.nz - a.nz) * t;
  const nl = Math.hypot(nx, ny, nz) || 1;
  return {
    px: a.px + (b.px - a.px) * t,
    py: a.py + (b.py - a.py) * t,
    pz: a.pz + (b.pz - a.pz) * t,
    nx: nx / nl,
    ny: ny / nl,
    nz: nz / nl,
    u: a.u + (b.u - a.u) * t,
    v: a.v + (b.v - a.v) * t,
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

function buildBuf(verts: Vert[], hasColor: boolean): THREE.BufferGeometry | null {
  if (verts.length === 0) return null;
  const n = verts.length;
  const pArr = new Float32Array(n * 3);
  const nArr = new Float32Array(n * 3);
  const uArr = new Float32Array(n * 2);
  const cArr = hasColor ? new Float32Array(n * 3) : null;
  for (let i = 0; i < n; i++) {
    const v = verts[i];
    pArr[i * 3] = v.px; pArr[i * 3 + 1] = v.py; pArr[i * 3 + 2] = v.pz;
    nArr[i * 3] = v.nx; nArr[i * 3 + 1] = v.ny; nArr[i * 3 + 2] = v.nz;
    uArr[i * 2] = v.u; uArr[i * 2 + 1] = v.v;
    if (cArr) { cArr[i * 3] = v.r; cArr[i * 3 + 1] = v.g; cArr[i * 3 + 2] = v.b; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pArr, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nArr, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uArr, 2));
  if (cArr) g.setAttribute("color", new THREE.BufferAttribute(cArr, 3));
  return g;
}

/** Recorta um triângulo no eixo 'x' ou 'z': positivo = coord >= plane, negativo = coord <= plane. */
function clipTriAxis(
  tri: [Vert, Vert, Vert],
  axis: "x" | "z",
  plane: number,
  keepPositive: boolean,
  out: Vert[],
) {
  const val = (v: Vert) => (axis === "x" ? v.px : v.pz);
  const dist = (v: Vert) => (keepPositive ? val(v) - plane : plane - val(v));
  const inside = tri.map((v) => dist(v) >= 0);
  const cnt = (inside[0] ? 1 : 0) + (inside[1] ? 1 : 0) + (inside[2] ? 1 : 0);
  if (cnt === 0) return;
  if (cnt === 3) {
    out.push(tri[0], tri[1], tri[2]);
    return;
  }
  const poly: Vert[] = [];
  for (let i = 0; i < 3; i++) {
    const a = tri[i], b = tri[(i + 1) % 3];
    const ia = inside[i], ib = inside[(i + 1) % 3];
    if (ia) poly.push(a);
    if (ia !== ib) {
      const da = dist(a), db = dist(b);
      const t = da / (da - db || 1e-6);
      poly.push(lerpVert(a, b, Math.max(0, Math.min(1, t))));
    }
  }
  if (poly.length >= 3) out.push(poly[0], poly[1], poly[2]);
  if (poly.length === 4) out.push(poly[0], poly[2], poly[3]);
}

function splitGeometryAlongAxis(
  geom: THREE.BufferGeometry,
  mat: THREE.Matrix4,
  axis: "x" | "z",
  plane: number,
  groupIdx?: number,
): { pos: THREE.BufferGeometry | null; neg: THREE.BufferGeometry | null } {
  const pos = geom.getAttribute("position") as THREE.BufferAttribute;
  const nor = geom.getAttribute("normal") as THREE.BufferAttribute | undefined;
  const uv = geom.getAttribute("uv") as THREE.BufferAttribute | undefined;
  const col = geom.getAttribute("color") as THREE.BufferAttribute | undefined;
  const idx = geom.getIndex();
  const nMat = new THREE.Matrix3().getNormalMatrix(mat);
  const grp = groupIdx !== undefined ? geom.groups[groupIdx] : undefined;
  const start = grp ? grp.start : 0;
  const count = grp ? grp.count : idx ? idx.count : pos.count;

  const posV: Vert[] = [];
  const negV: Vert[] = [];

  for (let i = start; i < start + count; i += 3) {
    const i0 = idx ? idx.getX(i) : i;
    const i1 = idx ? idx.getX(i + 1) : i + 1;
    const i2 = idx ? idx.getX(i + 2) : i + 2;
    const t0 = readVert(pos, nor, uv, col, i0, mat, nMat);
    const t1 = readVert(pos, nor, uv, col, i1, mat, nMat);
    const t2 = readVert(pos, nor, uv, col, i2, mat, nMat);
    clipTriAxis([t0, t1, t2], axis, plane, true, posV);
    clipTriAxis([t0, t1, t2], axis, plane, false, negV);
  }

  const hasColor = !!col;
  return {
    pos: buildBuf(posV, hasColor),
    neg: buildBuf(negV, hasColor),
  };
}

/** Borda metálica rasgada e escurecida no corte da fuselagem (X = splitX). */
function makeTornBulkheadRim(splitX: number, faceDir: -1 | 1, mats: Mats): THREE.Group {
  const g = new THREE.Group();
  const tbl = ringTable(splitX);
  const segs = 44;
  const pArr: number[] = [];
  const uArr: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const a = i / segs;
    const [z, y] = ringPos(tbl, a);
    const jag = Math.sin(a * Math.PI * 14) * 0.12 + Math.cos(a * Math.PI * 22 + 0.7) * 0.08 + Math.sin(a * Math.PI * 34) * 0.05;
    const xTip = splitX + faceDir * (0.11 + Math.max(-0.08, jag));
    const dz = z, dy = y - tbl.cy;
    const l = Math.hypot(dz, dy) || 1;
    pArr.push(
      splitX - faceDir * 0.08, y, z,
      xTip, y + (dy / l) * 0.03 * (jag > 0 ? 1 : -1), z + (dz / l) * 0.03 * (jag > 0 ? 1 : -1),
      xTip - faceDir * 0.06, y - (dy / l) * 0.065, z - (dz / l) * 0.065,
    );
    uArr.push(a * 4, 0, a * 4, 0.5, a * 4, 1);
  }
  for (let i = 0; i < segs; i++) {
    const o = i * 3;
    const n = (i + 1) * 3;
    idx.push(o, o + 1, n, o + 1, n + 1, n);
    idx.push(o + 1, o + 2, n + 1, o + 2, n + 2, n + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pArr, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uArr, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const rim = new THREE.Mesh(geo, mats.charredMetal);
  rim.castShadow = true;
  rim.receiveShadow = true;
  g.add(rim);

  for (let k = 0; k < 10; k++) {
    const a = (k + 0.35) / 10;
    const [z, y] = ringPos(tbl, a);
    const shard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.14), mats.charredMetal);
    shard.position.set(splitX + faceDir * 0.08, y, z);
    shard.rotation.set(((k % 3) - 1) * 0.3, k % 2 ? 0.4 : -0.4, ((k * 0.7) % 1.2) - 0.6);
    shard.castShadow = true;
    g.add(shard);
  }
  return g;
}

/** Longarinas e chapas rasgadas expostas na fratura da asa em Z = splitZ. */
function makeTornWingRibs(splitZ: number, dir: -1 | 1, mats: Mats, yCenter = 2.77): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const x = 0.25 + i * 0.32;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.42), mats.charredMetal);
    rib.position.set(x, yCenter + (i % 2 ? 0.02 : -0.02), splitZ + dir * 0.14);
    rib.rotation.set(((i % 3) - 1) * 0.18, i % 2 ? 0.2 : -0.2, i % 2 ? 0.25 : -0.15);
    rib.castShadow = true;
    g.add(rib);
  }
  return g;
}

function pushMeshPiece(
  geom: THREE.BufferGeometry,
  mat: THREE.Material,
  matWorld: THREE.Matrix4 | null,
  castShadow: boolean,
  receiveShadow: boolean,
  target: THREE.Group,
) {
  const m = new THREE.Mesh(geom, mat);
  if (matWorld) {
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    matWorld.decompose(p, q, s);
    m.position.copy(p);
    m.quaternion.copy(q);
    m.scale.copy(s);
  }
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  target.add(m);
}

const CARGO_NAMES = new Set([
  "Caixa de suprimentos",
  "Caixa médica",
  "Caixa de água",
  "Caixa de ferramentas",
  "Caixa de rádio",
  "Kit de sobrevivência",
  "Kit de primeiros socorros",
  "Bote salva-vidas",
  "Galão",
  "Mochila",
  "Bolsa médica",
  "Corda",
  "Colete salva-vidas",
  "Extintor de incêndio",
]);

/**
 * Divide a aeronave em:
 * - frontHalf (fuselagem dianteira X >= splitX, asa esq. rasgada em Z = -4.85, sem hélice esq.)
 * - rearHalf (cauda X <= splitX)
 * - brokenWingL / brokenWingTipR / tumbledPropL
 * - cargoItems (caixas de suprimentos, kit médico, bote, mochilas etc. soltas para cair no chão)
 */
export function splitAircraftInHalf(
  rigRoot: THREE.Group,
  mats: Mats,
  splitX = -0.35,
  wingBreakL = -4.85,
  wingBreakR = 7.75,
): {
  frontHalf: THREE.Group;
  rearHalf: THREE.Group;
  brokenWingL: THREE.Group;
  brokenWingTipR: THREE.Group;
  tumbledPropL: THREE.Group;
  cargoItems: THREE.Object3D[];
  ceilMatF: THREE.MeshStandardMaterial;
  ceilMatR: THREE.MeshStandardMaterial;
} {
  rigRoot.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(rigRoot.matrixWorld).invert();
  const mLocal = new THREE.Matrix4();
  const v = new THREE.Vector3();

  const frontHalf = new THREE.Group(); frontHalf.name = "WreckFrontHalf";
  const rearHalf = new THREE.Group(); rearHalf.name = "WreckRearHalf";
  const brokenWingL = new THREE.Group(); brokenWingL.name = "WreckBrokenWingL";
  const brokenWingTipR = new THREE.Group(); brokenWingTipR.name = "WreckBrokenWingTipR";
  const tumbledPropL = new THREE.Group(); tumbledPropL.name = "WreckTumbledPropL";
  const cargoItems: THREE.Object3D[] = [];
  const ceilMatF = mats.ceilLight.clone();
  const ceilMatR = mats.ceilLight.clone();

  // Extrai todas as caixas de suprimentos e equipamentos soltos do interior antes de particionar o casco
  const cargoSkip = new Set<THREE.Object3D>();
  const interiorGrp = rigRoot.getObjectByName("Interior");
  if (interiorGrp) {
    for (const child of interiorGrp.children) {
      if (CARGO_NAMES.has(child.name)) {
        const clone = child.clone(true);
        // Centraliza o item na sua origem local para tombamento realista no chão
        const box = new THREE.Box3().setFromObject(clone);
        const ctr = new THREE.Vector3();
        box.getCenter(ctr);
        clone.position.set(0, 0, 0);
        clone.rotation.set(0, 0, 0);
        const wrap = new THREE.Group();
        wrap.name = child.name;
        clone.traverse((c) => {
          if ((c as THREE.Mesh).isMesh) {
            c.castShadow = true;
            c.receiveShadow = true;
          }
        });
        wrap.add(clone);
        // Ajusta pivô na base do objeto para apoiar na neve/piso
        const localBox = new THREE.Box3().setFromObject(clone);
        const baseCtr = new THREE.Vector3(
          (localBox.min.x + localBox.max.x) * 0.5,
          localBox.min.y,
          (localBox.min.z + localBox.max.z) * 0.5,
        );
        clone.position.sub(baseCtr);
        cargoItems.push(wrap);
        cargoSkip.add(child);
      }
    }
  }

  const isDescendantOfSet = (obj: THREE.Object3D, set: Set<THREE.Object3D>) => {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (set.has(cur)) return true;
      cur = cur.parent;
    }
    return false;
  };

  const isDescendantOfName = (obj: THREE.Object3D, name: string) => {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (cur.name === name) return true;
      cur = cur.parent;
    }
    return false;
  };

  // Eixo local dinâmico da Hélice esquerda para centralizar tumbledPropL em qualquer modelo
  const propBox = new THREE.Box3();
  const propObj = rigRoot.getObjectByName("Hélice esquerda");
  if (propObj) propBox.setFromObject(propObj);
  const propCtr = new THREE.Vector3(3.8, 2.66, -2.85);
  if (!propBox.isEmpty()) propBox.getCenter(propCtr);
  const propLPivotInv = new THREE.Matrix4().makeTranslation(-propCtr.x, -propCtr.y, -propCtr.z);

  rigRoot.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    const src = o as THREE.Mesh;
    if (src.name === "Disco da hélice" || src.name === "Rede de carga") return;
    if (isDescendantOfSet(src, cargoSkip)) return;

    mLocal.multiplyMatrices(invRoot, src.matrixWorld);
    const pAttr = src.geometry.getAttribute("position");
    if (!pAttr) return;

    // 1) Hélice esquerda vai separada para tumbledPropL ("hélice jogada")
    if (isDescendantOfName(src, "Hélice esquerda")) {
      const mRel = new THREE.Matrix4().multiplyMatrices(propLPivotInv, mLocal);
      const mat = Array.isArray(src.material) ? src.material[0] : src.material;
      pushMeshPiece(src.geometry, mat, mRel, src.castShadow, src.receiveShadow, tumbledPropL);
      return;
    }

    let minX = Infinity, maxX = -Infinity;
    for (let i = 0; i < pAttr.count; i++) {
      v.fromBufferAttribute(pAttr, i).applyMatrix4(mLocal);
      if (v.x < minX) minX = v.x;
      if (v.x > maxX) maxX = v.x;
    }

    if (src.name === "Luz de teto") {
      const isF = minX >= splitX;
      pushMeshPiece(src.geometry, isF ? ceilMatF : ceilMatR, mLocal, src.castShadow, src.receiveShadow, isF ? frontHalf : rearHalf);
      return;
    }

    // Helper que recorta por Z para separar asas quebradas dentro da metade dianteira
    const routeFrontOrWing = (geom: THREE.BufferGeometry, mat: THREE.Material, bakeMat: THREE.Matrix4 | null) => {
      const m = bakeMat ?? new THREE.Matrix4();
      // Recalcula Z no espaço raiz
      const pa = geom.getAttribute("position");
      let zLo = Infinity, zHi = -Infinity;
      for (let i = 0; i < pa.count; i++) {
        v.fromBufferAttribute(pa, i);
        if (bakeMat) v.applyMatrix4(bakeMat);
        if (v.z < zLo) zLo = v.z;
        if (v.z > zHi) zHi = v.z;
      }

      if (zHi <= wingBreakL + 0.02) {
        pushMeshPiece(geom, mat, bakeMat, src.castShadow, src.receiveShadow, brokenWingL);
        return;
      }
      if (zLo >= wingBreakR - 0.02) {
        pushMeshPiece(geom, mat, bakeMat, src.castShadow, src.receiveShadow, brokenWingTipR);
        return;
      }
      if (zLo < wingBreakL - 0.02 && zHi > wingBreakL + 0.02) {
        const sL = splitGeometryAlongAxis(geom, m, "z", wingBreakL);
        if (sL.neg) pushMeshPiece(sL.neg, mat, null, src.castShadow, src.receiveShadow, brokenWingL);
        if (sL.pos) {
          // Pode também atravessar wingBreakR (malha única da asa inteira)
          if (zHi > wingBreakR + 0.02) {
            const sR = splitGeometryAlongAxis(sL.pos, new THREE.Matrix4(), "z", wingBreakR);
            if (sR.neg) pushMeshPiece(sR.neg, mat, null, src.castShadow, src.receiveShadow, frontHalf);
            if (sR.pos) pushMeshPiece(sR.pos, mat, null, src.castShadow, src.receiveShadow, brokenWingTipR);
          } else {
            pushMeshPiece(sL.pos, mat, null, src.castShadow, src.receiveShadow, frontHalf);
          }
        }
        return;
      }
      if (zLo < wingBreakR - 0.02 && zHi > wingBreakR + 0.02) {
        const sR = splitGeometryAlongAxis(geom, m, "z", wingBreakR);
        if (sR.neg) pushMeshPiece(sR.neg, mat, null, src.castShadow, src.receiveShadow, frontHalf);
        if (sR.pos) pushMeshPiece(sR.pos, mat, null, src.castShadow, src.receiveShadow, brokenWingTipR);
        return;
      }
      pushMeshPiece(geom, mat, bakeMat, src.castShadow, src.receiveShadow, frontHalf);
    };

    const matArr = Array.isArray(src.material) ? src.material : null;

    if (minX >= splitX - 0.03) {
      if (matArr && src.geometry.groups.length > 0) {
        src.geometry.groups.forEach((gr, gi) => {
          const splitXPart = splitGeometryAlongAxis(src.geometry, mLocal, "x", splitX - 100, gi);
          if (splitXPart.pos) routeFrontOrWing(splitXPart.pos, matArr[gr.materialIndex ?? 0], null);
        });
      } else {
        routeFrontOrWing(src.geometry, src.material as THREE.Material, mLocal);
      }
      return;
    }

    if (maxX <= splitX + 0.03) {
      if (matArr && src.geometry.groups.length > 0) {
        src.geometry.groups.forEach((gr, gi) => {
          const part = splitGeometryAlongAxis(src.geometry, mLocal, "x", splitX + 100, gi);
          if (part.neg) pushMeshPiece(part.neg, matArr[gr.materialIndex ?? 0], null, src.castShadow, src.receiveShadow, rearHalf);
        });
      } else {
        pushMeshPiece(src.geometry, src.material as THREE.Material, mLocal, src.castShadow, src.receiveShadow, rearHalf);
      }
      return;
    }

    // Malha atravessa o plano de quebra X = splitX
    if (matArr && src.geometry.groups.length > 0) {
      src.geometry.groups.forEach((gr, gi) => {
        const subMat = matArr[gr.materialIndex ?? 0];
        const { pos: fGeo, neg: rGeo } = splitGeometryAlongAxis(src.geometry, mLocal, "x", splitX, gi);
        if (fGeo) routeFrontOrWing(fGeo, subMat, null);
        if (rGeo) pushMeshPiece(rGeo, subMat, null, src.castShadow, src.receiveShadow, rearHalf);
      });
    } else {
      const { pos: fGeo, neg: rGeo } = splitGeometryAlongAxis(src.geometry, mLocal, "x", splitX);
      if (fGeo) routeFrontOrWing(fGeo, src.material as THREE.Material, null);
      if (rGeo) pushMeshPiece(rGeo, src.material as THREE.Material, null, src.castShadow, src.receiveShadow, rearHalf);
    }
  });

  // Eixo de turbina partido saindo da nacele esquerda sem a hélice
  const brokenShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.45, 12), mats.charredMetal);
  brokenShaft.rotation.z = Math.PI / 2;
  brokenShaft.rotation.y = 0.25;
  brokenShaft.position.set(3.55, 2.85, -3.8);
  brokenShaft.castShadow = true;
  frontHalf.add(brokenShaft);

  // Bordas rasgadas da fuselagem e das asas quebradas
  frontHalf.add(makeTornBulkheadRim(splitX, -1, mats));
  frontHalf.add(makeTornWingRibs(wingBreakL, -1, mats));
  rearHalf.add(makeTornBulkheadRim(splitX, 1, mats));

  // Recentra a asa quebrada e ponta direita em torno de seus pivôs para fácil posicionamento no solo
  const recenter = (grp: THREE.Group, pivotX: number, pivotY: number, pivotZ: number) => {
    grp.children.forEach((c) => c.position.sub(new THREE.Vector3(pivotX, pivotY, pivotZ)));
  };
  recenter(brokenWingL, 1.0, 2.78, wingBreakL - 2.1);
  recenter(brokenWingTipR, 1.0, 2.78, wingBreakR + 1.0);
  brokenWingL.add(makeTornWingRibs(2.1, 1, mats, 0.0)); // extremidade interna rasgada alinhada ao eixo local da asa caída

  return { frontHalf, rearHalf, brokenWingL, brokenWingTipR, tumbledPropL, cargoItems, ceilMatF, ceilMatR };
}
