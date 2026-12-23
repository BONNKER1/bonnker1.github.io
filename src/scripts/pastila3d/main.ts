import * as THREE from 'three';
import {
  createGameState,
  HUD_RESOURCES,
  addResource,
  collectWaterAction,
  sellGoods,
  sellValue,
  buyUpgrade,
  isNight,
  markWin,
  maxWater,
  UPGRADES,
  type ResourceKey,
} from './game-core';
import { buildInteriors, type WashFx, type WashPoolItem } from './interiors';
import {
  createFactoryState,
  createMillState,
  createBakeryState,
  stationHint,
  stationAction,
  tickCycles,
  millProgress,
  bakeryProgress,
} from './cycles';
import { buildGarden, type WorldHandler, type WorldRegister, type WorldResult } from './garden';
import { buildCustomers } from './customers';
import { buildDayNight } from './daynight';
import { buildCat } from './cat';
import { buildAmbient } from './ambient';
import { buildWeather } from './weather';
import { createAudio } from './audio';
import { createWaterShader } from './shaders';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { drawPostcard, downloadPostcard, shareResult, type PostcardStats } from './postcard';

type Collider = { minX: number; maxX: number; minZ: number; maxZ: number; name: string };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function circleHits(x: number, z: number, r: number, c: Collider) {
  const cx = clamp(x, c.minX, c.maxX);
  const cz = clamp(z, c.minZ, c.maxZ);
  const dx = x - cx;
  const dz = z - cz;
  return dx * dx + dz * dz < r * r;
}

export function initPastila3D() {
  const host = document.getElementById('game3d');
  const canvas = document.getElementById('game3d-canvas') as HTMLCanvasElement | null;
  const startBtn = document.getElementById('game3d-start') as HTMLButtonElement | null;
  const photoBtn = document.getElementById('game3d-photo') as HTMLButtonElement | null;
  const pauseBtn = document.getElementById('game3d-pause') as HTMLButtonElement | null;
  const shareBtn = document.getElementById('game3d-share') as HTMLButtonElement | null;
  const muteBtn = document.getElementById('game3d-mute') as HTMLButtonElement | null;
  const hintEl = document.getElementById('game3d-hint');
  if (!host || !canvas) return;

  const state = createGameState();
  const factoryCycle = createFactoryState();
  const millCycle = createMillState();
  const bakeryCycle = createBakeryState();
  const dayPhaseRef = { value: 0.17 };
  let shopOpen = false;
  const worldHandlers = new Map<string, WorldHandler>();
  const registerWorld: WorldRegister = (id, handler) => {
    if (handler) worldHandlers.set(id, handler);
    else worldHandlers.delete(id);
  };
  const hudEl = document.getElementById('game3d-hud');

  function updateHud() {
    if (!hudEl) return;
    for (const chip of hudEl.querySelectorAll<HTMLElement>('.game3d-chip')) {
      const key = chip.dataset.key as ResourceKey | undefined;
      const val = chip.querySelector('.val');
      if (key && val) val.textContent = String(Math.round(state[key]));
    }
  }

  function buildHud() {
    if (!hudEl) return;
    hudEl.innerHTML = '';
    for (const r of HUD_RESOURCES) {
      const chip = document.createElement('span');
      chip.className = 'game3d-chip';
      chip.dataset.key = r.key;
      chip.title = r.label;
      const icon = document.createElement('span');
      icon.className = 'ico';
      icon.textContent = r.icon;
      const val = document.createElement('span');
      val.className = 'val';
      val.textContent = '0';
      chip.append(icon, val);
      hudEl.append(chip);
    }
    updateHud();
  }
  buildHud();

  canvas.setAttribute('tabindex', '0');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#bfe3f2');
  scene.fog = new THREE.Fog('#bfe3f2', 55, 165);

  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 320);
  camera.rotation.order = 'YXZ';

  // --- свет ---
  const hemi = new THREE.HemisphereLight('#eaf6ff', '#6b7a3a', 0.85);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff2d6', 1.7);
  sun.position.set(-34, 48, 26);
  sun.castShadow = true;
  // M6-03: тени только рядом с игроком — узкая камера тени, солнце следует за игроком
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -34;
  sun.shadow.camera.right = 34;
  sun.shadow.camera.top = 34;
  sun.shadow.camera.bottom = -34;
  sun.shadow.camera.far = 120;
  sun.shadow.bias = -0.0004;
  scene.add(sun);
  scene.add(sun.target);

  const dayNight = buildDayNight(scene, hemi, sun, dayPhaseRef);

  // --- земля и площадь ---
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(260, 260),
    new THREE.MeshStandardMaterial({ color: '#7fae4e' }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const plaza = new THREE.Mesh(
    new THREE.CircleGeometry(24, 48),
    new THREE.MeshStandardMaterial({ color: '#c9a171' }),
  );
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.02;
  plaza.receiveShadow = true;
  scene.add(plaza);

  const pathMat = new THREE.MeshStandardMaterial({ color: '#b98a58' });
  const path = new THREE.Mesh(new THREE.PlaneGeometry(7, 100), pathMat);
  path.rotation.x = -Math.PI / 2;
  path.position.set(0, 0.03, 30);
  path.receiveShadow = true;
  scene.add(path);

  const colliders: Collider[] = [];

  const woodMat = new THREE.MeshStandardMaterial({ color: '#a9764a' });
  const darkWood = new THREE.MeshStandardMaterial({ color: '#6d4c41' });

  function addCollider(x: number, z: number, w: number, d: number, name: string) {
    colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, name });
  }

  function gableRoof(w: number, d: number, h: number, color: string) {
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2, 0);
    shape.lineTo(w / 2, 0);
    shape.lineTo(0, h);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
    geo.translate(0, 0, -d / 2);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, flatShading: true }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  // Здания — просторные открытые мастерские: фасада с дверями нет,
  // с улицы видно всё внутри, а заходишь и выходишь просто шагом, без переходов.
  const FRONT_PIER = 1.4;
  const FASCIA = 1.3;
  const SIZES = {
    manufacture: { x: -28, z: -22, w: 22, d: 14, wallH: 5.8, roofH: 4.2, wallColor: '#f3e3c6', roofColor: '#8e3b2e' },
    mill: { x: 0, z: -26, w: 18, d: 12, wallH: 5.8, roofH: 4.4, wallColor: '#efe9dc', roofColor: '#4f5c3a' },
    bakery: { x: 27, z: -22, w: 18, d: 12, wallH: 5.2, roofH: 4.0, wallColor: '#ffe3b8', roofColor: '#7c3b24' },
  } as const;

  // общий контейнер статичных построек и ярмарки — батчим вместе ради меньшего числа draw calls
  const decorGroup = new THREE.Group();
  scene.add(decorGroup);

  function addBuilding(def: (typeof SIZES)[keyof typeof SIZES], name: string) {
    const { x, z, w, d, wallH, roofH, wallColor, roofColor } = def;
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const t = 0.5;
    const wallMat = new THREE.MeshStandardMaterial({ color: wallColor });
    const addWall = (bw: number, bh: number, bd: number, px: number, py: number, pz: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), wallMat);
      m.position.set(px, py, pz);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    };

    // задняя и боковые стены; фасад — только угловые простенки и верхняя балка с вывеской
    addWall(w, wallH, t, 0, wallH / 2, -d / 2 + t / 2);
    addWall(t, wallH, d, -w / 2 + t / 2, wallH / 2, 0);
    addWall(t, wallH, d, w / 2 - t / 2, wallH / 2, 0);
    const openW = w - FRONT_PIER * 2;
    const openH = wallH - FASCIA;
    addWall(FRONT_PIER, wallH, t, -(w / 2 - FRONT_PIER / 2), wallH / 2, d / 2 - t / 2);
    addWall(FRONT_PIER, wallH, t, w / 2 - FRONT_PIER / 2, wallH / 2, d / 2 - t / 2);
    addWall(openW, FASCIA, t, 0, openH + FASCIA / 2, d / 2 - t / 2);

    const roof = gableRoof(w + 1.2, d + 1.2, roofH, roofColor);
    roof.position.y = wallH;
    group.add(roof);

    // деревянные столбы по краям широкого открытого фасада и каменный порог
    for (const ox of [-(openW / 2 + 0.18), openW / 2 + 0.18]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.36, openH, 0.34), woodMat);
      post.position.set(ox, openH / 2, d / 2 + 0.08);
      post.castShadow = true;
      group.add(post);
    }
    const threshold = new THREE.Mesh(new THREE.BoxGeometry(openW, 0.1, 0.6), new THREE.MeshStandardMaterial({ color: '#9a9082' }));
    threshold.position.set(0, 0.05, d / 2 + 0.2);
    threshold.receiveShadow = true;
    group.add(threshold);

    decorGroup.add(group);
    // коллайдеры только по стенам: широкий фасад полностью открыт для входа
    addCollider(x, z - d / 2 + t / 2, w, t, name + '-back');
    addCollider(x - w / 2 + t / 2, z, t, d, name + '-left');
    addCollider(x + w / 2 - t / 2, z, t, d, name + '-right');
    addCollider(x - (w / 2 - FRONT_PIER / 2), z + d / 2 - t / 2, FRONT_PIER, t, name + '-front-left');
    addCollider(x + (w / 2 - FRONT_PIER / 2), z + d / 2 - t / 2, FRONT_PIER, t, name + '-front-right');
    return group;
  }

  // --- здания двора ---
  const manufacture = addBuilding(SIZES.manufacture, 'manufacture');
  const mill = addBuilding(SIZES.mill, 'mill');
  const bakery = addBuilding(SIZES.bakery, 'bakery');

  // --- интерьеры стоят прямо внутри зданий: никаких телепортов и затемнений ---
  const { map: interiors, fx } = buildInteriors(scene, {
    manufacture: { x: SIZES.manufacture.x, z: SIZES.manufacture.z, w: SIZES.manufacture.w, d: SIZES.manufacture.d, h: SIZES.manufacture.wallH, outside: { x: -28, z: -13 } },
    mill: { x: SIZES.mill.x, z: SIZES.mill.z, w: SIZES.mill.w, d: SIZES.mill.d, h: SIZES.mill.wallH, outside: { x: 0, z: -18.5 } },
    bakery: { x: SIZES.bakery.x, z: SIZES.bakery.z, w: SIZES.bakery.w, d: SIZES.bakery.d, h: SIZES.bakery.wallH, outside: { x: 27, z: -13 } },
  });
  let insideId: string | null = null;

  // вывески на фасадах
  function addSign(parent: THREE.Group, text: string, color: string, y: number, depth: number) {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 64;
    const g = cv.getContext('2d');
    if (g) {
      g.fillStyle = color;
      g.fillRect(0, 0, 256, 64);
      g.strokeStyle = '#e2c675';
      g.lineWidth = 4;
      g.strokeRect(5, 5, 246, 54);
      g.fillStyle = '#fff3d6';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      let fs = 27;
      g.font = `bold ${fs}px Georgia, serif`;
      while (fs > 12 && g.measureText(text).width > 232) {
        fs -= 1;
        g.font = `bold ${fs}px Georgia, serif`;
      }
      g.fillText(text, 128, 34);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 1.3),
      new THREE.MeshBasicMaterial({ map: tex }),
    );
    sign.position.set(0, y, depth + 0.1);
    parent.add(sign);
  }
  addSign(manufacture, 'МАНУФАКТУРА', '#1f5b3c', SIZES.manufacture.wallH - FASCIA / 2, SIZES.manufacture.d / 2);
  addSign(mill, 'МУКОМОЛЬНЯ', '#1f5b3c', SIZES.mill.wallH - FASCIA / 2, SIZES.mill.d / 2);
  addSign(bakery, 'ПЕКАРНЯ', '#1f5b3c', SIZES.bakery.wallH - FASCIA / 2, SIZES.bakery.d / 2);

  // --- водяное колесо мукомольни ---
  const wheel = new THREE.Group();
  wheel.position.set(10.6, 3.1, -26);
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#6d4c41' });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(3.1, 0.18, 8, 28), wheelMat);
  rim.castShadow = true;
  wheel.add(rim);
  const rim2 = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.14, 8, 24), wheelMat);
  rim2.castShadow = true;
  wheel.add(rim2);
  for (let i = 0; i < 8; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.1, 0.16), wheelMat);
    spoke.position.set(0, 1.55, 0);
    spoke.rotation.z = (i * Math.PI) / 4;
    spoke.castShadow = true;
    wheel.add(spoke);
    const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 0.9), woodMat);
    const a = (i * Math.PI) / 4;
    paddle.position.set(Math.cos(a) * 3.0, Math.sin(a) * 3.0, 0);
    paddle.rotation.z = a;
    wheel.add(paddle);
  }
  wheel.rotation.y = Math.PI / 2;
  scene.add(wheel);

  // река за мельницей — анимированный водный шейдер (рябь, блики, туман)
  const riverWaterMat = createWaterShader({ colorA: '#83cbe6', colorB: '#357a9f', fog: scene.fog as THREE.Fog });
  const river = new THREE.Mesh(new THREE.PlaneGeometry(180, 14, 100, 10), riverWaterMat);
  river.rotation.x = -Math.PI / 2;
  river.position.set(0, 0.05, -39);
  river.receiveShadow = false;
  scene.add(river);

  // --- колодец ---
  const well = new THREE.Group();
  well.position.set(-13, 0, 8);
  const wellBase = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.9, 1.5, 10), new THREE.MeshStandardMaterial({ color: '#9a9082' }));
  wellBase.position.y = 0.75;
  wellBase.castShadow = true;
  wellBase.receiveShadow = true;
  well.add(wellBase);
  const wellRoof = gableRoof(4, 2.4, 1.4, '#8e3b2e');
  wellRoof.position.y = 3.6;
  well.add(wellRoof);
  for (const ox of [-1.5, 1.5]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.6, 0.22), woodMat);
    post.position.set(ox, 2.2, 0);
    well.add(post);
  }
  decorGroup.add(well);
  well.userData.interact = 'Колодец';
  well.userData.world = 'well';
  registerWorld('well', {
    hint: () => 'Набрать воды (' + state.water + '/' + maxWater(state) + ')',
    act: () => {
      const r = collectWaterAction(state);
      return { ok: r.ok, message: r.message };
    },
  });
  addCollider(-13, 8, 4, 4, 'well');

  // --- ярмарочные прилавки ---
  const interactHitMat = new THREE.MeshBasicMaterial({ visible: false });
  function addStall(x: number, z: number, awning: string) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(6, 1.1, 2.4), woodMat);
    counter.position.y = 0.55;
    counter.castShadow = true;
    counter.receiveShadow = true;
    g.add(counter);
    for (const ox of [-2.6, 2.6]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.4, 0.18), darkWood);
      post.position.set(ox, 1.7, -0.9);
      g.add(post);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.18, 3.0), new THREE.MeshStandardMaterial({ color: awning }));
    top.position.set(0, 3.4, 0);
    top.castShadow = true;
    g.add(top);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(6.6, 3.4, 3.0), interactHitMat);
    hit.position.y = 1.7;
    hit.userData.world = 'market';
    hit.userData.interact = 'Ярмарка';
    g.add(hit);
    g.userData.interact = 'Ярмарка';
    g.userData.world = 'market';
    decorGroup.add(g);
    addCollider(x, z, 6.6, 2.6, 'stall');
  }
  addStall(-8, 16, '#1f5b3c');
  addStall(0, 16, '#d9a54a');
  addStall(8, 16, '#f0d18a');

  registerWorld('market', {
    hint: () => {
      const total = sellValue(state, state.upgrades.scales ? 1.2 : 1, isNight(dayPhaseRef.value));
      return total > 0 ? 'Продать товар на ярмарке (' + total + ' ₽)' : 'Ярмарка: нечего продавать';
    },
    act: () => {
      const r = sellGoods(state, isNight(dayPhaseRef.value));
      if (r.ok) checkWin();
      return { ok: r.ok, message: r.message };
    },
  });

  // --- покупатели у прилавков ---
  const customers = buildCustomers(scene, registerWorld, state);

  // --- лавка улучшений ---
  const shop = new THREE.Group();
  shop.position.set(14, 0, 8);
  const shopCounter = new THREE.Mesh(new THREE.BoxGeometry(5, 1.1, 2), woodMat);
  shopCounter.position.y = 0.55;
  shopCounter.castShadow = true;
  shopCounter.receiveShadow = true;
  shop.add(shopCounter);
  for (const ox of [-2.2, 2.2]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3.2, 0.2), darkWood);
    post.position.set(ox, 1.6, -0.8);
    shop.add(post);
  }
  const shopTop = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.2, 2.8), new THREE.MeshStandardMaterial({ color: '#d9a54a' }));
  shopTop.position.set(0, 3.2, 0);
  shopTop.castShadow = true;
  shop.add(shopTop);
  addSign(shop, 'ЛАВКА УЛУЧШЕНИЙ', '#1f5b3c', 3.0, 1.02);
  const shopHit = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.2, 2.8), interactHitMat);
  shopHit.position.y = 1.6;
  shopHit.userData.world = 'shop';
  shopHit.userData.interact = 'Лавка улучшений';
  shop.add(shopHit);
  shop.userData.interact = 'Лавка улучшений';
  shop.userData.world = 'shop';
  decorGroup.add(shop);
  addCollider(14, 8, 5.6, 2.6, 'shop');
  registerWorld('shop', {
    hint: () => 'Лавка улучшений — купить улучшения',
    act: () => {
      openShop();
      return { ok: true, message: '' };
    },
  });

  // --- указатель ---
  const signpost = new THREE.Group();
  signpost.position.set(-7, 0, 10);
  const signPost = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.2, 0.3), darkWood);
  signPost.position.y = 1.6;
  signPost.castShadow = true;
  signpost.add(signPost);
  const board = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.85, 0.16), woodMat);
  board.position.set(1.25, 2.6, 0);
  signpost.add(board);
  const scv = document.createElement('canvas');
  scv.width = 256;
  scv.height = 80;
  const sg2 = scv.getContext('2d');
  if (sg2) {
    sg2.fillStyle = '#a9764a';
    sg2.fillRect(0, 0, 256, 80);
    sg2.fillStyle = '#3e2412';
    sg2.font = 'bold 30px Georgia, serif';
    sg2.textAlign = 'center';
    sg2.textBaseline = 'middle';
    sg2.fillText('ЯРМАРКА →', 128, 42);
  }
  const stex = new THREE.CanvasTexture(scv);
  stex.colorSpace = THREE.SRGBColorSpace;
  const slabel = new THREE.Mesh(new THREE.PlaneGeometry(2.55, 0.78), new THREE.MeshBasicMaterial({ map: stex }));
  slabel.position.set(1.25, 2.6, 0.09);
  signpost.add(slabel);
  decorGroup.add(signpost);

  // --- сад, земляника, пшеница (интерактивные) ---
  const garden = buildGarden(scene, addCollider, registerWorld, state);
  const cat = buildCat(scene, registerWorld, state, garden.catTakeApple, (x, z) => colliders.some((c) => circleHits(x, z, 0.4, c)));
  const ambient = buildAmbient(scene);
  const weather = buildWeather(scene);
  const m4 = new THREE.Matrix4();

  // --- трава и цветы ---
  let seed = 1729;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tuftGeo = new THREE.ConeGeometry(0.24, 0.34, 5);
  const tuftMat = new THREE.MeshStandardMaterial({ color: '#5f9142' });
  const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, 260);
  const flowerGeo = new THREE.SphereGeometry(0.12, 6, 4);
  const flowerMats = ['#f2d06b', '#f08fb0', '#fbf6ea'].map(c => new THREE.MeshStandardMaterial({ color: c }));
  const flowers = flowerMats.map(m => new THREE.InstancedMesh(flowerGeo, m, 40));
  const flowerCount = [0, 0, 0];
  let tcount = 0;
  let guard = 0;
  while ((tcount < 260 || flowerCount.some(n => n < 40)) && guard++ < 5000) {
    const x = -72 + rnd() * 144;
    const z = -52 + rnd() * 112;
    if (Math.hypot(x, z) < 26) continue;
    if (z > -45 && z < -32) continue;
    if (colliders.some(c => x > c.minX - 1.2 && x < c.maxX + 1.2 && z > c.minZ - 1.2 && z < c.maxZ + 1.2)) continue;
    if (tcount < 260) {
      m4.makeTranslation(x, 0.17, z);
      tufts.setMatrixAt(tcount++, m4);
    } else {
      const fi = Math.floor(rnd() * 3);
      if (flowerCount[fi] < 40) {
        m4.makeTranslation(x, 0.5, z);
        flowers[fi].setMatrixAt(flowerCount[fi]++, m4);
      }
    }
  }
  tufts.count = tcount;
  tufts.castShadow = true;
  scene.add(tufts);
  for (let i = 0; i < 3; i++) {
    flowers[i].count = flowerCount[i];
    scene.add(flowers[i]);
  }

  // --- игрок ---
  const player = {
    x: 0,
    z: 12,
    y: 0,
    vy: 0,
    onGround: true,
    vx: 0,
    vz: 0,
    yaw: 0,
    pitch: -0.04,
    eye: 1.7,
    speed: 5.2,
    run: 8.6,
    bob: 0,
    stepDist: 0,
  };
  const radius = 0.55;

  const keys: Record<string, boolean> = {};
  let started = false;
  let paused = false;
  let soundMuted = false;
  let endingPending = false;
  const isTouch = window.matchMedia('(pointer: coarse)').matches;

  // --- качество графики: тени, DPR и частицы (M6-06). На тачфоне включаем «низкое» ---
  let quality: 'high' | 'low' = 'high';
  function applyQuality(q: 'high' | 'low') {
    quality = q;
    const low = q === 'low';
    renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !low;
    sun.castShadow = !low;
    renderer.shadowMap.needsUpdate = true;
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      const arr = Array.isArray(m) ? m : [m];
      for (const mm of arr) mm.needsUpdate = true;
    });
  }
  applyQuality(isTouch ? 'low' : 'high');
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyQ') return;
    applyQuality(quality === 'high' ? 'low' : 'high');
    showToast(quality === 'low' ? 'Качество: низкое (без теней)' : 'Качество: высокое');
  });

  // --- звук: синтезированный эмбиент, шаги и звуки станков (WebAudio, без файлов) ---
  const audio = createAudio();
  const audioDir = new THREE.Vector3();
  function initAudio() {
    audio.start();
  }
  function stepSound() {
    audio.sfx('step');
  }

  const setHint = (text: string) => {
    if (hintEl) hintEl.textContent = text;
  };

  function requestLock() {
    try {
      const res = canvas!.requestPointerLock() as unknown as Promise<void> | undefined;
      if (res && typeof res.catch === 'function') res.catch(() => {});
    } catch { /* ignore */ }
  }

  // --- кинематографичный пролёт камеры при входе (M9-03) ---
  const cinematic = {
    active: false,
    t: 0,
    dur: 2.8,
    from: new THREE.Vector3(),
    targetFrom: new THREE.Vector3(),
    targetTo: new THREE.Vector3(),
  };
  function beginCinematic() {
    cinematic.active = true;
    cinematic.t = 0;
    cinematic.from.set(player.x + 8, 22, player.z + 22);
    cinematic.targetFrom.set(0, 2, -14);
    const fx = -Math.sin(player.yaw);
    const fz = -Math.cos(player.yaw);
    cinematic.targetTo.set(player.x + fx * 12, player.eye + player.y - 1, player.z + fz * 12);
  }
  function endCinematic() {
    if (!cinematic.active) return;
    cinematic.active = false;
    camera.position.set(player.x, player.eye + player.y, player.z);
    camera.rotation.set(player.pitch, player.yaw, 0);
    if (!isTouch) requestLock();
  }
  function updateCinematic(dt: number) {
    cinematic.t += dt;
    const u = Math.min(1, cinematic.t / cinematic.dur);
    const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    camera.position.set(
      THREE.MathUtils.lerp(cinematic.from.x, player.x, e),
      THREE.MathUtils.lerp(cinematic.from.y, player.eye + player.y, e),
      THREE.MathUtils.lerp(cinematic.from.z, player.z, e),
    );
    camera.lookAt(
      THREE.MathUtils.lerp(cinematic.targetFrom.x, cinematic.targetTo.x, e),
      THREE.MathUtils.lerp(cinematic.targetFrom.y, cinematic.targetTo.y, e),
      THREE.MathUtils.lerp(cinematic.targetFrom.z, cinematic.targetTo.z, e),
    );
    if (u >= 1) endCinematic();
  }

  function startGame(withCinematic = false) {
    started = true;
    paused = false;
    startBtn?.classList.add('hidden');
    document.getElementById('game3d-intro')?.classList.add('hidden');
    photoBtn?.classList.remove('hidden');
    shareBtn?.classList.remove('hidden');
    muteBtn?.classList.remove('hidden');
    pauseBtn?.classList.add('show');
    if (pauseBtn) pauseBtn.textContent = '⏸';
    initAudio();
    setHint(isTouch ? 'Джойстик — слева, обзор — свайп справа' : 'WASD — идти, мышь — обзор, Shift — бег');
    nextEl?.removeAttribute('hidden');
    updateNextHint();
    if (!isTouch) requestLock();
    if (withCinematic) beginCinematic();
  }

  startBtn?.addEventListener('click', () => startGame(!started));

  // пауза (для тач-фасада; на десктопе кнопка скрыта)
  function setPaused(v: boolean) {
    paused = v;
    if (v) {
      startBtn?.classList.remove('hidden');
      if (startBtn) startBtn.textContent = 'Продолжить';
      if (pauseBtn) pauseBtn.textContent = '▶';
      setHint('Пауза — нажми «Продолжить»');
    } else {
      startBtn?.classList.add('hidden');
      if (pauseBtn) pauseBtn.textContent = '⏸';
    }
  }
  pauseBtn?.addEventListener('click', () => {
    if (!started) return;
    setPaused(!paused);
  });

  document.addEventListener('pointerlockchange', () => {
    if (shopOpen || state.showWin) return;
    if (document.pointerLockElement !== canvas && started && !isTouch) {
      setHint('Пауза — нажми «Продолжить», чтобы вернуться');
      startBtn?.classList.remove('hidden');
      if (startBtn) startBtn.textContent = 'Продолжить';
    }
  });
  canvas.addEventListener('click', () => {
    if (cinematic.active) { endCinematic(); return; }
    if (!started || shopOpen || state.showWin) return;
    if (!isTouch && document.pointerLockElement !== canvas) requestLock();
  });

  // --- клавиатура ---
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    const isE = e.code === 'KeyE' || k === 'e' || k === 'у';
    if (cinematic.active && (k === 'escape' || k === ' ' || k === 'enter')) {
      e.preventDefault();
      endCinematic();
      return;
    }
    if (state.showWin) {
      if (k === 'enter' || k === ' ' || k === 'escape') {
        e.preventDefault();
        if (!e.repeat) closeWin();
      }
      return;
    }
    if (shopOpen) {
      if (k === 'escape') closeShop();
      return;
    }
    keys[k] = true;
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (!e.repeat && isE) doInteract();
  });
  window.addEventListener('keyup', (e) => {
    keys[e.key.toLowerCase()] = false;
  });

  // --- мышь ---
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== canvas) return;
    player.yaw -= e.movementX * 0.0022;
    player.pitch = clamp(player.pitch - e.movementY * 0.0018, -1.25, 1.25);
  });

  // --- сенсор: джойстик слева, обзор справа ---
  const joy = { id: -1, sx: 0, sy: 0, dx: 0, dy: 0 };
  const look = { id: -1, x: 0, y: 0 };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    if (!started) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    if (px < rect.width * 0.45 && joy.id === -1) {
      joy.id = e.pointerId;
      joy.sx = e.clientX;
      joy.sy = e.clientY;
      joy.dx = 0;
      joy.dy = 0;
    } else if (look.id === -1) {
      look.id = e.pointerId;
      look.x = e.clientX;
      look.y = e.clientY;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'touch') return;
    if (e.pointerId === joy.id) {
      joy.dx = clamp((e.clientX - joy.sx) / 60, -1, 1);
      joy.dy = clamp((e.clientY - joy.sy) / 60, -1, 1);
    } else if (e.pointerId === look.id) {
      player.yaw -= (e.clientX - look.x) * 0.006;
      player.pitch = clamp(player.pitch - (e.clientY - look.y) * 0.004, -1.25, 1.25);
      look.x = e.clientX;
      look.y = e.clientY;
    }
  });
  const endPointer = (e: PointerEvent) => {
    if (e.pointerId === joy.id) { joy.id = -1; joy.dx = 0; joy.dy = 0; }
    if (e.pointerId === look.id) look.id = -1;
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  // --- взаимодействие: прицел, подсказка, кнопка действия ---
  const raycaster = new THREE.Raycaster();
  const screenCenter = new THREE.Vector2(0, 0);
  const promptEl = document.getElementById('game3d-prompt');
  const toastEl = document.getElementById('game3d-toast');
  const actionBtn = document.getElementById('game3d-action');
  const nextEl = document.getElementById('game3d-next');
  let prompt = '';
  let promptStation: string | null = null;
  let promptWorld: string | null = null;
  let toastTimer = 0;
  let nextText = '';
  function nextStepText(): string {
    const f = factoryCycle.stage;
    const m = millCycle.stage;
    const b = bakeryCycle.stage;
    if (f === 'washed') return 'Свари пастилу в котле';
    if (f === 'steamed') return 'Протри массу через сито';
    if (f === 'pureed') return 'Разложи пастилу сушиться';
    if (f === 'dried') return 'Нарежь пастилу ножом';
    if (f === 'cutting') return 'Продолжай нарезать пастилу';
    if (f === 'washing' || f === 'steaming' || f === 'drying') return 'Идёт производство — подожди';
    if (b === 'kneaded') return 'Поставь тесто в печь';
    if (b === 'baked') return 'Забери хлеб с полки';
    if (m === 'ground' || m === 'sifting') return 'Просей муку через сито';
    if (m === 'sifted') return 'Наполни мешок мукой';
    if (state.pastila > 0 || state.berryPastila > 0 || state.bread > 0) return 'Продай товар на ярмарке';
    if (state.flour >= 2) return 'Замеси тесто в пекарне';
    if (state.wheat >= 2) return 'Смели зерно в мукомольне';
    if (state.apples >= 3 || (state.apples >= 2 && state.berries >= 2)) return 'Помой плоды в мануфактуре';
    return 'Собери яблоки в саду';
  }
  function updateNextHint() {
    if (!nextEl) return;
    const text = nextStepText();
    if (text !== nextText) {
      nextText = text;
      nextEl.textContent = text;
    }
  }

  // маркер подсветки объекта под прицелом
  const focusRing = new THREE.Mesh(
    new THREE.RingGeometry(0.09, 0.13, 24),
    new THREE.MeshBasicMaterial({ color: '#ffe08a', transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide }),
  );
  focusRing.visible = false;
  focusRing.renderOrder = 10;
  focusRing.raycast = () => {};
  scene.add(focusRing);

  function showToast(text: string) {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.classList.add('show');
    toastTimer = 2.2;
  }

  // игрок внутри здания, только если физически стоит под крышей
  function insideAt(x: number, z: number): string | null {
    for (const it of interiors.values()) {
      if (Math.abs(x - it.base.x) < it.w / 2 - 0.8 && Math.abs(z - it.base.z) < it.d / 2 - 0.8) return it.id;
    }
    return null;
  }

  // отладочные хуки для QA: в самой игре никаких телепортов и переходов нет
  function enterInterior(id: string) {
    const it = interiors.get(id);
    if (!it) return;
    player.x = it.entry.x;
    player.z = it.entry.z;
    player.yaw = 0;
    player.pitch = 0;
    player.vx = 0;
    player.vz = 0;
    insideId = insideAt(player.x, player.z);
  }

  function exitInterior() {
    const it = insideId ? interiors.get(insideId) : null;
    if (!it) return;
    player.x = it.outside.x;
    player.z = it.outside.z;
    player.yaw = Math.PI;
    player.pitch = 0;
    player.vx = 0;
    player.vz = 0;
    insideId = insideAt(player.x, player.z);
  }

  function useStation(id: string) {
    const result = stationAction(id, factoryCycle, millCycle, bakeryCycle, state);
    if (result.ok) {
      const p = stationWorldPos(id);
      if (p) audio.sfx('ok', p);
      else audio.sfx('ok');
    }
    if (result.ok || result.message) showToast(result.message);
    updateHud();
    return result;
  }

  function useWorld(id: string): WorldResult {
    const handler = worldHandlers.get(id);
    if (!handler) return { ok: false, message: '' };
    const result = handler.act();
    updateHud();
    if (result.ok) { audio.sfx('coin'); checkWin(); }
    if (result.message && !state.showWin) showToast(result.message);
    return result;
  }

  function updateInteraction() {
    raycaster.setFromCamera(screenCenter, camera);
    const hits = raycaster.intersectObjects(scene.children, true);
    let found = '';
    let station: string | null = null;
    let world: string | null = null;
    let hitPoint: THREE.Vector3 | null = null;
    outer: for (const h of hits) {
      if (h.distance > 6) break;
      let o: THREE.Object3D | null = h.object;
      while (o) {
        const ud = o.userData;
        if (ud) {
          if (typeof ud.world === 'string') {
            const wh = worldHandlers.get(ud.world);
            const text = wh ? wh.hint() : '';
            if (text) {
              world = ud.world;
              found = text;
              hitPoint = h.point;
              break outer;
            }
            break;
          }
          if (typeof ud.station === 'string') {
            station = ud.station;
            found = stationHint(station, factoryCycle, millCycle, bakeryCycle, state) || String(ud.interact || '');
            hitPoint = h.point;
            break outer;
          }
        }
        o = o.parent;
      }
    }
    prompt = found;
    promptStation = station;
    promptWorld = world;
    if (promptEl) {
      promptEl.textContent = found ? '[E] ' + found : '';
      promptEl.classList.toggle('show', !!found);
    }
    actionBtn?.classList.toggle('show', !!found);
    if (focusRing && hitPoint && found) {
      focusRing.visible = true;
      focusRing.position.copy(hitPoint);
      focusRing.lookAt(camera.position);
      const s = 1 + Math.sin(performance.now() * 0.006) * 0.12;
      focusRing.scale.setScalar(s);
    } else if (focusRing) {
      focusRing.visible = false;
    }
  }

  function doInteract() {
    if (!prompt || shopOpen || state.showWin) return;
    if (promptWorld) { useWorld(promptWorld); return; }
    if (promptStation) { useStation(promptStation); return; }
    showToast(prompt + ': скоро откроется');
  }

  actionBtn?.addEventListener('click', doInteract);

  // --- лавка улучшений и экран победы ---
  const shopEl = document.getElementById('game3d-shop');
  const shopListEl = document.getElementById('game3d-shop-list');
  const shopMsgEl = document.getElementById('game3d-shop-msg');
  const shopCloseBtn = document.getElementById('game3d-shop-close');

  const winEl = document.getElementById('game3d-win');
  const winStatsEl = document.getElementById('game3d-win-stats');
  const winMsgEl = document.getElementById('game3d-win-msg');
  const winContinueBtn = document.getElementById('game3d-win-continue');
  const winDownloadBtn = document.getElementById('game3d-win-download');
  const winShareBtn = document.getElementById('game3d-win-share');
  const postcardCanvas = document.getElementById('game3d-postcard-preview') as HTMLCanvasElement | null;
  let postcardReady: Promise<boolean> | null = null;

  function winStatsData(): PostcardStats {
    return {
      totalEarned: state.totalEarned,
      money: state.money,
      pastilaTotal: state.totalPastila + state.totalBerryPastila,
      berryPastila: state.totalBerryPastila,
      served: state.totalServed,
      apples: state.totalApples,
    };
  }

  function setWinMsg(text: string) {
    if (winMsgEl) winMsgEl.textContent = text;
  }

  function renderWinStats() {
    if (!winStatsEl) return;
    const rows: [string, string][] = [
      ['Заработано всего', Math.floor(state.totalEarned) + ' ₽'],
      ['В кошельке сейчас', Math.floor(state.money) + ' ₽'],
      ['Пастилы приготовлено', state.totalPastila + state.totalBerryPastila + ' шт.'],
      ['Ягодной пастилы', state.totalBerryPastila + ' шт.'],
      ['Покупателей обслужено', String(state.totalServed)],
      ['Яблок собрано', state.totalApples + ' шт.'],
    ];
    winStatsEl.textContent = '';
    for (const [label, value] of rows) {
      const row = document.createElement('div');
      row.className = 'game3d-win-row';
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      row.append(dt, dd);
      winStatsEl.append(row);
    }
  }

  function renderAchievements() {
    const el = document.getElementById('game3d-win-achievements');
    if (!el) return;
    const list: { ico: string; name: string; hint: string }[] = [];
    if (state.totalBerryPastila >= 3) list.push({ ico: '🍓', name: 'Ягодный магнат', hint: '3+ ягодной пастилы' });
    if (state.totalApples >= 25) list.push({ ico: '🌳', name: 'Садовод', hint: '25+ яблок собрано' });
    if (state.totalServed >= 5) list.push({ ico: '🤝', name: 'Любимец Белёва', hint: '5+ покупателей' });
    if (state.totalBread >= 4) list.push({ ico: '🍞', name: 'Хлебосол', hint: '4+ хлеба испечено' });
    if (state.totalPastila + state.totalBerryPastila >= 10) list.push({ ico: '🍬', name: 'Сладкий поток', hint: '10+ пастилы' });
    list.push({ ico: '🏅', name: 'Пастильный магнат', hint: '1000 ₽ заработано' });
    el.textContent = '';
    for (const m of list) {
      const span = document.createElement('span');
      span.className = 'game3d-win-medal';
      span.title = m.hint;
      const ico = document.createElement('span');
      ico.className = 'm-ico';
      ico.textContent = m.ico;
      const name = document.createElement('span');
      name.className = 'm-name';
      name.textContent = m.name;
      span.append(ico, name);
      el.append(span);
    }
  }

  function startPostcard(): Promise<boolean> {
    if (!postcardCanvas) return Promise.resolve(false);
    postcardCanvas.dataset.ready = '';
    postcardCanvas.dataset.qr = '';
    postcardReady = drawPostcard(postcardCanvas, winStatsData());
    return postcardReady;
  }

  // --- праздничный финал: конфетти поверх экрана победы ---
  let confettiCanvas: HTMLCanvasElement | null = null;
  let confettiRaf = 0;
  function ensureConfetti(): HTMLCanvasElement | null {
    if (!confettiCanvas) {
      confettiCanvas = document.createElement('canvas');
      const s = confettiCanvas.style;
      s.position = 'fixed';
      s.inset = '0';
      s.width = '100%';
      s.height = '100%';
      s.pointerEvents = 'none';
      s.zIndex = '9999';
      document.body.appendChild(confettiCanvas);
    }
    return confettiCanvas;
  }
  function celebrate() {
    const c = ensureConfetti();
    if (!c) return;
    c.width = window.innerWidth;
    c.height = window.innerHeight;
    const g = c.getContext('2d');
    if (!g) return;
    const colors = ['#f2d06b', '#e3a052', '#d94f45', '#4f8a3d', '#7fc6e8', '#f08fb0'];
    const parts = Array.from({ length: 160 }, () => ({
      x: Math.random() * c.width,
      y: -20 - Math.random() * c.height * 0.5,
      vx: (Math.random() - 0.5) * 120,
      vy: 120 + Math.random() * 180,
      w: 6 + Math.random() * 8,
      h: 8 + Math.random() * 10,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 8,
      color: colors[(Math.random() * colors.length) | 0],
    }));
    cancelAnimationFrame(confettiRaf);
    let last = performance.now();
    const t0 = last;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      g.clearRect(0, 0, c.width, c.height);
      for (const p of parts) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 220 * dt;
        p.rot += p.vr * dt;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.fillStyle = p.color;
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        g.restore();
      }
      if (now - t0 < 5000) confettiRaf = requestAnimationFrame(step);
      else g.clearRect(0, 0, c.width, c.height);
    };
    confettiRaf = requestAnimationFrame(step);
  }
  function stopCelebrate() {
    cancelAnimationFrame(confettiRaf);
    const c = confettiCanvas;
    if (c) {
      const g = c.getContext('2d');
      if (g) g.clearRect(0, 0, c.width, c.height);
    }
  }

  function checkWin() {
    if (state.showWin) return;
    if (!markWin(state)) return;
    for (const k in keys) keys[k] = false;
    player.vx = 0;
    player.vz = 0;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    promptEl?.classList.remove('show');
    actionBtn?.classList.remove('show');
    toastEl?.classList.remove('show');
    if (focusRing) focusRing.visible = false;
    prompt = '';
    promptWorld = null;
    promptStation = null;
    renderWinStats();
    renderAchievements();
    setWinMsg('Открытка с QR-кодом готова');
    if (winEl) winEl.hidden = false;
    setHint('Победа! Ты — Пастильный магнат');
    audio.sfx('win');
    celebrate();
    void startPostcard();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    winContinueBtn?.focus({ preventScroll: true });
    endingPending = true;
  }

  function closeWin() {
    if (!state.showWin) return;
    state.showWin = false;
    if (winEl) winEl.hidden = true;
    stopCelebrate();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setHint(isTouch ? 'Джойстик — слева, обзор — свайп справа, ✋ — действие' : 'WASD — идти, мышь — обзор, Shift — бег, E — действие');
    if (!isTouch) requestLock();
    // концовка: после победы реальный игрок получает короткий облёт двора
    if (endingPending) {
      endingPending = false;
      const ua = (navigator as unknown as { userActivation?: { isActive?: boolean } }).userActivation;
      if (ua?.isActive === true) beginCinematic();
    }
  }

  // --- фотомомент: скрыть HUD и сохранить чистый 3D-кадр (M9-04) ---
  function buildPhotoFrame(): string | null {
    if (!started || cinematic.active || !canvas) return null;
    const cv = canvas;
    const els: (HTMLElement | null)[] = [
      document.getElementById('game3d-hud'),
      document.querySelector('.game3d-top') as HTMLElement | null,
      document.getElementById('game3d-prompt'),
      document.getElementById('game3d-toast'),
      document.getElementById('game3d-action'),
      document.querySelector('.game3d-crosshair') as HTMLElement | null,
      photoBtn,
      shareBtn,
    ];
    for (const el of els) if (el) el.style.visibility = 'hidden';
    try {
      renderer.render(scene, camera);
      const frame = document.createElement('canvas');
      frame.width = cv.width;
      frame.height = cv.height;
      const g = frame.getContext('2d');
      if (!g) throw new Error('2d context');
      g.drawImage(cv, 0, 0);
      const pad = Math.round(frame.height * 0.02);
      const barH = Math.max(56, Math.round(frame.height * 0.12));
      const grad = g.createLinearGradient(0, frame.height - barH, 0, frame.height);
      grad.addColorStop(0, 'rgba(20,12,6,0)');
      grad.addColorStop(1, 'rgba(20,12,6,0.74)');
      g.fillStyle = grad;
      g.fillRect(0, frame.height - barH, frame.width, barH);
      g.textBaseline = 'middle';
      g.fillStyle = '#f2d27a';
      g.font = '700 ' + Math.round(frame.height * 0.045) + 'px Georgia, serif';
      g.textAlign = 'left';
      g.fillText('Белёвская пастила · 3D', pad * 2, frame.height - barH * 0.52);
      g.fillStyle = 'rgba(255,246,226,0.85)';
      g.font = '500 ' + Math.round(frame.height * 0.028) + "px 'Segoe UI', system-ui, sans-serif";
      g.textAlign = 'right';
      g.fillText(new Date().toLocaleDateString('ru-RU'), frame.width - pad * 2, frame.height - barH * 0.52);
      return frame.toDataURL('image/png');
    } catch {
      return null;
    } finally {
      for (const el of els) if (el) el.style.visibility = '';
    }
  }
  function downloadPhoto(url: string) {
    const a = document.createElement('a');
    a.href = url;
    a.download = 'belevskaya-pastila-3d.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  function takePhoto() {
    const url = buildPhotoFrame();
    if (!url) { showToast('Не удалось сделать фото'); return; }
    downloadPhoto(url);
    showToast('📷 Фото сохранено');
  }
  async function sharePhoto() {
    const url = buildPhotoFrame();
    if (!url) { showToast('Не удалось сделать фото'); return; }
    try {
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], 'belevskaya-pastila-3d.png', { type: 'image/png' });
      const nav = navigator as unknown as {
        canShare?: (data: { files?: File[] }) => boolean;
        share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>;
      };
      const ua = (navigator as unknown as { userActivation?: { isActive?: boolean } }).userActivation;
      if (nav.share && nav.canShare && nav.canShare({ files: [file] }) && ua?.isActive === true) {
        await nav.share({ files: [file], title: 'Белёвская пастила 3D', text: 'Моя пастильная мануфактура в Белёве!' });
        showToast('📤 Кадром поделились');
      } else {
        downloadPhoto(url);
        showToast('📷 Фото сохранено');
      }
    } catch (e) {
      if ((e as { name?: string })?.name !== 'AbortError') showToast('Не удалось поделиться');
    }
  }
  photoBtn?.addEventListener('click', takePhoto);
  shareBtn?.addEventListener('click', sharePhoto);
  muteBtn?.addEventListener('click', () => {
    soundMuted = !soundMuted;
    audio.setMuted(soundMuted);
    if (muteBtn) muteBtn.textContent = soundMuted ? '🔇' : '🔊';
  });

  winContinueBtn?.addEventListener('click', closeWin);
  winDownloadBtn?.addEventListener('click', async () => {
    if (!state.showWin || !postcardCanvas) return;
    await (postcardReady ?? startPostcard());
    const ok = await downloadPostcard(postcardCanvas);
    setWinMsg(ok ? 'Открытка сохранена — делись с друзьями!' : 'Не удалось скачать открытку — попробуй ещё раз');
  });
  winShareBtn?.addEventListener('click', async () => {
    if (!state.showWin) return;
    const msg = await shareResult(winStatsData());
    if (msg) setWinMsg(msg);
  });

  function renderShop() {
    if (!shopListEl) return;
    shopListEl.innerHTML = '';
    for (const u of UPGRADES) {
      const bought = state.upgrades[u.id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'game3d-upgrade' + (bought ? ' bought' : '') + (!bought && state.money < u.price ? ' locked' : '');
      btn.dataset.id = u.id;
      btn.disabled = bought;
      const ico = document.createElement('span');
      ico.className = 'u-icon';
      ico.textContent = u.icon;
      const body = document.createElement('span');
      body.className = 'u-body';
      const nm = document.createElement('span');
      nm.className = 'u-name';
      nm.textContent = u.name;
      const ds = document.createElement('span');
      ds.className = 'u-desc';
      ds.textContent = u.desc;
      body.append(nm, ds);
      const price = document.createElement('span');
      price.className = 'u-price';
      price.textContent = bought ? 'Куплено' : u.price + ' ₽';
      btn.append(ico, body, price);
      btn.addEventListener('click', () => {
        const res = buyUpgrade(state, u.id);
        if (shopMsgEl) shopMsgEl.textContent = res.message;
        if (res.ok) showToast(res.message);
        updateHud();
        renderShop();
      });
      shopListEl.append(btn);
    }
  }

  function openShop() {
    if (shopOpen || state.showWin) return;
    shopOpen = true;
    for (const k in keys) keys[k] = false;
    player.vx = 0;
    player.vz = 0;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    renderShop();
    if (shopMsgEl) shopMsgEl.textContent = 'Монеты: ' + Math.floor(state.money) + ' ₽';
    if (shopEl) shopEl.hidden = false;
    promptEl?.classList.remove('show');
    actionBtn?.classList.remove('show');
    if (focusRing) focusRing.visible = false;
    setHint('Лавка улучшений — выбери покупку');
  }

  function closeShop() {
    if (!shopOpen) return;
    shopOpen = false;
    if (shopEl) shopEl.hidden = true;
    setHint(isTouch ? 'Джойстик — слева, обзор — свайп справа, ✋ — действие' : 'WASD — идти, мышь — обзор, Shift — бег, E — действие');
    if (!isTouch) requestLock();
  }

  shopCloseBtn?.addEventListener('click', closeShop);

  // --- размер ---
  function resize() {
    const w = host!.clientWidth || 1280;
    const h = host!.clientHeight || 720;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  window.addEventListener('resize', resize);

  let lastTime = performance.now();

  function update(dt: number) {
    if (cinematic.active) { updateCinematic(dt); return; }
    if (paused) {
      camera.position.set(player.x, player.eye + player.y, player.z);
      camera.rotation.set(player.pitch, player.yaw, 0);
      return;
    }
    if (state.showWin) {
      player.vx = 0;
      player.vz = 0;
      camera.position.set(player.x, player.eye + player.y, player.z);
      camera.rotation.set(player.pitch, player.yaw, 0);
      return;
    }
    if (shopOpen) {
      player.vx = 0;
      player.vz = 0;
      prompt = '';
      promptStation = null;
      promptWorld = null;
      camera.position.set(player.x, player.eye + player.y, player.z);
      camera.rotation.set(player.pitch, player.yaw, 0);
      if (toastTimer > 0) {
        toastTimer -= dt;
        if (toastTimer <= 0) toastEl?.classList.remove('show');
      }
      return;
    }
    let ix = 0;
    let iz = 0;
    if (keys['w'] || keys['ц'] || keys['arrowup']) iz += 1;
    if (keys['s'] || keys['ы'] || keys['arrowdown']) iz -= 1;
    if (keys['d'] || keys['в'] || keys['arrowright']) ix += 1;
    if (keys['a'] || keys['ф'] || keys['arrowleft']) ix -= 1;
    ix += joy.dx;
    iz -= joy.dy;

    const len = Math.hypot(ix, iz);
    if (len > 1) { ix /= len; iz /= len; }
    const running = !!(keys['shift'] || keys['shiftleft']);
    const target = running ? player.run : player.speed;
    const fx = -Math.sin(player.yaw);
    const fz = -Math.cos(player.yaw);
    const rx = Math.cos(player.yaw);
    const rz = -Math.sin(player.yaw);
    const wishX = (fx * iz + rx * ix) * target;
    const wishZ = (fz * iz + rz * ix) * target;
    const k = 1 - Math.pow(0.0009, dt);
    player.vx += (wishX - player.vx) * k;
    player.vz += (wishZ - player.vz) * k;

    let nx = player.x + player.vx * dt;
    for (const c of colliders) if (circleHits(nx, player.z, radius, c)) nx = player.x;
    let nz = player.z + player.vz * dt;
    for (const c of colliders) if (circleHits(nx, nz, radius, c)) nz = player.z;
    player.x = clamp(nx, -78, 78);
    player.z = clamp(nz, -78, 78);
    insideId = insideAt(player.x, player.z);

    // гравитация и прыжок
    if (keys[' '] && player.onGround) { player.vy = 8.2; player.onGround = false; }
    player.vy -= 24 * dt;
    player.y += player.vy * dt;
    if (player.y <= 0) { player.y = 0; player.vy = 0; player.onGround = true; }

    // покачивание и шаги
    const planar = Math.hypot(player.vx, player.vz);
    if (planar > 0.6) {
      player.bob += dt * planar * 1.5;
      player.stepDist += planar * dt;
      if (player.stepDist > 2.4) { player.stepDist = 0; stepSound(); }
    } else {
      player.bob = 0;
      player.stepDist = 0;
    }
    const bobY = Math.sin(player.bob * 2.2) * 0.035 * Math.min(planar / 6, 1);

    camera.position.set(player.x, player.eye + player.y + bobY, player.z);
    camera.rotation.set(player.pitch, player.yaw, 0);
    camera.getWorldDirection(audioDir);
    audio.setListener(camera.position.x, camera.position.y, camera.position.z, audioDir.x, audioDir.y, audioDir.z);

    updateInteraction();
    const tick = tickCycles(factoryCycle, millCycle, bakeryCycle, state, dt);
    if (tick.messages.length) {
      updateHud();
      showToast(tick.messages[tick.messages.length - 1]);
    }
    garden.update(dt);
    customers.update(dt);
    const catMsgs = cat.update(dt, player.x, player.z, !!insideId);
    if (catMsgs.length) {
      updateHud();
      showToast(catMsgs[catMsgs.length - 1]);
    }
    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) toastEl?.classList.remove('show');
    }

    dayNight.update(dt, player.x, player.z);
    ambient.update(dt, isNight(dayPhaseRef.value), player.x, player.z);
    weather.update(dt, player.x, player.z);
    audio.update(dt, { rain: weather.snapshot().amount, night: isNight(dayPhaseRef.value) });
    // водяное колесо: быстрее, когда мельница мелет зерно
    wheel.rotation.x += dt * (millCycle.stage === 'grinding' ? 3.4 : 1.0);
    animateScene(dt);
    sun.target.position.set(player.x, 0, player.z);
    sun.position.set(player.x - 34, 48, player.z + 26);
  }

  // --- M6: батчинг статики. Сливаем декоративную геометрию зданий и интерьеров
  // по материалам в один меш на материал — резко меньше draw calls. Динамика
  // (огонь, тесто, колесо, кот, покупатели, сад, частицы) и хитбоксы станков не трогаются.
  function batchStatic(root: THREE.Object3D, exclude: Set<THREE.Object3D>) {
    root.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const byMat = new Map<THREE.Material, THREE.Mesh[]>();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as unknown as { isInstancedMesh?: boolean }).isInstancedMesh) return;
      for (let p: THREE.Object3D | null = m; p && p !== root; p = p.parent) {
        if (exclude.has(p)) return;
      }
      if (exclude.has(m)) return;
      const mat = m.material as THREE.Material;
      if (!mat || Array.isArray(m.material)) return;
      if (mat.visible === false) return;
      if (m.userData && (m.userData.station || m.userData.world || m.userData.interact)) return;
      const arr = byMat.get(mat) || [];
      arr.push(m);
      byMat.set(mat, arr);
    });
    for (const [mat, list] of byMat) {
      if (list.length < 2) continue;
      const geos: THREE.BufferGeometry[] = [];
      for (const m of list) {
        const md = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
        const gclone = m.geometry.clone();
        gclone.applyMatrix4(md);
        geos.push(gclone);
      }
      let merged: THREE.BufferGeometry | null = null;
      try {
        merged = mergeGeometries(geos, false);
      } catch {
        merged = null;
      }
      if (!merged) {
        for (const gg of geos) gg.dispose();
        continue;
      }
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = list.some((m) => m.castShadow);
      mesh.receiveShadow = list.some((m) => m.receiveShadow);
      root.add(mesh);
      for (const m of list) {
        if (m.parent) m.parent.remove(m);
        m.geometry.dispose();
      }
      for (const gg of geos) gg.dispose();
    }
  }

  const staticExclude = new Set<THREE.Object3D>();
  for (const f of fx.fires) staticExclude.add(f);
  if (fx.dough) staticExclude.add(fx.dough);
  if (fx.wash) {
    staticExclude.add(fx.wash.water);
    staticExclude.add(fx.wash.agitator);
    staticExclude.add(fx.wash.foam);
    for (const r of fx.wash.rings) staticExclude.add(r.mesh);
    for (const s of fx.wash.splashes) staticExclude.add(s.mesh);
  }
  // динамические части станков с шейдерами не сливаем в статический батч
  if (fx.millTopStone) staticExclude.add(fx.millTopStone);
  if (fx.millGear) staticExclude.add(fx.millGear);
  if (fx.millSieve) staticExclude.add(fx.millSieve);
  if (fx.flourPile) staticExclude.add(fx.flourPile);
  if (fx.millGrain) staticExclude.add(fx.millGrain.points);
  if (fx.ovenLoaves) staticExclude.add(fx.ovenLoaves);
  if (fx.ovenHeat) staticExclude.add(fx.ovenHeat.mesh);
  if (fx.knife) staticExclude.add(fx.knife);
  staticExclude.add(well);
  batchStatic(decorGroup, staticExclude);
  for (const it of interiors.values()) batchStatic(it.group, staticExclude);
  // интерьеры освещены лампами — их меши не пишем в карту теней (меньше draw calls)
  for (const it of interiors.values()) {
    it.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
  }

  // --- «живые» эффекты двора: пламя, дым из труб, пар и тесто ---
  // Видно и с улицы, и внутри: дым поднимается над крышами, пар идёт от печей/котла,
  // огонь мерцает, тесто «дышит» при замесе.
  const PUFF_MAX = 64;
  const puffGeo = new THREE.SphereGeometry(1, 8, 6);
  const puffPool: THREE.Mesh[] = [];
  const puffState = new Map<THREE.Mesh, { vx: number; vy: number; vz: number; age: number; ttl: number; s0: number; s1: number; op: number }>();
  for (let i = 0; i < PUFF_MAX; i++) {
    const m = new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: '#ece7dd', transparent: true, opacity: 0.5, depthWrite: false }));
    m.visible = false;
    m.renderOrder = 2;
    m.raycast = () => {};
    scene.add(m);
    puffPool.push(m);
  }
  function emitPuff(x: number, y: number, z: number, color: string, rise: number, spread: number, ttl: number, s0: number, s1: number, op: number) {
    for (const m of puffPool) {
      if (m.visible) continue;
      m.visible = true;
      m.position.set(x + (Math.random() - 0.5) * spread, y, z + (Math.random() - 0.5) * spread);
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.set(color);
      mat.opacity = op;
      m.scale.setScalar(s0);
      puffState.set(m, {
        vx: (Math.random() - 0.5) * 0.35,
        vy: rise * (0.85 + Math.random() * 0.3),
        vz: (Math.random() - 0.5) * 0.35,
        age: 0,
        ttl: ttl * (0.8 + Math.random() * 0.4),
        s0,
        s1,
        op,
      });
      return;
    }
  }
  const steamTimers: Record<string, number> = {};
  const smokeTimers: Record<string, number> = {};
  const sparkTimers: Record<number, number> = {};
  const sparkVec = new THREE.Vector3();

  // --- механизм мойки яблок: бросок в корыто, вращение в воде, чистая пастила-сырьё ---
  type WashPhase = 'hidden' | 'flying' | 'floating' | 'unloading';
  interface WashAnimItem {
    item: WashPoolItem;
    phase: WashPhase;
    time: number;
    delay: number;
    dur: number;
    arc: number;
    from: THREE.Vector3;
    to: THREE.Vector3;
    angle: number;
    radius: number;
    omega: number;
    bob: number;
    clean: boolean;
  }
  const washAnim = {
    spawned: false,
    time: 0,
    foam: 0,
    recipe: 'classic' as 'classic' | 'berry',
    items: [] as WashAnimItem[],
  };

  function ensureWashItems() {
    if (!fx.wash || washAnim.items.length) return;
    for (const p of fx.wash.pool) {
      washAnim.items.push({
        item: p,
        phase: 'hidden',
        time: 0,
        delay: 0,
        dur: 0.45,
        arc: 0.55,
        from: new THREE.Vector3(),
        to: new THREE.Vector3(),
        angle: 0,
        radius: 0.7,
        omega: 1.8,
        bob: 0,
        clean: false,
      });
    }
  }

  function applyCleanVisual(a: WashAnimItem) {
    const mat = a.item.bodyMat;
    mat.metalness = a.clean ? 0.12 : 0;
    mat.emissiveIntensity = a.clean ? 0.35 : 0;
    if (a.item.kind === 'apple') {
      mat.color.set(a.clean ? '#ef4a3d' : '#c62828');
      mat.roughness = a.clean ? 0.22 : 0.58;
      mat.emissive.set(a.clean ? '#3a0b09' : '#000000');
    } else {
      mat.color.set(a.clean ? '#f0438a' : '#ad1457');
      mat.roughness = a.clean ? 0.22 : 0.55;
      mat.emissive.set(a.clean ? '#2a0614' : '#000000');
    }
  }

  function washThrowOrigin(W: WashFx, index: number, out: THREE.Vector3) {
    const row = index % 2;
    const row2 = Math.floor(index / 2);
    out.set(
      W.crate.x - 0.22 + row * 0.38 + (index % 3) * 0.04,
      W.crate.y + 0.1 + row * 0.05,
      W.crate.z - 0.16 + row2 * 0.26 + row * 0.08,
    );
    return out;
  }

  function washSplash(world: THREE.Vector3) {
    const W = fx.wash;
    if (!W) return;
    for (const s of W.splashes) {
      if (s.age < s.ttl) continue;
      s.age = 0;
      s.mesh.position.set(world.x - W.base.x, W.center.y + 0.013, world.z - W.base.z);
      s.mesh.scale.setScalar(0.7);
      s.mesh.visible = true;
      s.mat.opacity = 0.85;
      break;
    }
    for (let i = 0; i < 3; i++) {
      emitPuff(world.x, W.center.y + 0.06, world.z, '#dff4ff', 1.25, 0.3, 0.42, 0.1, 0.012, 0.85);
    }
  }

  function beginWash(instant: boolean, clean: boolean) {
    const W = fx.wash;
    if (!W) return;
    ensureWashItems();
    for (const a of washAnim.items) {
      a.phase = 'hidden';
      a.item.group.visible = false;
    }
    washAnim.spawned = true;
    washAnim.time = 0;
    washAnim.foam = 0;
    washAnim.recipe = factoryCycle.recipe;
    const recipe = factoryCycle.recipe;
    const kinds: ('apple' | 'berry')[] =
      recipe === 'berry' ? ['apple', 'apple', 'berry', 'berry'] : ['apple', 'apple', 'apple'];
    const chosen: WashAnimItem[] = [];
    const used = new Set<WashPoolItem>();
    for (const kind of kinds) {
      const a = washAnim.items.find((x) => x.item.kind === kind && !used.has(x.item));
      if (a) {
        used.add(a.item);
        chosen.push(a);
      }
    }
    const n = chosen.length;
    const baseAngle = recipe === 'berry' ? 0.5 : 0.2;
    chosen.forEach((a, i) => {
      const angle = baseAngle + (i / Math.max(1, n)) * Math.PI * 2;
      const radius = 0.5 + (i % 3) * 0.16;
      a.angle = angle;
      a.radius = radius;
      a.omega = 1.7 + (i % 3) * 0.35;
      a.bob = i * 1.9;
      a.clean = clean;
      a.to.set(
        W.center.x + Math.cos(angle) * radius,
        W.center.y + (a.item.kind === 'apple' ? 0.03 : 0.022),
        W.center.z + Math.sin(angle) * radius,
      );
      washThrowOrigin(W, i, a.from);
      a.delay = instant ? 0 : 0.06 + i * 0.1;
      a.dur = instant ? 0.001 : 0.42 + (i % 2) * 0.05;
      a.arc = 0.62 + (i % 2) * 0.1;
      a.time = 0;
      a.phase = instant ? 'floating' : 'flying';
      a.item.group.visible = instant;
      a.item.group.position.copy(instant ? a.to : a.from);
      a.item.group.rotation.set(0, angle, 0);
      a.item.group.scale.setScalar(1);
      applyCleanVisual(a);
    });
  }

  function markWashClean() {
    let changed = false;
    for (const a of washAnim.items) {
      if (a.phase === 'hidden' || a.clean) continue;
      a.clean = true;
      applyCleanVisual(a);
      changed = true;
    }
    const W = fx.wash;
    if (changed && W) {
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        emitPuff(
          W.center.x + Math.cos(ang) * 0.75,
          W.center.y + 0.1,
          W.center.z + Math.sin(ang) * 0.75,
          '#f4fbff',
          0.9,
          0.25,
          0.6,
          0.07,
          0.01,
          0.75,
        );
      }
    }
  }

  function beginWashUnload() {
    const W = fx.wash;
    if (!W || !washAnim.spawned) return;
    let idx = 0;
    for (const a of washAnim.items) {
      if (a.phase !== 'floating' && a.phase !== 'flying') continue;
      a.phase = 'unloading';
      a.from.copy(a.item.group.position);
      a.to.set(W.cauldron.x, W.cauldron.y, W.cauldron.z);
      a.delay = idx * 0.08;
      a.dur = 0.45;
      a.arc = 0.7;
      a.time = 0;
      idx++;
    }
  }

  function clearWashItems() {
    for (const a of washAnim.items) {
      a.phase = 'hidden';
      a.clean = false;
      a.time = 0;
      applyCleanVisual(a);
      a.item.group.visible = false;
    }
    washAnim.spawned = false;
    washAnim.time = 0;
    washAnim.foam = 0;
  }

  function updateWashFX(dt: number, t: number) {
    const W = fx.wash;
    if (!W) return;
    const stage = factoryCycle.stage;
    if (stage === 'washing') {
      if (!washAnim.spawned) beginWash(false, false);
    } else if (stage === 'washed') {
      if (!washAnim.spawned) beginWash(true, true);
      markWashClean();
    } else if (stage === 'idle') {
      if (washAnim.spawned) clearWashItems();
    } else if (washAnim.spawned) {
      beginWashUnload();
    }

    const washing = stage === 'washing';
    const washed = stage === 'washed';
    washAnim.time += dt;

    // вода: рябь и лёгкое покачивание (водный шейдер + физический боб)
    const wmat = W.water.material as THREE.Material;
    const wu = (wmat as unknown as {
      uniforms?: { uTime?: { value: number }; uAgitate?: { value: number }; uFogColor?: { value: THREE.Color } };
    }).uniforms;
    if (wu && wu.uTime && wu.uAgitate) {
      wu.uTime.value = t;
      wu.uAgitate.value = washing ? 1 : washed ? 0.4 : 0.12;
      if (wu.uFogColor && scene.fog instanceof THREE.Fog) wu.uFogColor.value.copy(scene.fog.color);
    } else {
      const wm = wmat as THREE.MeshStandardMaterial;
      if (washing) { wm.color.set('#58aed8'); wm.roughness = 0.12; }
      else if (washed) { wm.color.set('#62b9e0'); wm.roughness = 0.16; }
      else { wm.color.set('#4d9cc4'); wm.roughness = 0.18; }
    }
    if (washing) {
      W.water.position.y = W.waterBaseY + Math.sin(t * 7.5) * 0.012;
      W.water.scale.set(1 + Math.sin(t * 9) * 0.022, 1 + Math.cos(t * 7) * 0.014, 1);
      W.water.rotation.z += dt * 1.5;
    } else if (washed) {
      W.water.position.y = W.waterBaseY + Math.sin(t * 2.2) * 0.004;
      const s = 1 + Math.sin(t * 2.5) * 0.008;
      W.water.scale.set(s, s, 1);
      W.water.rotation.z += dt * 0.2;
    } else {
      W.water.position.y += (W.waterBaseY - W.water.position.y) * Math.min(1, dt * 6);
      W.water.scale.set(1, 1, 1);
      W.water.rotation.z += dt * 0.25;
    }

    // мешалка: при мойке опускается и вращается, в покое поднята
    if (washing) {
      W.agitator.position.y = W.waterBaseY + 0.02 + Math.sin(t * 8) * 0.055;
      W.agitator.rotation.y += dt * 5.2;
    } else {
      W.agitator.position.y += (W.agitatorRestY - W.agitator.position.y) * Math.min(1, dt * 5);
      W.agitator.rotation.y += dt * 0.3;
    }

    // пена и пузыри
    const foamTarget = washing ? 1 : washed ? 0.55 : 0;
    washAnim.foam += (foamTarget - washAnim.foam) * Math.min(1, dt * 6);
    const foamLevel = washAnim.foam;
    W.foam.visible = foamLevel > 0.03;
    W.foamMat.opacity = 0.78 * foamLevel;
    W.foam.rotation.y += dt * (washing ? 1.6 : 0.25);
    for (const b of W.bubbles) {
      const rad = b.radius + Math.sin(t * 2.4 + b.phase) * 0.06;
      b.mesh.position.set(
        Math.cos(b.angle) * rad,
        Math.sin(t * 5 + b.phase) * 0.012,
        Math.sin(b.angle) * rad,
      );
      const pulse = 0.72 + 0.28 * Math.sin(t * 6 + b.phase);
      b.mesh.scale.setScalar(b.size * pulse * (0.55 + foamLevel * 0.45));
    }

    // круги на воде
    W.rings.forEach((r, i) => {
      if (washing) {
        const k = (t * 1.15 + i * 0.5) % 1;
        r.mesh.visible = true;
        r.mesh.scale.setScalar(0.34 + k * 1.15);
        r.mat.opacity = (1 - k) * 0.55;
      } else if (washed) {
        const k = (t * 0.45 + i * 0.5) % 1;
        r.mesh.visible = true;
        r.mesh.scale.setScalar(0.45 + k * 1.0);
        r.mat.opacity = (1 - k) * 0.22;
      } else {
        r.mesh.visible = false;
      }
    });

    // всплески от упавших плодов
    for (const s of W.splashes) {
      if (s.age >= s.ttl) {
        s.mesh.visible = false;
        continue;
      }
      s.age += dt;
      if (s.age >= s.ttl) {
        s.mesh.visible = false;
        continue;
      }
      const k = s.age / s.ttl;
      s.mesh.scale.setScalar(0.7 + k * 5.2);
      s.mat.opacity = (1 - k) * 0.85;
    }

    // сами плоды
    for (const a of washAnim.items) {
      if (a.phase === 'hidden') {
        a.item.group.visible = false;
        continue;
      }
      a.time += dt;
      if (a.phase === 'flying') {
        if (a.time < a.delay) {
          a.item.group.visible = false;
          continue;
        }
        a.item.group.visible = true;
        const u = Math.min(1, (a.time - a.delay) / a.dur);
        a.item.group.position.lerpVectors(a.from, a.to, u);
        a.item.group.position.y += a.arc * 4 * u * (1 - u);
        a.item.group.rotation.x = u * Math.PI * 2.2;
        a.item.group.rotation.z = u * Math.PI * 1.4;
        a.item.group.rotation.y = a.angle + u * 2.2;
        a.item.group.scale.setScalar(0.9 + 0.1 * Math.sin(Math.PI * u));
        if (u >= 1) {
          a.phase = 'floating';
          a.item.group.position.copy(a.to);
          a.item.group.rotation.set(0, a.angle, 0);
          a.item.group.scale.setScalar(1);
          a.time = 0;
          a.radius = Math.hypot(a.to.x - W.center.x, a.to.z - W.center.z);
          washSplash(a.to);
        }
      } else if (a.phase === 'floating') {
        a.item.group.visible = true;
        const swirl = washing ? 1 : 0.16;
        a.angle += a.omega * swirl * dt;
        const rad = a.radius + Math.sin(a.time * 1.6 + a.bob) * (washing ? 0.09 : 0.025);
        const bobAmp = washing ? 0.045 : 0.018;
        const bobSpd = washing ? 5.2 : 2.1;
        const base = a.item.kind === 'apple' ? 0.03 : 0.022;
        a.item.group.position.set(
          W.center.x + Math.cos(a.angle) * rad,
          W.center.y + base + Math.sin(a.time * bobSpd + a.bob) * bobAmp,
          W.center.z + Math.sin(a.angle) * rad,
        );
        if (washing) {
          a.item.group.rotation.x = Math.sin(a.time * 3.1 + a.bob) * 0.55;
          a.item.group.rotation.z = Math.cos(a.time * 2.4 + a.bob) * 0.55;
          a.item.group.rotation.y += dt * (1.2 + a.omega * 0.6);
        } else {
          const ease = Math.min(1, dt * 4);
          a.item.group.rotation.x +=
            (Math.sin(a.time * 1.1 + a.bob) * 0.16 - a.item.group.rotation.x) * ease;
          a.item.group.rotation.z +=
            (Math.cos(a.time * 0.9 + a.bob) * 0.16 - a.item.group.rotation.z) * ease;
          a.item.group.rotation.y += dt * 0.25;
        }
      } else if (a.phase === 'unloading') {
        if (a.time < a.delay) continue;
        a.item.group.visible = true;
        const u = Math.min(1, (a.time - a.delay) / a.dur);
        a.item.group.position.lerpVectors(a.from, a.to, u);
        a.item.group.position.y += a.arc * 4 * u * (1 - u);
        a.item.group.rotation.x = u * Math.PI * 2;
        a.item.group.rotation.z = u * Math.PI * 1.5;
        a.item.group.scale.setScalar(1 - u * 0.25);
        if (u >= 1) {
          a.phase = 'hidden';
          a.item.group.visible = false;
          for (let i = 0; i < 2; i++) {
            emitPuff(
              W.cauldron.x,
              W.cauldron.y + 0.1,
              W.cauldron.z,
              '#f2efe8',
              1.1,
              0.3,
              0.7,
              0.16,
              0.55,
              0.45,
            );
          }
        }
      }
    }
  }

  function washSnapshot() {
    const W = fx.wash;
    const active = washAnim.items.filter((a) => a.phase !== 'hidden');
    const inWater = active.filter((a) => a.phase === 'floating');
    const insideWater =
      inWater.length > 0 &&
      inWater.every((a) => {
        const p = a.item.group.position;
        if (!W) return false;
        const d = Math.hypot(p.x - W.center.x, p.z - W.center.z);
        return d <= 1.36 && Math.abs(p.y - (W.center.y + 0.03)) < 0.2;
      });
    return {
      stage: factoryCycle.stage,
      spawned: washAnim.spawned,
      recipe: washAnim.recipe,
      active: active.length,
      flying: active.filter((a) => a.phase === 'flying').length,
      inWater: inWater.length,
      clean: inWater.filter((a) => a.clean).length,
      unloading: active.filter((a) => a.phase === 'unloading').length,
      apples: active.filter((a) => a.item.kind === 'apple').length,
      berries: active.filter((a) => a.item.kind === 'berry').length,
      insideWater,
      foam: W ? W.foam.visible : false,
      foamOpacity: W ? Number(W.foamMat.opacity.toFixed(2)) : 0,
      agitatorY: W ? Number(W.agitator.position.y.toFixed(3)) : 0,
      waterY: W ? Number(W.water.position.y.toFixed(3)) : 0,
    };
  }
  const steamActive: Record<string, () => boolean> = {
    stove: () => factoryCycle.stage === 'steaming',
    oven: () => bakeryCycle.stage === 'baking',
    mill: () => millCycle.stage === 'grinding',
  };
  // --- анимация станков: жернова/шестерня/поток зерна/сито/мука, хлебы и марево печи ---
  function updateStationFX(dt: number, t: number) {
    const grinding = millCycle.stage === 'grinding';
    const sifting = millCycle.stage === 'sifting';
    // верхний жёрнов и шестерня вращаются при помоле
    if (fx.millTopStone) {
      fx.millTopStone.rotation.y += dt * (grinding ? 5.2 : 0.15);
    }
    if (fx.millGear) {
      fx.millGear.rotation.z -= dt * (grinding ? 3.4 : 0.25);
    }
    // поток зерна из бункера
    if (fx.millGrain) {
      const mat = fx.millGrain.mat;
      mat.uniforms.uTime.value = t;
      const target = grinding ? 1 : 0;
      const cur = mat.uniforms.uActive.value as number;
      mat.uniforms.uActive.value = cur + (target - cur) * Math.min(1, dt * 8);
      fx.millGrain.points.visible = (mat.uniforms.uActive.value as number) > 0.02;
    }
    // мучная горка подрастает при помоле
    if (fx.flourPile) {
      const target =
        grinding ? 0.4 + millProgress(millCycle) * 0.6
          : (millCycle.stage === 'ground' || millCycle.stage === 'sifting' || millCycle.stage === 'sifted') ? 1
            : 0.4;
      const s = fx.flourPile.scale.x + (target - fx.flourPile.scale.x) * Math.min(1, dt * 4);
      fx.flourPile.scale.set(s, s, s);
    }
    // сито трясётся при просеве
    if (fx.millSieve) {
      const baseX = 2.6;
      const baseZ = 1.6;
      if (sifting) {
        fx.millSieve.position.x = baseX + Math.sin(t * 34) * 0.05;
        fx.millSieve.position.z = baseZ + Math.cos(t * 30) * 0.04;
      } else {
        fx.millSieve.position.x += (baseX - fx.millSieve.position.x) * Math.min(1, dt * 8);
        fx.millSieve.position.z += (baseZ - fx.millSieve.position.z) * Math.min(1, dt * 8);
      }
    }
    // нож нарезки: рубит пастилу, когда идёт резка
    if (fx.knife) {
      const cutting = factoryCycle.stage === 'cutting';
      const kx = fx.knife.userData.baseX as number;
      if (cutting) {
        const slice = Math.abs(Math.sin(t * 9));
        fx.knife.position.x = kx + Math.sin(t * 9) * 0.16;
        fx.knife.rotation.z = slice * 0.55;
        fx.knife.position.y = 0.95 + slice * 0.06;
      } else {
        fx.knife.position.x += (kx - fx.knife.position.x) * Math.min(1, dt * 8);
        fx.knife.rotation.z += (0 - fx.knife.rotation.z) * Math.min(1, dt * 8);
        fx.knife.position.y += (0.95 - fx.knife.position.y) * Math.min(1, dt * 8);
      }
    }
    // хлебы в устье печи: появляются и «подходят» во время выпечки
    if (fx.ovenLoaves) {
      const baking = bakeryCycle.stage === 'baking';
      const baked = bakeryCycle.stage === 'baked';
      if (baking || baked) {
        fx.ovenLoaves.visible = true;
        const grow = baking ? 0.35 + bakeryProgress(bakeryCycle) * 0.65 : 1;
        fx.ovenLoaves.scale.setScalar(grow);
      } else {
        fx.ovenLoaves.visible = false;
      }
    }
    // марево над печью
    if (fx.ovenHeat) {
      const mat = fx.ovenHeat.mat;
      mat.uniforms.uTime.value = t;
      const target =
        bakeryCycle.stage === 'baking' ? 0.85
          : bakeryCycle.stage === 'baked' ? 0.35
            : bakeryCycle.stage === 'kneaded' ? 0.12 : 0.04;
      const cur = mat.uniforms.uOpacity.value as number;
      mat.uniforms.uOpacity.value = cur + (target - cur) * Math.min(1, dt * 5);
    }
  }

  function animateScene(dt: number) {
    const t = performance.now() * 0.001;
    updateWashFX(dt, t);
    updateStationFX(dt, t);
    updateNextHint();
    // река: анимированный водный шейдер
    riverWaterMat.uniforms.uTime.value = t;
    riverWaterMat.uniforms.uAgitate.value = 0.08 + weather.snapshot().amount * 0.3;
    if (scene.fog instanceof THREE.Fog) (riverWaterMat.uniforms.uFogColor.value as THREE.Color).copy(scene.fog.color);
    // мерцание огня (процедурный шейдер пламени + связь с циклами)
    for (let i = 0; i < fx.fires.length; i++) {
      const f = fx.fires[i];
      const kind = f.userData.fireKind as string | undefined;
      let base = 1;
      if (kind === 'oven') base = bakeryCycle.stage === 'baking' ? 1.7 : bakeryCycle.stage === 'baked' ? 1.15 : 0.7;
      else if (kind === 'stove') base = factoryCycle.stage === 'steaming' ? 1.5 : 1.0;
      const fl = 0.82 + Math.sin(t * 11 + i * 1.7) * 0.14 + Math.sin(t * 23 + i) * 0.08;
      f.scale.set(1 + (fl - 1) * 0.15, 0.9 + fl * 0.18, 1 + (fl - 1) * 0.15);
      const mat = f.material as THREE.Material;
      const fu = (mat as unknown as {
        uniforms?: { uTime?: { value: number }; uIntensity?: { value: number } };
      }).uniforms;
      if (fu && fu.uTime && fu.uIntensity) {
        fu.uTime.value = t;
        fu.uIntensity.value = base * fl;
      } else if (mat && 'emissiveIntensity' in mat) {
        (mat as THREE.MeshStandardMaterial).emissiveIntensity = 1.4 + Math.sin(t * 17 + i) * 0.5;
      }
    }
    // искры от очагов
    for (let i = 0; i < fx.fires.length; i++) {
      const f = fx.fires[i];
      const kind = f.userData.fireKind as string | undefined;
      const active = kind === 'oven' ? bakeryCycle.stage === 'baking' : kind === 'stove' ? factoryCycle.stage === 'steaming' : false;
      sparkTimers[i] = (sparkTimers[i] || 0) + dt;
      const period = active ? 0.12 : 0.4;
      if (sparkTimers[i] >= period) {
        sparkTimers[i] = 0;
        f.getWorldPosition(sparkVec);
        const n = active ? 3 : 1;
        for (let k = 0; k < n; k++) {
          emitPuff(sparkVec.x + (Math.random() - 0.5) * 0.5, sparkVec.y + 0.15, sparkVec.z + (Math.random() - 0.5) * 0.2, '#ffb347', 2.4, 0.28, 0.5, 0.05, 0.008, 1.0);
        }
      }
    }
    // тесто «дышит» при замесе
    if (fx.dough) {
      if (bakeryCycle.stage === 'kneading') {
        const p = 1 + Math.sin(t * 9) * 0.12;
        fx.dough.scale.set(1.3 * p, 0.55 / p, 0.7);
      } else {
        fx.dough.scale.set(1.3, 0.55, 0.7);
      }
    }
    // пар от работающих станков
    for (const s of fx.steam) {
      const active = steamActive[s.id] ? steamActive[s.id]() : false;
      if (!active) { steamTimers[s.id] = 0; continue; }
      steamTimers[s.id] = (steamTimers[s.id] || 0) + dt;
      if (steamTimers[s.id] >= 0.1) {
        steamTimers[s.id] = 0;
        emitPuff(s.x, s.y, s.z, '#f2efe8', 1.2, 0.5, 1.3, 0.26, 0.85, 0.5);
      }
    }
    // дым из труб — всегда
    for (const s of fx.smoke) {
      smokeTimers[s.id] = (smokeTimers[s.id] || 0) + dt;
      if (smokeTimers[s.id] >= 0.2) {
        smokeTimers[s.id] = 0;
        emitPuff(s.x, s.y, s.z, '#c9c6c0', 1.7, 0.45, 2.8, 0.5, 1.8, 0.3);
      }
    }
    // жизнь и затухание частиц
    for (const m of puffPool) {
      const st = puffState.get(m);
      if (!m.visible || !st) continue;
      st.age += dt;
      if (st.age >= st.ttl) { m.visible = false; puffState.delete(m); continue; }
      const k = st.age / st.ttl;
      m.position.x += st.vx * dt;
      m.position.y += st.vy * dt;
      m.position.z += st.vz * dt;
      m.scale.setScalar(st.s0 + (st.s1 - st.s0) * k);
      (m.material as THREE.MeshBasicMaterial).opacity = st.op * (1 - k);
    }
  }

  function frame() {
    const now = performance.now();
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    if (started) update(dt);
    else {
      camera.position.set(player.x, player.eye, player.z);
      camera.rotation.set(player.pitch, player.yaw, 0);
    }
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  frame();

  function stationObject(id: string): THREE.Object3D | null {
    let found: THREE.Object3D | null = null;
    scene.traverse((o) => {
      if (!found && o.userData && o.userData.station === id) found = o;
    });
    return found;
  }

  function stationWorldPos(id: string): { x: number; y: number; z: number } | null {
    const o = stationObject(id);
    if (!o) return null;
    const v = new THREE.Vector3();
    o.getWorldPosition(v);
    return { x: v.x, y: v.y, z: v.z };
  }

  function lookAt(tx: number, ty: number, tz: number) {
    const dx = tx - player.x;
    const dz = tz - player.z;
    const dy = ty - (player.eye + player.y);
    player.yaw = Math.atan2(-dx, -dz);
    player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  }

  // --- отладочный хук для QA ---
  (window as unknown as Record<string, unknown>).__dbg3d = {
    scene,
    camera,
    renderer,
    player,
    colliders,
    start: () => startGame(false),
    cinematic: () => ({ active: cinematic.active }),
    playOutro: () => { beginCinematic(); },
    endOutro: () => { endCinematic(); },
    isStarted: () => started,
    teleport: (x: number, z: number, yaw = 0) => { player.x = x; player.z = z; player.yaw = yaw; player.vx = 0; player.vz = 0; },
    hitAt: (x: number, z: number) => colliders.filter((c) => circleHits(x, z, 0.01, c)).map((c) => c.name),
    setKey: (k: string, v: boolean) => { keys[k] = v; },
    prompt: () => prompt,
    interact: doInteract,
    setLook: (yaw: number, pitch: number) => { player.yaw = yaw; player.pitch = pitch; },
    lookAt,
    state,
    factory: factoryCycle,
    mill: millCycle,
    bakery: bakeryCycle,
    add: (k: ResourceKey, n: number) => { addResource(state, k, n); updateHud(); },
    updateHud,
    station: (id: string) => useStation(id),
    stationPos: stationWorldPos,
    cycles: () => ({
      factory: { ...factoryCycle },
      mill: { ...millCycle },
      bakery: { ...bakeryCycle },
    }),
    advanceCycles: (seconds: number) => {
      const msgs: string[] = [];
      let left = seconds;
      while (left > 1e-6) {
        const step = Math.min(0.1, left);
        left -= step;
        const t = tickCycles(factoryCycle, millCycle, bakeryCycle, state, step);
        if (t.messages.length) msgs.push(...t.messages);
      }
      updateHud();
      if (msgs.length) showToast(msgs[msgs.length - 1]);
      return msgs;
    },
    inside: () => insideId,
    enter: enterInterior,
    exit: exitInterior,
    interiors,
    openShop,
    closeShop,
    isShopOpen: () => shopOpen,
    worldHint: (id: string) => worldHandlers.get(id)?.hint() ?? '',
    useWorld,
    garden: () => garden.snapshot(),
    gardenRipeTree: () => garden.ripeTree(),
    customers: () => customers.snapshot(),
    customerSpawn: (slot?: number) => {
      const c = customers.spawn(slot);
      return c ? c.id : null;
    },
    customerClear: () => customers.clear(),
    advanceGarden: (seconds: number) => {
      let left = seconds;
      while (left > 1e-6) {
        const step = Math.min(0.1, left);
        left -= step;
        garden.update(step);
      }
    },
    advanceCustomers: (seconds: number) => {
      let left = seconds;
      while (left > 1e-6) {
        const step = Math.min(0.1, left);
        left -= step;
        customers.update(step);
      }
    },
    dayNight: () => dayNight.snapshot(),
    setDayPhase: (phase: number) => dayNight.setPhase(phase),
    ambient: () => ambient.snapshot(),
    weather: () => weather.snapshot(),
    setRain: (on: boolean) => weather.setRain(on),
    audio: () => audio.snapshot(),
    wash: () => washSnapshot(),
    stationFx: () => {
      const grain = fx.millGrain;
      const heat = fx.ovenHeat;
      const fireIntensity = (m?: THREE.Mesh) => {
        const u = m && (m.material as unknown as { uniforms?: { uIntensity?: { value: number } } }).uniforms;
        return u && u.uIntensity ? u.uIntensity.value : 0;
      };
      const ovenFire = fx.fires.find((f) => f.userData.fireKind === 'oven');
      const stoveFire = fx.fires.find((f) => f.userData.fireKind === 'stove');
      return {
        millTopStoneRot: fx.millTopStone ? Number(fx.millTopStone.rotation.y.toFixed(3)) : 0,
        millGearRot: fx.millGear ? Number(fx.millGear.rotation.z.toFixed(3)) : 0,
        grainActive: grain ? Number((grain.mat.uniforms.uActive.value as number).toFixed(3)) : 0,
        grainVisible: grain ? grain.points.visible : false,
        flourScale: fx.flourPile ? Number(fx.flourPile.scale.x.toFixed(3)) : 0,
        sieveX: fx.millSieve ? Number(fx.millSieve.position.x.toFixed(4)) : 0,
        sieveZ: fx.millSieve ? Number(fx.millSieve.position.z.toFixed(4)) : 0,
        ovenLoavesVisible: fx.ovenLoaves ? fx.ovenLoaves.visible : false,
        ovenLoafScale: fx.ovenLoaves ? Number(fx.ovenLoaves.scale.x.toFixed(3)) : 0,
        heatOpacity: heat ? Number((heat.mat.uniforms.uOpacity.value as number).toFixed(3)) : 0,
        knifeZ: fx.knife ? Number(fx.knife.rotation.z.toFixed(3)) : 0,
        knifeX: fx.knife ? Number(fx.knife.position.x.toFixed(3)) : 0,
        ovenFireIntensity: Number(fireIntensity(ovenFire).toFixed(3)),
        stoveFireIntensity: Number(fireIntensity(stoveFire).toFixed(3)),
        waterShader: !!(fx.wash && (fx.wash.water.material as unknown as { uniforms?: { uTime?: unknown } }).uniforms?.uTime),
        riverShader: !!riverWaterMat.uniforms.uTime,
        stage: { mill: millCycle.stage, bakery: bakeryCycle.stage, factory: factoryCycle.stage },
      };
    },
    sfx: (k: 'step' | 'ok' | 'err' | 'coin' | 'win', pos?: { x: number; y: number; z: number }) => audio.sfx(k, pos),
    renderInfo: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, dpr: renderer.getPixelRatio(), quality }),
    setQuality: (q: 'high' | 'low') => applyQuality(q),
    cat: () => cat.snapshot(),
    advanceCat: (seconds: number) => {
      let left = seconds;
      const msgs: string[] = [];
      while (left > 1e-6) {
        const step = Math.min(0.1, left);
        left -= step;
        msgs.push(...cat.update(step, player.x, player.z, !!insideId));
      }
      updateHud();
      if (msgs.length) showToast(msgs[msgs.length - 1]);
      return msgs;
    },
  };
}
