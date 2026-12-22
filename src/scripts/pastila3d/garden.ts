// Интерактивный сад, грядка земляники, поле пшеницы и колодец (3D).
// Каждый объект регистрирует обработчик в мире: подсказка + действие по E.

import * as THREE from 'three';
import {
  addResource,
  COST_TREE,
  COST_WHEAT,
  BERRY_REGROW,
  BERRY_YIELD,
  type GameState,
} from './game-core';

export interface WorldResult {
  ok: boolean;
  message: string;
}

export interface WorldHandler {
  hint: () => string;
  act: () => WorldResult;
}

export type WorldRegister = (id: string, handler: WorldHandler | null) => void;

export const TREE_STAGE_TIME = 10;
export const TREE_FRUITS = 5;
export const TREE_REST = 5;
export const TREE_REGROW = 12;
export const WHEAT_STAGE_TIME = 5.5;
export const WHEAT_YIELD = 4;

const soilMat = new THREE.MeshStandardMaterial({ color: '#6b4a2e' });
const woodMat = new THREE.MeshStandardMaterial({ color: '#8a5a34' });
const trunkMat = new THREE.MeshStandardMaterial({ color: '#6d4c41' });
const leafMat = new THREE.MeshStandardMaterial({ color: '#4f8a3d', flatShading: true });
const appleMat = new THREE.MeshStandardMaterial({ color: '#d32f2f' });
const roofHiddenMat = new THREE.MeshBasicMaterial({ visible: false });

type TreeStage = 0 | 1 | 2 | 3;

interface TreeObj {
  x: number;
  z: number;
  stage: TreeStage;
  moisture: number;
  growTimer: number;
  fruits: number;
  resting: number;
  fruitTimer: number;
  trunk: THREE.Mesh;
  crown: THREE.Mesh;
  apples: THREE.Group;
}

interface BushObj {
  x: number;
  z: number;
  ripe: boolean;
  timer: number;
  berries: THREE.Group;
}

type WheatStage = 0 | 1 | 2 | 3;

interface WheatObj {
  x: number;
  z: number;
  stage: WheatStage;
  moisture: number;
  timer: number;
  stalkInst: THREE.InstancedMesh;
  mat: THREE.MeshStandardMaterial;
  offX: number[];
  offZ: number[];
}

const TREE_CFG: Record<TreeStage, { trunkH: number; crownR: number; crownY: number }> = {
  0: { trunkH: 0, crownR: 0, crownY: 0 },
  1: { trunkH: 0.7, crownR: 0.5, crownY: 0.95 },
  2: { trunkH: 1.6, crownR: 1.0, crownY: 2.15 },
  3: { trunkH: 2.4, crownR: 1.7, crownY: 3.3 },
};

const WHEAT_HEIGHT: Record<WheatStage, number> = { 0: 0, 1: 0.32, 2: 0.68, 3: 1.06 };

export function buildGarden(
  scene: THREE.Scene,
  addCollider: (x: number, z: number, w: number, d: number, name: string) => void,
  register: WorldRegister,
  state: GameState,
): { update: (dt: number) => void; snapshot: () => unknown; catTakeApple: () => boolean; ripeTree: () => void } {
  const trees: TreeObj[] = [];
  const bushes: BushObj[] = [];
  const plots: WheatObj[] = [];

  // мягкая функция полива: тратит воду из ведра
  function water(target: { moisture: number }, label: string): WorldResult {
    if (target.moisture > 0.95) return { ok: false, message: 'Земля ещё влажная — поливать не нужно' };
    if (state.water <= 0) return { ok: false, message: 'Нет воды: набери её в колодце 💧' };
    state.water--;
    target.moisture = 1;
    return { ok: true, message: '💧 ' + label + ' полита' };
  }

  function applyTreeVisual(t: TreeObj) {
    const cfg = TREE_CFG[t.stage];
    t.trunk.visible = cfg.trunkH > 0;
    t.crown.visible = cfg.crownR > 0;
    if (cfg.trunkH > 0) {
      t.trunk.scale.set(t.stage === 1 ? 0.35 : t.stage === 2 ? 0.65 : 1, cfg.trunkH, t.stage === 1 ? 0.35 : t.stage === 2 ? 0.65 : 1);
      t.trunk.position.y = cfg.trunkH / 2;
      t.crown.scale.setScalar(cfg.crownR / 1.7);
      t.crown.position.y = cfg.crownY;
    }
    t.apples.visible = t.stage === 3 && t.fruits > 0;
    t.apples.position.y = cfg.crownY;
  }

  // ============================================================
  // Яблони: 6 грядок в саду
  // ============================================================
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.3, 1, 6);
  const crownGeo = new THREE.IcosahedronGeometry(1.7, 0);
  const appleGeo = new THREE.SphereGeometry(0.2, 8, 6);

  for (let i = 0; i < 6; i++) {
    const x = -48 + (i % 3) * 7;
    const z = 8 + Math.floor(i / 3) * 8;
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 2.2), soilMat);
    bed.position.y = 0.06;
    bed.receiveShadow = true;
    g.add(bed);
    for (const ox of [-1.15, 1.15]) {
      const border = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 2.5), woodMat);
      border.position.set(ox, 0.12, 0);
      border.castShadow = true;
      g.add(border);
    }
    for (const oz of [-1.15, 1.15]) {
      const border = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.24, 0.14), woodMat);
      border.position.set(0, 0.12, oz);
      border.castShadow = true;
      g.add(border);
    }

    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.castShadow = true;
    g.add(trunk);
    const crown = new THREE.Mesh(crownGeo, leafMat);
    crown.castShadow = true;
    g.add(crown);

    const apples = new THREE.Group();
    const spots: [number, number, number][] = [
      [-0.85, -0.5, 1.25], [0.7, -0.7, 1.3], [1.15, 0.15, 0.95],
      [-0.25, 0.95, 0.9], [-0.45, -0.35, -1.62], [0.5, 0.45, -1.42],
      [-1.55, 0.3, -0.35], [1.5, -0.2, -0.25],
    ];
    for (const [ax, ay, az] of spots) {
      const apple = new THREE.Mesh(appleGeo, appleMat);
      apple.position.set(ax, ay, az);
      apple.castShadow = true;
      apples.add(apple);
    }
    apples.visible = false;
    g.add(apples);
    scene.add(g);

    const hit = new THREE.Mesh(new THREE.BoxGeometry(2.5, 3.0, 2.5), roofHiddenMat);
    hit.position.set(0, 1.5, 0);
    hit.userData.world = 'tree:' + i;
    hit.userData.interact = 'Яблоня';
    g.add(hit);

    addCollider(x, z, 1.2, 1.2, 'tree');

    const t: TreeObj = {
      x, z, stage: 0, moisture: 0, growTimer: 0, fruits: 0, resting: 0, fruitTimer: 0,
      trunk, crown, apples,
    };
    applyTreeVisual(t);
    trees.push(t);

    register('tree:' + i, {
      hint: () => {
        if (t.stage === 0) return 'Посадить яблоню (' + COST_TREE + ' ₽)';
        if (t.stage < 3) {
          const prog = Math.min(1, ((t.stage - 1) + t.growTimer / TREE_STAGE_TIME) / 2);
          if (t.moisture <= 0.95 && state.water > 0) return 'Полить яблоню 💧 (' + Math.round(prog * 100) + '%)';
          return 'Яблоня растёт… ' + Math.round(prog * 100) + '%';
        }
        if (t.fruits > 0) return 'Собрать яблоки (' + t.fruits + ' 🍎)';
        if (t.resting > 0) return 'Яблоня отдыхает — скоро снова заплодоносит';
        return 'Яблоки ещё не созрели';
      },
      act: () => {
        if (t.stage === 0) {
          if (state.money < COST_TREE) return { ok: false, message: 'Не хватает монет: яблоня стоит ' + COST_TREE + ' ₽' };
          state.money -= COST_TREE;
          t.stage = 1;
          t.growTimer = 0;
          t.moisture = 1;
          applyTreeVisual(t);
          return { ok: true, message: '🌱 Яблоня посажена' };
        }
        if (t.stage < 3) {
          if (t.moisture <= 0.95) return water(t, 'Яблоня');
          return { ok: false, message: 'Яблоня растёт, земля влажная' };
        }
        if (t.fruits > 0) {
          const got = t.fruits;
          t.fruits = 0;
          t.resting = TREE_REST;
          t.fruitTimer = 0;
          applyTreeVisual(t);
          addResource(state, 'apples', got);
          return { ok: true, message: '🍎 Собрано яблок: ' + got };
        }
        if (t.moisture <= 0.95 && state.water > 0) return water(t, 'Яблоня');
        if (t.resting > 0) return { ok: false, message: 'Яблоня отдыхает — скоро снова заплодоносит' };
        return { ok: false, message: 'Яблоки ещё не созрели' };
      },
    });
  }

  // ============================================================
  // Грядка земляники: 3 куста
  // ============================================================
  const berryBed = new THREE.Group();
  berryBed.position.set(-32, 0, 22);
  const bedSoil = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.14, 1.8), soilMat);
  bedSoil.position.y = 0.07;
  bedSoil.receiveShadow = true;
  berryBed.add(bedSoil);
  for (const ox of [-3.4, 3.4]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, 2.0), woodMat);
    b.position.set(ox, 0.14, 0);
    b.castShadow = true;
    berryBed.add(b);
  }
  scene.add(berryBed);
  addCollider(-32, 22, 6.6, 1.8, 'berrybed');

  const bushGeo = new THREE.IcosahedronGeometry(0.62, 1);
  const berryGeo = new THREE.SphereGeometry(0.11, 7, 5);
  const berryFruitMat = new THREE.MeshStandardMaterial({ color: '#e91e63' });

  for (let i = 0; i < 3; i++) {
    const x = -32 + (i - 1) * 2.1;
    const z = 22;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const bush1 = new THREE.Mesh(bushGeo, leafMat);
    bush1.position.set(-0.28, 0.52, 0);
    bush1.scale.set(1.05, 0.85, 1);
    bush1.castShadow = true;
    g.add(bush1);
    const bush2 = new THREE.Mesh(bushGeo, leafMat);
    bush2.position.set(0.32, 0.48, 0.1);
    bush2.scale.set(0.95, 0.78, 0.95);
    bush2.castShadow = true;
    g.add(bush2);

    const berries = new THREE.Group();
    const bspots: [number, number, number][] = [
      [-0.45, 0.72, 0.42], [-0.05, 0.78, 0.5], [0.38, 0.7, 0.45],
      [0.55, 0.55, -0.35], [-0.28, 0.58, -0.5],
    ];
    for (const [bx, by, bz] of bspots) {
      const m = new THREE.Mesh(berryGeo, berryFruitMat);
      m.position.set(bx, by, bz);
      m.castShadow = true;
      berries.add(m);
    }
    g.add(berries);

    const hit = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.3, 1.5), roofHiddenMat);
    hit.position.set(0, 0.65, 0);
    hit.userData.world = 'bush:' + i;
    hit.userData.interact = 'Земляника';
    g.add(hit);
    scene.add(g);

    const bush: BushObj = { x, z, ripe: true, timer: 0, berries };
    bushes.push(bush);

    register('bush:' + i, {
      hint: () => (bush.ripe ? 'Собрать землянику (' + BERRY_YIELD + ' 🍓)' : 'Земляника зреет… ' + Math.ceil(bush.timer) + ' с'),
      act: () => {
        if (!bush.ripe) return { ok: false, message: 'Земляника ещё созревает' };
        bush.ripe = false;
        bush.timer = BERRY_REGROW;
        bush.berries.visible = false;
        addResource(state, 'berries', BERRY_YIELD);
        return { ok: true, message: '🍓 Собрано земляники: ' + BERRY_YIELD };
      },
    });
  }

  // ============================================================
  // Поле пшеницы: 6 грядок (3×2)
  // ============================================================
  const stalkGeo = new THREE.ConeGeometry(0.13, 1, 5);
  const plotCols = [38.0, 41.2, 44.4];
  const plotRows = [8.8, 12.8];
  let plotIndex = 0;
  for (const pz of plotRows) {
    for (const px of plotCols) {
      const g = new THREE.Group();
      g.position.set(px, 0, pz);
      const soil = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.12, 3.2), soilMat);
      soil.position.y = 0.06;
      soil.receiveShadow = true;
      g.add(soil);

      // стебли пшеницы — один InstancedMesh на грядку (меньше draw calls)
      const mat = new THREE.MeshStandardMaterial({ color: '#6fae44' });
      const offX: number[] = [];
      const offZ: number[] = [];
      for (let dz = -1.2; dz <= 1.2001; dz += 0.8) {
        for (const dx of [-0.9, 0, 0.9]) {
          offX.push(dx);
          offZ.push(dz);
        }
      }
      const stalkInst = new THREE.InstancedMesh(stalkGeo, mat, offX.length);
      stalkInst.castShadow = true;
      stalkInst.visible = false;
      stalkInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      g.add(stalkInst);

      const hit = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.5, 3.2), roofHiddenMat);
      hit.position.set(0, 0.75, 0);
      hit.userData.world = 'plot:' + plotIndex;
      hit.userData.interact = 'Пшеница';
      g.add(hit);
      scene.add(g);

      const plot: WheatObj = { x: px, z: pz, stage: 0, moisture: 0, timer: 0, stalkInst, mat, offX, offZ };
      plots.push(plot);

      register('plot:' + plotIndex, {
        hint: () => {
          if (plot.stage === 0) return 'Посеять пшеницу (' + COST_WHEAT + ' ₽)';
          if (plot.stage < 3) {
            const prog = Math.round(((plot.stage - 1 + plot.timer / WHEAT_STAGE_TIME) / 2) * 100);
            if (plot.moisture <= 0.95 && state.water > 0) return 'Полить пшеницу 💧 (' + prog + '%)';
            return 'Пшеница растёт… ' + prog + '%';
          }
          return 'Собрать пшеницу (' + WHEAT_YIELD + ' 🌾)';
        },
        act: () => {
          if (plot.stage === 0) {
            if (state.money < COST_WHEAT) return { ok: false, message: 'Не хватает монет: пшеница стоит ' + COST_WHEAT + ' ₽' };
            state.money -= COST_WHEAT;
            plot.stage = 1;
            plot.timer = 0;
            plot.moisture = 1;
            applyWheatVisual(plot);
            return { ok: true, message: '🌾 Пшеница посеяна' };
          }
          if (plot.stage < 3) {
            if (plot.moisture <= 0.95) return water(plot, 'Пшеница');
            return { ok: false, message: 'Пшеница растёт, земля влажная' };
          }
          plot.stage = 0;
          plot.timer = 0;
          plot.moisture = 0;
          applyWheatVisual(plot);
          addResource(state, 'wheat', WHEAT_YIELD);
          return { ok: true, message: '🌾 Собрано пшеницы: ' + WHEAT_YIELD };
        },
      });
      plotIndex++;
    }
  }

  const _wMat = new THREE.Matrix4();
  const _wQuat = new THREE.Quaternion();
  const _wPos = new THREE.Vector3();
  const _wScale = new THREE.Vector3();
  function applyWheatVisual(p: WheatObj) {
    const h = WHEAT_HEIGHT[p.stage];
    p.mat.color.set(p.stage === 3 ? '#e0b84a' : p.stage === 2 ? '#7fb84c' : '#6fae44');
    const inst = p.stalkInst;
    inst.visible = p.stage > 0;
    if (p.stage <= 0) return;
    for (let i = 0; i < p.offX.length; i++) {
      _wPos.set(p.offX[i], 0.12 + h / 2, p.offZ[i]);
      _wScale.set(1, h, 1);
      _wMat.compose(_wPos, _wQuat, _wScale);
      inst.setMatrixAt(i, _wMat);
    }
    inst.instanceMatrix.needsUpdate = true;
  }

  // ============================================================
  // Рост и созревание
  // ============================================================
  function update(dt: number) {
    const gardenSpeed = state.upgrades.garden ? 1.35 : 1;
    for (const t of trees) {
      if (t.stage >= 1 && t.stage < 3) {
        t.moisture = Math.max(0, t.moisture - dt * 0.03);
        t.growTimer += dt * gardenSpeed * (t.moisture > 0.05 ? 1 : 0.3);
        if (t.growTimer >= TREE_STAGE_TIME) {
          t.growTimer -= TREE_STAGE_TIME;
          t.stage = (t.stage + 1) as TreeStage;
          if (t.stage === 3) {
            t.fruits = TREE_FRUITS;
            t.resting = 0;
            t.fruitTimer = 0;
          }
          applyTreeVisual(t);
        }
      } else if (t.stage === 3) {
        t.moisture = Math.max(0, t.moisture - dt * 0.012);
        if (t.fruits <= 0) {
          if (t.resting > 0) {
            t.resting = Math.max(0, t.resting - dt);
          } else {
            t.fruitTimer += dt * gardenSpeed;
            if (t.fruitTimer >= TREE_REGROW) {
              t.fruitTimer = 0;
              t.fruits = TREE_FRUITS;
              applyTreeVisual(t);
            }
          }
        }
      }
    }

    for (const b of bushes) {
      if (!b.ripe) {
        b.timer -= dt;
        if (b.timer <= 0) {
          b.timer = 0;
          b.ripe = true;
          b.berries.visible = true;
        }
      }
    }

    const fieldSpeed = state.upgrades.field ? 1.35 : 1;
    for (const p of plots) {
      if (p.stage >= 1 && p.stage < 3) {
        p.moisture = Math.max(0, p.moisture - dt * 0.035);
        p.timer += dt * fieldSpeed * (p.moisture > 0.05 ? 1 : 0.3);
        if (p.timer >= WHEAT_STAGE_TIME) {
          p.timer = 0;
          p.stage = (p.stage + 1) as WheatStage;
          applyWheatVisual(p);
        }
      }
    }
  }

  // кот-помощник снимает по одному яблоку с готовой яблони
  function catTakeApple(): boolean {
    const t = trees.find((x) => x.stage === 3 && x.resting <= 0 && x.fruits > 0);
    if (!t) return false;
    t.fruits--;
    applyTreeVisual(t);
    return true;
  }

  // только для QA: снова сделать все яблони спелыми и полными
  function ripeTree() {
    for (const t of trees) {
      t.stage = 3;
      t.resting = 0;
      t.moisture = 1;
      t.fruits = TREE_FRUITS;
      applyTreeVisual(t);
    }
  }

  return {
    update,
    catTakeApple,
    ripeTree,
    snapshot: () => ({
      trees: trees.map((t) => ({ stage: t.stage, fruits: t.fruits, moisture: Number(t.moisture.toFixed(2)), grow: Number(t.growTimer.toFixed(2)) })),
      bushes: bushes.map((b) => ({ ripe: b.ripe, timer: Number(b.timer.toFixed(2)) })),
      plots: plots.map((p) => ({ stage: p.stage, moisture: Number(p.moisture.toFixed(2)), timer: Number(p.timer.toFixed(2)) })),
    }),
  };
}
