// MODELO SOLAR/LUNAR SAZONAL — usa latitude e dia do ano reais (efemérides simplificadas), então
// existem Sol da meia-noite (verão polar), noite polar (inverno) e sol sempre baixo em latitudes altas.
// Mundo: x = leste, y = cima, z = sul  (norte = -z).
import * as THREE from "three";
import { clamp, smoothstep, lerp } from "../core/noise";

const D2R = Math.PI / 180;

export interface SolarState {
  sunDir: THREE.Vector3;
  moonDir: THREE.Vector3;
  sunElev: number; // graus
  moonElev: number;
  moonIllum: number;
  declination: number; // graus
  seasonF: number; // +1 verão austral .. -1 inverno
  polar: "" | "Sol da meia-noite" | "Noite polar";
}

export function makeSolarState(): SolarState {
  return { sunDir: new THREE.Vector3(0, 1, 0), moonDir: new THREE.Vector3(0, -1, 0), sunElev: 30, moonElev: -30, moonIllum: 0.5, declination: -20, seasonF: 1, polar: "" };
}

function enu(hourAngle: number, dec: number, lat: number, out: THREE.Vector3) {
  const east = -Math.cos(dec) * Math.sin(hourAngle);
  const north = Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.cos(hourAngle) * Math.sin(lat);
  const up = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle);
  out.set(east, up, -north).normalize();
  return up;
}

export function computeSolar(hour: number, doy: number, latDeg: number, s: SolarState) {
  const lat = latDeg * D2R;
  const yearPhase = (2 * Math.PI * (doy + 10)) / 365;
  const dec = -23.44 * D2R * Math.cos(yearPhase);
  const H = (hour - 12) * 15 * D2R;
  const up = enu(H, dec, lat, s.sunDir);
  s.sunElev = Math.asin(clamp(up, -1, 1)) / D2R;
  s.declination = dec / D2R;
  s.seasonF = Math.cos(yearPhase);
  // lua: fase sinódica ~29.5 d, declinação oscilante
  const phase = (((doy * 1.0 + 3) % 29.53) / 29.53) * Math.PI * 2;
  const decM = 20 * D2R * Math.sin((2 * Math.PI * doy) / 27.3);
  const upM = enu(H - phase, decM, lat, s.moonDir);
  s.moonElev = Math.asin(clamp(upM, -1, 1)) / D2R;
  s.moonIllum = 0.5 * (1 - Math.cos(phase));
  // fenômenos polares: elevação máxima/mínima do dia
  const maxElev = 90 - Math.abs(latDeg - dec / D2R);
  const minElev = -90 + Math.abs(latDeg + dec / D2R);
  s.polar = minElev > -0.5 ? "Sol da meia-noite" : maxElev < 0.5 ? "Noite polar" : "";
}

export function seasonName(f: number, doy: number): string {
  if (f > 0.7) return "Verão austral";
  if (f < -0.7) return "Inverno austral";
  const rising = doy > 79 && doy < 265; // março-setembro: esfriando / depois aquecendo
  if (rising) return doy < 172 ? "Outono austral" : "Primavera austral (inverno)";
  return f > 0 ? "Fim de primavera" : "Outono austral";
}

export interface SkyColors {
  zenith: THREE.Vector3;
  horizon: THREE.Vector3;
  fog: THREE.Vector3;
  sunColor: THREE.Vector3;
  day: number;
  night: number;
  twilight: number;
  sunI: number;
  moonI: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiI: number;
  exposure: number;
}

export function makeSkyColors(): SkyColors {
  return {
    zenith: new THREE.Vector3(), horizon: new THREE.Vector3(), fog: new THREE.Vector3(), sunColor: new THREE.Vector3(),
    day: 1, night: 0, twilight: 0, sunI: 1, moonI: 0, hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), hemiI: 1, exposure: 1,
  };
}

const v = (a: number, b: number, c: number) => new THREE.Vector3(a, b, c);
const ZD = v(0.1, 0.24, 0.6), ZT = v(0.07, 0.1, 0.26), ZN = v(0.0015, 0.0035, 0.012);
const HD = v(0.52, 0.68, 0.84), HT = v(0.72, 0.42, 0.4), HN = v(0.012, 0.02, 0.04);
const GRAY_D = v(0.34, 0.37, 0.42), GRAY_H = v(0.62, 0.65, 0.7);
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

export function computeSkyColors(s: SolarState, overcast: number, out: SkyColors) {
  const e = s.sunElev;
  const dayF = smoothstep(-5, 10, e);
  const tw = Math.exp(-Math.pow((e - 1) / 6.5, 2));
  const nightF = 1 - smoothstep(-14, -3, e);
  out.day = dayF; out.night = nightF; out.twilight = tw;

  // zênite
  tmp.lerpVectors(ZN, ZT, smoothstep(-14, -3, e)).lerp(ZD, smoothstep(-2, 12, e));
  out.zenith.copy(tmp);
  tmp2.copy(GRAY_D).multiplyScalar(dayF).add(tmp.copy(ZN).multiplyScalar(1 - dayF));
  out.zenith.lerp(tmp2, overcast * 0.75);
  // horizonte
  tmp.lerpVectors(HN, HT, smoothstep(-14, -3, e));
  tmp.lerp(HD, smoothstep(-1, 14, e));
  out.horizon.copy(tmp);
  // Nuvens densas não devem iluminar o horizonte noturno como se fosse dia nublado.
  tmp2.copy(GRAY_H).multiplyScalar(0.018 + 0.982 * dayF).addScaledVector(HN, 1 - dayF);
  out.horizon.lerp(tmp2, overcast * 0.8);
  out.fog.copy(out.horizon).multiplyScalar(0.90).addScaledVector(out.zenith, 0.10);
  out.fog.multiplyScalar(1 - 0.16 * overcast * (0.35 + 0.65 * dayF));
  // cor do sol: branca levemente quente, avermelhando perto do horizonte
  const w = smoothstep(0, 28, e);
  out.sunColor.set(lerp(1.0, 1.0, w), lerp(0.46, 0.96, Math.pow(w, 0.7)), lerp(0.2, 0.86, Math.pow(w, 0.9)));

  out.sunI = 2.35 * smoothstep(-1.5, 9, e) * (1 - 0.82 * overcast);
  out.moonI = 0.17 * s.moonIllum * smoothstep(-2, 8, s.moonElev) * nightF * (1 - 0.7 * overcast);
  const sky = tmp.copy(out.zenith).multiplyScalar(0.9).addScaledVector(out.horizon, 0.35);
  out.hemiSky.setRGB(sky.x + 0.05 * nightF * (1 - 0.5 * overcast), sky.y + 0.075 * nightF * (1 - 0.5 * overcast), sky.z + 0.16 * nightF * (1 - 0.5 * overcast));
  const bounce = 0.5 + 0.5 * dayF;
  out.hemiGround.setRGB(0.66 * bounce, 0.76 * bounce, 0.92 * bounce);
  out.hemiI = (0.44 * dayF * (1 - 0.15 * overcast) + 0.28 * tw * (1 - dayF) + 0.10 * nightF + 0.015 * smoothstep(0, 1, s.moonIllum) * nightF) * Math.PI;
  out.exposure = lerp(0.76 + 0.24 * overcast, 2.05, nightF);
}
