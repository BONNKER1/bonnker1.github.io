import * as THREE from 'three';

export interface InteriorDef {
  id: string;
  label: string;
  base: { x: number; z: number };
  w: number;
  d: number;
  entry: { x: number; z: number };
  outside: { x: number; z: number };
  group: THREE.Group;
}

export interface InteriorSpec {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  outside: { x: number; z: number };
}

// Ссылки на «живые» части интерьеров, чтобы сцена могла их анимировать.
export interface PuffSource {
  x: number;
  y: number;
  z: number;
  id: string;
}
export interface InteriorFX {
  fires: THREE.Mesh[];
  dough?: THREE.Mesh;
  steam: PuffSource[];
  smoke: PuffSource[];
}

const mat = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, ...extra });

function box(g: THREE.Group, w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  g.add(m);
  return m;
}

function cyl(g: THREE.Group, r1: number, r2: number, h: number, x: number, y: number, z: number, material: THREE.Material, seg = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  g.add(m);
  return m;
}

type StationAdder = (key: string, w: number, h: number, d: number, x: number, y: number, z: number) => void;

export function buildInteriors(
  scene: THREE.Scene,
  specs: Record<string, InteriorSpec>,
): { map: Map<string, InteriorDef>; fx: InteriorFX } {
  const interiors = new Map<string, InteriorDef>();
  const fx: InteriorFX = { fires: [], steam: [], smoke: [] };
  const wood = mat('#a9764a');
  const darkWood = mat('#6d4c41');
  const floorMat = mat('#8a5a34');
  const stone = mat('#9a9082');
  const brick = mat('#b5563b');
  const plankMat = mat('#6d4c41');

  function room(
    id: string,
    label: string,
    spec: InteriorSpec,
    furnish: (g: THREE.Group, station: StationAdder) => void,
  ) {
    const { x: bx, z: bz, w, d, h } = spec;
    const g = new THREE.Group();
    g.position.set(bx, 0, bz);
    const station: StationAdder = (key, sw, sh, sd, sx, sy, sz) => {
      const hit = new THREE.Mesh(
        new THREE.BoxGeometry(sw, sh, sd),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hit.position.set(sx, sy, sz);
      hit.userData.interact = key;
      hit.userData.station = id + ':' + key;
      g.add(hit);
    };

    // пол вровень с землёй: интерьер стоит прямо внутри здания, без переходов
    const floorW = w - 1.0;
    const floorD = d - 1.0;
    box(g, floorW, 0.12, floorD, 0, 0.06, 0, floorMat);
    for (let i = -Math.floor(floorD / 2) + 1; i < floorD / 2; i += 1.6) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(floorW - 0.2, 0.02, 0.08), plankMat);
      line.position.set(0, 0.13, i);
      g.add(line);
    }

    // тёплый свет и подвесные лампы
    const lamp = new THREE.PointLight('#ffd9a0', 34, Math.max(w, d) * 1.7, 2);
    lamp.position.set(0, h - 1.5, 0);
    g.add(lamp);
    for (const ox of [-w * 0.24, w * 0.24]) {
      cyl(g, 0.05, 0.05, 0.95, ox, h - 0.48, 0, darkWood, 6);
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 10, 8),
        mat('#fff3d6', { emissive: '#ffcf7a', emissiveIntensity: 1.5 }),
      );
      bulb.position.set(ox, h - 1.02, 0);
      g.add(bulb);
    }

    furnish(g, station);

    scene.add(g);
    interiors.set(id, {
      id,
      label,
      base: { x: bx, z: bz },
      w,
      d,
      entry: { x: bx, z: bz + d / 2 - 3 },
      outside: spec.outside,
      group: g,
    });
  }

  const world = (g: THREE.Group, lx: number, ly: number, lz: number, id: string): PuffSource => ({
    x: g.position.x + lx,
    y: ly,
    z: g.position.z + lz,
    id,
  });

  // ============================================================
  // МАНУФАКТУРА: мойка, котёл, сито, сушилки, нарезка
  // ============================================================
  room('manufacture', 'Мануфактура', specs.manufacture, (g, station) => {
    // корыто мойки с водой
    cyl(g, 1.5, 1.25, 0.9, -4.6, 0.45, 2.2, wood);
    station('wash', 2.8, 1.5, 2.8, -4.6, 0.8, 2.2);
    const water = new THREE.Mesh(new THREE.CircleGeometry(1.35, 20), mat('#4d9cc4', { roughness: 0.2 }));
    water.rotation.x = -Math.PI / 2;
    water.position.set(-4.6, 0.92, 2.2);
    g.add(water);
    // ящик яблок
    box(g, 1.4, 0.8, 1.0, -2.9, 0.4, 2.9, wood);
    const appleMat = mat('#d32f2f');
    for (let i = 0; i < 5; i++) {
      const a = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), appleMat);
      a.position.set(-3.3 + (i % 3) * 0.4, 0.9, 2.7 + Math.floor(i / 3) * 0.4);
      a.castShadow = true;
      g.add(a);
    }
    // очаг и котёл
    box(g, 2.4, 0.7, 1.7, 3.6, 0.35, 2.3, brick);
    station('stove', 2.7, 2.0, 2.0, 3.6, 1.3, 2.3);
    const cauldron = new THREE.Mesh(new THREE.SphereGeometry(0.75, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), mat('#3b3b3b', { roughness: 0.4, metalness: 0.5 }));
    cauldron.position.set(3.6, 1.05, 2.3);
    cauldron.rotation.x = Math.PI;
    cauldron.castShadow = true;
    g.add(cauldron);
    const fire = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.6, 6), mat('#ff8a3c', { emissive: '#ff6a1c', emissiveIntensity: 1.6 }));
    fire.position.set(3.6, 0.85, 2.3);
    g.add(fire);
    fx.fires.push(fire);
    fx.steam.push(world(g, 3.6, 2.0, 2.3, 'stove'));
    fx.smoke.push(world(g, 3.6, 4.3, 2.6, 'chimney-m'));
    // дымоход от очага
    box(g, 1.0, 3.4, 1.0, 3.6, 2.4, 2.6, stone);
    // сито на балке
    box(g, 7, 0.22, 0.22, 0, 3.5, 0.4, darkWood);
    const sieve = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.18, 16), wood);
    sieve.position.set(1.2, 2.9, 0.4);
    g.add(sieve);
    const meshDisc = new THREE.Mesh(new THREE.CircleGeometry(0.55, 16), mat('#e3c193'));
    meshDisc.rotation.x = -Math.PI / 2;
    meshDisc.position.set(1.2, 3.0, 0.4);
    g.add(meshDisc);
    station('sieve', 1.6, 0.9, 1.4, 1.2, 2.95, 0.4);
    // сушильные решётки
    for (let r = 0; r < 2; r++) {
      const rack = new THREE.Group();
      rack.position.set(-2.4 + r * 3.2, 0, -3.1);
      for (const ox of [-1.2, 1.2]) {
        box(rack, 0.16, 2.2, 0.16, ox, 1.1, -0.5, darkWood);
        box(rack, 0.16, 2.2, 0.16, ox, 1.1, 0.5, darkWood);
      }
      for (let s = 0; s < 3; s++) box(rack, 2.6, 0.08, 1.1, 0, 0.7 + s * 0.55, 0, wood);
      g.add(rack);
    }
    station('dry', 6.4, 2.4, 1.7, -0.8, 1.2, -3.1);
    // стол нарезки и нож
    box(g, 2.8, 0.9, 1.4, 4.8, 0.45, -2.8, wood);
    station('cut', 3.0, 1.4, 1.8, 4.8, 0.9, -2.8);
    const knife = box(g, 0.9, 0.05, 0.18, 4.6, 0.95, -2.8, mat('#d8d8d8', { metalness: 0.8, roughness: 0.2 }));
    knife.rotation.y = 0.6;
    // мешки и бочка
    cyl(g, 0.8, 0.9, 1.4, -5.4, 0.7, -2.6, wood);
    const sack = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 8), mat('#d9b982'));
    sack.scale.set(1, 1.2, 0.9);
    sack.position.set(5.4, 0.7, 2.9);
    sack.castShadow = true;
    g.add(sack);
    // полка с банками
    box(g, 4.4, 0.14, 0.5, 0, 2.4, -4.2, darkWood);
    for (let i = 0; i < 5; i++) {
      cyl(g, 0.16, 0.16, 0.4, -1.8 + i * 0.9, 2.67, -4.2, mat(['#f2d06b', '#f08fb0', '#9ccc65', '#ffab91', '#ce93d8'][i]), 8);
    }
  });

  // ============================================================
  // МУКОМОЛЬНЯ: бункер, жернова, сито, мешки, вал
  // ============================================================
  room('mill', 'Мукомольня', specs.mill, (g, station) => {
    // бункер с зерном
    const hopper = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.35, 1.8, 4), wood);
    hopper.position.set(-3.2, 2.6, -2.2);
    hopper.rotation.y = Math.PI / 4;
    hopper.castShadow = true;
    g.add(hopper);
    station('grain', 2.5, 2.5, 2.5, -3.2, 2.2, -2.2);
    const grains = new THREE.Mesh(new THREE.CircleGeometry(0.95, 8), mat('#fbc02d'));
    grains.rotation.x = -Math.PI / 2;
    grains.position.set(-3.2, 3.5, -2.2);
    g.add(grains);
    // стойки бункера
    for (const ox of [-1, 1]) for (const oz of [-1, 1]) box(g, 0.18, 2.4, 0.18, -3.2 + ox * 0.8, 1.2, -2.2 + oz * 0.8, darkWood);
    // жернова
    cyl(g, 1.7, 1.8, 0.7, 1.2, 0.35, -2.0, stone, 20);
    cyl(g, 1.45, 1.5, 0.55, 1.2, 0.95, -2.0, mat('#cfc6b8'), 20);
    box(g, 0.22, 1.6, 0.22, 1.2, 1.8, -2.0, darkWood);
    box(g, 2.2, 0.18, 0.18, 2.2, 1.9, -2.0, darkWood);
    station('stones', 3.5, 1.8, 3.4, 1.2, 0.95, -2.0);
    // мука у жерновов
    const flourPile = new THREE.Mesh(new THREE.ConeGeometry(0.9, 0.35, 12), mat('#fbf6ea'));
    flourPile.position.set(2.9, 0.17, -1.6);
    g.add(flourPile);
    // висящее сито
    box(g, 4.6, 0.18, 0.18, 2.6, 3.5, 1.6, darkWood);
    const sieve = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.16, 16), wood);
    sieve.position.set(2.6, 3.0, 1.6);
    g.add(sieve);
    station('sift', 1.6, 0.9, 1.6, 2.6, 2.95, 1.6);
    // мешки с мукой
    for (let i = 0; i < 3; i++) {
      const sack = new THREE.Mesh(new THREE.SphereGeometry(0.62, 10, 8), mat('#e6d3a8'));
      sack.scale.set(0.9, 1.25, 0.85);
      sack.position.set(-4.4 + i * 1.15, 0.75, 2.4);
      sack.castShadow = true;
      g.add(sack);
    }
    station('sack', 3.6, 1.7, 1.7, -3.25, 0.85, 2.4);
    // вал и шестерня от колеса
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 5.4, 10), darkWood);
    shaft.rotation.z = Math.PI / 2;
    shaft.position.set(3.2, 1.8, 0.2);
    g.add(shaft);
    const gear = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.16, 8, 16), wood);
    gear.position.set(4.6, 1.8, 0.2);
    g.add(gear);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      box(g, 0.9, 0.12, 0.12, 4.6 + Math.cos(a) * 0.75, 1.8 + Math.sin(a) * 0.75, 0.2, wood).rotation.z = a;
    }
    // лопата в углу
    const shovel = box(g, 0.14, 2.0, 0.14, -4.7, 1.0, 0.2, darkWood);
    shovel.rotation.z = 0.16;
    fx.steam.push(world(g, 1.2, 1.5, -2.0, 'mill'));
  });

  // ============================================================
  // ПЕКАРНЯ: квашня, печь, противни, полка хлеба
  // ============================================================
  room('bakery', 'Пекарня', specs.bakery, (g, station) => {
    // квашня
    box(g, 2.8, 0.8, 1.3, -2.6, 0.4, 1.6, wood);
    station('dough', 3.0, 1.4, 1.8, -2.6, 0.85, 1.6);
    const dough = new THREE.Mesh(new THREE.SphereGeometry(0.85, 12, 8), mat('#f3dcae'));
    dough.scale.set(1.3, 0.55, 0.7);
    dough.position.set(-2.6, 0.95, 1.6);
    g.add(dough);
    fx.dough = dough;
    // скалка
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.6, 8), mat('#c9a171'));
    pin.rotation.z = Math.PI / 2;
    pin.position.set(-0.9, 0.95, 1.9);
    g.add(pin);
    // кирпичная печь с устьем
    box(g, 3.4, 2.6, 2.6, 2.4, 1.3, -2.4, brick);
    station('oven', 3.4, 2.7, 2.6, 2.4, 1.4, -2.2);
    const mouth = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.1), mat('#2a130a'));
    mouth.position.set(2.4, 1.15, -1.08);
    g.add(mouth);
    const fire = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.8, 6), mat('#ff8a3c', { emissive: '#ff6a1c', emissiveIntensity: 1.8 }));
    fire.position.set(2.4, 0.85, -1.0);
    g.add(fire);
    fx.fires.push(fire);
    fx.steam.push(world(g, 2.4, 1.7, -1.0, 'oven'));
    fx.smoke.push(world(g, 2.4, 4.8, -3.0, 'chimney-b'));
    box(g, 1.1, 3.2, 1.1, 2.4, 3.0, -3.0, brick);
    // противни
    for (let i = 0; i < 2; i++) {
      box(g, 2.0, 0.08, 1.0, 4.2, 0.6 + i * 0.5, 1.4, mat('#8d8d8d', { metalness: 0.7, roughness: 0.3 }));
    }
    // полка хлеба
    box(g, 4.2, 0.14, 0.6, 0, 2.2, 3.2, darkWood);
    station('bread', 4.4, 1.2, 1.0, 0, 2.35, 3.05);
    for (let i = 0; i < 4; i++) {
      const loaf = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.5, 4, 8), mat('#d99a4e'));
      loaf.rotation.z = Math.PI / 2;
      loaf.position.set(-1.5 + i * 1.0, 2.45, 3.2);
      loaf.castShadow = true;
      g.add(loaf);
    }
    // мешок муки у печи
    const sack = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 8), mat('#e6d3a8'));
    sack.scale.set(0.9, 1.2, 0.85);
    sack.position.set(4.4, 0.72, -1.2);
    g.add(sack);
  });

  return { map: interiors, fx };
}
