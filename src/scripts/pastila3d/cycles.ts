// Производственные циклы 3D-игры: мануфактура (пастила), мукомольня (мука), пекарня (хлеб).
// Логика повторяет 2D-версию, чтобы 2D и 3D считали одинаково.

import {
  addResource,
  canAfford,
  payNeeds,
  recipeFor,
  recipeNeeds,
  needsLabel,
  type GameState,
  type Recipe,
} from './game-core';

export interface CycleResult {
  ok: boolean;
  message: string;
  changed: boolean;
}

const res = (ok: boolean, message: string, changed = false): CycleResult => ({ ok, message, changed });

// ============================================================
// МАНУФАКТУРА: мойка → котёл → сито → сушка → нарезка
// ============================================================
export type FactoryStage =
  | 'idle'
  | 'washing'
  | 'washed'
  | 'steaming'
  | 'steamed'
  | 'rubbing'
  | 'pureed'
  | 'drying'
  | 'dried'
  | 'cutting';

export interface FactoryState {
  stage: FactoryStage;
  recipe: Recipe;
  timer: number;
  rub: number;
  cuts: number;
  dry: number;
  doneFlash: number;
  doneRecipe: Recipe;
}

export const FACTORY_WASH_TIME = 1.3;
export const FACTORY_STEAM_TIME = 2.2;
export const FACTORY_DRY_TIME = 6.0;
export const FACTORY_RUB_NEED = 3;
export const FACTORY_CUT_NEED = 3;

export function createFactoryState(): FactoryState {
  return { stage: 'idle', recipe: 'classic', timer: 0, rub: 0, cuts: 0, dry: 0, doneFlash: 0, doneRecipe: 'classic' };
}

function factoryReset(f: FactoryState) {
  f.stage = 'idle';
  f.timer = 0;
  f.rub = 0;
  f.cuts = 0;
  f.dry = 0;
  f.recipe = 'classic';
}

function stationSpeed(state: GameState): number {
  return state.upgrades.oven ? 1.25 : 1;
}

export function factoryProgress(f: FactoryState): number {
  if (f.stage === 'washing') return Math.min(1, f.timer / FACTORY_WASH_TIME);
  if (f.stage === 'steaming') return Math.min(1, f.timer / FACTORY_STEAM_TIME);
  if (f.stage === 'drying') return Math.min(1, f.dry || f.timer / FACTORY_DRY_TIME);
  return 0;
}

export function factoryAction(f: FactoryState, state: GameState, key: string): CycleResult {
  if (key === 'wash') {
    if (f.stage === 'idle') {
      const r = recipeFor(state);
      const needs = recipeNeeds(r);
      if (!canAfford(state, needs)) {
        return res(false, 'Для пастилы нужно ' + needsLabel(needs) + ' — собери в саду');
      }
      payNeeds(state, needs);
      f.recipe = r;
      f.stage = 'washing';
      f.timer = 0;
      return res(
        true,
        r === 'berry'
          ? 'Мойка: 2🍎 + 2🍓 — будет ягодная пастила'
          : 'Мойка: 3🍎 — начинаем классическую пастилу',
        true,
      );
    }
    if (f.stage === 'washing') return res(false, 'Яблоки уже моются… ' + Math.round(factoryProgress(f) * 100) + '%');
    if (f.stage === 'washed') return res(false, 'Яблоки вымыты — неси в котёл');
    return res(false, 'Партия уже в работе — ищи нужный станок');
  }

  if (key === 'stove') {
    if (f.stage === 'washed') {
      f.stage = 'steaming';
      f.timer = 0;
      return res(true, 'Котёл: яблоки увариваются на огне');
    }
    if (f.stage === 'steaming') return res(false, 'Увариваются… ' + Math.round(factoryProgress(f) * 100) + '%');
    if (f.stage === 'steamed') return res(false, 'Уварены — протри через сито');
    if (f.stage === 'idle') return res(false, 'Сначала вымой яблоки на мойке');
    return res(false, 'Котёл пока ждёт: партия на другом станке');
  }

  if (key === 'sieve') {
    if (f.stage === 'steamed' || f.stage === 'rubbing') {
      f.stage = 'rubbing';
      f.rub++;
      if (f.rub >= FACTORY_RUB_NEED) {
        f.stage = 'pureed';
        return res(true, 'Пюре готово — разложи на решётки');
      }
      return res(true, 'Протираем: ' + f.rub + ' / ' + FACTORY_RUB_NEED);
    }
    if (f.stage === 'pureed') return res(false, 'Пюре готово — разложи на решётки');
    if (f.stage === 'steaming') return res(false, 'Ещё уваривается в котле');
    if (f.stage === 'idle') return res(false, 'Сначала вымой и увари яблоки');
    return res(false, 'Сито пока ждёт уваренные яблоки');
  }

  if (key === 'dry') {
    if (f.stage === 'pureed') {
      f.stage = 'drying';
      f.timer = 0;
      f.dry = 0;
      return res(true, 'Пюре разложено на решётки — сушится');
    }
    if (f.stage === 'drying') return res(false, 'Пастила сушится… ' + Math.round(factoryProgress(f) * 100) + '%');
    if (f.stage === 'dried') return res(false, 'Пласты готовы — нарезай на столе');
    if (f.stage === 'idle') return res(false, 'Решётки ждут пюре: сначала свари и протри яблоки');
    return res(false, 'Решётки пока ждут: партия на другом станке');
  }

  if (key === 'cut') {
    if (f.stage === 'dried' || f.stage === 'cutting') {
      f.stage = 'cutting';
      f.cuts++;
      if (f.cuts >= FACTORY_CUT_NEED) {
        const berry = f.recipe === 'berry';
        const key2 = berry ? 'berryPastila' : 'pastila';
        addResource(state, key2, 1);
        f.doneFlash = 1.2;
        f.doneRecipe = f.recipe;
        factoryReset(f);
        return res(
          true,
          berry ? 'Готово: ягодная пастила! Неси на ярмарку' : 'Готово: классическая пастила! Неси на ярмарку',
          true,
        );
      }
      return res(true, 'Нарезаем: ' + f.cuts + ' / ' + FACTORY_CUT_NEED);
    }
    if (f.stage === 'idle') return res(false, 'Сначала помой яблоки, увари, протри и высуши');
    return res(false, 'Стол ждёт высохшие пласты');
  }

  return res(false, 'Неизвестный станок');
}

export function factoryTick(f: FactoryState, state: GameState, dt: number): string | null {
  f.doneFlash = Math.max(0, f.doneFlash - dt);
  const speed = stationSpeed(state);
  if (f.stage === 'washing') {
    f.timer += dt * speed;
    if (f.timer >= FACTORY_WASH_TIME) {
      f.stage = 'washed';
      f.timer = 0;
      return 'Яблоки вымыты — неси в котёл';
    }
  } else if (f.stage === 'steaming') {
    f.timer += dt * speed;
    if (f.timer >= FACTORY_STEAM_TIME) {
      f.stage = 'steamed';
      f.timer = 0;
      return 'Яблоки уварены — протри через сито';
    }
  } else if (f.stage === 'drying') {
    f.timer += dt * speed;
    f.dry = Math.min(1, f.timer / FACTORY_DRY_TIME);
    if (f.dry >= 1) {
      f.stage = 'dried';
      f.timer = 0;
      return 'Пласты высохли — нарезай на столе';
    }
  }
  return null;
}

export function factoryHint(f: FactoryState, state: GameState, key: string): string {
  if (key === 'wash') {
    if (f.stage === 'washing') return 'Мойка: моем яблоки… ' + Math.round(factoryProgress(f) * 100) + '%';
    if (f.stage === 'washed') return 'Мойка: яблоки вымыты — в котёл';
    if (f.stage !== 'idle') return 'Мойка: партия уже в работе';
    const r = recipeFor(state);
    const needs = recipeNeeds(r);
    if (!canAfford(state, needs)) return 'Мойка: нужно ' + needsLabel(needs) + ' — собери в саду';
    return 'Помыть ' + needsLabel(needs) + (r === 'berry' ? ' (ягодная)' : ' (классическая)');
  }
  if (key === 'stove') {
    if (f.stage === 'washed') return 'Уварить яблоки в котле';
    if (f.stage === 'steaming') return 'Котёл: увариваются… ' + Math.round(factoryProgress(f) * 100) + '%';
    if (f.stage === 'steamed') return 'Котёл: уварены — протри в сито';
    return 'Котёл: пока нечего уваривать';
  }
  if (key === 'sieve') {
    if (f.stage === 'steamed' || f.stage === 'rubbing') return 'Протереть пюре (' + f.rub + '/' + FACTORY_RUB_NEED + ')';
    if (f.stage === 'pureed') return 'Сито: пюре готово — на решётки';
    return 'Сито: пока нечего протирать';
  }
  if (key === 'dry') {
    if (f.stage === 'pureed') return 'Разложить пюре на решётки';
    if (f.stage === 'drying') return 'Сушка: сохнет… ' + Math.round(factoryProgress(f) * 100) + '%';
    if (f.stage === 'dried') return 'Сушка: пласты готовы — нарезать';
    return 'Решётки ждут пюре';
  }
  if (key === 'cut') {
    if (f.stage === 'dried' || f.stage === 'cutting') return 'Нарезать пастилу (' + (f.stage === 'cutting' ? f.cuts : 0) + '/' + FACTORY_CUT_NEED + ')';
    return 'Стол нарезки: сначала свари пастилу';
  }
  return '';
}

// ============================================================
// МУКОМОЛЬНЯ: зерно → помол → просев → мешок
// ============================================================
export type MillStage = 'idle' | 'grinding' | 'ground' | 'sifting' | 'sifted';

export interface MillState {
  stage: MillStage;
  timer: number;
  sift: number;
  doneFlash: number;
}

export const MILL_GRIND_TIME = 2.4;
export const MILL_SIFT_NEED = 3;
export const MILL_YIELD = 2;
export const MILL_GRAIN_COST = 2;

export function createMillState(): MillState {
  return { stage: 'idle', timer: 0, sift: 0, doneFlash: 0 };
}

function millReset(m: MillState) {
  m.stage = 'idle';
  m.timer = 0;
  m.sift = 0;
}

export function millProgress(m: MillState): number {
  return m.stage === 'grinding' ? Math.min(1, m.timer / MILL_GRIND_TIME) : 0;
}

export function millAction(m: MillState, state: GameState, key: string): CycleResult {
  if (key === 'grain') {
    if (m.stage !== 'idle') return res(false, 'Партия уже в работе — следи за подсказкой');
    if (state.wheat < MILL_GRAIN_COST) {
      return res(false, 'Для помола нужно ' + MILL_GRAIN_COST + '🌾 — вырасти пшеницу в поле');
    }
    state.wheat -= MILL_GRAIN_COST;
    m.stage = 'grinding';
    m.timer = 0;
    return res(true, 'Мельница: зерно засыпано, жернова мелют', true);
  }
  if (key === 'stones') {
    if (m.stage === 'grinding') return res(false, 'Жернова мелют… ' + Math.round(millProgress(m) * 100) + '%');
    if (m.stage === 'ground' || m.stage === 'sifting') return res(false, 'Мука смолота — просей через сито');
    if (m.stage === 'sifted') return res(false, 'Мука просеяна — наполни мешок');
    return res(false, 'Сначала засыпь зерно в бункер');
  }
  if (key === 'sift') {
    if (m.stage === 'ground' || m.stage === 'sifting') {
      m.stage = 'sifting';
      m.sift++;
      if (m.sift >= MILL_SIFT_NEED) {
        m.stage = 'sifted';
        return res(true, 'Мука просеяна — наполни мешок');
      }
      return res(true, 'Просеиваем: ' + m.sift + ' / ' + MILL_SIFT_NEED);
    }
    if (m.stage === 'grinding') return res(false, 'Жернова ещё мелют…');
    if (m.stage === 'sifted') return res(false, 'Мука просеяна — наполни мешок');
    return res(false, 'Сначала засыпь зерно и смели муку');
  }
  if (key === 'sack') {
    if (m.stage === 'sifted') {
      addResource(state, 'flour', MILL_YIELD);
      m.doneFlash = 1.2;
      millReset(m);
      return res(true, 'Готово: ' + MILL_YIELD + ' муки! Неси в пекарню', true);
    }
    if (m.stage === 'grinding') return res(false, 'Жернова ещё мелют…');
    if (m.stage === 'ground' || m.stage === 'sifting') return res(false, 'Сначала просей муку через сито');
    return res(false, 'Мешок пуст: сначала засыпь зерно');
  }
  return res(false, 'Неизвестный станок');
}

export function millTick(m: MillState, state: GameState, dt: number): string | null {
  m.doneFlash = Math.max(0, m.doneFlash - dt);
  if (m.stage !== 'grinding') return null;
  m.timer += dt * stationSpeed(state);
  if (m.timer >= MILL_GRIND_TIME) {
    m.stage = 'ground';
    m.timer = 0;
    return 'Мука смолота — просей через сито';
  }
  return null;
}

export function millHint(m: MillState, state: GameState, key: string): string {
  if (key === 'grain') {
    if (m.stage !== 'idle') return 'Бункер: партия уже в работе';
    return state.wheat >= MILL_GRAIN_COST
      ? 'Засыпать зерно (' + MILL_GRAIN_COST + '🌾)'
      : 'Бункер: нужно ' + MILL_GRAIN_COST + '🌾 — вырасти пшеницу в поле';
  }
  if (key === 'stones') {
    if (m.stage === 'grinding') return 'Жернова мелют… ' + Math.round(millProgress(m) * 100) + '%';
    if (m.stage === 'ground' || m.stage === 'sifting') return 'Жернова: мука смолота — в сито';
    if (m.stage === 'sifted') return 'Жернова: мука просеяна — в мешок';
    return 'Жернова ждут зерно';
  }
  if (key === 'sift') {
    if (m.stage === 'ground' || m.stage === 'sifting') return 'Просеять муку (' + m.sift + '/' + MILL_SIFT_NEED + ')';
    if (m.stage === 'sifted') return 'Сито: мука просеяна — в мешок';
    return 'Сито: пока нечего просеивать';
  }
  if (key === 'sack') {
    if (m.stage === 'sifted') return 'Наполнить мешок (+' + MILL_YIELD + ' 🥣)';
    return 'Мешок ждёт просеянную муку';
  }
  return '';
}

// ============================================================
// ПЕКАРНЯ: тесто → печь → полка
// ============================================================
export type BakeryStage = 'idle' | 'kneading' | 'kneaded' | 'baking' | 'baked';

export interface BakeryState {
  stage: BakeryStage;
  timer: number;
  knead: number;
  doneFlash: number;
}

export const BAKERY_KNEAD_NEED = 3;
export const BAKERY_BAKE_TIME = 2.6;
export const BAKERY_YIELD = 2;
export const BAKERY_FLOUR_COST = 2;

export function createBakeryState(): BakeryState {
  return { stage: 'idle', timer: 0, knead: 0, doneFlash: 0 };
}

function bakeryReset(b: BakeryState) {
  b.stage = 'idle';
  b.timer = 0;
  b.knead = 0;
}

export function bakeryProgress(b: BakeryState): number {
  return b.stage === 'baking' ? Math.min(1, b.timer / BAKERY_BAKE_TIME) : 0;
}

export function bakeryAction(b: BakeryState, state: GameState, key: string): CycleResult {
  if (key === 'dough') {
    if (b.stage === 'idle') {
      if (state.flour < BAKERY_FLOUR_COST) {
        return res(false, 'Для теста нужно ' + BAKERY_FLOUR_COST + '🥣 — смели муку на мукомольне');
      }
      state.flour -= BAKERY_FLOUR_COST;
      b.stage = 'kneading';
      b.knead = 1;
      return res(true, 'Замешиваем тесто: 1 / ' + BAKERY_KNEAD_NEED, true);
    }
    if (b.stage === 'kneading') {
      b.knead = Math.min(BAKERY_KNEAD_NEED, b.knead + 1);
      if (b.knead >= BAKERY_KNEAD_NEED) {
        b.stage = 'kneaded';
        return res(true, 'Тесто готово — ставь в печь');
      }
      return res(true, 'Замешиваем тесто: ' + b.knead + ' / ' + BAKERY_KNEAD_NEED);
    }
    if (b.stage === 'kneaded') return res(false, 'Тесто готово — ставь в печь');
    if (b.stage === 'baking') return res(false, 'Хлеб печётся… ' + Math.round(bakeryProgress(b) * 100) + '%');
    return res(false, 'Хлеб готов — забери с полки');
  }
  if (key === 'oven') {
    if (b.stage === 'kneaded') {
      b.stage = 'baking';
      b.timer = 0;
      return res(true, 'Хлеб в печи!');
    }
    if (b.stage === 'baking') return res(false, 'Печётся… ' + Math.round(bakeryProgress(b) * 100) + '%');
    if (b.stage === 'baked') return res(false, 'Хлеб готов — забери с полки');
    return res(false, 'Сначала замеси тесто из ' + BAKERY_FLOUR_COST + '🥣');
  }
  if (key === 'bread') {
    if (b.stage === 'baked') {
      addResource(state, 'bread', BAKERY_YIELD);
      b.doneFlash = 1.2;
      bakeryReset(b);
      return res(true, 'Готово: ' + BAKERY_YIELD + ' хлеба! Неси на ярмарку', true);
    }
    if (b.stage === 'baking') return res(false, 'Ещё печётся… ' + Math.round(bakeryProgress(b) * 100) + '%');
    return res(false, 'Полка пуста: испеки хлеб в печи');
  }
  return res(false, 'Неизвестный станок');
}

export function bakeryTick(b: BakeryState, state: GameState, dt: number): string | null {
  b.doneFlash = Math.max(0, b.doneFlash - dt);
  if (b.stage !== 'baking') return null;
  b.timer += dt * stationSpeed(state);
  if (b.timer >= BAKERY_BAKE_TIME) {
    b.stage = 'baked';
    b.timer = 0;
    return 'Хлеб испёкся — забери с полки';
  }
  return null;
}

export function bakeryHint(b: BakeryState, state: GameState, key: string): string {
  if (key === 'dough') {
    if (b.stage === 'idle') {
      return state.flour >= BAKERY_FLOUR_COST
        ? 'Замесить тесто (' + BAKERY_FLOUR_COST + '🥣)'
        : 'Квашня: нужно ' + BAKERY_FLOUR_COST + '🥣 — смели муку на мукомольне';
    }
    if (b.stage === 'kneading') return 'Месить тесто (' + b.knead + '/' + BAKERY_KNEAD_NEED + ')';
    if (b.stage === 'kneaded') return 'Тесто готово — ставь в печь';
    if (b.stage === 'baking') return 'Хлеб печётся… ' + Math.round(bakeryProgress(b) * 100) + '%';
    return 'Хлеб готов — забери с полки';
  }
  if (key === 'oven') {
    if (b.stage === 'kneaded') return 'Поставить тесто в печь';
    if (b.stage === 'baking') return 'Печётся… ' + Math.round(bakeryProgress(b) * 100) + '%';
    if (b.stage === 'baked') return 'Печь: хлеб готов — забери с полки';
    return 'Печь ждёт тесто';
  }
  if (key === 'bread') {
    if (b.stage === 'baked') return 'Забрать хлеб (+' + BAKERY_YIELD + ' 🍞)';
    if (b.stage === 'baking') return 'Полка: хлеб ещё печётся';
    return 'Полка пуста';
  }
  return '';
}

// Объединённая подсказка для станции по её id из интерьера ('manufacture:wash').
export function stationHint(
  id: string,
  factory: FactoryState,
  mill: MillState,
  bakery: BakeryState,
  state: GameState,
): string {
  const [room, key] = id.split(':');
  if (room === 'manufacture') return factoryHint(factory, state, key);
  if (room === 'mill') return millHint(mill, state, key);
  if (room === 'bakery') return bakeryHint(bakery, state, key);
  return '';
}

export function stationAction(
  id: string,
  factory: FactoryState,
  mill: MillState,
  bakery: BakeryState,
  state: GameState,
): CycleResult {
  const [room, key] = id.split(':');
  if (room === 'manufacture') return factoryAction(factory, state, key);
  if (room === 'mill') return millAction(mill, state, key);
  if (room === 'bakery') return bakeryAction(bakery, state, key);
  return res(false, 'Неизвестный станок');
}

export interface CycleMessages {
  messages: string[];
  changed: boolean;
}

export function tickCycles(
  factory: FactoryState,
  mill: MillState,
  bakery: BakeryState,
  state: GameState,
  dt: number,
): CycleMessages {
  const messages: string[] = [];
  const f = factoryTick(factory, state, dt);
  if (f) messages.push(f);
  const m = millTick(mill, state, dt);
  if (m) messages.push(m);
  const b = bakeryTick(bakery, state, dt);
  if (b) messages.push(b);
  return { messages, changed: false };
}
