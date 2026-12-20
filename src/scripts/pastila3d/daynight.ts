// Смена дня и ночи в 3D: небо, туман, свет, звёзды и луна.
// Фаза дня живёт в dayPhaseRef (0 — полдень, 0.5 — полночь), как в 2D-версии.

import * as THREE from 'three';
import { DAY_LENGTH, nightAmount, isNight } from './game-core';

export interface DayNightSnapshot {
  phase: number;
  night: number;
  isNight: boolean;
  sky: string;
  sunIntensity: number;
  hemiIntensity: number;
  stars: number;
  moon: number;
}

export interface DayNightHandle {
  update: (dt: number, px: number, pz: number) => void;
  setPhase: (phase: number) => void;
  refresh: (px: number, pz: number) => void;
  snapshot: () => DayNightSnapshot;
}

const DAY_SKY = new THREE.Color('#bfe3f2');
const NIGHT_SKY = new THREE.Color('#101b38');
const DAY_FOG = new THREE.Color('#bfe3f2');
const NIGHT_FOG = new THREE.Color('#0f1a34');
const HEMI_DAY = new THREE.Color('#eaf6ff');
const HEMI_NIGHT = new THREE.Color('#3a4d82');
const GROUND_DAY = new THREE.Color('#6b7a3a');
const GROUND_NIGHT = new THREE.Color('#161c2e');
const SUN_DAY = new THREE.Color('#fff2d6');
const SUN_SET = new THREE.Color('#ff9d5c');
const SUN_MOON = new THREE.Color('#a9bcff');

export function buildDayNight(
  scene: THREE.Scene,
  hemi: THREE.HemisphereLight,
  sun: THREE.DirectionalLight,
  phaseRef: { value: number },
): DayNightHandle {
  const sky = new THREE.Color();
  const fog = new THREE.Color();
  const sunCol = new THREE.Color();
  let lastX = 0;
  let lastZ = 0;

  // --- звёзды на куполе ---
  const starCount = 260;
  const pos = new Float32Array(starCount * 3);
  let seed = 20261220;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < starCount; i++) {
    const az = rnd() * Math.PI * 2;
    const el = Math.asin(0.07 + rnd() * 0.9);
    const r = 250;
    pos[i * 3] = Math.cos(el) * Math.cos(az) * r;
    pos[i * 3 + 1] = Math.sin(el) * r;
    pos[i * 3 + 2] = Math.cos(el) * Math.sin(az) * r;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const starMat = new THREE.PointsMaterial({
    color: '#fff8dc',
    size: 2,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  stars.visible = false;
  scene.add(stars);

  // --- луна ---
  const moonMat = new THREE.MeshBasicMaterial({ color: '#f5f0d8', fog: false, transparent: true, opacity: 0 });
  const moon = new THREE.Mesh(new THREE.SphereGeometry(6.5, 18, 12), moonMat);
  moon.visible = false;
  scene.add(moon);

  function apply(n: number) {
    const k = Math.min(1, Math.pow(n, 1.15));
    sky.lerpColors(DAY_SKY, NIGHT_SKY, k);
    fog.lerpColors(DAY_FOG, NIGHT_FOG, k);
    if (scene.background instanceof THREE.Color) scene.background.copy(sky);
    if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(fog);

    hemi.color.lerpColors(HEMI_DAY, HEMI_NIGHT, k);
    hemi.groundColor.lerpColors(GROUND_DAY, GROUND_NIGHT, k);
    hemi.intensity = 0.85 - 0.55 * k;

    if (n < 0.55) sunCol.lerpColors(SUN_DAY, SUN_SET, Math.min(1, n / 0.55));
    else sunCol.lerpColors(SUN_SET, SUN_MOON, (n - 0.55) / 0.45);
    sun.color.copy(sunCol);
    sun.intensity = 1.7 - 1.36 * Math.pow(n, 1.1);

    const starOp = Math.max(0, Math.min(1, (n - 0.35) / 0.5));
    starMat.opacity = starOp;
    stars.visible = starOp > 0.01;

    const moonOp = Math.max(0, Math.min(1, (n - 0.3) / 0.45));
    moonMat.opacity = moonOp;
    moon.visible = moonOp > 0.01;
  }

  function place(px: number, pz: number) {
    lastX = px;
    lastZ = pz;
    stars.position.set(px, 0, pz);
    moon.position.set(px + 95, 105, pz - 150);
  }

  function refresh(px: number, pz: number) {
    place(px, pz);
    apply(nightAmount(phaseRef.value));
  }

  function update(dt: number, px: number, pz: number) {
    if (dt > 0) phaseRef.value = (phaseRef.value + dt / DAY_LENGTH) % 1;
    refresh(px, pz);
  }

  function setPhase(phase: number) {
    phaseRef.value = ((phase % 1) + 1) % 1;
    refresh(lastX, lastZ);
  }

  refresh(0, 0);

  return {
    update,
    setPhase,
    refresh,
    snapshot: () => ({
      phase: Number(phaseRef.value.toFixed(4)),
      night: Number(nightAmount(phaseRef.value).toFixed(3)),
      isNight: isNight(phaseRef.value),
      sky: '#' + ((scene.background as THREE.Color)?.getHexString?.() ?? ''),
      sunIntensity: Number(sun.intensity.toFixed(2)),
      hemiIntensity: Number(hemi.intensity.toFixed(2)),
      stars: Number(starMat.opacity.toFixed(2)),
      moon: Number(moonMat.opacity.toFixed(2)),
    }),
  };
}
