import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Mats } from './materials';
import { labelTexture } from './textures';

const FLOOR = 1.1;

const sh = (o: THREE.Object3D) => { o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } }); return o; };
const rbox = (w: number, h: number, d: number, r: number, m: THREE.Material | THREE.Material[]) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001)), m);
const box = (w: number, h: number, d: number, m: THREE.Material | THREE.Material[]) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
const cyl = (rt: number, rb: number, h: number, m: THREE.Material, seg = 20) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number) => { o.position.set(x, y, z); return o; };

export function buildInterior(mats: Mats, cargoOnly = false): THREE.Group {
  const G = new THREE.Group(); G.name = 'Interior';
  const add = (o: THREE.Object3D, name?: string) => { if (name) o.name = name; G.add(o); return o; };

  if (!cargoOnly) {
  /* ---------- piso e trilhos ---------- */
  const floor = box(9.3, 0.06, 1.5, mats.floor);
  add(at(floor, 0.65, FLOOR - 0.03, 0), 'Piso');
  for (const z of [-0.45, 0.45]) {
    const rail = box(5.4, 0.025, 0.05, mats.steel);
    add(at(rail, 0.2, FLOOR + 0.012, z), 'Trilho de assento');
    for (let i = 0; i < 12; i++) add(at(cyl(0.02, 0.02, 0.012, mats.darkMetal, 10), 2.8 - i * 0.45, FLOOR + 0.027, z + 0.07));
  }

  /* ---------- cockpit ---------- */
  // painel de instrumentos
  const panelMats = [mats.plastic, mats.panel, mats.plastic, mats.plastic, mats.plastic, mats.plastic];
  const panel = box(0.09, 0.53, 1.3, panelMats);
  panel.rotation.z = -0.18;
  add(at(panel, 5.2, 2.0, 0), 'Painel de instrumentos');
  const glare = rbox(0.4, 0.07, 1.46, 0.03, mats.plastic);
  glare.rotation.z = -0.1;
  add(at(glare, 5.05, 2.34, 0), 'Glareshield');
  const lowerPanel = rbox(0.22, 0.4, 1.4, 0.04, mats.plastic); add(at(lowerPanel, 5.2, 1.45, 0));
  // pedestal e manetes
  const ped = rbox(0.55, 0.36, 0.3, 0.04, mats.plastic); add(at(ped, 4.7, 1.3, 0), 'Pedestal central');
  const pedTop = box(0.5, 0.02, 0.26, mats.darkMetal); add(at(pedTop, 4.7, 1.49, 0));
  [0xffffff, 0x2a5fd6, 0xd62a2a].forEach((c, i) => {
    for (const side of [-1, 1]) {
      const lever = cyl(0.008, 0.008, 0.16, mats.steel, 8); lever.rotation.z = -0.35 + i * 0.1;
      add(at(lever, 4.78 - i * 0.07, 1.57, side * 0.07 + 0));
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), new THREE.MeshStandardMaterial({ color: side < 0 ? c : (i === 0 ? 0x111111 : c), roughness: 0.4 }));
      add(at(knob, 4.73 - i * 0.07 - 0.03, 1.64, side * 0.07 + 0));
    }
  });
  // rádios sobre o pedestal
  const radio = rbox(0.28, 0.24, 0.26, 0.02, mats.plastic); add(at(radio, 4.95, 1.62, 0));
  const radioScr = box(0.005, 0.07, 0.2, mats.screen); add(at(radioScr, 4.808, 1.66, 0));
  // painel superior
  const ovMats = [mats.plastic, mats.plastic, mats.plastic, mats.overhead, mats.plastic, mats.plastic];
  add(at(box(0.95, 0.06, 0.46, ovMats), 4.2, 2.54, 0), 'Painel superior');
  // assentos dos pilotos
  const crewSeat = (x: number, z: number) => {
    const g = new THREE.Group(); g.name = 'Assento do piloto';
    g.add(at(rbox(0.46, 0.34, 0.46, 0.05, mats.plastic), 0, 0.17, 0));
    g.add(at(rbox(0.5, 0.1, 0.5, 0.04, mats.seatBlue), 0, 0.4, 0));
    const back = rbox(0.1, 0.68, 0.5, 0.04, mats.seatBlue); back.rotation.z = 0.12; g.add(at(back, -0.24, 0.78, 0));
    g.add(at(rbox(0.08, 0.2, 0.3, 0.04, mats.seatBlue), -0.28, 1.2, 0));
    g.add(at(box(0.012, 0.6, 0.06, mats.strap), -0.18, 0.8, 0.16)); g.add(at(box(0.012, 0.6, 0.06, mats.strap), -0.18, 0.8, -0.16));
    for (const s of [-1, 1]) g.add(at(rbox(0.3, 0.05, 0.05, 0.02, mats.plastic), 0, 0.57, s * 0.26));
    g.position.set(x, FLOOR, z);
    return g;
  };
  add(crewSeat(3.95, -0.55)); add(crewSeat(3.95, 0.55));
  // manches / yokes
  for (const z of [-0.4, 0.4]) {
    const col = cyl(0.022, 0.022, 0.55, mats.darkMetal, 10); col.rotation.z = Math.PI / 2 + 0.35;
    add(at(col, 4.88, 1.62, z));
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.013, 10, 28), mats.plastic);
    wheel.rotation.y = Math.PI / 2; add(at(wheel, 4.62, 1.82, z));
    add(at(box(0.02, 0.02, 0.22, mats.plastic), 4.62, 1.82, z));
    const spoke = box(0.02, 0.2, 0.02, mats.plastic); add(at(spoke, 4.62, 1.74, z));
    // pedais
    for (const p of [-1, 1]) {
      const ped = rbox(0.05, 0.14, 0.1, 0.01, mats.darkMetal); ped.rotation.z = -0.4; add(at(ped, 5.0, 1.2, z + p * 0.1));
    }
  }
  // parede traseira do cockpit com disjuntores
  const cbMat = new THREE.MeshStandardMaterial({ map: labelTexture('CIRCUIT BREAKERS', '#1c1d1f', '#9aa', { w: 512, h: 256 }), roughness: 0.6 });
  for (const s of [-1, 1]) {
    const cb = box(0.04, 0.4, 0.2, [mats.plastic, mats.plastic, mats.plastic, mats.plastic, mats.plastic, mats.plastic]);
    cb.rotation.y = s * 0.1; add(at(cb, 3.5, 2.12, s * 0.74));
    const cbf = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.36), cbMat); cbf.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
    add(at(cbf, 3.48, 2.12, s * 0.725));
  }
  // viseiras
  for (const z of [-0.4, 0.4]) { const v = rbox(0.18, 0.02, 0.32, 0.01, mats.plastic); v.rotation.z = 0.2; add(at(v, 5.0, 2.52, z)); }
  } // !cargoOnly

  /* ---------- extintor (cockpit, atrás do copiloto) ---------- */
  const extinguisher = (x: number, y: number, z: number, faceSign: 1 | -1) => {
    const g = new THREE.Group(); g.name = 'Extintor de incêndio';
    const redM = new THREE.MeshStandardMaterial({ color: 0xc4161c, roughness: 0.32, metalness: 0.3 });
    const body = cyl(0.075, 0.075, 0.36, redM, 24); g.add(body);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), redM); dome.position.y = 0.18; g.add(dome);
    const base = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), redM); base.position.y = -0.18; g.add(base);
    const valve = cyl(0.025, 0.03, 0.06, mats.chrome, 12); valve.position.y = 0.27; g.add(valve);
    const handle = rbox(0.16, 0.025, 0.035, 0.01, mats.black); handle.position.set(0.02, 0.32, 0); g.add(handle);
    const lever = rbox(0.12, 0.02, 0.03, 0.008, mats.black); lever.position.set(0.0, 0.29, 0); lever.rotation.z = -0.25; g.add(lever);
    const gauge = cyl(0.025, 0.025, 0.015, mats.chrome, 16); gauge.rotation.x = Math.PI / 2; gauge.position.set(-0.03, 0.29, 0.03); g.add(gauge);
    const hose = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.012, 8, 24, Math.PI * 1.4), mats.black); hose.position.set(0.06, 0.2, 0.0); hose.rotation.y = 0.2; g.add(hose);
    const nozzle = cyl(0.016, 0.026, 0.07, mats.black, 10); nozzle.position.set(0.12, 0.1, 0.04); nozzle.rotation.z = Math.PI; g.add(nozzle);
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.17), new THREE.MeshStandardMaterial({ map: labelTexture('FIRE', '#f2ead2', '#c4161c', { w: 256, h: 340, sub: 'EXTINGUISHER' }), roughness: 0.6 }));
    lab.position.set(0, -0.02, 0.076); g.add(lab);
    for (const yy of [0.1, -0.1]) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.081, 0.009, 6, 24), mats.strap); strap.rotation.x = Math.PI / 2; strap.position.y = yy; g.add(strap);
    }
    const bracket = box(0.05, 0.36, 0.015, mats.darkMetal); bracket.position.set(0, 0, -0.085); g.add(bracket);
    // face para a cabine
    g.rotation.y = faceSign > 0 ? 0 : Math.PI;
    g.position.set(x, y, z);
    return sh(g);
  };
  add(extinguisher(3.1, 1.52, -0.72, 1));            // junto ao piloto
  add(extinguisher(-2.55, 1.55, -0.72, 1));          // cabine traseira

  /* ---------- assentos de passageiros ---------- */
  if (!cargoOnly) {
  const paxSeat = (x: number, z: number, mat: THREE.Material) => {
    const g = new THREE.Group(); g.name = 'Assento de passageiro';
    g.add(at(rbox(0.07, 0.4, 0.4, 0.02, mats.darkMetal), 0, 0.2, 0));
    g.add(at(rbox(0.44, 0.09, 0.42, 0.04, mat), 0, 0.44, 0));
    const back = rbox(0.09, 0.62, 0.42, 0.04, mat); back.rotation.z = 0.1; g.add(at(back, -0.2, 0.78, 0));
    g.add(at(rbox(0.08, 0.2, 0.26, 0.04, mat), -0.24, 1.18, 0));
    const belt = box(0.012, 0.5, 0.045, mats.orange); belt.rotation.z = 0.5; g.add(at(belt, -0.1, 0.75, 0.12));
    const belt2 = box(0.012, 0.5, 0.045, mats.orange); belt2.rotation.z = 0.5; g.add(at(belt2, -0.1, 0.75, -0.12));
    // buckle
    g.add(at(box(0.02, 0.03, 0.06, mats.chrome), 0.1, 0.5, 0));
    g.position.set(x, FLOOR, z);
    return sh(g);
  };
  for (const x of [2.0, 1.2, 0.4]) { add(paxSeat(x, -0.53, mats.seatBlue)); add(paxSeat(x, 0.53, mats.seatBlue)); }
  }
  // coletes salva-vidas sob alguns assentos
  for (const [x, z] of [[2.0, -0.53], [1.2, 0.53]]) {
    const v = rbox(0.28, 0.1, 0.22, 0.04, mats.orange); add(at(v, x, FLOOR + 0.1, z), 'Colete salva-vidas');
  }

  /* ---------- banco longo (lado esquerdo) ---------- */
  if (!cargoOnly) {
  const bench = new THREE.Group(); bench.name = 'Banco de resgate';
  bench.add(at(rbox(1.9, 0.1, 0.42, 0.04, mats.seatOlive), 0, 0.45, 0));
  bench.add(at(box(1.9, 0.36, 0.05, mats.darkMetal), 0, 0.22, 0.12));
  const bBack = rbox(1.9, 0.6, 0.08, 0.04, mats.seatOlive); bBack.rotation.x = 0.08; bench.add(at(bBack, 0, 0.82, -0.21));
  for (let i = 0; i < 4; i++) bench.add(at(box(1.9 / 4 - 0.04, 0.5, 0.02, mats.seatGrey), -0.72 + i * 0.48, 0.82, -0.17));
  bench.position.set(-1.5, FLOOR, -0.53);
  add(sh(bench));
  }

  /* ---------- área de suprimentos (lado direito) ---------- */
  const crate = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, label: { text: string; bg: string; fg: string; sub?: string; cross?: boolean }, rotY = 0) => {
    const lm = new THREE.MeshStandardMaterial({ map: labelTexture(label.text, label.bg, label.fg, { sub: label.sub, cross: label.cross, w: 512, h: 256 }), roughness: 0.7 });
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.015), mat);
    const g = new THREE.Group();
    g.add(m);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.94, h * 0.9), lm);
    face.rotation.y = Math.PI; face.position.z = -d / 2 - 0.002; g.add(face);
    // alças e fitas
    const strap = box(0.025, h + 0.01, d + 0.01, mats.strap); strap.position.x = w * 0.28; g.add(strap);
    const strap2 = strap.clone(); strap2.position.x = -w * 0.28; g.add(strap2);
    g.position.set(x, y, z); g.rotation.y = rotY;
    return sh(g);
  };
  const Y0 = FLOOR + 0.001;
  add(crate(0.5, 0.4, 0.5, -0.6, Y0 + 0.2, 0.5, mats.olive, { text: 'RATIONS', bg: '#5a6234', fg: '#f0efe0', sub: 'FOOD · 72H' }), 'Caixa de suprimentos');
  add(crate(0.6, 0.4, 0.5, -1.25, Y0 + 0.2, 0.5, mats.plasticLight, { text: 'MEDICAL', bg: '#f1f1ec', fg: '#c4161c', cross: true }), 'Caixa médica');
  add(crate(0.6, 0.45, 0.5, -1.95, Y0 + 0.225, 0.5, mats.wood, { text: 'WATER', bg: '#2b5e9a', fg: '#ffffff', sub: '20 L × 4' }), 'Caixa de água');
  add(crate(0.7, 0.4, 0.5, -2.7, Y0 + 0.2, 0.5, mats.wood, { text: 'SUPPLIES', bg: '#b88a55', fg: '#2a1a0a', sub: 'HANDLE WITH CARE' }), 'Caixa de suprimentos');
  add(crate(0.55, 0.4, 0.5, -3.4, Y0 + 0.2, 0.5, mats.woodDark, { text: 'TOOLS', bg: '#7a5230', fg: '#f4e6c8', sub: 'SAR KIT' }), 'Caixa de ferramentas');
  add(crate(0.5, 0.33, 0.45, -1.25, Y0 + 0.4 + 0.165, 0.5, mats.olive, { text: 'RADIO', bg: '#4a5230', fg: '#ffe9a6', sub: 'HF · ELT' }), 'Caixa de rádio');
  add(crate(0.6, 0.33, 0.45, -2.7, Y0 + 0.4 + 0.165, 0.5, mats.orange, { text: 'SURVIVAL', bg: '#e8631a', fg: '#1a0a00', sub: 'FLARES · BLANKETS' }), 'Kit de sobrevivência');
  add(crate(0.5, 0.3, 0.42, -0.6, Y0 + 0.4 + 0.15, 0.5, mats.plasticLight, { text: 'FIRST AID', bg: '#f5f5f0', fg: '#c4161c', cross: true }), 'Kit de primeiros socorros');
  // rede de carga
  const netPlane = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.95), mats.net); netPlane.rotation.y = Math.PI;
  add(at(netPlane, -2.0, Y0 + 0.5, 0.2), 'Rede de carga');
  // cintas de amarração no piso
  for (const x of [-0.9, -2.3, -3.2]) {
    const s = box(0.04, 0.012, 0.6, mats.strap); add(at(s, x, FLOOR + 0.007, 0.5));
  }

  /* ---------- fundo traseiro ---------- */
  if (!cargoOnly) {
    const bulk = box(0.04, 1.4, 1.6, mats.plasticLight);
    add(at(bulk, -4.0, FLOOR + 0.7, 0), 'Antepara traseira');
  }
  // balsa salva-vidas
  const raft = new THREE.Group(); raft.name = 'Bote salva-vidas';
  const rb = cyl(0.2, 0.2, 0.7, mats.orange, 24); rb.rotation.x = Math.PI / 2; raft.add(rb);
  for (const s of [-1, 1]) { const cap = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), mats.orange); cap.rotation.x = s * Math.PI / 2; cap.position.z = s * 0.35; raft.add(cap); }
  raft.add(at(box(0.05, 0.02, 0.5, mats.strap), 0.0, 0.2, 0));
  const rl = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.14), new THREE.MeshStandardMaterial({ map: labelTexture('LIFE RAFT', '#e8631a', '#111', { w: 256, h: 128 }), roughness: 0.7 }));
  rl.position.set(0.0, 0, 0.202); rl.rotation.y = 0; raft.add(rl);
  raft.position.set(-3.7, FLOOR + 0.21, -0.42);
  raft.rotation.y = Math.PI / 2;
  add(sh(raft));
  // galões de combustível/água
  ([[-3.8, 0, 0.0], [-3.8, 0, 0.0], [-3.62, 0, 0.0]] as number[][]).forEach(([x], i) => {
    const jc = new THREE.Group(); jc.name = 'Galão';
    jc.add(rbox(0.32, 0.42, 0.14, 0.03, mats.olive));
    jc.add(at(rbox(0.1, 0.06, 0.1, 0.02, mats.olive), 0.08, 0.24, 0));
    jc.add(at(cyl(0.02, 0.02, 0.04, mats.black, 10), -0.08, 0.24, 0));
    jc.add(at(box(0.2, 0.012, 0.145, mats.darkMetal), 0, 0.05, 0));
    jc.position.set(x, FLOOR + 0.21 + (i === 1 ? 0.43 : 0), i === 2 ? 0.05 : -0.02);
    jc.rotation.y = Math.PI / 2;
    add(sh(jc));
  });
  // mochilas de sobrevivência
  [[-3.2, -0.55, 0.3], [-3.5, -0.58, 0.4]].forEach(([x, z, r]) => {
    const bag = new THREE.Group(); bag.name = 'Mochila';
    bag.add(rbox(0.3, 0.42, 0.22, 0.07, mats.olive));
    bag.add(at(rbox(0.26, 0.22, 0.05, 0.03, mats.olive), 0, -0.04, 0.13));
    bag.add(at(box(0.22, 0.015, 0.23, mats.strap), 0, 0.12, 0));
    bag.position.set(x, FLOOR + 0.21, z); bag.rotation.y = r; add(sh(bag));
  });
  // bolsa médica vermelha
  const medBag = new THREE.Group(); medBag.name = 'Bolsa médica';
  const bm = new THREE.MeshStandardMaterial({ color: 0xc4161c, roughness: 0.6 });
  medBag.add(rbox(0.42, 0.26, 0.22, 0.07, bm));
  const handleT = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.01, 6, 16, Math.PI), mats.strap); handleT.position.y = 0.13; medBag.add(handleT);
  const plus = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), new THREE.MeshStandardMaterial({ map: labelTexture('', '#f5f5f0', '#c4161c', { w: 128, h: 128, cross: true }), roughness: 0.7 }));
  plus.position.z = 0.112; medBag.add(plus);
  medBag.position.set(-0.2, FLOOR + 0.13, -0.15); medBag.rotation.y = 0.4; add(sh(medBag));
  // rolos de corda
  for (const [x, z] of [[-3.0, -0.2], [-3.1, -0.28]] as [number, number][]) {
    const rope = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.035, 8, 24), mats.rope);
    rope.rotation.x = Math.PI / 2; rope.position.set(x, FLOOR + 0.04 + (z < -0.25 ? 0.07 : 0), z); add(sh(rope)); rope.name = 'Corda';
  }

  /* ---------- paredes: facão, kit de primeiros socorros, machado ---------- */
  // placa do facão (parede esquerda)
  const machBoard = new THREE.Group(); machBoard.name = 'Suporte do facão';
  machBoard.add(box(0.7, 0.42, 0.02, mats.woodDark));
  const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.06), new THREE.MeshStandardMaterial({ map: labelTexture('FACÃO · MACHETE', '#f2c200', '#111', { w: 512, h: 90 }), roughness: 0.6 }));
  lab.position.set(0, -0.17, 0.011); machBoard.add(lab);
  // lâmina
  const bs = new THREE.Shape();
  bs.moveTo(0, -0.03); bs.lineTo(0.42, -0.035); bs.quadraticCurveTo(0.5, -0.02, 0.52, 0.045); bs.quadraticCurveTo(0.42, 0.04, 0.0, 0.03); bs.closePath();
  const bladeGeo = new THREE.ExtrudeGeometry(bs, { depth: 0.006, bevelEnabled: false });
  const blade = new THREE.Mesh(bladeGeo, mats.steel);
  blade.position.set(-0.24, 0.07, 0.02); machBoard.add(blade);
  const edge = box(0.42, 0.004, 0.003, mats.chrome); edge.position.set(-0.03, 0.037, 0.027); machBoard.add(edge);
  const handleM = rbox(0.14, 0.04, 0.03, 0.012, mats.black); handleM.position.set(-0.31, 0.07, 0.026); machBoard.add(handleM);
  for (const r of [-0.35, -0.28]) { const rv = cyl(0.006, 0.006, 0.034, mats.chrome, 8); rv.rotation.x = Math.PI / 2; rv.position.set(r, 0.07, 0.026); machBoard.add(rv); }
  const guard = box(0.012, 0.06, 0.028, mats.steel); guard.position.set(-0.235, 0.07, 0.026); machBoard.add(guard);
  const lanyard = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.004, 6, 12), mats.orange); lanyard.position.set(-0.38, 0.07, 0.026); machBoard.add(lanyard);
  // bainha de couro (embaixo)
  const sheathShape = new THREE.Shape();
  sheathShape.moveTo(0, -0.04); sheathShape.lineTo(0.46, -0.04); sheathShape.quadraticCurveTo(0.54, -0.02, 0.55, 0.05); sheathShape.lineTo(0, 0.04); sheathShape.closePath();
  const sheath = new THREE.Mesh(new THREE.ExtrudeGeometry(sheathShape, { depth: 0.012, bevelEnabled: false }), mats.leather);
  sheath.position.set(-0.24, -0.08, 0.02); machBoard.add(sheath);
  for (const x of [-0.3, 0.3]) { const hk = cyl(0.008, 0.008, 0.03, mats.steel, 8); hk.rotation.x = Math.PI / 2; hk.position.set(x, 0.14, 0.03); machBoard.add(hk); }
  machBoard.position.set(-3.15, 1.78, -0.775);
  add(sh(machBoard));

  // kit primeiros socorros fixo na parede direita
  const fakit = new THREE.Group(); fakit.name = 'Kit de primeiros socorros';
  fakit.add(rbox(0.34, 0.25, 0.1, 0.02, new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.55 })));
  const fkFace = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.21), new THREE.MeshStandardMaterial({ map: labelTexture('FIRST AID', '#f5f5f0', '#c4161c', { w: 300, h: 210, cross: true }), roughness: 0.6 }));
  fkFace.position.z = 0.052; fakit.add(fkFace);
  fakit.rotation.y = Math.PI; fakit.position.set(1.0, 1.65, 0.77);
  add(sh(fakit));

  // machado de emergência
  const axe = new THREE.Group(); axe.name = 'Machado de emergência';
  axe.add(cyl(0.012, 0.014, 0.42, mats.wood, 10));
  const head = rbox(0.05, 0.16, 0.025, 0.006, mats.red); head.position.set(0.0, 0.17, 0); axe.add(head);
  const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.15, 0.01), mats.steel); blade2.position.set(0.04, 0.17, 0); axe.add(blade2);
  axe.rotation.z = Math.PI / 2; axe.position.set(0.4, 1.62, -0.77); axe.rotation.x = 0; axe.rotation.y = 0.0;
  const axeBack = box(0.5, 0.3, 0.012, mats.red); axeBack.position.set(0.4, 1.62, -0.785);
  add(axeBack); add(sh(axe));

  // ELT / rádio de emergência
  const elt = new THREE.Group(); elt.name = 'ELT';
  elt.add(rbox(0.2, 0.12, 0.06, 0.015, new THREE.MeshStandardMaterial({ color: 0xf2c200, roughness: 0.5 })));
  elt.add(at(cyl(0.004, 0.004, 0.25, mats.black, 6), 0.05, 0.18, 0));
  elt.add(at(box(0.04, 0.02, 0.01, new THREE.MeshStandardMaterial({ color: 0xcc0000, emissive: 0x330000 })), -0.05, 0.0, 0.032));
  elt.position.set(-0.4, 1.7, 0.77); elt.rotation.y = Math.PI; add(sh(elt));

  // lanternas
  for (const x of [2.5, 2.35]) {
    const fl = new THREE.Group(); fl.name = 'Lanterna';
    fl.add(cyl(0.022, 0.022, 0.18, mats.plastic, 12));
    fl.add(at(cyl(0.032, 0.022, 0.05, mats.chrome, 12), 0, 0.11, 0));
    fl.add(at(cyl(0.025, 0.025, 0.004, mats.white, 12), 0, 0.136, 0));
    fl.rotation.z = Math.PI / 2; fl.position.set(x, 1.45, 0.77); add(sh(fl));
  }

  /* ---------- maca de resgate no teto ---------- */
  const litter = new THREE.Group(); litter.name = 'Maca';
  litter.add(rbox(2.0, 0.025, 0.4, 0.01, mats.olive));
  for (const s of [-1, 1]) {
    const pole = cyl(0.012, 0.012, 2.1, mats.steel, 8); pole.rotation.z = Math.PI / 2;
    litter.add(at(pole, 0, 0.025, s * 0.2));
  }
  litter.position.set(-1.4, 2.4, 0.0); add(sh(litter));
  for (const x of [-0.7, -2.1]) {
    for (const s of [-1, 1]) add(at(box(0.015, 0.14, 0.015, mats.strap), x, 2.47, s * 0.2));
  }

  /* ---------- iluminação teto ---------- */
  [2.4, 0.2, -2.0, -3.6].forEach((x) => {
    const l = rbox(0.9, 0.025, 0.1, 0.01, mats.ceilLight); add(at(l, x, 2.55, 0), 'Luz de teto');
  });
  // corrimão
  if (!cargoOnly) {
    for (const z of [-0.3, 0.3]) {
      const rail = cyl(0.012, 0.012, 5.0, mats.chrome, 8); rail.rotation.z = Math.PI / 2; add(at(rail, -0.5, 2.46, z), 'Corrimão');
    }
  }

  G.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return G;
}
