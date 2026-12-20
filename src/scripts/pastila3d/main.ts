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
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -60;
  sun.shadow.camera.right = 60;
  sun.shadow.camera.top = 60;
  sun.shadow.camera.bottom = -60;
  sun.shadow.camera.far = 160;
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

  // Здания без дверей: широкий открытый проём, вход и выход — просто шагом
  const DOOR_GAP = 4.0;
  const DOOR_HEIGHT = 3.6;
  type BuildingEntrance = { id: string; x: number; z: number; frontZ: number; gap: number };
  const buildingEntrances: BuildingEntrance[] = [];

  function addBuilding(x: number, z: number, w: number, d: number, wallH: number, roofH: number, wallColor: string, roofColor: string, name: string) {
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

    // стены-оболочка: задняя, боковые и фасад с открытым проёмом (без дверного полотна)
    addWall(w, wallH, t, 0, wallH / 2, -d / 2 + t / 2);
    addWall(t, wallH, d, -w / 2 + t / 2, wallH / 2, 0);
    addWall(t, wallH, d, w / 2 - t / 2, wallH / 2, 0);
    const frontSide = (w - DOOR_GAP) / 2;
    if (frontSide > 0) {
      addWall(frontSide, wallH, t, -(DOOR_GAP / 2 + frontSide / 2), wallH / 2, d / 2 - t / 2);
      addWall(frontSide, wallH, t, DOOR_GAP / 2 + frontSide / 2, wallH / 2, d / 2 - t / 2);
    }
    const lintelH = wallH - DOOR_HEIGHT;
    if (lintelH > 0) {
      addWall(DOOR_GAP, lintelH, t, 0, DOOR_HEIGHT + lintelH / 2, d / 2 - t / 2);
    }

    const roof = gableRoof(w + 1.2, d + 1.2, roofH, roofColor);
    roof.position.y = wallH;
    group.add(roof);

    // деревянная рама открытого проёма и каменная ступень
    for (const ox of [-(DOOR_GAP / 2 + 0.17), DOOR_GAP / 2 + 0.17]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.34, DOOR_HEIGHT + 0.4, 0.3), woodMat);
      post.position.set(ox, (DOOR_HEIGHT + 0.4) / 2, d / 2 + 0.08);
      post.castShadow = true;
      group.add(post);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(DOOR_GAP + 0.72, 0.4, 0.32), darkWood);
    lintel.position.set(0, DOOR_HEIGHT + 0.2, d / 2 + 0.08);
    lintel.castShadow = true;
    group.add(lintel);
    const step = new THREE.Mesh(new THREE.BoxGeometry(DOOR_GAP - 0.2, 0.16, 1.1), new THREE.MeshStandardMaterial({ color: '#9a9082' }));
    step.position.set(0, 0.08, d / 2 + 0.55);
    step.receiveShadow = true;
    group.add(step);

    // тёплый открытый тамбур за проёмом: видно уютный вход, а не пустую оболочку
    const innerMat = new THREE.MeshStandardMaterial({ color: '#dcc09a' });
    const innerFloorMat = new THREE.MeshStandardMaterial({ color: '#8a5a34' });
    const innerCeilMat = new THREE.MeshStandardMaterial({ color: '#5d3a22' });
    const addInner = (bw: number, bh: number, bd: number, px: number, py: number, pz: number, m: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), m);
      mesh.position.set(px, py, pz);
      mesh.receiveShadow = true;
      group.add(mesh);
    };
    const vestDepth = 1.8;
    const vestCenterZ = d / 2 - t / 2 - vestDepth / 2;
    addInner(DOOR_GAP, DOOR_HEIGHT, 0.22, 0, DOOR_HEIGHT / 2, d / 2 - t - vestDepth, innerMat);
    addInner(0.25, DOOR_HEIGHT, vestDepth, -(DOOR_GAP / 2 - 0.125), DOOR_HEIGHT / 2, vestCenterZ, innerMat);
    addInner(0.25, DOOR_HEIGHT, vestDepth, DOOR_GAP / 2 - 0.125, DOOR_HEIGHT / 2, vestCenterZ, innerMat);
    addInner(DOOR_GAP, 0.12, vestDepth, 0, 0.06, vestCenterZ, innerFloorMat);
    addInner(DOOR_GAP, 0.12, vestDepth, 0, DOOR_HEIGHT - 0.06, vestCenterZ, innerCeilMat);
    const porchLamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 10, 8),
      new THREE.MeshStandardMaterial({ color: '#fff3d6', emissive: '#ffcf7a', emissiveIntensity: 1.2 }),
    );
    porchLamp.position.set(0, DOOR_HEIGHT - 0.5, d / 2 - 1.15);
    group.add(porchLamp);

    // окна
    const winMat = new THREE.MeshStandardMaterial({ color: '#ffe7a3', emissive: '#f5a94e', emissiveIntensity: 0.35 });
    for (const ox of [-w / 3, w / 3]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.5, 0.16), winMat);
      win.position.set(ox, wallH * 0.58, d / 2 + 0.06);
      group.add(win);
    }

    scene.add(group);
    // коллайдеры только по стенам: в проём можно войти ногами
    addCollider(x, z - d / 2 + t / 2, w, t, name + '-back');
    addCollider(x - w / 2 + t / 2, z, t, d, name + '-left');
    addCollider(x + w / 2 - t / 2, z, t, d, name + '-right');
    if (frontSide > 0) {
      addCollider(x - (DOOR_GAP / 2 + frontSide / 2), z + d / 2 - t / 2, frontSide, t, name + '-front-left');
      addCollider(x + (DOOR_GAP / 2 + frontSide / 2), z + d / 2 - t / 2, frontSide, t, name + '-front-right');
    }
    buildingEntrances.push({ id: name, x, z, frontZ: z + d / 2, gap: DOOR_GAP });
    return group;
  }

  // --- здания двора ---
  const manufacture = addBuilding(-28, -22, 18, 11, 6.2, 4.2, '#f3e3c6', '#8e3b2e', 'manufacture');
  const mill = addBuilding(0, -26, 14, 10, 6.6, 4.6, '#efe9dc', '#4f5c3a', 'mill');
  const bakery = addBuilding(27, -22, 14, 10, 5.6, 4.0, '#ffe3b8', '#7c3b24', 'bakery');

  // --- интерьеры зданий (вход через открытый проём) ---
  const interiors = buildInteriors(scene, addCollider, {
    manufacture: { x: -28, z: -13 },
    mill: { x: 0, z: -18.5 },
    bakery: { x: 27, z: -13 },
  });
  let insideId: string | null = null;
  let transitioning = false;

  // вывески над дверями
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
  addSign(manufacture, 'МАНУФАКТУРА', '#1f5b3c', 4.6, 5.55);
  addSign(mill, 'МУКОМОЛЬНЯ', '#1f5b3c', 4.9, 5.05);
  addSign(bakery, 'ПЕКАРНЯ', '#1f5b3c', 4.1, 5.05);

  // --- водяное колесо мукомольни ---
  const wheel = new THREE.Group();
  wheel.position.set(8.6, 3.1, -26);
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
  river.position.set(0, 0.05, -36);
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
    if (z > -42 && z < -30) continue;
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

  // --- звук шагов (WebAudio, без файлов) ---
  let audioCtx: AudioContext | null = null;
  function initAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') void audioCtx.resume();
  }
  function stepSound() {
    if (!audioCtx || audioCtx.state !== 'running') return;
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(130, t);
    osc.frequency.exponentialRampToValueAtTime(58, t + 0.09);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.13);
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
  const fadeEl = document.getElementById('game3d-fade');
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

  function fadeTo(fn: () => void) {
    transitioning = true;
    if (!fadeEl) {
      fn();
      window.setTimeout(() => { transitioning = false; }, 120);
      return;
    }
    fadeEl.classList.add('on');
    window.setTimeout(() => {
      fn();
      fadeEl.classList.remove('on');
      window.setTimeout(() => { transitioning = false; }, 120);
    }, 260);
  }

  function enterInterior(id: string) {
    const it = interiors.get(id);
    if (!it) return;
    fadeTo(() => {
      insideId = id;
      player.x = it.entry.x;
      player.z = it.entry.z;
      player.yaw = 0;
      player.pitch = 0;
      player.vx = 0;
      player.vz = 0;
      showToast('Внутри: ' + it.label);
    });
  }

  function exitInterior() {
    const it = insideId ? interiors.get(insideId) : null;
    if (!it) return;
    fadeTo(() => {
      insideId = null;
      player.x = it.outside.x;
      player.z = it.outside.z;
      player.yaw = Math.PI;
      player.pitch = 0;
      player.vx = 0;
      player.vz = 0;
    });
  }

  // Здания без дверей: вошёл в открытый проём — оказался внутри, вышел в проём — снова во дворе
  function updateDoorways() {
    if (transitioning) return;
    if (insideId) {
      const it = interiors.get(insideId);
      if (!it) return;
      const frontZ = it.base.z + it.d / 2;
      if (Math.abs(player.x - it.base.x) < 1.25 && player.z > frontZ - 0.65) exitInterior();
      return;
    }
    for (const b of buildingEntrances) {
      if (Math.abs(player.x - b.x) < b.gap / 2 - 0.4 && player.z < b.frontZ + 0.45 && player.z > b.frontZ - 1.2) {
        enterInterior(b.id);
        return;
      }
    }
  }

  function useStation(id: string) {
    const result = stationAction(id, factoryCycle, millCycle, bakeryCycle, state);
    if (result.ok || result.message) showToast(result.message);
    updateHud();
    return result;
  }

  function useWorld(id: string): WorldResult {
    const handler = worldHandlers.get(id);
    if (!handler) return { ok: false, message: '' };
    const result = handler.act();
    updateHud();
    if (result.ok) checkWin();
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
    if (!prompt || transitioning || shopOpen || state.showWin) return;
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
    if (!insideId) {
      player.x = clamp(nx, -78, 78);
      player.z = clamp(nz, -78, 78);
    } else {
      player.x = nx;
      player.z = nz;
    }
    updateDoorways();
    if (transitioning) {
      player.vx = 0;
      player.vz = 0;
    }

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
    wheel.rotation.x += dt * 1.4;
    sun.target.position.set(player.x, 0, player.z);
    sun.position.set(player.x - 34, 48, player.z + 26);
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
