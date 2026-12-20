// Тёплый дождь: ненавязчивый цикл «сухо → дождь → сухо». Капли — один LineSegments
// вокруг игрока (следует за камерой), дёшево по кадрам, не влияет на raycast.

import * as THREE from 'three';

export interface WeatherHandle {
  update: (dt: number, camX: number, camZ: number) => void;
  setRain: (on: boolean) => void;
  snapshot: () => { amount: number; target: number; raining: boolean; auto: boolean };
}

const COUNT = 720;
const RADIUS = 20;
const HEIGHT = 16;

export function buildWeather(scene: THREE.Scene): WeatherHandle {
  const positions = new Float32Array(COUNT * 2 * 3);
  const dropX = new Float32Array(COUNT);
  const dropZ = new Float32Array(COUNT);
  const dropY = new Float32Array(COUNT);
  const dropLen = new Float32Array(COUNT);
  const fall = new Float32Array(COUNT);

  for (let i = 0; i < COUNT; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * RADIUS;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    dropX[i] = x;
    dropZ[i] = z;
    dropY[i] = Math.random() * HEIGHT;
    dropLen[i] = 0.5 + Math.random() * 0.5;
    fall[i] = 17 + Math.random() * 9;
    writeDrop(i, positions, dropX, dropZ, dropY, dropLen);
  }

  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(positions, 3);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attr);
  const mat = new THREE.LineBasicMaterial({ color: '#cfe3f2', transparent: true, opacity: 0 });
  const rain = new THREE.LineSegments(geo, mat);
  rain.frustumCulled = false;
  rain.raycast = () => {};
  rain.visible = false;
  scene.add(rain);

  let amount = 0;
  let target = 0;
  let auto = true;
  // медленный цикл погоды: дольше сухо, коротко тёплый дождь
  let cycleTimer = 40 + Math.random() * 40; // первое окно сухое
  let wetLeft = 0;

  function setRain(on: boolean) {
    target = on ? 1 : 0;
    auto = false;
  }

  function update(dt: number, camX: number, camZ: number) {
    if (auto) {
      if (wetLeft > 0) {
        wetLeft -= dt;
        target = 1;
        if (wetLeft <= 0) { target = 0; cycleTimer = 70 + Math.random() * 60; }
      } else {
        cycleTimer -= dt;
        target = 0;
        if (cycleTimer <= 0) { wetLeft = 26 + Math.random() * 16; }
      }
    }

    // плавное появление/затухание дождя
    const k = Math.min(1, dt * 3.5);
    amount += (target - amount) * k;
    if (amount < 0.01 && target <= 0) amount = 0;
    rain.visible = amount > 0.01;
    mat.opacity = 0.55 * amount;
    if (!rain.visible) return;

    rain.position.set(camX, 0, camZ);
    for (let i = 0; i < COUNT; i++) {
      dropY[i] -= fall[i] * dt;
      if (dropY[i] < -dropLen[i]) {
        dropY[i] = HEIGHT + Math.random() * 4;
        // переразбрасываем по диску, чтобы капли не «столбом»
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * RADIUS;
        dropX[i] = Math.cos(a) * r;
        dropZ[i] = Math.sin(a) * r;
      }
      writeDrop(i, positions, dropX, dropZ, dropY, dropLen);
    }
    attr.needsUpdate = true;
  }

  function writeDrop(i: number, arr: Float32Array, xs: Float32Array, zs: Float32Array, ys: Float32Array, lens: Float32Array) {
    const base = i * 6;
    const x = xs[i];
    const y = ys[i];
    const z = zs[i];
    const len = lens[i];
    // верхняя точка с наклоном от ветра, нижняя — конец капли
    arr[base] = x;
    arr[base + 1] = y + len;
    arr[base + 2] = z;
    arr[base + 3] = x + len * 0.28;
    arr[base + 4] = y;
    arr[base + 5] = z;
  }

  return {
    update,
    setRain,
    snapshot: () => ({
      amount: Number(amount.toFixed(3)),
      target,
      raining: amount > 0.05,
      auto,
    }),
  };
}
