import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  fuselageGeometry, surfacePatch, sideA, liftingSurface, controlSurface, planarUV,
  revolve, loftRings, airfoilPts, X_TAIL,
} from "./geometry";
import { createMaterials, patchAircraftMat, type Mats } from "./materials";
import { buildInterior } from "./interior";
import dhc6PolarUrl from "../../../assets/aircraft/dhc6_polar.glb";

export interface FlightState {
  rpmL: number;
  rpmR: number;
  gear: number;
  flaps: number;
  aileron: number;
  elevator: number;
  rudder: number;
  nav: boolean;
  strobe: boolean;
  landing: boolean;
  cabin: boolean;
}

export interface Rig {
  root: THREE.Group;
  exterior: THREE.Group;
  interior: THREE.Group;
  mats: Mats;
  props: { group: THREE.Group; blades: THREE.Group }[];
  noseGear: THREE.Group;
  mainGear: THREE.Group[];
  flaps: THREE.Group[];
  ailerons: { l: THREE.Group; r: THREE.Group };
  elevators: THREE.Group[];
  rudder: THREE.Group;
  apply: (s: FlightState, t: number, dt: number) => void;
}

const mesh = (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], name?: string) => {
  const o = new THREE.Mesh(g, m);
  o.castShadow = true;
  o.receiveShadow = true;
  if (name) o.name = name;
  return o;
};

const cyl = (rt: number, rb: number, h: number, m: THREE.Material, seg = 20) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
const rbox = (w: number, h: number, d: number, r: number, m: THREE.Material) => mesh(new RoundedBoxGeometry(w, h, d, 3, r), m);

function between(a: THREE.Vector3, b: THREE.Vector3, w: number, t: number, m: THREE.Material) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const o = mesh(new THREE.BoxGeometry(w, len, t), m);
  o.position.copy(a).addScaledVector(dir, 0.5);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return o;
}

function makeWheel(R: number, W: number, mats: Mats) {
  const g = new THREE.Group();
  const prof = [[-0.5, 0.74], [-0.47, 0.9], [-0.36, 0.985], [-0.18, 1], [0, 1], [0.18, 1], [0.36, 0.985], [0.47, 0.9], [0.5, 0.74]];
  const tire = revolve(prof.map(([x, r]) => ({ x: x * W, ry: r * R })), 32);
  tire.rotateY(Math.PI / 2);
  g.add(mesh(tire, mats.rubber, "Pneu"));
  const hub = cyl(R * 0.64, R * 0.64, W * 0.86, mats.metal, 24);
  hub.rotation.x = Math.PI / 2;
  g.add(hub);
  for (const s of [-1, 1]) {
    const cap = cyl(R * 0.3, R * 0.34, 0.03, mats.chrome, 16);
    cap.rotation.x = Math.PI / 2;
    cap.position.z = s * W * 0.45;
    g.add(cap);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 0.5, 0.012, 8, 24), mats.darkMetal);
    ring.position.z = s * W * 0.44;
    g.add(ring);
  }
  return g;
}

function makeBlade(R: number, r0: number, mat: THREE.Material) {
  const pts = airfoilPts(0, 1, 8, 0.13, 0.03, 0.4);
  const secs = 14;
  const rings: THREE.Vector3[][] = [];
  for (let i = 0; i <= secs; i++) {
    const k = i / secs;
    const r = r0 + (R - r0) * k;
    const chord = 0.2 + 0.1 * Math.sin(Math.min(1, k * 2.4) * Math.PI * 0.5) - 0.07 * Math.pow(k, 2.5);
    const beta = THREE.MathUtils.degToRad(42 - 34 * Math.pow(k, 0.7));
    const cd = new THREE.Vector2(Math.sin(beta), Math.cos(beta));
    const td = new THREE.Vector2(Math.cos(beta), -Math.sin(beta));
    const ring = pts.map(([u, w]) => {
      const uu = (u - 0.35) * chord, ww = w * chord;
      return new THREE.Vector3(uu * cd.x + ww * td.x, r, uu * cd.y + ww * td.y);
    });
    rings.push(ring);
  }
  const geo = loftRings(rings, (i, j) => [j / (pts.length - 1), i / secs], true);
  return mesh(geo, mat, "Pá");
}

export function buildAircraft(snowTex?: THREE.Texture): Rig {
  const mats = createMaterials(snowTex);
  const root = new THREE.Group();
  root.name = "DHC-6 Twin Otter CC-138";
  const ext = new THREE.Group();
  ext.name = "Exterior";
  root.add(ext);

  /* ---------------- fuselagem ---------------- */
  const fus = mesh(fuselageGeometry(1, 96), mats.fus, "Fuselagem");
  ext.add(fus);
  const innerShell = mesh(fuselageGeometry(0.94, 64), mats.fusInner, "Parede interna");
  innerShell.castShadow = false;
  ext.add(innerShell);
  const tailCap = mesh(new THREE.SphereGeometry(1, 20, 14), mats.black, "Cone de cauda");
  tailCap.scale.set(0.3, 0.29, 0.125);
  tailCap.position.set(X_TAIL + 0.08, 2.64, 0);
  ext.add(tailCap);

  // janelas
  const addWin = (xc: number, hw: number, y0: number, y1: number, side: 1 | -1, fr = 0.035) => {
    const frame = mesh(surfacePatch(xc - hw - fr, xc + hw + fr, sideA(y0 - fr, side), sideA(y1 + fr, side), 0.01, 4, 6), mats.frame, "Moldura janela");
    frame.castShadow = false;
    const glass = mesh(surfacePatch(xc - hw, xc + hw, sideA(y0, side), sideA(y1, side), 0.02, 4, 6), mats.glass, "Vidro janela");
    glass.castShadow = false;
    ext.add(frame, glass);
  };
  for (const side of [1, -1] as const) {
    for (let i = 0; i < 8; i++) addWin(2.2 - i * 0.7, 0.135, 2.05, 2.36, side);
    addWin(3.62, 0.36, 2.0, 2.52, side, 0.04);
  }
  for (const [a0, a1] of [[0.335, 0.488], [0.512, 0.665]]) {
    const fr = mesh(surfacePatch(4.37, 5.62, a0 - 0.012, a1 + 0.012, 0.01, 8, 6), mats.frame, "Moldura parabrisa");
    fr.castShadow = false;
    ext.add(fr);
    const gl = mesh(surfacePatch(4.4, 5.58, a0, a1, 0.022, 10, 8), mats.glass, "Parabrisa");
    gl.castShadow = false;
    ext.add(gl);
  }

  /* ---------------- asa ---------------- */
  const WING_Y = 2.78, XLE = 2.0, CH = 1.98, ZT = 9.55;
  const wingGeo = liftingSurface({
    sections: [
      { z: -ZT, xle: XLE, y: WING_Y, chord: CH },
      { z: -4, xle: XLE, y: WING_Y, chord: CH },
      { z: 0, xle: XLE, y: WING_Y, chord: CH },
      { z: 4, xle: XLE, y: WING_Y, chord: CH },
      { z: ZT, xle: XLE, y: WING_Y, chord: CH },
    ],
    xa: 0, xb: 0.8, N: 22, t: 0.12, m: 0.04, p: 0.4,
  });
  ext.add(mesh(wingGeo, mats.wing, "Asa"));

  const wingCS = (zA: number, zB: number) => controlSurface(zA, zB, XLE, WING_Y, CH, 0.8, 1, 0.12, 0.04, 0.4);
  const fixedTE: [number, number][] = [[-ZT, -9.4], [-6.1, -5.9], [-4.4, -3.3], [-1, 1], [3.3, 4.4], [5.9, 6.1], [9.4, ZT]];
  fixedTE.forEach(([a, b]) => {
    const { geo, hinge } = wingCS(a, b);
    const m = mesh(geo, mats.yellow, "Bordo de fuga");
    m.position.copy(hinge);
    ext.add(m);
  });
  const mkCS = (a: number, b: number, mat: THREE.Material, name: string) => {
    const { geo, hinge } = wingCS(a, b);
    const g = new THREE.Group();
    g.name = name;
    g.position.copy(hinge);
    g.add(mesh(geo, mat));
    ext.add(g);
    return g;
  };
  const flaps = [
    mkCS(1, 3.3, mats.yellow, "Flap"),
    mkCS(4.4, 5.9, mats.yellow, "Flap"),
    mkCS(-3.3, -1, mats.yellow, "Flap"),
    mkCS(-5.9, -4.4, mats.yellow, "Flap"),
  ];
  const ailL = mkCS(-9.4, -6.1, mats.yellow, "Aileron E");
  const ailR = mkCS(6.1, 9.4, mats.yellow, "Aileron D");

  for (const s of [-1, 1]) {
    const tip = mesh(new THREE.SphereGeometry(1, 24, 14), mats.red, "Ponta de asa");
    tip.scale.set(1.0, 0.17, 0.5);
    tip.position.set(XLE - 1.0, WING_Y, s * (ZT + 0.12));
    ext.add(tip);
    const nav = mesh(new THREE.SphereGeometry(0.055, 10, 8), s < 0 ? mats.navRed : mats.navGreen, "Luz nav");
    nav.position.set(XLE - 0.15, WING_Y + 0.12, s * (ZT + 0.45));
    ext.add(nav);
    const st = mesh(new THREE.SphereGeometry(0.045, 10, 8), mats.white, "Estrobo");
    st.position.set(XLE - 1.95, WING_Y + 0.02, s * (ZT + 0.35));
    ext.add(st);
  }

  /* ---------------- naceles e hélices ---------------- */
  const props: Rig["props"] = [];
  const nacelleStations = [
    { x: 3.46, ry: 0.28, cy: 2.85 }, { x: 3.4, ry: 0.35, cy: 2.85 }, { x: 3.22, ry: 0.42, cy: 2.85 }, { x: 2.85, ry: 0.47, cy: 2.85 },
    { x: 2.2, ry: 0.5, cy: 2.84 }, { x: 1.4, ry: 0.5, cy: 2.83 }, { x: 0.6, ry: 0.45, cy: 2.8 }, { x: -0.1, ry: 0.35, cy: 2.77 },
    { x: -0.6, ry: 0.2, cy: 2.74 }, { x: -0.9, ry: 0.07, cy: 2.72 }, { x: -0.95, ry: 0.01, cy: 2.72 },
  ].map((s) => ({ ...s, rz: s.ry * 0.96 }));
  const nacGeo = revolve(nacelleStations, 72, (p) => (p.y > 2.93 ? new THREE.Color(0.03, 0.03, 0.03) : new THREE.Color(1, 1, 1)));
  const spinnerGeo = revolve([
    { x: 0, ry: 0.34 }, { x: 0.05, ry: 0.35 }, { x: 0.22, ry: 0.31 }, { x: 0.42, ry: 0.22 }, { x: 0.58, ry: 0.1 }, { x: 0.65, ry: 0.01 },
  ], 28);
  const R = 1.3;
  const bladeProtoL = makeBlade(R, 0.24, mats.bladeL);
  const bladeProtoR = makeBlade(R, 0.24, mats.bladeR);

  for (const s of [-1, 1]) {
    const isLeft = s < 0;
    const nac = new THREE.Group();
    nac.name = isLeft ? "Motor esquerdo" : "Motor direito";
    nac.position.z = s * 3.8;
    ext.add(nac);
    nac.add(mesh(nacGeo, mats.yellowVC, "Naceles"));

    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.025, 10, 28), mats.chrome);
    lip.rotation.y = Math.PI / 2;
    lip.position.set(3.42, 2.85, 0);
    nac.add(lip);
    const scoop = rbox(0.85, 0.2, 0.46, 0.08, mats.black);
    scoop.position.set(2.3, 3.33, 0);
    nac.add(scoop);
    const intake = rbox(0.3, 0.14, 0.34, 0.05, mats.blackGloss);
    intake.position.set(2.62, 3.4, 0);
    nac.add(intake);

    for (const e of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const pipe = cyl(0.04, 0.05, 0.42, mats.darkMetal, 10);
        pipe.rotation.z = Math.PI / 2;
        pipe.rotation.y = e * 0.5;
        pipe.position.set(1.15 - k * 0.2, 2.98 - k * 0.04, e * 0.5);
        nac.add(pipe);
      }
    }

    const prop = new THREE.Group();
    prop.name = isLeft ? "Hélice esquerda" : "Hélice direita";
    prop.position.set(3.5, 2.85, 0);
    nac.add(prop);
    const spin = mesh(spinnerGeo, mats.spinner, "Spinner");
    prop.add(spin);
    const ring = cyl(0.36, 0.36, 0.03, mats.chrome, 24);
    ring.rotation.z = Math.PI / 2;
    ring.position.x = 0.02;
    prop.add(ring);
    const blades = new THREE.Group();
    blades.position.x = 0.12;
    prop.add(blades);
    const bProto = isLeft ? bladeProtoL : bladeProtoR;
    for (let b = 0; b < 3; b++) {
      const bl = new THREE.Group();
      bl.rotation.x = (b / 3) * Math.PI * 2;
      bl.add(bProto.clone());
      const cuff = cyl(0.055, 0.065, 0.2, mats.chrome, 12);
      cuff.position.y = 0.3;
      bl.add(cuff);
      blades.add(bl);
    }
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R * 1.02, 48), isLeft ? mats.discL : mats.discR);
    disc.rotation.y = Math.PI / 2;
    disc.position.x = 0.14;
    disc.name = "Disco da hélice";
    prop.add(disc);
    props.push({ group: prop, blades });
  }

  /* ---------------- empenagem ---------------- */
  const finShape = new THREE.Shape();
  finShape.moveTo(-4.4, 2.6);
  finShape.lineTo(-6.2, 5.9);
  finShape.lineTo(-6.9, 5.9);
  finShape.lineTo(-6.9, 2.6);
  finShape.closePath();
  const extr = { depth: 0.12, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 };
  const finGeo = new THREE.ExtrudeGeometry(finShape, extr);
  finGeo.translate(0, 0, -0.06);
  planarUV(finGeo, -8.1, -4.4, 2.7, 5.9);
  ext.add(mesh(finGeo, mats.fin, "Deriva"));
  const rudShape = new THREE.Shape();
  rudShape.moveTo(-6.9, 2.6);
  rudShape.lineTo(-6.9, 5.9);
  rudShape.lineTo(-8.0, 5.85);
  rudShape.lineTo(-8.1, 2.95);
  rudShape.closePath();
  const rudGeo = new THREE.ExtrudeGeometry(rudShape, { ...extr, depth: 0.09 });
  rudGeo.translate(0, 0, -0.045);
  planarUV(rudGeo, -8.1, -4.4, 2.7, 5.9);
  rudGeo.translate(6.9, 0, 0);
  const rudder = new THREE.Group();
  rudder.name = "Leme";
  rudder.position.x = -6.9;
  rudder.add(mesh(rudGeo, mats.fin));
  ext.add(rudder);
  const beacon = mesh(new THREE.SphereGeometry(0.07, 12, 8), mats.beacon, "Beacon cauda");
  beacon.position.set(-6.5, 5.97, 0);
  ext.add(beacon);
  const tailStrobe = mesh(new THREE.SphereGeometry(0.045, 10, 8), mats.white, "Estrobo cauda");
  tailStrobe.position.set(-8.12, 3.05, 0);
  ext.add(tailStrobe);
  const tailNav = mesh(new THREE.SphereGeometry(0.04, 10, 8), mats.white, "Luz cauda");
  tailNav.position.set(-8.0, 5.9, 0);
  ext.add(tailNav);

  const SY = 2.95, SXLE = -6.5, SCH = 1.45, SZ = 3.5;
  const stabGeo = liftingSurface({
    sections: [{ z: -SZ, xle: SXLE, y: SY, chord: SCH }, { z: 0, xle: SXLE, y: SY, chord: SCH }, { z: SZ, xle: SXLE, y: SY, chord: SCH }],
    xa: 0, xb: 0.7, N: 16, t: 0.09, m: 0, p: 0.4,
  });
  ext.add(mesh(stabGeo, mats.stab, "Estabilizador"));
  const stabCS = (a: number, b: number) => controlSurface(a, b, SXLE, SY, SCH, 0.7, 1, 0.09, 0, 0.4);
  [[-SZ, -3.3], [-0.2, 0.2], [3.3, SZ]].forEach(([a, b]) => {
    const { geo, hinge } = stabCS(a, b);
    const m = mesh(geo, mats.black);
    m.position.copy(hinge);
    ext.add(m);
  });
  const elevators = [[-3.3, -0.2], [0.2, 3.3]].map(([a, b]) => {
    const { geo, hinge } = stabCS(a, b);
    const g = new THREE.Group();
    g.name = "Profundor";
    g.position.copy(hinge);
    g.add(mesh(geo, mats.black));
    ext.add(g);
    return g;
  });
  for (const s of [-1, 1]) {
    const tip = mesh(new THREE.SphereGeometry(1, 16, 10), mats.red);
    tip.scale.set(0.75, 0.1, 0.28);
    tip.position.set(SXLE - 0.7, SY + 0.005, s * (SZ + 0.08));
    ext.add(tip);
  }

  /* ---------------- trem de pouso e montantes ---------------- */
  for (const s of [-1, 1]) {
    const sp = rbox(2.4, 0.9, 0.9, 0.3, mats.yellow);
    sp.name = "Sponson";
    sp.position.set(0.3, 1.25, s * 1.2);
    ext.add(sp);
    const strut = between(new THREE.Vector3(0.95, 1.65, s * 1.3), new THREE.Vector3(1.25, WING_Y - 0.12, s * 4.7), 0.22, 0.07, mats.yellow);
    strut.name = "Montante da asa";
    ext.add(strut);
    const brace = between(new THREE.Vector3(0.55, 1.65, s * 1.3), new THREE.Vector3(0.95, WING_Y - 0.12, s * 4.2), 0.14, 0.05, mats.darkMetal);
    ext.add(brace);
  }
  const mainGear: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.name = "Trem principal";
    g.position.set(0.9, 1.1, s * 1.45);
    ext.add(g);
    const upper = cyl(0.07, 0.07, 0.35, mats.darkMetal);
    upper.position.y = -0.17;
    g.add(upper);
    const oleo = cyl(0.05, 0.05, 0.4, mats.chrome);
    oleo.position.y = -0.45;
    g.add(oleo);
    const axle = cyl(0.04, 0.04, 0.5, mats.darkMetal);
    axle.rotation.x = Math.PI / 2;
    axle.position.y = -0.65;
    g.add(axle);
    const wheel = makeWheel(0.45, 0.28, mats);
    wheel.name = "Roda";
    wheel.position.set(0, -0.65, s * 0.1);
    g.add(wheel);
    const fair = rbox(0.32, 0.22, 0.12, 0.04, mats.yellow);
    fair.position.set(0.02, -0.3, 0);
    g.add(fair);
    mainGear.push(g);
  }
  const noseGear = new THREE.Group();
  noseGear.name = "Trem do nariz";
  noseGear.position.set(5.45, 1.12, 0);
  ext.add(noseGear);
  {
    const g = noseGear;
    const upper = cyl(0.07, 0.07, 0.35, mats.darkMetal);
    upper.position.y = -0.17;
    g.add(upper);
    const oleo = cyl(0.05, 0.05, 0.4, mats.chrome);
    oleo.position.y = -0.5;
    g.add(oleo);
    for (const s of [-1, 1]) {
      const f = rbox(0.05, 0.3, 0.03, 0.01, mats.darkMetal);
      f.position.set(0, -0.68, s * 0.13);
      g.add(f);
    }
    const axle = cyl(0.025, 0.025, 0.3, mats.chrome);
    axle.rotation.x = Math.PI / 2;
    axle.position.y = -0.82;
    g.add(axle);
    const wheel = makeWheel(0.3, 0.2, mats);
    wheel.name = "Roda do nariz";
    wheel.position.y = -0.82;
    g.add(wheel);
  }

  /* ---------------- detalhes ---------------- */
  const landMat = mats.white.clone();
  const landMesh = mesh(new THREE.SphereGeometry(0.075, 12, 8), landMat);
  landMesh.position.set(7.35, 1.5, 0.28);
  ext.add(landMesh);
  const landMesh2 = mesh(new THREE.SphereGeometry(0.075, 12, 8), landMat);
  landMesh2.position.set(7.35, 1.5, -0.28);
  ext.add(landMesh2);

  /* ---------------- interior ---------------- */
  const interior = buildInterior(mats);
  root.add(interior);

  // Garante atmosfera, névoa densa, neve e reflexos consistentes em todos os materiais do avião e cabine
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
      const arr = Array.isArray(m.material) ? m.material : [m.material];
      for (const mt of arr) patchAircraftMat(mt, mats.env, 3, 0.08, 28);
    }
  });
  innerShell.castShadow = false;

  const sm = (a: number, b: number, x: number) => {
    const k = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
    return k * k * (3 - 2 * k);
  };

  const apply = (s: FlightState, t: number, dt: number) => {
    // Hélices independentes (L e R)
    props[0].blades.rotation.x += (s.rpmL * 55 + (s.rpmL > 0.01 ? 3 : 0)) * dt;
    props[1].blades.rotation.x += (s.rpmR * 55 + (s.rpmR > 0.01 ? 3 : 0)) * dt * 0.985;

    mats.discL.opacity = sm(0.12, 0.7, s.rpmL) * 0.92;
    const trL = s.rpmL > 0.2;
    mats.bladeL.transparent = trL;
    mats.bladeL.opacity = trL ? 1 - sm(0.2, 0.85, s.rpmL) * 0.9 : 1;

    mats.discR.opacity = sm(0.12, 0.7, s.rpmR) * 0.92;
    const trR = s.rpmR > 0.2;
    mats.bladeR.transparent = trR;
    mats.bladeR.opacity = trR ? 1 - sm(0.2, 0.85, s.rpmR) * 0.9 : 1;

    // Trem e superfícies
    noseGear.rotation.z = (1 - s.gear) * (Math.PI / 2);
    mainGear.forEach((g) => { g.rotation.z = -(1 - s.gear) * (Math.PI / 2); });
    const fl = THREE.MathUtils.degToRad(s.flaps);
    flaps.forEach((f) => { f.rotation.z = fl; });
    ailL.rotation.z = THREE.MathUtils.degToRad(-s.aileron * 22);
    ailR.rotation.z = THREE.MathUtils.degToRad(s.aileron * 22);
    elevators.forEach((e) => { e.rotation.z = THREE.MathUtils.degToRad(s.elevator * 22); });
    rudder.rotation.y = THREE.MathUtils.degToRad(s.rudder * 28);

    // Luzes externas/cabine
    mats.navRed.emissiveIntensity = s.nav ? 3 : 0.1;
    mats.navGreen.emissiveIntensity = s.nav ? 3 : 0.1;
    const ph = t % 1.3;
    const flash = s.strobe && (ph < 0.07 || (ph > 0.15 && ph < 0.22));
    mats.beacon.emissiveIntensity = s.strobe ? (ph < 0.65 ? 4 : 0.2) : 0.1;
    mats.white.emissiveIntensity = flash ? 9 : 0;
    landMat.emissiveIntensity = s.landing ? 5 : 0;
    mats.ceilLight.emissiveIntensity = s.cabin ? 2.2 : 0.15;
    mats.screen.emissiveIntensity = 0.4 + Math.sin(t * 3) * 0.05;
  };

  return {
    root,
    exterior: ext,
    interior,
    mats,
    props,
    noseGear,
    mainGear,
    flaps,
    ailerons: { l: ailL, r: ailR },
    elevators,
    rudder,
    apply,
  };
}

/** Carrega o modelo realista DHC-6 Twin Otter Polar (exterior + cabine completa + cockpit 3D + esquis). */
export async function loadPolarAircraftRig(snowTex?: THREE.Texture): Promise<Rig> {
  await MeshoptDecoder.ready;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(dhc6PolarUrl);

  const mats = createMaterials(snowTex);
  const root = new THREE.Group();
  root.name = "Aeronave DHC-6 Polar";
  const ext = new THREE.Group();
  ext.name = "Exterior";
  root.add(ext);

  const model = gltf.scene;
  const clonedMats = new Map<THREE.Material, THREE.Material>();

  const getPatchedMat = (srcMat: THREE.Material, airKind: number, refl: number, specPow: number, isGlass: boolean, doubleSided: boolean) => {
    const cached = clonedMats.get(srcMat);
    if (cached) return cached;
    const m = srcMat.clone() as THREE.MeshStandardMaterial;
    if (isGlass) {
      m.transparent = true;
      m.opacity = 0.28;
      m.roughness = 0.08;
      m.metalness = 0.12;
      m.depthWrite = false;
      m.side = THREE.DoubleSide;
    } else if (doubleSided) {
      m.side = THREE.DoubleSide;
    }
    patchAircraftMat(m, mats.env, airKind, refl, specPow);
    clonedMats.set(srcMat, m);
    return m;
  };

  let propLObj: THREE.Object3D | null = null;
  let propRObj: THREE.Object3D | null = null;

  model.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      const n = m.name.toLowerCase();
      const isGlass = n.includes("glass");
      const isInt = n.includes("cabininterior") || n.includes("cockpit") || n.includes("inst") || n.includes("cabin");
      const airKind = isGlass ? 2 : isInt ? 3 : 0;
      const refl = isGlass ? 0.65 : isInt ? 0.11 : 0.36;
      const specPow = isGlass ? 92 : isInt ? 24 : 52;
      const arr = Array.isArray(m.material) ? m.material : [m.material];
      // Alarga somente as fileiras dianteiras do GLB real (layout 1+2), antes do split.
      // O corredor fica assimétrico como no interior original; banco traseiro/fratura intactos.
      if (!m.geometry.userData.seatRowsWidened && arr.some((mt) => mt.name === "dhc6_int_15")) {
        const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i), z = pos.getZ(i);
          if (x > -0.10) pos.setZ(i, z + (z < -0.1605 ? -0.14 : 0.14));
        }
        pos.needsUpdate = true;
        m.geometry.computeBoundingBox();
        m.geometry.computeBoundingSphere();
        m.geometry.userData.seatRowsWidened = true;
      }
      const next = arr.map((mt) => getPatchedMat(mt, airKind, refl, specPow, isGlass, isGlass || isInt));
      m.material = Array.isArray(m.material) ? next : next[0];
      m.castShadow = !isGlass;
      m.receiveShadow = true;
      if (m.name === "Hélice esquerda") propLObj = m;
      else if (m.name === "Hélice direita") propRObj = m;
    }
  });

  ext.add(model);

  // Envolve hélices em grupos pivô na posição axial das turbinas para girar e desprender na queda
  const props: Rig["props"] = [];
  const setupProp = (propMesh: THREE.Object3D | null, name: string, fallbackPos: THREE.Vector3, discMat: THREE.Material) => {
    const grp = new THREE.Group();
    grp.name = name;
    const blades = new THREE.Group();
    blades.name = "Pas";
    if (propMesh) {
      grp.position.copy(propMesh.position);
      propMesh.position.set(0, 0, 0);
      propMesh.parent?.remove(propMesh);
      blades.add(propMesh);
    } else {
      grp.position.copy(fallbackPos);
    }
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.22, 0.014, 32), discMat);
    disc.rotation.z = Math.PI / 2;
    disc.name = "Disco da hélice";
    grp.add(disc);
    grp.add(blades);
    ext.add(grp);
    props.push({ group: grp, blades });
  };
  setupProp(propLObj, "Hélice esquerda", new THREE.Vector3(3.825, 2.661, -2.853), mats.discL);
  setupProp(propRObj, "Hélice direita", new THREE.Vector3(3.825, 2.661, 2.858), mats.discR);

  // Luzes externas de navegação / estrobo / pouso
  const addTip = (pos: THREE.Vector3, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), mat);
    m.position.copy(pos);
    ext.add(m);
  };
  addTip(new THREE.Vector3(1.1, 2.82, -9.85), mats.navRed);
  addTip(new THREE.Vector3(1.1, 2.82, 9.85), mats.navGreen);
  addTip(new THREE.Vector3(-7.9, 5.55, 0), mats.beacon);
  addTip(new THREE.Vector3(-8.3, 2.1, 0), mats.white);

  // Interior mantém apenas itens de carga coletáveis e barras de luz de teto sem duplicar fuselagem/bancos reais
  const interior = buildInterior(mats, true);
  interior.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      const arr = Array.isArray(m.material) ? m.material : [m.material];
      for (const mt of arr) patchAircraftMat(mt, mats.env, 3, 0.08, 28);
    }
  });
  root.add(interior);

  const emptyGrp = () => new THREE.Group();
  const noseGear = emptyGrp();
  const mainGear = [emptyGrp(), emptyGrp()];
  const flaps = [emptyGrp(), emptyGrp()];
  const elevators = [emptyGrp(), emptyGrp()];
  const rudder = emptyGrp();
  const ailL = emptyGrp();
  const ailR = emptyGrp();

  const sm = (a: number, b: number, x: number) => {
    const k = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
    return k * k * (3 - 2 * k);
  };

  const apply = (s: FlightState, t: number, dt: number) => {
    props[0].blades.rotation.x += (s.rpmL * 55 + (s.rpmL > 0.01 ? 3 : 0)) * dt;
    props[1].blades.rotation.x += (s.rpmR * 55 + (s.rpmR > 0.01 ? 3 : 0)) * dt * 0.985;
    mats.discL.opacity = sm(0.12, 0.7, s.rpmL) * 0.85;
    mats.discR.opacity = sm(0.12, 0.7, s.rpmR) * 0.85;
    mats.navRed.emissiveIntensity = s.nav ? 3 : 0.1;
    mats.navGreen.emissiveIntensity = s.nav ? 3 : 0.1;
    const ph = t % 1.3;
    const flash = s.strobe && (ph < 0.07 || (ph > 0.15 && ph < 0.22));
    mats.beacon.emissiveIntensity = s.strobe ? (ph < 0.65 ? 4 : 0.2) : 0.1;
    mats.white.emissiveIntensity = flash ? 9 : 0;
    mats.ceilLight.emissiveIntensity = s.cabin ? 2.2 : 0.15;
    mats.screen.emissiveIntensity = 0.45 + Math.sin(t * 3) * 0.06;
  };

  return {
    root,
    exterior: ext,
    interior,
    mats,
    props,
    noseGear,
    mainGear,
    flaps,
    ailerons: { l: ailL, r: ailR },
    elevators,
    rudder,
    apply,
  };
}
