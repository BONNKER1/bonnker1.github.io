// Покупатели на ярмарке: приходят с пожеланием, ждут у прилавка, покупают товар.
// 3D-персонажи из примитивов + облачко-спрайт с заказом и наградой.

import * as THREE from 'three';
import { PRICE_PASTILA, PRICE_BERRY_PASTILA, PRICE_BREAD, type GameState, type Needs, type ResourceKey } from './game-core';
import type { WorldRegister, WorldResult } from './garden';

type GoodKey = 'pastila' | 'berryPastila' | 'bread';

const GOOD_META: Record<GoodKey, { icon: string; name: string }> = {
  pastila: { icon: '🍬', name: 'пастила' },
  berryPastila: { icon: '🍓', name: 'ягодная' },
  bread: { icon: '🍞', name: 'хлеб' },
};

const CUSTOMER_PEOPLE = [
  { who: 'Бабушка Агафья', short: 'Агафья', icon: '👵', coat: '#8E6E9E', accent: '#F3E5F5', hair: '#D7CCC8', hat: 'shawl', skin: '#F1C79B' },
  { who: 'Купец Фрол', short: 'Фрол', icon: '🎩', coat: '#3E6B8C', accent: '#FFD54F', hair: '#4E342E', hat: 'tophat', skin: '#E8B98A' },
  { who: 'Пекарь Никита', short: 'Никита', icon: '👨‍🍳', coat: '#F5F0E1', accent: '#C62828', hair: '#5D4037', hat: 'chef', skin: '#F1C79B' },
  { who: 'Барышня Лиза', short: 'Лиза', icon: '🎀', coat: '#D96C8E', accent: '#FFF0F5', hair: '#8D6E63', hat: 'bow', skin: '#F6D2AE' },
  { who: 'Странник Мирон', short: 'Мирон', icon: '🎒', coat: '#6D8B5A', accent: '#D7CCC8', hair: '#3E2723', hat: 'hood', skin: '#D9A06B' },
  { who: 'Мальчуган Петя', short: 'Петя', icon: '🧢', coat: '#E0A24A', accent: '#42A5F5', hair: '#6D4C41', hat: 'cap', skin: '#F1C79B' },
  { who: 'Кума Аксинья', short: 'Аксинья', icon: '🧣', coat: '#B85C4A', accent: '#FFE082', hair: '#A1887F', hat: 'scarf', skin: '#E8B98A' },
] as const;

type Person = (typeof CUSTOMER_PEOPLE)[number];

export const CUSTOMER_SPOTS = [
  { x: -8, z: 13.0 },
  { x: 0, z: 13.0 },
  { x: 8, z: 13.0 },
];
const ENTRY_X = 18.5;
const EXIT_X = 27.5;

export interface CustomerObj {
  id: number;
  def: Person;
  slot: number;
  needs: Needs;
  reward: number;
  state: 'in' | 'waiting' | 'out';
  x: number;
  z: number;
  speed: number;
  walk: number;
  group: THREE.Group;
  bubble: THREE.Sprite;
  bubbleTex: THREE.CanvasTexture;
}

export interface CustomersHandle {
  update: (dt: number) => void;
  spawn: (slotIndex?: number) => CustomerObj | null;
  clear: () => void;
  list: () => CustomerObj[];
  snapshot: () => unknown;
}

function pick<T>(arr: T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)];
}

export function makeWish(rng: () => number = Math.random): { needs: Needs; reward: number } {
  const keys: GoodKey[] = ['pastila', 'berryPastila', 'bread'];
  const needs: Needs = {};
  const primary = pick(keys, rng);
  if (rng() < 0.45) {
    needs[primary] = rng() < 0.6 ? 1 : 2;
    const second = pick(keys.filter((k) => k !== primary), rng);
    needs[second] = rng() < 0.6 ? 1 : 2;
  } else {
    const r = rng();
    needs[primary] = r < 0.42 ? 1 : r < 0.8 ? 2 : 3;
  }
  let base = 0;
  for (const k of keys) {
    const q = needs[k] || 0;
    const price = k === 'pastila' ? PRICE_PASTILA : k === 'berryPastila' ? PRICE_BERRY_PASTILA : PRICE_BREAD;
    base += q * price;
  }
  return { needs, reward: Math.round((base * 1.4 + 10) / 5) * 5 };
}

function wishText(needs: Needs): string {
  const parts: string[] = [];
  for (const k of Object.keys(needs) as ResourceKey[]) {
    const meta = GOOD_META[k as GoodKey];
    if (meta) parts.push(meta.icon + '×' + needs[k]);
  }
  return parts.join(' + ');
}

function missingText(needs: Needs, state: GameState): string {
  const parts: string[] = [];
  for (const k of Object.keys(needs) as ResourceKey[]) {
    const lack = (needs[k] || 0) - state[k];
    if (lack > 0) {
      const meta = GOOD_META[k as GoodKey];
      parts.push(meta ? meta.icon + '×' + lack : String(lack));
    }
  }
  return parts.join(', ');
}

const palette = new Map<string, THREE.MeshStandardMaterial>();
const custHitMat = new THREE.MeshBasicMaterial({ visible: false });
function colorMat(color: string): THREE.MeshStandardMaterial {
  let m = palette.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color });
    palette.set(color, m);
  }
  return m;
}

function buildPerson(def: Person): THREE.Group {
  const g = new THREE.Group();
  const coat = colorMat(def.coat);
  const skin = colorMat(def.skin);
  const accent = colorMat(def.accent);
  const hair = colorMat(def.hair);

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, 1.05, 10), coat);
  body.position.y = 0.68;
  body.castShadow = true;
  g.add(body);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 10), accent);
  belt.position.y = 0.76;
  g.add(belt);

  for (const sx of [-0.42, 0.42]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.72, 7), coat);
    arm.position.set(sx, 0.92, 0);
    arm.rotation.z = sx > 0 ? -0.12 : 0.12;
    arm.castShadow = true;
    g.add(arm);
  }

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 10), skin);
  head.position.y = 1.44;
  head.castShadow = true;
  g.add(head);

  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.285, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
  hairBack.position.set(0, 1.46, -0.02);
  g.add(hairBack);

  if (def.hat === 'tophat') {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.23, 0.34, 10), accent);
    crown.position.y = 1.83;
    g.add(crown);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 10), accent);
    brim.position.y = 1.67;
    g.add(brim);
  } else if (def.hat === 'chef') {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.2, 0.36, 10), accent);
    crown.position.y = 1.88;
    g.add(crown);
  } else if (def.hat === 'cap') {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.13, 10), accent);
    cap.position.y = 1.69;
    g.add(cap);
    const peak = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.26), accent);
    peak.position.set(0, 1.65, 0.26);
    g.add(peak);
  } else if (def.hat === 'shawl' || def.hat === 'hood' || def.hat === 'scarf') {
    const shawl = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.42, 10), accent);
    shawl.position.y = 1.68;
    g.add(shawl);
  } else {
    const bow = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.16), accent);
    bow.position.y = 1.71;
    g.add(bow);
  }

  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.22, 10), colorMat('#3e2a20'));
  legs.position.y = 0.11;
  g.add(legs);

  return g;
}

function makeBubble(def: Person, needs: Needs, reward: number): { sprite: THREE.Sprite; tex: THREE.CanvasTexture } {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 256;
  const g = cv.getContext('2d');
  if (g) {
    g.clearRect(0, 0, 512, 256);
    const r = 34;
    g.beginPath();
    g.moveTo(r + 12, 12);
    g.lineTo(512 - r - 12, 12);
    g.quadraticCurveTo(512 - 12, 12, 512 - 12, 12 + r);
    g.lineTo(512 - 12, 256 - r - 36);
    g.quadraticCurveTo(512 - 12, 256 - 36, 512 - r - 12, 256 - 36);
    g.lineTo(286, 256 - 36);
    g.lineTo(256, 248);
    g.lineTo(226, 256 - 36);
    g.lineTo(r + 12, 256 - 36);
    g.quadraticCurveTo(12, 256 - 36, 12, 256 - r - 36);
    g.lineTo(12, 12 + r);
    g.quadraticCurveTo(12, 12, r + 12, 12);
    g.closePath();
    g.fillStyle = 'rgba(255, 249, 234, 0.96)';
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = '#6b4a2e';
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#3e2412';
    g.font = 'bold 34px Georgia, serif';
    g.fillText(def.icon + ' ' + def.short, 256, 56);
    g.font = 'bold 50px "Segoe UI", Arial, sans-serif';
    g.fillStyle = '#1f5b3c';
    g.fillText(wishText(needs), 256, 126);
    g.font = 'bold 34px Georgia, serif';
    g.fillStyle = '#8a5a1a';
    g.fillText('✓ ' + reward + ' ₽', 256, 186);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.5, 1.25, 1);
  sprite.position.set(0, 2.62, 0);
  return { sprite, tex };
}

export function buildCustomers(
  scene: THREE.Scene,
  register: WorldRegister,
  state: GameState,
): CustomersHandle {
  const customers: CustomerObj[] = [];
  let nextId = 1;
  let spawnTimer = 3.0;
  const rng = () => Math.random();

  function removeCustomer(c: CustomerObj) {
    register('cust:' + c.id, null);
    scene.remove(c.group);
    c.bubbleTex.dispose();
  }

  function spawn(forceSlot?: number): CustomerObj | null {
    const usedSlots = new Set(customers.filter((c) => c.state !== 'out').map((c) => c.slot));
    let slot = -1;
    if (forceSlot !== undefined && forceSlot >= 0 && forceSlot < CUSTOMER_SPOTS.length && !usedSlots.has(forceSlot)) {
      slot = forceSlot;
    } else {
      const free = CUSTOMER_SPOTS.map((_, i) => i).filter((i) => !usedSlots.has(i));
      if (!free.length) return null;
      slot = pick(free, rng);
    }
    const usedWho = new Set(customers.filter((c) => c.state !== 'out').map((c) => c.def.who));
    const freePeople = CUSTOMER_PEOPLE.filter((p) => !usedWho.has(p.who));
    const def = pick(freePeople.length ? freePeople : [...CUSTOMER_PEOPLE], rng);
    const wish = makeWish(rng);

    const group = buildPerson(def);
    const bubbleData = makeBubble(def, wish.needs, wish.reward);
    group.add(bubbleData.sprite);
    const custHit = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.4, 1.15), custHitMat);
    custHit.position.y = 1.2;
    group.add(custHit);
    const spot = CUSTOMER_SPOTS[slot];
    const c: CustomerObj = {
      id: nextId++,
      def,
      slot,
      needs: wish.needs,
      reward: wish.reward,
      state: 'in',
      x: ENTRY_X,
      z: spot.z,
      speed: 6.0,
      walk: 0,
      group,
      bubble: bubbleData.sprite,
      bubbleTex: bubbleData.tex,
    };
    group.userData.world = 'cust:' + c.id;
    group.userData.interact = def.who;
    group.position.set(c.x, 0, c.z);
    group.rotation.y = -Math.PI / 2;
    scene.add(group);
    customers.push(c);

    register('cust:' + c.id, {
      hint: () => {
        if (c.state !== 'waiting') return '';
        return c.def.icon + ' ' + c.def.short + ': ' + wishText(c.needs) + ' → ' + c.reward + ' ₽';
      },
      act: (): WorldResult => {
        if (c.state !== 'waiting') return { ok: false, message: '' };
        const miss = missingText(c.needs, state);
        if (miss) {
          return {
            ok: false,
            message: c.def.icon + ' ' + c.def.short + ' просит ' + wishText(c.needs) + ' — не хватает ' + miss,
          };
        }
        for (const k of Object.keys(c.needs) as ResourceKey[]) {
          state[k] -= c.needs[k] || 0;
        }
        state.money += c.reward;
        state.totalEarned += c.reward;
        state.totalServed++;
        c.state = 'out';
        c.bubble.visible = false;
        return { ok: true, message: c.def.icon + ' ' + c.def.who + ': спасибо! +' + c.reward + ' ₽' };
      },
    });
    return c;
  }

  function update(dt: number) {
    // спавн новых покупателей, пока есть свободные места
    const active = customers.filter((c) => c.state !== 'out').length;
    if (active < CUSTOMER_SPOTS.length) {
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        const created = spawn();
        const nowActive = active + (created ? 1 : 0);
        spawnTimer = nowActive < CUSTOMER_SPOTS.length ? 6 + rng() * 3 : 2.5 + rng();
      }
    }

    for (let i = customers.length - 1; i >= 0; i--) {
      const c = customers[i];
      const spot = CUSTOMER_SPOTS[c.slot];
      let moving = false;
      if (c.state === 'in') {
        c.x -= c.speed * dt;
        moving = true;
        if (c.x <= spot.x) {
          c.x = spot.x;
          c.state = 'waiting';
          moving = false;
        }
      } else if (c.state === 'out') {
        c.x += c.speed * 1.15 * dt;
        moving = true;
        if (c.x > EXIT_X) {
          removeCustomer(c);
          customers.splice(i, 1);
          continue;
        }
      }
      if (moving) c.walk += dt * 9;
      const bounce = moving ? Math.abs(Math.sin(c.walk)) * 0.055 : Math.sin(c.walk * 0.3) * 0.012;
      c.group.position.set(c.x, bounce, c.z);
      if (c.state === 'waiting') c.group.rotation.y = Math.PI;
      else if (c.state === 'in') c.group.rotation.y = -Math.PI / 2;
      else c.group.rotation.y = Math.PI / 2;
    }
  }

  function clear() {
    for (let i = customers.length - 1; i >= 0; i--) removeCustomer(customers[i]);
    customers.length = 0;
    spawnTimer = 3.0;
  }

  return {
    update,
    spawn,
    clear,
    list: () => customers,
    snapshot: () =>
      customers.map((c) => ({
        id: c.id,
        who: c.def.who,
        short: c.def.short,
        slot: c.slot,
        state: c.state,
        x: Number(c.x.toFixed(2)),
        z: c.z,
        needs: c.needs,
        reward: c.reward,
      })),
  };
}
