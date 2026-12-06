import { GAME } from './config';
import { getEmptySlots, otherPlayer } from './engine';
import { abilityOf } from '../data/heroAbilities';
import { typeOf } from '../data/heroTypes';
import { anclaBonus, liderBonus, rafagaBonus } from './abilities';
import { getStat } from './qualities';
import { clamp, type Rng } from './random';
import { typeDelta } from './typeChart';
import type { HandCard, MatchState, PlayerId } from './types';

export interface AiMove {
  cardUid: string;
  slotIndex: number;
}

/**
 * Probabilidad estimada de que un valor supere a una carta desconocida.
 * Con el catálogo normalizado (media ~52, desviación ~18), el punto medio es 52
 * y la escala logística ~16. Antes de la normalización el punto medio era 47.
 */
function estimateWinProbability(value: number): number {
  return clamp(1 / (1 + Math.exp(-(value - 52) / 16)), 0.05, 0.95);
}

/** Probabilidad de ganar al menos `needed` duelos. */
export function probabilityAtLeast(pValues: readonly number[], needed: number): number {
  const dp = new Array<number>(pValues.length + 1).fill(0);
  dp[0] = 1;
  let maxWins = 0;

  for (const p of pValues) {
    for (let wins = maxWins; wins >= 0; wins -= 1) {
      const previous = dp[wins];
      dp[wins] = previous * (1 - p);
      dp[wins + 1] += previous * p;
    }
    maxWins += 1;
  }

  let result = 0;
  for (let wins = needed; wins <= pValues.length; wins += 1) result += dp[wins];
  return clamp(result, 0, 1);
}

function permutations(count: number): number[][] {
  if (count <= 1) return [Array.from({ length: count }, (_, i) => i)];
  const result: number[][] = [];
  const current: number[] = [];
  const used = new Array<boolean>(count).fill(false);

  const walk = () => {
    if (current.length === count) {
      result.push(current.slice());
      return;
    }
    for (let i = 0; i < count; i += 1) {
      if (used[i]) continue;
      used[i] = true;
      current.push(i);
      walk();
      current.pop();
      used[i] = false;
    }
  };

  walk();
  return result;
}

/**
 * Elige la jugada del rival.
 *
 * Estrategia: evalúa todas las asignaciones posibles de sus cartas restantes
 * a los huecos libres y maximiza la probabilidad de llevarse el combate
 * (no solo la suma de duelos). Luego juega la pareja más valiosa del plan,
 * dando prioridad a los duelos que ya puede ganar con seguridad.
 *
 * Es deliberadamente imperfecto (ruido + heurística) para que se pueda
 * ajustar la dificultad más adelante.
 */
export function chooseAiMove(
  state: MatchState,
  ai: PlayerId = 'opponent',
  rng: Rng = Math.random,
): AiMove | null {
  if (state.phase !== 'placing' || state.turn !== ai) return null;

  const human = otherPlayer(ai);
  const cards = state.hands[ai];
  const slots = getEmptySlots(state, ai);
  if (cards.length === 0 || slots.length === 0) return null;

  const typeRules = state.typeRules;
  const withType = (
    value: number,
    card: HandCard,
    opponentCard: HandCard | null,
  ): number => {
    if (!typeRules || !opponentCard) return value;
    return (
      value +
      typeDelta(
        typeOf(card.hero, typeRules),
        typeOf(opponentCard.hero, typeRules),
        typeRules,
      )
    );
  };

  const count = Math.min(cards.length, slots.length);
  const planSlots = slots.slice(0, count);
  const planCards = cards.slice(0, count);

  // Ruido fijo por pareja carta/hueco: hace que la IA no sea perfecta y que
  // dos partidas con las mismas cartas no se jueguen igual.
  const noise: number[][] = planCards.map(() =>
    state.qualities.map(() => (rng() - 0.5) * 0.06),
  );

  // La habilidad de la carta propia y la ya visible del rival ajustan la
  // probabilidad de ganar el duelo. Es una aproximación: la simulación mide
  // si el ajuste basta para que la IA no regale las cartas con habilidad.
  const abilityWinProbability = (
    ability: ReturnType<typeof abilityOf>,
    p: number,
    opponentCard: HandCard | null,
  ): number => {
    const rivalAbility = opponentCard ? abilityOf(opponentCard.hero.id) : null;
    let result = p;
    if (ability === 'muro') result = Math.max(result, 0.5);
    if (ability === 'ancla') result = Math.min(0.99, result + 0.1);
    if (ability === 'sabotaje') result = Math.min(result, 0.45);
    if (rivalAbility === 'muro') result = Math.min(result, 0.45);
    if (rivalAbility === 'ancla') result = Math.max(0.01, result - 0.08);
    return result;
  };

  const pairProbability = (cardIndex: number, slotIndex: number): number => {
    const card = planCards[cardIndex];
    const quality = state.qualities[slotIndex];
    const ability = abilityOf(card.hero.id);
    const opponentCard = state.placements[human][slotIndex];

    let p: number;
    if (opponentCard) {
      const opponentAbility = abilityOf(opponentCard.hero.id);
      const value = withType(
        getStat(card.hero, quality) +
          rafagaBonus(ability, quality) +
          anclaBonus(ability),
        card,
        opponentCard,
      );
      const opponentValue = withType(
        getStat(opponentCard.hero, quality) +
          rafagaBonus(opponentAbility, quality) +
          anclaBonus(opponentAbility),
        opponentCard,
        card,
      );
      p = value > opponentValue ? 1 : value === opponentValue ? 0.5 : 0;
    } else {
      const value =
        getStat(card.hero, quality) +
        rafagaBonus(ability, quality) +
        anclaBonus(ability);
      p = estimateWinProbability(value);
    }
    p = abilityWinProbability(ability, p, opponentCard);
    return clamp(p + noise[cardIndex][slotIndex], 0.01, 0.99);
  };

  // Probabilidad de cada duelo que no depende de la asignación que probamos.
  const baseProbabilities: number[] = state.qualities.map((quality, slotIndex) => {
    const aiCard = state.placements[ai][slotIndex];
    const humanCard = state.placements[human][slotIndex];
    if (aiCard) {
      const ability = abilityOf(aiCard.hero.id);
      const aiBase =
        getStat(aiCard.hero, quality) +
        rafagaBonus(ability, quality) +
        anclaBonus(ability) +
        liderBonus(state.placements[ai], slotIndex);
      if (humanCard) {
        const humanAbility = abilityOf(humanCard.hero.id);
        const humanBase =
          getStat(humanCard.hero, quality) +
          rafagaBonus(humanAbility, quality) +
          anclaBonus(humanAbility) +
          liderBonus(state.placements[human], slotIndex);
        const aiValue = withType(aiBase, aiCard, humanCard);
        const humanValue = withType(humanBase, humanCard, aiCard);
        const p = aiValue > humanValue ? 1 : aiValue === humanValue ? 0.5 : 0;
        return abilityWinProbability(ability, p, humanCard);
      }
      // La carta del humano todavía no está colocada.
      return abilityWinProbability(ability, estimateWinProbability(aiBase), null);
    }
    return 0; // lo rellena el plan
  });

  let bestScore = -Infinity;
  let bestPermutation: number[] = Array.from({ length: count }, (_, i) => i);

  for (const permutation of permutations(count)) {
    const probabilities = baseProbabilities.slice();
    let expectedWins = 0;

    // Mano completa del plan, para que el Líder vea a sus vecinos.
    const plannedAi = state.placements[ai].slice();
    for (let i = 0; i < count; i += 1) {
      plannedAi[planSlots[i]] = planCards[permutation[i]];
    }

    for (let i = 0; i < count; i += 1) {
      const card = planCards[permutation[i]];
      const slotIndex = planSlots[i];
      const quality = state.qualities[slotIndex];
      const ability = abilityOf(card.hero.id);
      const baseValue =
        getStat(card.hero, quality) +
        rafagaBonus(ability, quality) +
        anclaBonus(ability) +
        liderBonus(plannedAi, slotIndex);
      const opponentCard = state.placements[human][slotIndex];

      let p: number;
      if (opponentCard) {
        const humanAbility = abilityOf(opponentCard.hero.id);
        const humanBase =
          getStat(opponentCard.hero, quality) +
          rafagaBonus(humanAbility, quality) +
          anclaBonus(humanAbility) +
          liderBonus(state.placements[human], slotIndex);
        const value = withType(baseValue, card, opponentCard);
        const humanValue = withType(humanBase, opponentCard, card);
        p = value > humanValue ? 1 : value === humanValue ? 0.5 : 0;
      } else {
        p = estimateWinProbability(baseValue);
      }
      p = abilityWinProbability(ability, p, opponentCard);
      p = clamp(p + noise[permutation[i]][slotIndex], 0.01, 0.99);
      probabilities[slotIndex] = p;
      expectedWins += p;
    }

    // Un Sabotaje propio presiona los dos duelos que tocan al suyo.
    const sabotageSlot = planSlots.find(
      (slot, i) => abilityOf(planCards[permutation[i]].hero.id) === 'sabotaje',
    );
    if (sabotageSlot !== undefined) {
      for (const slot of [sabotageSlot - 1, sabotageSlot + 1]) {
        if (slot < 0 || slot >= probabilities.length) continue;
        probabilities[slot] = clamp(probabilities[slot] + 0.07, 0, 0.99);
        expectedWins += 0.07;
      }
    }

    const combatProbability = probabilityAtLeast(probabilities, GAME.duelsToWinCombat);
    const score = combatProbability * 8 + expectedWins * 0.35;

    if (score > bestScore) {
      bestScore = score;
      bestPermutation = permutation;
    }
  }

  // De la mejor asignación, jugar la pareja más segura/valiosa ahora.
  let chosenCard = planCards[bestPermutation[0]];
  let chosenSlot = planSlots[0];
  let chosenScore = -Infinity;

  for (let i = 0; i < count; i += 1) {
    const card = planCards[bestPermutation[i]];
    const slotIndex = planSlots[i];
    const quality = state.qualities[slotIndex];
    const ability = abilityOf(card.hero.id);
    const baseValue =
      getStat(card.hero, quality) + rafagaBonus(ability, quality) + anclaBonus(ability);
    const opponentCard = state.placements[human][slotIndex];
    const value = withType(baseValue, card, opponentCard);
    const guaranteed =
      opponentCard !== null &&
      value > withType(getStat(opponentCard.hero, quality), opponentCard, card);
    const p = pairProbability(bestPermutation[i], slotIndex);
    // Sabotaje quiere un hueco interior y flojo; Líder, el centro.
    const interior = slotIndex > 0 && slotIndex < GAME.duelCount - 1;
    const placementScore =
      ability === 'sabotaje'
        ? (interior ? 0.1 : 0) + (1 - value / GAME.maxStat) * 0.1
        : ability === 'lider' && interior
          ? 0.08
          : 0;
    const moveScore =
      (guaranteed ? 2 : 0) + p + (value / GAME.maxStat) * 0.05 + placementScore;

    if (moveScore > chosenScore) {
      chosenScore = moveScore;
      chosenCard = card;
      chosenSlot = slotIndex;
    }
  }

  return { cardUid: chosenCard.uid, slotIndex: chosenSlot };
}
