// Ядро игры «Белёвская пастила»: состояние, цены, рецепты и экономика.
// Перенесено из 2D-версии (public/games/pastila.html), чтобы 3D и 2D считали одинаково.

export const GOAL = 1000;
export const PRICE_PASTILA = 40;
export const PRICE_BREAD = 18;
export const PRICE_BERRY_PASTILA = 55;
export const COST_TREE = 15;
export const COST_WHEAT = 5;
export const MAX_WATER = 5;
export const DAY_LENGTH = 240;
export const BERRY_REGROW = 9;
export const BERRY_YIELD = 2;

export type ResourceKey =
  | 'money'
  | 'apples'
  | 'berries'
  | 'wheat'
  | 'flour'
  | 'pastila'
  | 'berryPastila'
  | 'bread'
  | 'water';

export type Needs = Partial<Record<ResourceKey, number>>;
export type Recipe = 'classic' | 'berry';
export type UpgradeId = 'bucket' | 'garden' | 'field' | 'scales' | 'oven' | 'cat';

export interface UpgradeDef {
  id: UpgradeId;
  icon: string;
  name: string;
  desc: string;
  price: number;
}

export const UPGRADES: UpgradeDef[] = [
  { id: 'bucket', icon: '🪣', name: 'Большое ведро', desc: 'Запас воды 5 → 9', price: 100 },
  { id: 'garden', icon: '✂️', name: 'Садовые ножницы', desc: 'Яблони растут на 35% быстрее', price: 120 },
  { id: 'field', icon: '🌱', name: 'Чудо-удобрение', desc: 'Пшеница растёт на 35% быстрее', price: 90 },
  { id: 'scales', icon: '⚖️', name: 'Весы купца', desc: 'Ярмарка платит на 20% больше', price: 150 },
  { id: 'oven', icon: '🔥', name: 'Медный котёл', desc: 'Станции работают на 25% быстрее', price: 130 },
  { id: 'cat', icon: '🐈', name: 'Подушка для кота', desc: 'Кот собирает яблоки вдвое чаще', price: 80 },
];

export interface GameState extends Record<ResourceKey, number> {
  started: boolean;
  paused: boolean;
  won: boolean;
  showWin: boolean;
  totalEarned: number;
  totalApples: number;
  totalBerries: number;
  totalWheat: number;
  totalPastila: number;
  totalBerryPastila: number;
  totalBread: number;
  totalServed: number;
  upgrades: Record<UpgradeId, boolean>;
}

export function createGameState(): GameState {
  const upgrades = {} as Record<UpgradeId, boolean>;
  for (const u of UPGRADES) upgrades[u.id] = false;
  return {
    started: false,
    paused: false,
    won: false,
    showWin: false,
    money: 50,
    apples: 0,
    berries: 0,
    wheat: 0,
    flour: 0,
    pastila: 0,
    berryPastila: 0,
    bread: 0,
    water: 0,
    totalEarned: 0,
    totalApples: 0,
    totalBerries: 0,
    totalWheat: 0,
    totalPastila: 0,
    totalBerryPastila: 0,
    totalBread: 0,
    totalServed: 0,
    upgrades,
  };
}

export const RECIPE_NEEDS: Record<Recipe, Needs> = {
  classic: { apples: 3 },
  berry: { apples: 2, berries: 2 },
};

export const RES_ICON: Partial<Record<ResourceKey, string>> = {
  apples: '🍎',
  berries: '🍓',
  wheat: '🌾',
  flour: '🥣',
  pastila: '🍬',
  berryPastila: '🍓',
  bread: '🍞',
  water: '💧',
};

export function needsLabel(needs: Needs): string {
  const parts: string[] = [];
  for (const res in needs) {
    const k = res as ResourceKey;
    parts.push(needs[k] + (RES_ICON[k] || ''));
  }
  return parts.join(' ');
}

export function recipeFor(state: GameState): Recipe {
  return state.berries >= 2 && state.apples >= 2 ? 'berry' : 'classic';
}

export function recipeNeeds(recipe: Recipe): Needs {
  return RECIPE_NEEDS[recipe];
}

export function recipeLabel(recipe: Recipe): string {
  return recipe === 'berry' ? 'ягодная пастила' : 'классическая пастила';
}

export function canAfford(state: GameState, needs: Needs): boolean {
  for (const res in needs) {
    const k = res as ResourceKey;
    if (state[k] < (needs[k] || 0)) return false;
  }
  return true;
}

export function payNeeds(state: GameState, needs: Needs): boolean {
  if (!canAfford(state, needs)) return false;
  for (const res in needs) {
    const k = res as ResourceKey;
    state[k] -= needs[k] || 0;
  }
  return true;
}

export function addResource(state: GameState, key: ResourceKey, amount: number): void {
  state[key] += amount;
  if (key === 'apples') state.totalApples += amount;
  if (key === 'berries') state.totalBerries += amount;
  if (key === 'wheat') state.totalWheat += amount;
  if (key === 'pastila') state.totalPastila += amount;
  if (key === 'berryPastila') state.totalBerryPastila += amount;
  if (key === 'bread') state.totalBread += amount;
}

// ---------- вода и улучшения ----------

export function maxWater(state: GameState): number {
  return state.upgrades.bucket ? 9 : MAX_WATER;
}

export function collectWaterAction(state: GameState): { ok: boolean; message: string } {
  if (state.water >= maxWater(state)) {
    return { ok: false, message: 'Ведро уже полно (' + state.water + '/' + maxWater(state) + ')' };
  }
  state.water++;
  return { ok: true, message: '💧 Вода: ' + state.water + ' / ' + maxWater(state) };
}

export function buyUpgrade(state: GameState, id: UpgradeId): { ok: boolean; message: string } {
  const u = UPGRADES.find((x) => x.id === id);
  if (!u) return { ok: false, message: 'Неизвестное улучшение' };
  if (state.upgrades[id]) return { ok: false, message: u.icon + ' Уже куплено: ' + u.name };
  if (state.money < u.price) {
    return { ok: false, message: 'Не хватает монет: нужно ' + u.price + ' ₽' };
  }
  state.money -= u.price;
  state.upgrades[id] = true;
  return { ok: true, message: u.icon + ' Куплено: ' + u.name };
}

// ---------- продажа ----------

export function sellValue(state: GameState, mult = 1, night = false): number {
  const base = Math.round((state.pastila * PRICE_PASTILA + state.berryPastila * PRICE_BERRY_PASTILA + state.bread * PRICE_BREAD) * mult);
  return base > 0 ? base + (night ? Math.round(base * 0.25) : 0) : 0;
}

export interface SaleResult {
  ok: boolean;
  count: number;
  earn: number;
  nightBonus: number;
  total: number;
  message: string;
}

export function sellGoods(state: GameState, night: boolean): SaleResult {
  const mult = state.upgrades.scales ? 1.2 : 1;
  const earn = Math.round((state.pastila * PRICE_PASTILA + state.berryPastila * PRICE_BERRY_PASTILA + state.bread * PRICE_BREAD) * mult);
  if (earn <= 0) {
    return { ok: false, count: 0, earn: 0, nightBonus: 0, total: 0, message: 'Нечего продавать: сначала сделай пастилу или хлеб' };
  }
  const sold = { pastila: state.pastila, berryPastila: state.berryPastila, bread: state.bread };
  const count = sold.pastila + sold.berryPastila + sold.bread;
  state.pastila = 0;
  state.berryPastila = 0;
  state.bread = 0;
  const nightBonus = night ? Math.round(earn * 0.25) : 0;
  const total = earn + nightBonus;
  state.money += total;
  state.totalEarned += total;
  const parts: string[] = [];
  if (sold.pastila) parts.push('пастила×' + sold.pastila);
  if (sold.berryPastila) parts.push('ягодная×' + sold.berryPastila);
  if (sold.bread) parts.push('хлеб×' + sold.bread);
  return {
    ok: true,
    count,
    earn,
    nightBonus,
    total,
    message: '💰 ' + parts.join(' ') + ' → ' + total + ' ₽' + (nightBonus ? ' (🌙 +' + nightBonus + ')' : ''),
  };
}

// ---------- время суток ----------

export function nightAmount(phase: number): number {
  return (1 - Math.cos(phase * Math.PI * 2)) / 2;
}

export function isNight(phase: number): boolean {
  return nightAmount(phase) > 0.6;
}

// ---------- победа ----------

export function isWin(state: GameState): boolean {
  return !state.won && state.money >= GOAL;
}

export function markWin(state: GameState): boolean {
  if (!isWin(state)) return false;
  state.won = true;
  state.showWin = true;
  return true;
}

export const HUD_RESOURCES: { key: ResourceKey; icon: string; label: string }[] = [
  { key: 'money', icon: '💰', label: 'монеты' },
  { key: 'apples', icon: '🍎', label: 'яблоки' },
  { key: 'berries', icon: '🍓', label: 'земляника' },
  { key: 'wheat', icon: '🌾', label: 'пшеница' },
  { key: 'flour', icon: '🥣', label: 'мука' },
  { key: 'pastila', icon: '🍬', label: 'пастила' },
  { key: 'berryPastila', icon: '🍬', label: 'ягодная пастила' },
  { key: 'bread', icon: '🍞', label: 'хлеб' },
  { key: 'water', icon: '💧', label: 'вода' },
];
