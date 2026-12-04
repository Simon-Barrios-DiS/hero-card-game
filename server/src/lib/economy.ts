import type { HeroStatsJson } from '../db/schema';
import { HAS_FROZEN_RARITY, frozenRarityOf } from '../../../src/data/balanceTiers';

/** Reglas de economía que debe respetar el cliente. */
export const STARTING_TOKENS = 50;
export const TOKENS_PER_COMBAT_WIN = 5;
export const CARDS_PER_PACK = 5;
export const DECK_SIZE = 30;
export const MAX_TOKENS = 10_000_000;

export const MATCH_TARGETS = {
  classic: 10,
  quick: 3,
} as const;

export type MatchMode = keyof typeof MATCH_TARGETS;

export interface PackOffer {
  id: 'pack1' | 'pack3' | 'pack5' | 'pack10';
  packs: number;
  price: number;
  label: string;
}

export const PACK_OFFERS: readonly PackOffer[] = [
  { id: 'pack1', packs: 1, price: 10, label: '1 sobre' },
  { id: 'pack3', packs: 3, price: 20, label: '3 sobres' },
  { id: 'pack5', packs: 5, price: 40, label: '5 sobres' },
  { id: 'pack10', packs: 10, price: 70, label: '10 sobres' },
];

export function findOffer(id: string): PackOffer | undefined {
  return PACK_OFFERS.find((offer) => offer.id === id);
}

export const DECK_LIMITS = {
  SSR: 1,
  SR: 9,
  regular: 20,
} as const;

export type DeckTier = keyof typeof DECK_LIMITS;

export interface EconomyHero {
  id: number;
  stats: HeroStatsJson;
}

const SCORED_STATS = [
  'intelligence',
  'strength',
  'speed',
  'durability',
  'combat',
] as const;

export function overallRating(hero: EconomyHero): number {
  const total = SCORED_STATS.reduce(
    (sum, key) => sum + Math.max(0, Math.min(100, Number(hero.stats[key]) || 0)),
    0,
  );
  return Math.round(total / SCORED_STATS.length);
}

export function heroTier(hero: EconomyHero): DeckTier {
  if (HAS_FROZEN_RARITY) return frozenRarityOf(hero.id) ?? 'regular';
  const rating = overallRating(hero);
  if (rating >= 96) return 'SSR';
  if (rating >= 80) return 'SR';
  return 'regular';
}

export function duplicateRefund(hero: EconomyHero): number {
  const tier = heroTier(hero);
  if (tier === 'SSR') return 10;
  if (tier === 'SR') return 5;
  return 3;
}

export type Rng = () => number;

/** RNG criptográfico con buffer para no llamar a getRandomValues por carta. */
export function createSecureRng(): Rng {
  const buffer = new Uint32Array(64);
  let index = buffer.length;
  return () => {
    if (index >= buffer.length) {
      crypto.getRandomValues(buffer);
      index = 0;
    }
    return buffer[index++]! / 4_294_967_296;
  };
}

export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const result = items.slice();
  for (let cursor = result.length - 1; cursor > 0; cursor -= 1) {
    const swap = Math.floor(rng() * (cursor + 1));
    [result[cursor], result[swap]] = [result[swap]!, result[cursor]!];
  }
  return result;
}

export function sample<T>(items: readonly T[], count: number, rng: Rng): T[] {
  return shuffle(items, rng).slice(0, Math.max(0, Math.min(count, items.length)));
}

export interface PackCard<T extends EconomyHero = EconomyHero> {
  hero: T;
  duplicate: boolean;
  refund: number;
}

export interface PackDraw<T extends EconomyHero> {
  cards: PackCard<T>[];
  newCount: number;
  duplicateCount: number;
  refund: number;
  ownedHeroIds: number[];
  starterPlan: number[];
}

export interface DrawPacksOptions<T extends EconomyHero> {
  catalog: readonly T[];
  packs: number;
  ownedHeroIds: readonly number[];
  ownsAllCards: boolean;
  starterPlan: readonly number[];
  rng: Rng;
}

/**
 * El set inicial de una cuenta nueva cumple las cuotas del mazo:
 * 1 SSR + 9 SR + 20 comunes.
 */
export function createStarterPlan<T extends EconomyHero>(
  catalog: readonly T[],
  rng: Rng,
): number[] {
  const byTier: Record<DeckTier, T[]> = { SSR: [], SR: [], regular: [] };
  for (const hero of catalog) byTier[heroTier(hero)].push(hero);

  const picked: T[] = [];
  for (const tier of ['SSR', 'SR', 'regular'] as const) {
    picked.push(...sample(byTier[tier], DECK_LIMITS[tier], rng));
  }

  if (picked.length < DECK_SIZE) {
    const selected = new Set(picked.map((hero) => hero.id));
    for (const hero of shuffle(catalog, rng)) {
      if (picked.length >= DECK_SIZE) break;
      if (selected.has(hero.id)) continue;
      selected.add(hero.id);
      picked.push(hero);
    }
  }

  return shuffle(picked, rng)
    .slice(0, DECK_SIZE)
    .map((hero) => hero.id);
}

/**
 * Abre sobres con el mismo reparto que el cliente: 5 héroes distintos por
 * sobre, consumiendo primero el plan inicial y luego el catálogo.
 */
export function drawPacks<T extends EconomyHero>({
  catalog,
  packs,
  ownedHeroIds,
  ownsAllCards,
  starterPlan,
  rng,
}: DrawPacksOptions<T>): PackDraw<T> {
  const byId = new Map<number, T>(catalog.map((hero) => [hero.id, hero]));
  const owned = new Set<number>(ownedHeroIds);
  const plan = starterPlan.slice();
  const cards: PackCard<T>[] = [];
  let newCount = 0;
  let duplicateCount = 0;
  let refund = 0;

  for (let packIndex = 0; packIndex < packs; packIndex += 1) {
    const packHeroes: T[] = [];
    const packIds = new Set<number>();

    while (packHeroes.length < CARDS_PER_PACK && plan.length > 0) {
      const heroId = plan.shift();
      if (heroId === undefined || packIds.has(heroId)) continue;
      const hero = byId.get(heroId);
      if (!hero) continue;
      packIds.add(hero.id);
      packHeroes.push(hero);
    }

    const missing = CARDS_PER_PACK - packHeroes.length;
    if (missing > 0) {
      const reserved = new Set(plan);
      const pool = catalog.filter(
        (hero) => !packIds.has(hero.id) && !reserved.has(hero.id),
      );
      for (const hero of sample(pool, missing, rng)) {
        packIds.add(hero.id);
        packHeroes.push(hero);
      }
    }

    for (const hero of packHeroes) {
      const duplicate = ownsAllCards || owned.has(hero.id);
      const value = duplicate ? duplicateRefund(hero) : 0;
      if (duplicate) {
        duplicateCount += 1;
      } else {
        owned.add(hero.id);
        newCount += 1;
      }
      refund += value;
      cards.push({ hero, duplicate, refund: value });
    }
  }

  return {
    cards,
    newCount,
    duplicateCount,
    refund,
    ownedHeroIds: ownsAllCards ? [...ownedHeroIds] : [...owned],
    starterPlan: ownsAllCards ? [] : plan,
  };
}

export function nextTutorialState(
  singleBought: boolean,
  fiveBought: boolean,
  packs: number,
): { singleBought: boolean; fiveBought: boolean; completed: boolean } {
  const nextSingle = singleBought || packs === 1;
  const nextFive = fiveBought || packs >= 5;
  return {
    singleBought: nextSingle,
    fiveBought: nextFive,
    completed: nextSingle && nextFive,
  };
}

export interface DeckValidationHero extends EconomyHero {
  name: string;
}

export function validateDeck(
  heroIds: readonly number[],
  catalogById: ReadonlyMap<number, DeckValidationHero>,
  ownedIds: ReadonlySet<number>,
  ownsAllCards: boolean,
): string | null {
  if (heroIds.length > DECK_SIZE) {
    return `El mazo no puede tener más de ${DECK_SIZE} cartas.`;
  }
  if (new Set(heroIds).size !== heroIds.length) {
    return 'El mazo tiene héroes repetidos.';
  }

  const counts: Record<DeckTier, number> = { SSR: 0, SR: 0, regular: 0 };
  for (const id of heroIds) {
    const hero = catalogById.get(id);
    if (!hero) return `El héroe ${id} no existe.`;
    if (!ownsAllCards && !ownedIds.has(id)) {
      return `No tienes el héroe ${hero.name}.`;
    }
    const tier = heroTier(hero);
    counts[tier] += 1;
    if (counts[tier] > DECK_LIMITS[tier]) {
      if (tier === 'SSR') return `Solo puedes tener ${DECK_LIMITS.SSR} SSR en el mazo.`;
      if (tier === 'SR') return `Solo puedes tener ${DECK_LIMITS.SR} SR en el mazo.`;
      return `Solo puedes tener ${DECK_LIMITS.regular} cartas comunes.`;
    }
  }

  return null;
}
