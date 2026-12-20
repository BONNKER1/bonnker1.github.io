// Живые мелочи двора: бабочки порхают над садом днём, светлячки мерцают ночью.
// Всё на простых мешах без текстур, дёшево по кадрам; на прицел/raycast не влияет.

import * as THREE from 'three';

export interface AmbientHandle {
  update: (dt: number, night: boolean, camX: number, camZ: number) => void;
  snapshot: () => { butterflies: number; fireflies: number; birds: number; leaves: number; night: boolean };
}

interface Bird {
  group: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
  cx: number;
  cz: number;
  radius: number;
  speed: number;
  phase: number;
  baseY: number;
}

interface Leaf {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  y: number;
  vy: number;
  sway: number;
  phase: number;
  spin: number;
}

interface Butterfly {
  group: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  phase: number;
  speed: number;
  baseY: number;
}

interface Firefly {
  mesh: THREE.Mesh;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  phase: number;
  speed: number;
  baseY: number;
}

function makeButterfly(color: string): { group: THREE.Group; wingL: THREE.Group; wingR: THREE.Group } {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#3a2a1a' });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.028, 0.18, 6), bodyMat);
  body.rotation.x = Math.PI / 2;
  group.add(body);

  const wingMat = new THREE.MeshStandardMaterial({
    color,
    side: THREE.DoubleSide,
    emissive: new THREE.Color(color),
    emissiveIntensity: 0.18,
    roughness: 0.7,
  });
  const wingGeo = new THREE.PlaneGeometry(0.17, 0.13);
  const wingL = new THREE.Group();
  const wingR = new THREE.Group();
  const lw = new THREE.Mesh(wingGeo, wingMat);
  lw.rotation.x = -Math.PI / 2;
  lw.position.set(-0.085, 0, 0);
  wingL.add(lw);
  const rw = new THREE.Mesh(wingGeo, wingMat);
  rw.rotation.x = -Math.PI / 2;
  rw.position.set(0.085, 0, 0);
  wingR.add(rw);
  group.add(wingL);
  group.add(wingR);
  group.traverse((o) => { o.castShadow = false; o.raycast = () => {}; });
  return { group, wingL, wingR };
}

export function buildAmbient(scene: THREE.Scene): AmbientHandle {
  const butterflies: Butterfly[] = [];
  const palette = ['#e8a53a', '#f2d24b', '#e77fae', '#8fc4e8', '#f0f0e6', '#d98b4a'];
  // несколько «полян»: у сада, у земляники и в центре двора
  const homes: [number, number][] = [
    [-46, 8], [-34, 20], [-8, 6], [10, 10], [20, 4], [-18, 12], [6, 14],
  ];
  for (let i = 0; i < homes.length; i++) {
    const [cx, cz] = homes[i];
    const b = makeButterfly(palette[i % palette.length]);
    b.group.position.set(cx, 1.1, cz);
    scene.add(b.group);
    butterflies.push({
      group: b.group,
      wingL: b.wingL,
      wingR: b.wingR,
      cx,
      cz,
      rx: 1.6 + (i % 3) * 0.7,
      rz: 1.4 + (i % 4) * 0.5,
      phase: i * 1.37,
      speed: 0.5 + (i % 5) * 0.08,
      baseY: 0.9 + (i % 3) * 0.25,
    });
  }

  // светлячки — тёплые искорки над землёй, видны ночью
  const fireflies: Firefly[] = [];
  const flyMat = new THREE.MeshBasicMaterial({
    color: '#ffe777',
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flyGeo = new THREE.SphereGeometry(0.045, 6, 5);
  for (let i = 0; i < 30; i++) {
    const mesh = new THREE.Mesh(flyGeo, flyMat.clone());
    mesh.raycast = () => {};
    mesh.visible = false;
    scene.add(mesh);
    fireflies.push({
      mesh,
      cx: -46 + ((i * 37) % 92),
      cz: -30 + ((i * 61) % 60),
      rx: 0.8 + (i % 4) * 0.4,
      rz: 0.7 + (i % 3) * 0.5,
      phase: i * 0.9,
      speed: 0.3 + (i % 5) * 0.06,
      baseY: 0.6 + (i % 6) * 0.22,
    });
  }

  // птицы — кружат высоко над двором днём
  const birds: Bird[] = [];
  function makeBird(): { group: THREE.Group; wingL: THREE.Group; wingR: THREE.Group } {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#3a3f46' });
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.5, 5), bodyMat);
    body.rotation.x = -Math.PI / 2;
    g.add(body);
    const wingMat = new THREE.MeshStandardMaterial({ color: '#2b2f35', side: THREE.DoubleSide });
    const wingGeo = new THREE.PlaneGeometry(0.7, 0.28);
    const wingL = new THREE.Group();
    const lw = new THREE.Mesh(wingGeo, wingMat);
    lw.position.x = -0.32;
    wingL.add(lw);
    const wingR = new THREE.Group();
    const rw = new THREE.Mesh(wingGeo, wingMat);
    rw.position.x = 0.32;
    wingR.add(rw);
    g.add(wingL);
    g.add(wingR);
    g.traverse((o) => { o.castShadow = false; o.raycast = () => {}; });
    return { group: g, wingL, wingR };
  }
  for (let i = 0; i < 4; i++) {
    const b = makeBird();
    scene.add(b.group);
    birds.push({
      group: b.group,
      wingL: b.wingL,
      wingR: b.wingR,
      cx: -14 + i * 9,
      cz: -14 + i * 4,
      radius: 26 + (i % 3) * 8,
      speed: 0.12 + (i % 4) * 0.02,
      phase: i * 1.9,
      baseY: 15 + (i % 3) * 3,
    });
  }

  // опавшие листья — кружат и падают у сада, всегда
  const leaves: Leaf[] = [];
  const leafColors = ['#c9772f', '#d99a4e', '#b5542f', '#e0b64a', '#a9743a'];
  const leafGeo = new THREE.PlaneGeometry(0.2, 0.13);
  for (let i = 0; i < 18; i++) {
    const mesh = new THREE.Mesh(leafGeo, new THREE.MeshStandardMaterial({ color: leafColors[i % leafColors.length], side: THREE.DoubleSide }));
    mesh.raycast = () => {};
    scene.add(mesh);
    leaves.push({
      mesh,
      x: -52 + ((i * 53) % 40),
      z: 2 + ((i * 37) % 30),
      y: 1 + ((i * 29) % 70) / 10,
      vy: 0.5 + (i % 4) * 0.15,
      sway: 0.6 + (i % 3) * 0.4,
      phase: i * 1.1,
      spin: 0.6 + (i % 5) * 0.3,
    });
  }

  let time = 0;
  let night = false;

  function update(dt: number, isNightNow: boolean, _camX: number, _camZ: number) {
    time += dt;
    night = isNightNow;

    for (const b of butterflies) {
      const t = time * b.speed + b.phase;
      const x = b.cx + Math.sin(t * 1.3) * b.rx + Math.sin(t * 0.7) * 0.4;
      const z = b.cz + Math.cos(t * 1.1) * b.rz + Math.cos(t * 0.6) * 0.3;
      const y = b.baseY + Math.sin(t * 2.3) * 0.28;
      // днём бабочки активны, ночью прячутся
      b.group.visible = !night;
      const px = b.group.position.x;
      const pz = b.group.position.z;
      b.group.position.set(x, y, z);
      const dx = x - px;
      const dz = z - pz;
      if (dx * dx + dz * dz > 1e-5) b.group.rotation.y = Math.atan2(dx, dz);
      const flap = Math.sin(time * 22 + b.phase) * 0.9;
      b.wingL.rotation.z = flap;
      b.wingR.rotation.z = -flap;
    }

    for (const f of fireflies) {
      const t = time * f.speed + f.phase;
      const x = f.cx + Math.sin(t * 1.1) * f.rx;
      const z = f.cz + Math.cos(t * 0.9) * f.rz;
      const y = f.baseY + Math.sin(t * 1.7) * 0.22;
      f.mesh.position.set(x, y, z);
      f.mesh.visible = night;
      if (night) {
        const pulse = 0.6 + 0.4 * Math.sin(time * 3 + f.phase * 2);
        (f.mesh.material as THREE.MeshBasicMaterial).opacity = pulse;
        f.mesh.scale.setScalar(0.8 + 0.5 * pulse);
      }
    }

    // птицы кружат по кругу высоко в небе, машут крыльями; ночью прячутся
    for (const b of birds) {
      const t = time * b.speed + b.phase;
      const x = b.cx + Math.cos(t) * b.radius;
      const z = b.cz + Math.sin(t) * b.radius;
      const y = b.baseY + Math.sin(t * 2.2) * 1.2;
      b.group.visible = !night;
      b.group.position.set(x, y, z);
      // нос по направлению движения (по касательной к кругу)
      b.group.rotation.y = Math.atan2(-Math.sin(t), Math.cos(t));
      const flap = Math.sin(time * 8 + b.phase) * 0.7;
      b.wingL.rotation.z = flap;
      b.wingR.rotation.z = -flap;
    }

    // листья медленно падают и покачиваются, у земли — поднимаются заново
    for (const l of leaves) {
      l.y -= l.vy * dt;
      if (l.y < 0.15) {
        l.y = 7 + Math.random() * 2;
        l.x = -52 + Math.random() * 40;
        l.z = 2 + Math.random() * 30;
      }
      const swayX = Math.sin(time * 1.5 + l.phase) * l.sway;
      const swayZ = Math.cos(time * 1.2 + l.phase) * l.sway * 0.5;
      l.mesh.position.set(l.x + swayX, l.y, l.z + swayZ);
      l.mesh.rotation.x = time * l.spin + l.phase;
      l.mesh.rotation.y = time * l.spin * 0.7 + l.phase;
      l.mesh.visible = !night;
    }
  }

  return {
    update,
    snapshot: () => ({
      butterflies: butterflies.length,
      fireflies: fireflies.length,
      birds: birds.length,
      leaves: leaves.length,
      butterfliesVisible: butterflies.filter((b) => b.group.visible).length,
      firefliesVisible: fireflies.filter((f) => f.mesh.visible).length,
      night,
    }),
  };
}
