// Кот-помощник: спит во дворе, после пробуждения гуляет за игроком и собирает яблоки.
// Механика повторяет 2D-версию: пробуждение, поглаживание (ускоренный сбор),
// «Подушка для кота» удваивает частоту сбора.

import * as THREE from 'three';
import { addResource, type GameState } from './game-core';
import type { WorldRegister, WorldResult } from './garden';

export interface CatSnapshot {
  friend: boolean;
  x: number;
  z: number;
  petBoost: number;
  collects: number;
  collectTimer: number;
}

export interface CatHandle {
  update: (dt: number, px: number, pz: number, inside: boolean) => string[];
  snapshot: () => CatSnapshot;
}

export const CAT_SPOT = { x: -4.5, z: 9.3 };
const COLLECT_BASE = 5.5;
const COLLECT_PET = 2.6;
const PET_TIME = 20;

function makeZzz(): THREE.Sprite {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const g = cv.getContext('2d');
  if (g) {
    g.clearRect(0, 0, 128, 128);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 74px Georgia, serif';
    g.fillStyle = 'rgba(255, 249, 234, 0.95)';
    g.strokeStyle = 'rgba(107, 74, 46, 0.85)';
    g.lineWidth = 6;
    g.strokeText('z', 44, 84);
    g.fillText('z', 44, 84);
    g.font = 'bold 50px Georgia, serif';
    g.strokeText('z', 86, 46);
    g.fillText('z', 86, 46);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.62, 0.62, 1);
  sprite.position.set(0.22, 1.05, 0.15);
  return sprite;
}

export function buildCat(
  scene: THREE.Scene,
  register: WorldRegister,
  state: GameState,
  takeApple: () => boolean,
  blocked: (x: number, z: number) => boolean,
): CatHandle {
  const fur = new THREE.MeshStandardMaterial({ color: '#d98b4a' });
  const stripe = new THREE.MeshStandardMaterial({ color: '#a85f2a' });
  const cream = new THREE.MeshStandardMaterial({ color: '#f8e2c0' });
  const dark = new THREE.MeshStandardMaterial({ color: '#2b1a10' });
  const pink = new THREE.MeshStandardMaterial({ color: '#e58a8a' });
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });

  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 9), fur);
  torso.position.y = 0.4;
  torso.scale.set(1.05, 0.85, 1.5);
  torso.castShadow = true;
  body.add(torso);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), cream);
  belly.position.set(0, 0.31, 0.08);
  belly.scale.set(0.95, 0.6, 1.2);
  body.add(belly);

  for (let i = 0; i < 3; i++) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.3 - i * 0.05, 0.05, 0.06), stripe);
    st.position.set(0, 0.605, -0.14 + i * 0.13);
    body.add(st);
  }

  const head = new THREE.Group();
  head.position.set(0, 0.64, 0.4);
  body.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 9), fur);
  skull.castShadow = true;
  head.add(skull);

  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.15, 4), fur);
    ear.position.set(sx * 0.11, 0.18, -0.01);
    ear.rotation.z = -sx * 0.18;
    ear.castShadow = true;
    head.add(ear);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.09, 4), pink);
    inner.position.set(sx * 0.105, 0.165, 0.025);
    inner.rotation.z = -sx * 0.18;
    head.add(inner);
  }

  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 7), cream);
  muzzle.position.set(0, -0.055, 0.16);
  muzzle.scale.set(1.2, 0.75, 0.7);
  head.add(muzzle);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.03, 7, 5), pink);
  nose.position.set(0, -0.03, 0.225);
  head.add(nose);

  const eyes: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.034, 7, 5), dark);
    eye.position.set(sx * 0.075, 0.045, 0.175);
    head.add(eye);
    eyes.push(eye);
  }

  // лапы
  const legs: THREE.Mesh[] = [];
  const legGeo = new THREE.CylinderGeometry(0.055, 0.06, 0.26, 7);
  for (const lz of [0.22, -0.2]) {
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, fur);
      leg.position.set(sx * 0.12, 0.13, lz);
      leg.castShadow = true;
      body.add(leg);
      legs.push(leg);
    }
  }

  // хвост
  const tail = new THREE.Group();
  tail.position.set(0, 0.46, -0.34);
  const tailMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.44, 7), fur);
  tailMesh.position.y = 0.22;
  tailMesh.castShadow = true;
  tail.add(tailMesh);
  const tailTip = new THREE.Mesh(new THREE.SphereGeometry(0.05, 7, 5), cream);
  tailTip.position.y = 0.44;
  tail.add(tailTip);
  body.add(tail);

  const zzz = makeZzz();
  group.add(zzz);

  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.85, 1.15), hitMat);
  hit.position.set(0, 0.42, 0.02);
  group.add(hit);

  group.userData.world = 'cat';
  group.userData.interact = 'Кот';
  scene.add(group);

  const cat = {
    friend: false,
    x: CAT_SPOT.x,
    z: CAT_SPOT.z,
    yaw: 0.7,
    walk: 0,
    hop: 0,
    petBoost: 0,
    collectTimer: 0,
    collects: 0,
    time: 0,
  };

  function applyPose() {
    const awake = cat.friend;
    torso.scale.set(1.05, awake ? 0.85 : 0.64, awake ? 1.5 : 1.42);
    torso.position.y = awake ? 0.4 : 0.33;
    belly.visible = awake;
    head.position.set(0, awake ? 0.64 : 0.36, awake ? 0.4 : 0.44);
    head.rotation.x = awake ? 0 : 0.22;
    for (const e of eyes) e.visible = awake;
    for (const l of legs) l.visible = awake;
    zzz.visible = !awake;
    tail.rotation.x = awake ? -0.75 : -1.35;
  }
  applyPose();

  register('cat', {
    hint: () => (cat.friend ? 'Погладить кота 🐾' : 'Разбудить кота 🐈'),
    act: (): WorldResult => {
      if (!cat.friend) {
        cat.friend = true;
        cat.collectTimer = 4;
        cat.collects = 0;
        cat.hop = 1;
        applyPose();
        return { ok: true, message: '🐈 Кот проснулся и теперь гуляет с тобой' };
      }
      cat.petBoost = PET_TIME;
      cat.hop = 1;
      return { ok: true, message: '🐈 Кот мурчит: яблоки собираются быстрее' };
    },
  });

  function update(dt: number, px: number, pz: number, inside: boolean): string[] {
    const msgs: string[] = [];
    cat.time += dt;
    cat.hop = Math.max(0, cat.hop - dt * 2.6);
    cat.petBoost = Math.max(0, cat.petBoost - dt);

    let moving = false;
    if (cat.friend) {
      if (!inside) {
        const tx = px + 0.9;
        const tz = pz + 1.05;
        const dx = tx - cat.x;
        const dz = tz - cat.z;
        const d = Math.hypot(dx, dz);
        if (d > 22) {
          // далеко отстал — догоняет хозяина рывком (как питомец в играх)
          const spots: [number, number][] = [
            [tx, tz], [tx + 1.3, tz], [tx - 1.3, tz], [tx, tz + 1.3], [tx, tz - 1.3],
            [px + 2.2, pz + 2.2], [px - 2.2, pz + 2.2],
          ];
          for (const [sx, sz] of spots) {
            if (!blocked(sx, sz)) { cat.x = sx; cat.z = sz; break; }
          }
          cat.yaw = Math.atan2(px - cat.x, pz - cat.z);
        } else if (d > 0.45) {
          const sp = Math.min(6.5, 2.0 + d * 1.4);
          const step = Math.min(d, sp * dt);
          const base = Math.atan2(dx, dz);
          // простое обходное руление: если прямое направление занято, пробуем соседние углы
          for (const off of [0, 0.5, -0.5, 1.0, -1.0, 1.55, -1.55, 2.2, -2.2]) {
            const a = base + off;
            const nx = cat.x + Math.sin(a) * step;
            const nz = cat.z + Math.cos(a) * step;
            if (!blocked(nx, nz)) {
              moving = Math.hypot(nx - cat.x, nz - cat.z) > 1e-4;
              cat.x = nx;
              cat.z = nz;
              cat.yaw = a;
              break;
            }
          }
          if (moving) cat.walk += dt * 10;
        }
      }
      cat.collectTimer -= dt;
      if (cat.collectTimer <= 0) {
        cat.collectTimer = (cat.petBoost > 0 ? COLLECT_PET : COLLECT_BASE) / (state.upgrades.cat ? 2 : 1);
        if (takeApple()) {
          addResource(state, 'apples', 1);
          cat.collects++;
          cat.hop = 1;
          msgs.push('🐈 Кот принёс яблоко: +1 🍎');
        }
      }
    }

    const hopY = Math.sin(Math.min(1, cat.hop) * Math.PI) * 0.24;
    const bob = moving ? Math.abs(Math.sin(cat.walk)) * 0.035 : 0;
    group.position.set(cat.x, hopY + bob, cat.z);
    group.rotation.y = cat.yaw;
    if (cat.friend) {
      legs[0].rotation.x = moving ? Math.sin(cat.walk) * 0.55 : 0;
      legs[3].rotation.x = moving ? Math.sin(cat.walk) * 0.55 : 0;
      legs[1].rotation.x = moving ? -Math.sin(cat.walk) * 0.55 : 0;
      legs[2].rotation.x = moving ? -Math.sin(cat.walk) * 0.55 : 0;
      tail.rotation.z = Math.sin(cat.time * 3.4) * 0.35;
    } else {
      tail.rotation.z = Math.sin(cat.time * 1.1) * 0.1;
      zzz.position.y = 1.02 + Math.sin(cat.time * 2.2) * 0.05;
    }
    return msgs;
  }

  return {
    update,
    snapshot: () => ({
      friend: cat.friend,
      x: Number(cat.x.toFixed(2)),
      z: Number(cat.z.toFixed(2)),
      petBoost: Number(cat.petBoost.toFixed(1)),
      collects: cat.collects,
      collectTimer: Number(cat.collectTimer.toFixed(2)),
    }),
  };
}
