import * as THREE from 'three';
import {
  createWaterShader,
  createFireShader,
  createHeatHazeShader,
  createGrainMaterial,
  createGrainGeometry,
} from './shaders';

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
export interface WashPoolItem {
  kind: 'apple' | 'berry';
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
}

export interface WashFx {
  base: { x: number; z: number };
  center: { x: number; y: number; z: number };
  crate: { x: number; y: number; z: number };
  cauldron: { x: number; y: number; z: number };
  water: THREE.Mesh;
  waterBaseY: number;
  agitator: THREE.Group;
  agitatorRestY: number;
  foam: THREE.Group;
  foamMat: THREE.MeshBasicMaterial;
  bubbles: { mesh: THREE.Mesh; angle: number; radius: number; phase: number; size: number }[];
  rings: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[];
  splashes: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; age: number; ttl: number }[];
  pool: WashPoolItem[];
}

export interface InteriorFX {
  fires: THREE.Mesh[];
  dough?: THREE.Mesh;
  steam: PuffSource[];
  smoke: PuffSource[];
  wash?: WashFx;
  // мукомольня: вращающийся верхний жёрнов, шестерня, сито, растущая мучная горка
  millTopStone?: THREE.Object3D;
  millGear?: THREE.Object3D;
  millSieve?: THREE.Object3D;
  flourPile?: THREE.Object3D;
  millGrain?: { points: THREE.Points; mat: THREE.ShaderMaterial };
  // пекарня: хлебы в устье печи и марево над ней
  ovenLoaves?: THREE.Group;
  ovenHeat?: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial };
  // мануфактура: нож нарезки (анимация резания)
  knife?: THREE.Object3D;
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
  let washFx: WashFx | undefined;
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
  // МОЙКА ЯБЛОК: корыто с водой, вращающаяся мешалка, пена, круги на воде
  // и пул яблок/ягод, которые игрок закидывает в воду.
  // ============================================================
  function buildWash(g: THREE.Group): WashFx {
    const bx = g.position.x;
    const bz = g.position.z;
    const cx = -4.6;
    const cz = 2.2;
    const waterY = 0.92;

    // корыто и железные обручи
    cyl(g, 1.5, 1.25, 0.9, cx, 0.45, cz, wood, 20);
    const iron = mat('#5c5c5c', { metalness: 0.7, roughness: 0.35 });
    for (const [hy, hr] of [[0.2, 1.32], [0.66, 1.44]] as const) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(hr, 0.035, 6, 28), iron);
      hoop.rotation.x = Math.PI / 2;
      hoop.position.set(cx, hy, cz);
      g.add(hoop);
    }

    // вода (кастомный шейдер: бегущая рябь, блики, реагирует на мойку)
    const water = new THREE.Mesh(
      new THREE.CircleGeometry(1.35, 48),
      createWaterShader({ colorA: '#8fd0ec', colorB: '#3f8fb8', fog: scene.fog as THREE.Fog }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(cx, waterY, cz);
    water.name = 'wash-water';
    g.add(water);

    // мешалка: вал с крестовиной и рукоятью; при мойке опускается и вращается
    const agitator = new THREE.Group();
    const agitatorRestY = waterY + 0.14;
    agitator.position.set(cx, agitatorRestY, cz);
    agitator.name = 'wash-agitator';
    const metal = mat('#6f6f6f', { metalness: 0.65, roughness: 0.4 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 1.45, 8), darkWood);
    shaft.position.y = 0.55;
    agitator.add(shaft);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.16, 10), metal);
    hub.position.y = 0.03;
    agitator.add(hub);
    for (const rot of [0, Math.PI / 2]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.1, 0.16), wood);
      blade.position.y = 0.03;
      blade.rotation.y = rot;
      agitator.add(blade);
    }
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.09, 0.14), metal);
    topBar.position.y = 1.25;
    agitator.add(topBar);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.24, 8), wood);
    handle.position.set(0.22, 1.37, 0);
    agitator.add(handle);
    agitator.traverse((o) => {
      o.raycast = () => {};
    });
    g.add(agitator);

    // пена и пузыри на поверхности
    const foam = new THREE.Group();
    foam.position.set(cx, waterY + 0.025, cz);
    foam.visible = false;
    const foamMat = new THREE.MeshBasicMaterial({
      color: '#f7fcff',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const bubbleGeo = new THREE.SphereGeometry(1, 6, 4);
    const bubbles: WashFx['bubbles'] = [];
    for (let i = 0; i < 12; i++) {
      const b = new THREE.Mesh(bubbleGeo, foamMat);
      b.rotation.set(i * 0.7, i * 1.3, 0);
      b.raycast = () => {};
      foam.add(b);
      bubbles.push({
        mesh: b,
        angle: (i / 12) * Math.PI * 2 + (i % 2) * 0.35,
        radius: 0.42 + (i % 4) * 0.23,
        phase: i * 1.7,
        size: 0.055 + (i % 3) * 0.018,
      });
    }
    g.add(foam);

    // расходящиеся круги на воде во время мойки
    const rings: WashFx['rings'] = [];
    const ringGeo = new THREE.RingGeometry(0.78, 0.9, 36);
    for (let i = 0; i < 2; i++) {
      const rm = new THREE.MeshBasicMaterial({
        color: '#d8f2ff',
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringGeo, rm);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(cx, waterY + 0.006 + i * 0.003, cz);
      ring.visible = false;
      ring.raycast = () => {};
      g.add(ring);
      rings.push({ mesh: ring, mat: rm });
    }

    // всплески от каждого упавшего в воду яблока
    const splashes: WashFx['splashes'] = [];
    const splashGeo = new THREE.RingGeometry(0.08, 0.17, 20);
    for (let i = 0; i < 4; i++) {
      const sm = new THREE.MeshBasicMaterial({
        color: '#eaf9ff',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(splashGeo, sm);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(cx, waterY + 0.013, cz);
      ring.visible = false;
      ring.raycast = () => {};
      g.add(ring);
      splashes.push({ mesh: ring, mat: sm, age: 99, ttl: 0.42 });
    }

    // пул плодов для физического броска в мойку (мировые координаты, вне батчинга)
    const pool: WashPoolItem[] = [];
    const poolGroup = new THREE.Group();
    poolGroup.name = 'wash-apples';
    scene.add(poolGroup);
    const stemMat = new THREE.MeshStandardMaterial({ color: '#6d4c2a', roughness: 0.8 });
    const leafMat = new THREE.MeshStandardMaterial({ color: '#4caf50', roughness: 0.7 });
    const makeItem = (kind: 'apple' | 'berry') => {
      const group = new THREE.Group();
      group.visible = false;
      const bodyMat = new THREE.MeshStandardMaterial({
        color: kind === 'apple' ? '#c62828' : '#ad1457',
        roughness: 0.58,
        metalness: 0,
      });
      if (kind === 'apple') {
        const r = 0.16;
        const body = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), bodyMat);
        group.add(body);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.015, 0.08, 5), stemMat);
        stem.position.set(0.015, r + 0.025, 0);
        stem.rotation.z = 0.28;
        group.add(stem);
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.055, 7, 5), leafMat);
        leaf.scale.set(1.35, 0.22, 0.7);
        leaf.position.set(0.085, r + 0.055, 0);
        leaf.rotation.z = 0.45;
        group.add(leaf);
      } else {
        const body = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), bodyMat);
        body.scale.set(1, 1.12, 1);
        group.add(body);
        for (const [ox, oy, oz] of [[-0.052, -0.03, 0.02], [0.052, 0.005, -0.02]]) {
          const knob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), bodyMat);
          knob.position.set(ox, oy, oz);
          group.add(knob);
        }
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.055, 7, 5), leafMat);
        cap.scale.set(1.15, 0.28, 1.15);
        cap.position.y = 0.095;
        group.add(cap);
      }
      group.traverse((o) => {
        o.raycast = () => {};
      });
      poolGroup.add(group);
      pool.push({ kind, group, bodyMat });
    };
    for (let i = 0; i < 3; i++) makeItem('apple');
    for (let i = 0; i < 2; i++) makeItem('berry');

    return {
      base: { x: bx, z: bz },
      center: { x: bx + cx, y: waterY, z: bz + cz },
      crate: { x: bx - 2.9, y: 1.0, z: bz + 2.9 },
      cauldron: { x: bx + 3.6, y: 1.45, z: bz + 2.3 },
      water,
      waterBaseY: waterY,
      agitator,
      agitatorRestY,
      foam,
      foamMat,
      bubbles,
      rings,
      splashes,
      pool,
    };
  }

  // ============================================================
  // МАНУФАКТУРА: мойка, котёл, сито, сушилки, нарезка
  // ============================================================
  room('manufacture', 'Мануфактура', specs.manufacture, (g, station) => {
    // корыто мойки с водой, мешалкой и пулом плодов
    washFx = buildWash(g);
    station('wash', 2.8, 1.5, 2.8, -4.6, 0.8, 2.2);
    // ящик яблок рядом с мойкой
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
    const fire = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 0.95, 14),
      createFireShader({ colorInner: '#ffe58a', colorOuter: '#ff5a12', intensity: 1.1 }),
    );
    fire.position.set(3.6, 0.9, 2.3);
    fire.userData.fireKind = 'stove';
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
    knife.userData.baseX = 4.6;
    knife.userData.baseZ = -2.8;
    fx.knife = knife;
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
    // жернова: нижний камень неподвижен, верхний вращается при помоле
    cyl(g, 1.7, 1.8, 0.7, 1.2, 0.35, -2.0, stone, 20);
    const millTopStone = new THREE.Group();
    millTopStone.position.set(1.2, 0.95, -2.0);
    const topDisc = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.5, 0.55, 24), mat('#cfc6b8'));
    topDisc.castShadow = true;
    topDisc.receiveShadow = true;
    millTopStone.add(topDisc);
    for (const rot of [0, Math.PI / 2]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.06, 0.16), mat('#b3a795'));
      bar.position.y = 0.3;
      bar.rotation.y = rot;
      millTopStone.add(bar);
    }
    g.add(millTopStone);
    fx.millTopStone = millTopStone;
    box(g, 0.22, 1.6, 0.22, 1.2, 1.8, -2.0, darkWood);
    box(g, 2.2, 0.18, 0.18, 2.2, 1.9, -2.0, darkWood);
    station('stones', 3.5, 1.8, 3.4, 1.2, 0.95, -2.0);
    // наклонный жёлоб от бункера к жерновам
    const chute = box(g, 3.6, 0.16, 0.55, -1.1, 1.55, -2.1, wood);
    chute.rotation.z = -0.2;
    // поток зерна из бункера во время помола (частицы-шейдер)
    const grainMat = createGrainMaterial({ color: '#f3d27a', top: 1.7, length: 0.85, speed: 0.85, size: 60 });
    const grainPoints = new THREE.Points(createGrainGeometry(-3.2, -2.2, 64), grainMat);
    grainPoints.name = 'mill-grain';
    grainPoints.visible = false;
    grainPoints.raycast = () => {};
    g.add(grainPoints);
    fx.millGrain = { points: grainPoints, mat: grainMat };
    // мука у жерновов
    const flourPile = new THREE.Mesh(new THREE.ConeGeometry(0.9, 0.35, 12), mat('#fbf6ea'));
    flourPile.position.set(2.9, 0.17, -1.6);
    flourPile.scale.setScalar(0.4);
    g.add(flourPile);
    fx.flourPile = flourPile;
    // висящее сито
    box(g, 4.6, 0.18, 0.18, 2.6, 3.5, 1.6, darkWood);
    const sieve = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.16, 16), wood);
    sieve.position.set(2.6, 3.0, 1.6);
    g.add(sieve);
    fx.millSieve = sieve;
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
    const millGear = new THREE.Group();
    millGear.position.set(4.6, 1.8, 0.2);
    const gearRim = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.16, 8, 20), wood);
    gearRim.castShadow = true;
    millGear.add(gearRim);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.12), wood);
      tooth.position.set(Math.cos(a) * 0.75, Math.sin(a) * 0.75, 0);
      tooth.rotation.z = a;
      millGear.add(tooth);
    }
    g.add(millGear);
    fx.millGear = millGear;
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
    // огонь в устье — процедурный шейдер
    const fire = new THREE.Mesh(
      new THREE.ConeGeometry(0.5, 1.0, 14),
      createFireShader({ colorInner: '#ffe79a', colorOuter: '#ff4e0a', intensity: 1.2 }),
    );
    fire.position.set(2.4, 0.95, -1.02);
    fire.userData.fireKind = 'oven';
    g.add(fire);
    fx.fires.push(fire);
    // марево над устьем печи (видно во время выпечки)
    const ovenHeat = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.7), createHeatHazeShader());
    ovenHeat.position.set(2.4, 1.55, -0.98);
    ovenHeat.raycast = () => {};
    g.add(ovenHeat);
    fx.ovenHeat = { mesh: ovenHeat, mat: ovenHeat.material as THREE.ShaderMaterial };
    // хлебы внутри устья — проявляются при выпечке
    const ovenLoaves = new THREE.Group();
    ovenLoaves.position.set(2.4, 0.62, -0.96);
    ovenLoaves.visible = false;
    for (let i = 0; i < 3; i++) {
      const loaf = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.24, 4, 8), mat('#d99a4e'));
      loaf.rotation.z = Math.PI / 2;
      loaf.position.set(-0.36 + i * 0.36, 0, 0);
      ovenLoaves.add(loaf);
    }
    g.add(ovenLoaves);
    fx.ovenLoaves = ovenLoaves;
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

  if (washFx) fx.wash = washFx;
  return { map: interiors, fx };
}
