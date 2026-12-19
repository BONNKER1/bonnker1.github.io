// Ядро игры «Белёвская пастила»: состояние, цены, рецепты и экономика.
// Перенесено из 2D-версии (public/games/pastila.html), чтобы 3D и 2D считали одинаково.

export const GOAL = 1000;
export const PRICE_PASTILA = 40;
export const PRICE_BREAD = 18;
export const PRICE_BERRY_PASTILA = 55;
export const COST_TREE = 15;
export const COST_WHEAT = 5;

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
}

export function createGameState(): GameState {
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
  };
}

export const RECIPE_NEEDS: Record<Recipe, Needs> = {
  classic: { apples: 3 },
  berry: { apples: 2, berries: 2 },
};

export function recipeFor(state: GameState): Recipe {
  return state.berries >= 2 && state.apples >= 2 ? 'berry' : 'classic';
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
}

export function sellValue(state: GameState, mult = 1, night = false): number {
  const base = Math.round((state.pastila * PRICE_PASTILA + state.berryPastila * PRICE_BERRY_PASTILA + state.bread * PRICE_BREAD) * mult);
  return base > 0 ? base + (night ? Math.round(base * 0.25) : 0) : 0;
}

export function isWin(state: GameState): boolean {
  return !state.won && state.money >= GOAL;
}

export const HUD_RESOURCES: { key: ResourceKey; icon: string; label: string }[] = [
  { key: 'money', icon: '💰', label: 'монеты' },
  { key: 'apples', icon: '🍎', label: 'яблоки' },
  { key: 'berries', icon: '🍓', label: 'земляника' },
  { key: 'wheat', icon: '🌾', label: 'пшеница' },
  { key: 'flour', icon: '🥣', label: 'мука' },
  { key: 'pastila', icon: '🍬', label: 'пастила' },
  { key: 'bread', icon: '🍞', label: 'хлеб' },
  { key: 'water', icon: '💧', label: 'вода' },
];
