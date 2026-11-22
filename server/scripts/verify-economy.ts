import {
  DECK_LIMITS,
  createSecureRng,
  createStarterPlan,
  drawPacks,
  heroTier,
  type EconomyHero,
} from '../src/lib/economy';

function fakeCatalog(): EconomyHero[] {
  const stats = (value: number) => ({
    intelligence: value,
    strength: value,
    speed: value,
    durability: value,
    power: value,
    combat: value,
  });

  const heroes: EconomyHero[] = [];
  for (let id = 1; id <= 400; id += 1) {
    const value = id <= 20 ? 100 : id <= 120 ? 85 : 50;
    heroes.push({ id, stats: stats(value) });
  }
  return heroes;
}

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

const catalog = fakeCatalog();
const rng = createSecureRng();

const plan = createStarterPlan(catalog, rng);
assert(plan.length === 30, `El plan inicial debe tener 30 cartas, tiene ${plan.length}`);
assert(new Set(plan).size === 30, 'El plan inicial tiene cartas repetidas');

const planTiers = { SSR: 0, SR: 0, regular: 0 };
for (const id of plan) {
  planTiers[heroTier(catalog[id - 1]!)] += 1;
}
assert(planTiers.SSR === DECK_LIMITS.SSR, `SSR: ${planTiers.SSR}`);
assert(planTiers.SR === DECK_LIMITS.SR, `SR: ${planTiers.SR}`);
assert(planTiers.regular === DECK_LIMITS.regular, `regular: ${planTiers.regular}`);

const firstDraw = drawPacks({
  catalog,
  packs: 6,
  ownedHeroIds: [],
  ownsAllCards: false,
  starterPlan: plan,
  rng,
});
assert(firstDraw.cards.length === 30, '6 sobres deben dar 30 cartas');
assert(firstDraw.newCount === 30, `newCount: ${firstDraw.newCount}`);
assert(firstDraw.duplicateCount === 0, `duplicateCount: ${firstDraw.duplicateCount}`);
assert(firstDraw.refund === 0, `refund: ${firstDraw.refund}`);
assert(firstDraw.starterPlan.length === 0, 'El plan inicial debe consumirse');
assert(new Set(firstDraw.cards.map((card) => card.hero.id)).size === 30, 'Cartas repetidas');

const secondDraw = drawPacks({
  catalog,
  packs: 1,
  ownedHeroIds: catalog.map((hero) => hero.id),
  ownsAllCards: false,
  starterPlan: firstDraw.starterPlan,
  rng,
});
assert(secondDraw.cards.length === 5, '1 sobre debe dar 5 cartas');
assert(secondDraw.newCount === 0, `newCount: ${secondDraw.newCount}`);
assert(secondDraw.duplicateCount === 5, `duplicateCount: ${secondDraw.duplicateCount}`);
assert(secondDraw.refund > 0, 'Los duplicados deben devolver tokens');

const allCards = drawPacks({
  catalog,
  packs: 1,
  ownedHeroIds: [],
  ownsAllCards: true,
  starterPlan: [],
  rng,
});
assert(allCards.cards.every((card) => card.duplicate), 'ownsAllCards debe marcar duplicados');
assert(allCards.starterPlan.length === 0, 'ownsAllCards no debe generar plan');

console.log('Economía OK');
console.log(`  Plan inicial: ${planTiers.SSR} SSR + ${planTiers.SR} SR + ${planTiers.regular} comunes`);
console.log(`  6 sobres: ${firstDraw.newCount} nuevas, ${firstDraw.refund} tokens de reembolso`);
console.log(`  1 sobre extra: ${secondDraw.duplicateCount} duplicados, ${secondDraw.refund} tokens`);
