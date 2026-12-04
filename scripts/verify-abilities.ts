/**
 * Verifica la resolución de habilidades con casos construidos a mano.
 * Ejecutar con: npm run abilities:check
 */
import {
  ANCLA_BONUS,
  LIDER_BONUS,
  RAFAGA_BONUS,
  RAFAGA_SPEED_BONUS,
  SABOTAJE_PENALTY,
  resolveCombat,
} from '../src/game/abilities';
import { HERO_ABILITIES } from '../src/data/heroAbilities';
import type { AbilityId } from '../src/game/abilities';
import type { HandCard, Hero, QualityId } from '../src/game/types';

const QUALITIES: QualityId[] = [
  'intelligence',
  'strength',
  'speed',
  'durability',
  'combat',
];

const ABILITY_HERO: Record<AbilityId, number> = {
  sabotaje: 558,
  muro: 178,
  rafaga: 419,
  lider: 550,
  ancla: 542,
};

const errors: string[] = [];

function check(condition: boolean, message: string): void {
  if (!condition) errors.push(message);
}

function makeHero(id: number, stats: Partial<Record<QualityId, number>> = {}): Hero {
  return {
    id,
    name: `Hero ${id}`,
    fullName: '',
    publisher: 'Marvel Comics',
    alignment: 'good',
    imageUrl: '',
    stats: {
      intelligence: 50,
      strength: 50,
      speed: 50,
      durability: 50,
      power: 50,
      combat: 50,
      ...stats,
    },
    firstAppearance: '',
    aliases: [],
    occupation: '',
    base: '',
    groupAffiliation: '',
    appearance: {
      gender: '',
      race: '',
      height: '',
      weight: '',
      eyeColor: '',
      hairColor: '',
    },
  };
}

let uid = 0;
function card(
  ability: AbilityId | null,
  stats: Partial<Record<QualityId, number>> = {},
): HandCard {
  uid += 1;
  const id = ability ? ABILITY_HERO[ability] : 9000 + uid;
  return { uid: `u${uid}`, hero: makeHero(id, stats) };
}

function hand(
  abilities: (AbilityId | null)[],
  stats: Partial<Record<QualityId, number>> = {},
): HandCard[] {
  return abilities.map((ability) => card(ability, stats));
}

/** Todos los héroes del roster deben existir exactamente una vez. */
const assigned = Object.values(HERO_ABILITIES);
check(assigned.length === 17, `El roster debe tener 17 cartas, tiene ${assigned.length}`);
check(new Set(Object.keys(HERO_ABILITIES)).size === 17, 'Hay IDs repetidos en el roster');

// Los números de la primera versión viven en un solo lugar.
check(SABOTAJE_PENALTY === 2, 'Sabotaje debe restar 2');
check(RAFAGA_BONUS === 2, 'Ráfaga debe sumar 2 fuera de VEL');
check(RAFAGA_SPEED_BONUS === 5, 'Ráfaga debe sumar 5 en VEL');
check(LIDER_BONUS === 1, 'Líder debe sumar 1');
check(ANCLA_BONUS === 6, 'Ancla debe sumar 6');

// --- Sin habilidades: comparación simple ---------------------------------
{
  const player = hand([null, null, null, null, null], { speed: 60 });
  const opponent = hand([null, null, null, null, null]);
  const duels = resolveCombat(QUALITIES, player, opponent, 0, 0);
  check(duels[2].winner === 'player', 'Sin habilidades: 60 vs 50 debe ganar el jugador');
  check(duels[0].winner === 'draw', 'Sin habilidades: 50 vs 50 debe empatar');
  check(duels.every((duel) => duel.playerNote === null), 'Sin habilidades no hay notas');
}

// --- Sabotaje -------------------------------------------------------------
{
  const player = hand(['sabotaje', null, null, null, null]);
  const opponent = hand([null, null, null, null, null]);
  const duels = resolveCombat(QUALITIES, player, opponent, 0, 0);
  check(duels[0].opponentValue === 50, 'Sabotaje no resta en su propio duelo');
  check(
    duels[1].opponentValue === 50 - SABOTAJE_PENALTY,
    'Sabotaje debe restar 2 en el duelo adyacente',
  );
  check(duels[1].winner === 'player', 'Sabotaje debe ganar el duelo adyacente');
  for (const index of [2, 3, 4]) {
    check(
      duels[index].opponentValue === 50,
      `Sabotaje no debe alcanzar el duelo ${index} (solo adyacentes)`,
    );
    check(duels[index].winner === 'draw', `El duelo ${index} sigue empatado`);
  }
  check(duels[0].winner === 'draw', 'Sabotaje propio empata 50 vs 50');
  check(
    duels[1].opponentNote === 'Sabotaje −2',
    'La nota del rival debe indicar Sabotaje −2',
  );
}

{
  // Aunque vaya por delante, el Sabotaje no puede ganar su duelo.
  const player = hand(['sabotaje', null, null, null, null], { intelligence: 100 });
  const opponent = hand([null, null, null, null, null]);
  const duels = resolveCombat(QUALITIES, player, opponent, 0, 0);
  check(duels[0].playerValue === 100, 'Sabotaje conserva su stat alto');
  check(duels[0].winner === 'draw', 'Sabotaje no puede ganar su propio duelo');
  check(
    duels[0].playerNote === 'Sabotaje: no puede ganar',
    'La nota propia debe explicar que no puede ganar',
  );
}

{
  // Dos Sabotajes no acumulan.
  const player = hand(['sabotaje', 'sabotaje', null, null, null]);
  const opponent = hand([null, null, null, null, null]);
  const duels = resolveCombat(QUALITIES, player, opponent, 0, 0);
  check(
    duels[2].opponentValue === 50 - SABOTAJE_PENALTY,
    'Dos Sabotajes siguen restando −2, no −4',
  );
}

// --- Muro ----------------------------------------------------------------
{
  const player = hand(['muro', null, null, null, null], { intelligence: 30 });
  const opponent = hand([null, null, null, null, null]);
  const duels = resolveCombat(QUALITIES, player, opponent, 0, 0);
  check(duels[0].playerValue === 30, 'Muro no cambia su stat');
  check(duels[0].winner === 'draw', 'Muro convierte una derrota en empate');
  check(
    duels[0].playerNote === 'Muro: derrota salvada',
    'La nota debe indicar que Muro salvó la derrota',
  );
}

{
  // Muro no gana: si ya iba por delante, gana normal.
  const player = hand(['muro', null, null, null, null], { strength: 80 });
  const opponent = hand([null, null, null, null, null]);
  const duels = resolveCombat(QUALITIES, player, opponent, 0, 0);
  check(duels[1].winner === 'player', 'Muro no convierte una victoria en empate');
}

// --- Ráfaga --------------------------------------------------------------
{
  const player = hand([null, 'rafaga', null, null, null]);
  const opponent = hand([null, null, null, null, null]);
  const duels = resolveCombat(QUALITIES, player, opponent, 0, 0);
  check(duels[1].playerValue === 50 + RAFAGA_BONUS, 'Ráfaga suma +2 fuera de VEL');
  check(duels[1].playerNote === 'Ráfaga +2', 'La nota debe indicar +2');
}

{
  const player = hand([null, null, 'rafaga', null, null], { speed: 88 });
  const opponent = hand([null, null, null, null, null], { speed: 90 });
  const duels = resolveCombat(QUALITIES, player, opponent, 0, 0);
  check(
    duels[2].playerValue === 88 + RAFAGA_SPEED_BONUS,
    'Ráfaga suma +5 cuando la cualidad es VEL',
  );
  check(duels[2].winner === 'player', 'Ráfaga +5 debe ganar 93 vs 90');
  check(duels[2].playerNote === 'Ráfaga +5', 'La nota debe indicar +5 en VEL');
}

// --- Líder ---------------------------------------------------------------
{
  const player = hand([null, null, 'lider', null, null]);
  const opponent = hand([null, null, null, null, null]);
  const duels = resolveCombat(QUALITIES, player, opponent, 0, 0);
  check(duels[2].playerValue === 50, 'Líder no se buffa a sí mismo');
  check(duels[1].playerValue === 50 + LIDER_BONUS, 'Líder da +1 al vecino izquierdo');
  check(duels[3].playerValue === 50 + LIDER_BONUS, 'Líder da +1 al vecino derecho');
  check(duels[0].playerValue === 50, 'Líder no alcanza dos lanes de distancia');
}

{
  // Dos Líderes en la misma lane no acumulan.
  const player = hand(['lider', null, 'lider', null, null]);
  const opponent = hand([null, null, null, null, null]);
  const duels = resolveCombat(QUALITIES, player, opponent, 0, 0);
  check(
    duels[1].playerValue === 50 + LIDER_BONUS,
    'Dos Líderes en la misma lane no suman: +1, no +2',
  );
}

// --- Ancla ---------------------------------------------------------------
{
  // Ignora el Sabotaje rival y gana el empate que provoca su +6.
  const player = hand([null, 'ancla', null, null, null], { strength: 44 });
  const opponent = hand(['sabotaje', null, null, null, null]);
  const duels = resolveCombat(QUALITIES, player, opponent, 0, 0);
  check(
    duels[1].playerValue === 44 + ANCLA_BONUS,
    'Ancla suma +6 e ignora el −2 de Sabotaje',
  );
  check(duels[1].winner === 'player', 'Ancla gana el empate');
  check(
    duels[1].playerNote?.includes('Ancla: ignora Sabotaje') ?? false,
    'La nota de Ancla debe mencionar la inmunidad',
  );
  check(
    duels[1].playerNote?.includes('Ancla: gana el empate') ?? false,
    'La nota de Ancla debe mencionar el empate ganado',
  );
}

{
  // Empate normal: gana Ancla.
  const player = hand([null, null, null, 'ancla', null], { durability: 44 });
  const opponent = hand([null, null, null, null, null]);
  const duels = resolveCombat(QUALITIES, player, opponent, 0, 0);
  check(duels[3].playerValue === 50, 'Ancla 44 + 6 llega a 50');
  check(duels[3].winner === 'player', 'Ancla gana un empate 50 vs 50');
}

{
  // Dos Anclas: el empate se mantiene.
  const player = hand([null, null, null, 'ancla', null], { durability: 44 });
  const opponent = hand([null, null, null, 'ancla', null], { durability: 44 });
  const duels = resolveCombat(QUALITIES, player, opponent, 0, 0);
  check(duels[3].winner === 'draw', 'Dos Anclas mantienen el empate');
}

{
  // Muro salva al rival, pero Ancla convierte ese empate en victoria propia.
  const player = hand([null, null, 'ancla', null, null], { speed: 60 });
  const opponent = hand([null, null, 'muro', null, null]);
  const duels = resolveCombat(QUALITIES, player, opponent, 0, 0);
  check(duels[2].winner === 'player', 'Ancla convierte en victoria el empate que creó Muro');
  check(
    duels[2].opponentNote?.includes('Muro: derrota salvada') ?? false,
    'Muro debe haber salvado la derrota antes de que Ancla la convierta',
  );
}

// --- Formación y clamp ---------------------------------------------------
{
  const player = hand([null, 'rafaga', null, null, null]);
  const opponent = hand([null, null, null, null, null]);
  const duels = resolveCombat(QUALITIES, player, opponent, 5, 0);
  check(
    duels[1].playerValue === 50 + 5 + RAFAGA_BONUS,
    'Formación +5 y Ráfaga +2 deben sumar 57',
  );
  check(duels[1].playerFormation === 5, 'El duelo debe registrar la formación');
}

{
  const player = hand([null, null, 'rafaga', null, null], { speed: 98 });
  const opponent = hand([null, null, null, null, null]);
  const duels = resolveCombat(QUALITIES, player, opponent, 5, 0);
  check(
    duels[2].playerValue === 100,
    'Ráfaga 98 + 5 + 5 formación se limita a 100',
  );
}

if (errors.length > 0) {
  console.error(`Fallos (${errors.length}):`);
  for (const error of errors) console.error(`  ✗ ${error}`);
  process.exit(1);
}

console.log(
  'Habilidades verificadas: sabotaje adyacente, muro, ráfaga, líder, ancla, formación y clamp.',
);
