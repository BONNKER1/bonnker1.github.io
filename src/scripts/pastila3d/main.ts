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
import { buildInteriors } from './interiors';
import {
  createFactoryState,
  createMillState,
  createBakeryState,
  stationHint,
  stationAction,
  tickCycles,
} from './cycles';
import { buildGarden, type WorldHandler, type WorldRegister, type WorldResult } from './garden';
import { buildCustomers } from './customers';
import { buildDayNight } from './daynight';
import { buildCat } from './cat';
import { buildAmbient } from './ambient';
import { buildWeather } from './weather';
import { createAudio } from './audio';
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

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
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

    scene.add(group);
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

  // река за мельницей
  const river = new THREE.Mesh(
    new THREE.PlaneGeometry(180, 10),
    new THREE.MeshStandardMaterial({ color: '#4d9cc4', roughness: 0.25, metalness: 0.1 }),
  );
  river.rotation.x = -Math.PI / 2;
  river.position.set(0, 0.05, -39);
  river.receiveShadow = true;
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
  scene.add(well);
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
    scene.add(g);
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
  scene.add(shop);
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
  scene.add(signpost);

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

  function startGame() {
    started = true;
    startBtn?.classList.add('hidden');
    initAudio();
    setHint(isTouch ? 'Джойстик — слева, обзор — свайп справа' : 'WASD — идти, мышь — обзор, Shift — бег');
    if (!isTouch) requestLock();
  }

  startBtn?.addEventListener('click', startGame);

  document.addEventListener('pointerlockchange', () => {
    if (shopOpen || state.showWin) return;
    if (document.pointerLockElement !== canvas && started && !isTouch) {
      setHint('Пауза — нажми «Продолжить», чтобы вернуться');
      startBtn?.classList.remove('hidden');
      if (startBtn) startBtn.textContent = 'Продолжить';
    }
  });
  canvas.addEventListener('click', () => {
    if (!started || shopOpen || state.showWin) return;
    if (!isTouch && document.pointerLockElement !== canvas) requestLock();
  });

  // --- клавиатура ---
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    const isE = e.code === 'KeyE' || k === 'e' || k === 'у';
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
  let prompt = '';
  let promptStation: string | null = null;
  let promptWorld: string | null = null;
  let toastTimer = 0;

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

  function startPostcard(): Promise<boolean> {
    if (!postcardCanvas) return Promise.resolve(false);
    postcardCanvas.dataset.ready = '';
    postcardCanvas.dataset.qr = '';
    postcardReady = drawPostcard(postcardCanvas, winStatsData());
    return postcardReady;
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
    setWinMsg('Открытка с QR-кодом готова');
    if (winEl) winEl.hidden = false;
    setHint('Победа! Ты — Пастильный магнат');
    audio.sfx('win');
    void startPostcard();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    winContinueBtn?.focus({ preventScroll: true });
  }

  function closeWin() {
    if (!state.showWin) return;
    state.showWin = false;
    if (winEl) winEl.hidden = true;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setHint(isTouch ? 'Джойстик — слева, обзор — свайп справа, ✋ — действие' : 'WASD — идти, мышь — обзор, Shift — бег, E — действие');
    if (!isTouch) requestLock();
  }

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
    wheel.rotation.x += dt * 1.4;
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
  batchStatic(manufacture, staticExclude);
  batchStatic(mill, staticExclude);
  batchStatic(bakery, staticExclude);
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
  const steamActive: Record<string, () => boolean> = {
    stove: () => factoryCycle.stage === 'steaming',
    oven: () => bakeryCycle.stage === 'baking',
    mill: () => millCycle.stage === 'grinding',
  };
  function animateScene(dt: number) {
    const t = performance.now() * 0.001;
    // мерцание огня
    for (let i = 0; i < fx.fires.length; i++) {
      const f = fx.fires[i];
      const fl = 0.78 + Math.sin(t * 11 + i * 1.7) * 0.16 + Math.sin(t * 23 + i) * 0.08;
      f.scale.set(1, fl, 1);
      const mat = f.material as THREE.MeshStandardMaterial;
      if (mat && 'emissiveIntensity' in mat) mat.emissiveIntensity = 1.4 + Math.sin(t * 17 + i) * 0.5;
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
    start: startGame,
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
