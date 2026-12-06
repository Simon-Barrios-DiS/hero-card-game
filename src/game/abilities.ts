/**
 * Habilidades de carta.
 *
 * Una habilidad por carta. Se resuelven dentro del duelo, sin estados
 * persistentes: mismas entradas, mismos resultados. El motor aplica el
 * pipeline completo en `resolveCombat`.
 *
 * La tabla de qué carta tiene qué habilidad vive en `src/data/heroAbilities.ts`.
 */
import type MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { abilityOf } from '../data/heroAbilities';
import { typeOf, type HeroType } from '../data/heroTypes';
import { GAME } from './config';
import { getStat } from './qualities';
import { typeDelta, type TypeRules } from './typeChart';
import type { DuelWinner, HandCard, QualityId } from './types';

type IconName = keyof typeof MaterialCommunityIcons.glyphMap;

export type AbilityId = 'sabotaje' | 'muro' | 'rafaga' | 'lider' | 'ancla';

export interface AbilityDefinition {
  id: AbilityId;
  name: string;
  /** Etiqueta corta para badges. */
  short: string;
  tagline: string;
  description: string;
  color: string;
  icon: IconName;
}

/** Números cerrados de la primera versión. */
export const SABOTAJE_PENALTY = 2;
export const RAFAGA_BONUS = 2;
export const RAFAGA_SPEED_BONUS = 5;
export const LIDER_BONUS = 1;
export const ANCLA_BONUS = 6;

export const ABILITY_IDS: AbilityId[] = [
  'sabotaje',
  'muro',
  'rafaga',
  'lider',
  'ancla',
];

export const ABILITY_DEFINITIONS: Record<AbilityId, AbilityDefinition> = {
  sabotaje: {
    id: 'sabotaje',
    name: 'Sabotaje',
    short: 'SAB',
    tagline: 'Control',
    description:
      'Resta 2 a los dos duelos adyacentes del rival. No puede ganar su propio duelo y no se acumula.',
    color: '#C084FC',
    icon: 'bomb-off',
  },
  muro: {
    id: 'muro',
    name: 'Muro',
    short: 'MUR',
    tagline: 'Defensa',
    description: 'Su duelo no puede perderse: si va por detrás, queda en empate.',
    color: '#38BDF8',
    icon: 'shield-outline',
  },
  rafaga: {
    id: 'rafaga',
    name: 'Ráfaga',
    short: 'RAF',
    tagline: 'Pico',
    description: 'Suma 2 en su duelo y 4 si la cualidad sorteada es VEL.',
    color: '#32E6A3',
    icon: 'speedometer',
  },
  lider: {
    id: 'lider',
    name: 'Líder',
    short: 'LID',
    tagline: 'Apoyo',
    description:
      'Suma 1 a los dos duelos adyacentes de su dueño. No se acumula con otro Líder.',
    color: '#FFD166',
    icon: 'crown-outline',
  },
  ancla: {
    id: 'ancla',
    name: 'Ancla',
    short: 'ANC',
    tagline: 'Resistencia',
    description:
      'Suma 6 en su duelo, ignora Sabotaje y gana los empates. Si ambos tienen Ancla, el empate se mantiene.',
    color: '#FF7A59',
    icon: 'anchor',
  },
};

export const ABILITY_LIST: AbilityDefinition[] = ABILITY_IDS.map(
  (id) => ABILITY_DEFINITIONS[id],
);

/** Habilidad de una carta por ID de héroe. */
export function abilityForHero(heroId: number): AbilityDefinition | null {
  const id = abilityOf(heroId);
  return id ? ABILITY_DEFINITIONS[id] : null;
}

/** Un duelo ya resuelto, con las habilidades aplicadas. */
export interface ResolvedDuel {
  slotIndex: number;
  quality: QualityId;
  playerBase: number;
  opponentBase: number;
  playerFormation: number;
  opponentFormation: number;
  /** Buffs propios menos debuffs rivales, antes del clamp. */
  playerAbilityDelta: number;
  opponentAbilityDelta: number;
  /** Ajuste por ventaja de tipo, antes del clamp. */
  playerTypeDelta: number;
  opponentTypeDelta: number;
  /** Valores efectivos, después del clamp a 0-100. */
  playerValue: number;
  opponentValue: number;
  playerAbility: AbilityId | null;
  opponentAbility: AbilityId | null;
  playerType: HeroType | null;
  opponentType: HeroType | null;
  playerNote: string | null;
  opponentNote: string | null;
  winner: DuelWinner;
}

function abilityAt(
  cards: readonly (HandCard | null)[],
  slotIndex: number,
): AbilityId | null {
  const card = cards[slotIndex];
  return card ? abilityOf(card.hero.id) : null;
}

function sabotageSlots(cards: readonly (HandCard | null)[]): number[] {
  const slots: number[] = [];
  cards.forEach((card, slotIndex) => {
    if (card && abilityOf(card.hero.id) === 'sabotaje') slots.push(slotIndex);
  });
  return slots;
}

export function rafagaBonus(ability: AbilityId | null, quality: QualityId): number {
  if (ability !== 'rafaga') return 0;
  return quality === 'speed' ? RAFAGA_SPEED_BONUS : RAFAGA_BONUS;
}

/** El Ancla aguanta su propio duelo con un plus fijo. */
export function anclaBonus(ability: AbilityId | null): number {
  return ability === 'ancla' ? ANCLA_BONUS : 0;
}

/** El Sabotaje solo alcanza los duelos que tocan al suyo: izquierda y derecha. */
export function sabotageAt(slots: readonly number[], slotIndex: number): boolean {
  return slots.some((slot) => Math.abs(slot - slotIndex) === 1);
}

/** El Líder empuja a sus vecinos; dos Líderes en la misma lane no suman. */
export function liderBonus(
  cards: readonly (HandCard | null)[],
  slotIndex: number,
): number {
  let bonus = 0;
  for (const neighbor of [slotIndex - 1, slotIndex + 1]) {
    if (neighbor < 0 || neighbor >= cards.length) continue;
    const card = cards[neighbor];
    if (card && abilityOf(card.hero.id) === 'lider') {
      bonus = Math.max(bonus, LIDER_BONUS);
    }
  }
  return bonus;
}

function noteOf(parts: (string | false | null | undefined)[]): string | null {
  const text = parts.filter(Boolean).join(' · ');
  return text.length > 0 ? text : null;
}

function signedPoints(value: number): string {
  return `${value > 0 ? '+' : '−'}${Math.abs(value)}`;
}

/**
 * Resuelve los cinco duelos con el pipeline acordado:
 *
 *  1. stat base
 *  2. formación
 *  3. buffs propios (Ráfaga, Líder)
 *  4. debuffs rivales (Sabotaje), salvo Ancla
 *  5. ventaja de tipo (opcional, ±bonus)
 *  6. clamp 0-100
 *  7. comparación
 *  8. conversiones: Sabotaje no puede ganar su duelo; Muro salva derrotas
 *  9. Ancla convierte empates en victorias
 */
export function resolveCombat(
  qualities: readonly QualityId[],
  playerCards: readonly HandCard[],
  opponentCards: readonly HandCard[],
  playerFormation: number,
  opponentFormation: number,
  typeRules: TypeRules | null = null,
): ResolvedDuel[] {
  const playerSabotage = sabotageSlots(playerCards);
  const opponentSabotage = sabotageSlots(opponentCards);

  return qualities.map((quality, slotIndex) => {
    const playerCard = playerCards[slotIndex];
    const opponentCard = opponentCards[slotIndex];

    const playerAbility = abilityAt(playerCards, slotIndex);
    const opponentAbility = abilityAt(opponentCards, slotIndex);

    const playerBase = getStat(playerCard.hero, quality);
    const opponentBase = getStat(opponentCard.hero, quality);

    const playerBuffs =
      rafagaBonus(playerAbility, quality) +
      anclaBonus(playerAbility) +
      liderBonus(playerCards, slotIndex);
    const opponentBuffs =
      rafagaBonus(opponentAbility, quality) +
      anclaBonus(opponentAbility) +
      liderBonus(opponentCards, slotIndex);

    const playerSabotaged = sabotageAt(opponentSabotage, slotIndex);
    const opponentSabotaged = sabotageAt(playerSabotage, slotIndex);

    const playerDebuff =
      playerSabotaged && playerAbility !== 'ancla' ? SABOTAJE_PENALTY : 0;
    const opponentDebuff =
      opponentSabotaged && opponentAbility !== 'ancla' ? SABOTAJE_PENALTY : 0;

    const playerAbilityDelta = playerBuffs - playerDebuff;
    const opponentAbilityDelta = opponentBuffs - opponentDebuff;

    const playerType = typeRules ? typeOf(playerCard.hero, typeRules) : null;
    const opponentType = typeRules ? typeOf(opponentCard.hero, typeRules) : null;
    const playerTypeDelta =
      typeRules && playerType && opponentType
        ? typeDelta(playerType, opponentType, typeRules)
        : 0;
    const opponentTypeDelta = -playerTypeDelta;

    const playerValue = Math.max(
      0,
      Math.min(
        GAME.maxStat,
        playerBase + playerFormation + playerAbilityDelta + playerTypeDelta,
      ),
    );
    const opponentValue = Math.max(
      0,
      Math.min(
        GAME.maxStat,
        opponentBase + opponentFormation + opponentAbilityDelta + opponentTypeDelta,
      ),
    );

    let winner: DuelWinner =
      playerValue === opponentValue
        ? 'draw'
        : playerValue > opponentValue
          ? 'player'
          : 'opponent';

    // Muro protege a su dueño: una derrota se convierte en empate.
    let playerMuroSaved = false;
    let opponentMuroSaved = false;
    if (winner === 'player' && opponentAbility === 'muro') {
      winner = 'draw';
      opponentMuroSaved = true;
    } else if (winner === 'opponent' && playerAbility === 'muro') {
      winner = 'draw';
      playerMuroSaved = true;
    }

    // Sabotaje no puede ganar el duelo donde está colocado.
    let playerSabotageBlocked = false;
    let opponentSabotageBlocked = false;
    if (winner === 'player' && playerSabotage.includes(slotIndex)) {
      winner = 'draw';
      playerSabotageBlocked = true;
    }
    if (winner === 'opponent' && opponentSabotage.includes(slotIndex)) {
      winner = 'draw';
      opponentSabotageBlocked = true;
    }

    // Ancla gana los empates. Dos Anclas se anulan.
    let playerAnclaWon = false;
    let opponentAnclaWon = false;
    if (winner === 'draw') {
      const playerAncla = playerAbility === 'ancla';
      const opponentAncla = opponentAbility === 'ancla';
      if (playerAncla && !opponentAncla) {
        winner = 'player';
        playerAnclaWon = true;
      } else if (opponentAncla && !playerAncla) {
        winner = 'opponent';
        opponentAnclaWon = true;
      }
    }

    const playerNote = noteOf([
      rafagaBonus(playerAbility, quality) > 0
        ? `Ráfaga +${rafagaBonus(playerAbility, quality)}`
        : null,
      anclaBonus(playerAbility) > 0 ? `Ancla +${ANCLA_BONUS}` : null,
      liderBonus(playerCards, slotIndex) > 0 ? `Líder +${LIDER_BONUS}` : null,
      playerDebuff > 0 ? `Sabotaje −${SABOTAJE_PENALTY}` : null,
      playerTypeDelta !== 0 ? `Tipo ${signedPoints(playerTypeDelta)}` : null,
      playerAbility === 'ancla' && playerSabotaged ? 'Ancla: ignora Sabotaje' : null,
      playerMuroSaved ? 'Muro: derrota salvada' : null,
      playerSabotageBlocked ? 'Sabotaje: no puede ganar' : null,
      playerAnclaWon ? 'Ancla: gana el empate' : null,
    ]);

    const opponentNote = noteOf([
      rafagaBonus(opponentAbility, quality) > 0
        ? `Ráfaga +${rafagaBonus(opponentAbility, quality)}`
        : null,
      anclaBonus(opponentAbility) > 0 ? `Ancla +${ANCLA_BONUS}` : null,
      liderBonus(opponentCards, slotIndex) > 0 ? `Líder +${LIDER_BONUS}` : null,
      opponentDebuff > 0 ? `Sabotaje −${SABOTAJE_PENALTY}` : null,
      opponentTypeDelta !== 0 ? `Tipo ${signedPoints(opponentTypeDelta)}` : null,
      opponentAbility === 'ancla' && opponentSabotaged ? 'Ancla: ignora Sabotaje' : null,
      opponentMuroSaved ? 'Muro: derrota salvada' : null,
      opponentSabotageBlocked ? 'Sabotaje: no puede ganar' : null,
      opponentAnclaWon ? 'Ancla: gana el empate' : null,
    ]);

    return {
      slotIndex,
      quality,
      playerBase,
      opponentBase,
      playerFormation,
      opponentFormation,
      playerAbilityDelta,
      opponentAbilityDelta,
      playerTypeDelta,
      opponentTypeDelta,
      playerValue,
      opponentValue,
      playerAbility,
      opponentAbility,
      playerType,
      opponentType,
      playerNote,
      opponentNote,
      winner,
    };
  });
}
