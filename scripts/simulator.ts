/**
 * Simulador rápido de partidas.
 *
 * Reutiliza el motor real, la IA real y el catálogo completo de `balance/cartas.csv`.
 * La idea es que puedas cambiar el bloque CONFIG o pasar opciones por consola y
 * leer un informe con muchos aspectos: winrate, combates, duelos, cualidades,
 * posiciones, habilidades, cartas, formación y composición de los mazos.
 *
 * Uso rápido:
 *   npm run sim
 *   npm run sim -- --games 500 --seed 42
 *   npm run sim -- --player abilities5 --opponent control
 *   npm run sim -- --compare --presets control,abilities5,top
 *
 * Los resultados se escriben en `balance/simulador/` (ignorada por git).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { chooseAiMove } from '../src/game/ai';
import {
  createMatch,
  getEmptySlots,
  nextCombat,
  placeCard,
  revealCombat,
} from '../src/game/engine';
import { GAME } from '../src/game/config';
import {
  ABILITY_DEFINITIONS,
  ABILITY_IDS,
  type AbilityId,
} from '../src/game/abilities';
import {
  ACTIVE_QUALITIES,
  QUALITY_BY_ID,
  getStat,
  heroPower,
} from '../src/game/qualities';
import { mulberry32, sample, type Rng } from '../src/game/random';
import { BALANCE_BASELINE } from '../src/data/balanceBaseline';
import { frozenRarityOf } from '../src/data/balanceTiers';
import { abilityOf } from '../src/data/heroAbilities';
import {
  HERO_TYPE_DEFINITIONS,
  HERO_TYPE_IDS,
  heroTypeInfo,
  typeOf,
  type HeroType,
  type HeroTypeSource,
  type TypeAssignmentMode,
  type TypeAssignmentOptions,
} from '../src/data/heroTypes';
import {
  typeAdvantage,
  typeEdgeLabel,
  type TypeRules,
} from '../src/game/typeChart';
import type {
  DuelWinner,
  Hero,
  MatchState,
  PlayerId,
  QualityId,
} from '../src/game/types';

// ---------------------------------------------------------------------------
// CONFIG: lo que puedes tocar sin pasar opciones por consola.
// ---------------------------------------------------------------------------

type Style = 'ai' | 'random';
type Rarity = 'SSR' | 'SR' | 'common';
type PresetName =
  | 'control'
  | 'abilities5'
  | 'abilities17'
  | 'top'
  | 'random'
  | 'custom';

const PRESET_NAMES: readonly PresetName[] = [
  'control',
  'abilities5',
  'abilities17',
  'top',
  'random',
  'custom',
];

const CONFIG = {
  /** Partidas de una sola comparación. */
  games: 200,
  /** Semilla base: misma semilla, mismos resultados. */
  seed: 20261204,
  /** Combates necesarios para ganar. `quick` = 3, `classic` = 10. */
  target: GAME.quickMatchTarget,
  /** Mazo del jugador y del rival. */
  player: 'abilities5' as PresetName,
  opponent: 'control' as PresetName,
  /** Estilo de cada lado: `ai` o `random`. */
  playerStyle: 'ai' as Style,
  opponentStyle: 'ai' as Style,
  /** Carpeta de salida. */
  outDir: 'balance/simulador',
  /** Presets de la matriz cuando se usa `--compare`. */
  comparePresets: [
    'control',
    'abilities5',
    'abilities17',
    'top',
    'random',
  ] as Exclude<PresetName, 'custom'>[],
  /** Tope de partidas por celda en la matriz si no se pasa `--compare-games`. */
  compareGames: 60,
  /** Capa de tipos: apagada por defecto para no cambiar el juego actual. */
  types: false,
  /** Puntos por ventaja de tipo. */
  typeBonus: 3,
  /** Asignación temática o aleatoria (control). */
  typeAssignment: 'thematic' as TypeAssignmentMode,
  /** Bonus que prueba el A/B de tipos. */
  typeBonuses: [2, 3, 4],
};

// ---------------------------------------------------------------------------
// Opciones de consola.
// ---------------------------------------------------------------------------

interface CliOptions {
  games: number;
  seed: number;
  target: number;
  player: string;
  opponent: string;
  playerStyle: Style;
  opponentStyle: Style;
  compare: boolean;
  presets: string[] | null;
  compareGames: number | null;
  out: string;
  playerIds: number[] | null;
  opponentIds: number[] | null;
  types: boolean;
  typeBonus: number;
  typeAssignment: TypeAssignmentMode;
  typeSeed: number | null;
  typeBonuses: number[] | null;
  typesCompare: boolean;
  help: boolean;
}

function parseIntArg(value: string, label: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    throw new Error(`${label} debe ser un entero (recibido: ${value}).`);
  }
  return parsed;
}

function parseIds(value: string): number[] {
  return value
    .split(/[,\s]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const id = Number(part);
      if (!Number.isInteger(id) || id < 0) {
        throw new Error(`ID no válido: ${part}.`);
      }
      return id;
    });
}

function parseStyle(value: string): Style {
  if (value !== 'ai' && value !== 'random') {
    throw new Error(`Estilo no válido: ${value}. Usa ai o random.`);
  }
  return value;
}

function parseTypeAssignment(value: string): TypeAssignmentMode {
  if (value !== 'thematic' && value !== 'random') {
    throw new Error(`Asignación de tipos no válida: ${value}. Usa thematic o random.`);
  }
  return value;
}

function parseBonuses(value: string): number[] {
  const bonuses = value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => parseIntArg(part, '--type-bonuses'));
  if (bonuses.length === 0) {
    throw new Error('--type-bonuses necesita al menos un número.');
  }
  if (bonuses.some((bonus) => bonus < 0)) {
    throw new Error('--type-bonuses no admite números negativos.');
  }
  return bonuses;
}

function isPresetName(value: string): value is PresetName {
  return (PRESET_NAMES as readonly string[]).includes(value);
}

function parseCli(argv: string[]): CliOptions {
  const options: CliOptions = {
    games: CONFIG.games,
    seed: CONFIG.seed,
    target: CONFIG.target,
    player: CONFIG.player,
    opponent: CONFIG.opponent,
    playerStyle: CONFIG.playerStyle,
    opponentStyle: CONFIG.opponentStyle,
    compare: false,
    presets: null,
    compareGames: null,
    out: CONFIG.outDir,
    playerIds: null,
    opponentIds: null,
    types: CONFIG.types,
    typeBonus: CONFIG.typeBonus,
    typeAssignment: CONFIG.typeAssignment,
    typeSeed: null,
    typeBonuses: null,
    typesCompare: false,
    help: false,
  };
  const positional: string[] = [];

  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    if (raw === '-h' || raw === '--help') {
      options.help = true;
      continue;
    }
    if (!raw.startsWith('--')) {
      positional.push(raw);
      continue;
    }

    const equal = raw.indexOf('=');
    const name = equal >= 0 ? raw.slice(2, equal) : raw.slice(2);
    const inline = equal >= 0 ? raw.slice(equal + 1) : null;
    const value = (): string => {
      if (inline !== null) return inline;
      const next = argv[index + 1];
      if (next === undefined || next.startsWith('--')) {
        throw new Error(`Falta el valor de --${name}.`);
      }
      index += 1;
      return next;
    };

    switch (name) {
      case 'games':
        options.games = parseIntArg(value(), '--games');
        break;
      case 'seed':
        options.seed = parseIntArg(value(), '--seed');
        break;
      case 'target': {
        const target = value();
        options.target =
          target === 'quick'
            ? GAME.quickMatchTarget
            : target === 'classic'
              ? GAME.combatsToWinMatch
              : parseIntArg(target, '--target');
        break;
      }
      case 'player':
        options.player = value();
        break;
      case 'opponent':
        options.opponent = value();
        break;
      case 'player-style':
        options.playerStyle = parseStyle(value());
        break;
      case 'opponent-style':
        options.opponentStyle = parseStyle(value());
        break;
      case 'compare':
        options.compare = true;
        break;
      case 'presets':
        options.presets = value()
          .split(',')
          .map((preset) => preset.trim())
          .filter(Boolean);
        break;
      case 'compare-games':
        options.compareGames = parseIntArg(value(), '--compare-games');
        break;
      case 'out':
        options.out = value();
        break;
      case 'ids':
        options.playerIds = parseIds(value());
        break;
      case 'player-ids':
        options.playerIds = parseIds(value());
        break;
      case 'opponent-ids':
        options.opponentIds = parseIds(value());
        break;
      case 'types':
        options.types = true;
        break;
      case 'no-types':
        options.types = false;
        break;
      case 'type-bonus':
        options.typeBonus = parseIntArg(value(), '--type-bonus');
        options.types = true;
        break;
      case 'type-assignment':
        options.typeAssignment = parseTypeAssignment(value());
        options.types = true;
        break;
      case 'type-seed':
        options.typeSeed = parseIntArg(value(), '--type-seed');
        options.types = true;
        break;
      case 'type-bonuses':
        options.typeBonuses = parseBonuses(value());
        break;
      case 'types-compare':
      case 'ab-types':
        options.typesCompare = true;
        break;
      default:
        throw new Error(`Opción desconocida: --${name}. Usa --help.`);
    }
  }

  if (positional.length > 1) {
    throw new Error(`Sobra un argumento: ${positional.slice(1).join(' ')}.`);
  }
  if (positional.length === 1) {
    options.games = parseIntArg(positional[0], 'partidas');
  }

  return options;
}

function printHelp(): void {
  console.log(`Simulador rápido de partidas

Uso:
  npm run sim
  npm run sim -- --games 500 --seed 42
  npm run sim -- --player abilities5 --opponent control
  npm run sim -- --player custom --player-ids 1,2,3,4,5
  npm run sim -- --compare --presets control,abilities5,top
  npm run sim -- --types
  npm run sim -- --types-compare

Opciones:
  --games N            Partidas (en --compare, partidas por celda). Defecto: ${CONFIG.games}.
  --seed N             Semilla. Defecto: ${CONFIG.seed}.
  --target N|quick|classic
                       Combates para ganar. Defecto: quick (${GAME.quickMatchTarget}).
  --player MAZO        control | abilities5 | abilities17 | top | random | custom.
                       Defecto: ${CONFIG.player}.
  --opponent MAZO      Igual que --player. Defecto: ${CONFIG.opponent}.
  --player-style       ai | random. Defecto: ${CONFIG.playerStyle}.
  --opponent-style     ai | random. Defecto: ${CONFIG.opponentStyle}.
  --ids A,B,C          Atajo de --player-ids.
  --player-ids A,B,C   Mazo custom del jugador (5-30 IDs; con menos de 30 no es legal).
  --opponent-ids A,B,C Mazo custom del rival (5-30 IDs).
  --compare            Matriz de enfrentamientos entre presets.
  --presets A,B,C      Presets de la matriz. Defecto: ${CONFIG.comparePresets.join(',')}.
  --compare-games N    Partidas por celda. Defecto: min(--games, ${CONFIG.compareGames}).
  --types              Activa la capa de tipos (temática, ±${CONFIG.typeBonus}).
  --no-types           La desactiva (por defecto).
  --type-bonus N       Puntos por ventaja. Implica --types. Defecto: ${CONFIG.typeBonus}.
  --type-assignment M  thematic | random. Defecto: ${CONFIG.typeAssignment}.
  --type-seed N        Semilla de la asignación aleatoria. Defecto: --seed.
  --type-bonuses A,B   Bonus del A/B. Defecto: ${CONFIG.typeBonuses.join(',')}.
  --types-compare      A/B sin tipos / temático / aleatorio (control).
  --out RUTA           Carpeta de salida. Defecto: ${CONFIG.outDir}.
  --help               Esta ayuda.

Salida:
  resultados.md, partidas.csv, cartas.csv, habilidades.csv, cualidades.csv,
  posiciones.csv (modo normal), tipos.csv y tipos-ventaja.csv (con --types),
  matriz.md y matriz.csv (modo --compare), tipos.md y tipos-comparacion.csv
  (modo --types-compare).
`);
}

function typeRulesOf(options: CliOptions): TypeRules | null {
  if (!options.types) return null;
  return {
    bonus: options.typeBonus,
    mode: options.typeAssignment,
    seed: options.typeSeed ?? options.seed,
  };
}

// ---------------------------------------------------------------------------
// Catálogo completo y mazos.
// ---------------------------------------------------------------------------

interface CatalogCard {
  hero: Hero;
  rarity: Rarity;
  ability: AbilityId | null;
  power: number;
}

interface HeroFicha {
  fullName?: string;
  occupation?: string;
  groupAffiliation?: string;
  aliases?: string[];
}

/**
 * Campos de ficha que usa la heurística de tipos. `balance/cartas.csv` no los
 * trae, así que el snapshot vive en `balance/fichas.json` (npm run balance:fichas).
 * Si falta el archivo se sigue jugando, pero los tipos caen a nombre y defecto.
 */
function loadFichas(): Record<string, HeroFicha> {
  if (!existsSync('balance/fichas.json')) {
    console.warn(
      'Aviso: falta balance/fichas.json; los tipos se clasifican solo con el nombre. Ejecuta npm run balance:fichas.',
    );
    return {};
  }
  const payload = JSON.parse(readFileSync('balance/fichas.json', 'utf8')) as {
    heroes?: Record<string, HeroFicha>;
  };
  return payload.heroes ?? {};
}

function loadCatalog(): CatalogCard[] {
  const fichas = loadFichas();
  let withFicha = 0;

  const text = readFileSync('balance/cartas.csv', 'utf8').replace(/^\uFEFF/, '');
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0].split(';');
  const column = (name: string): number => {
    const index = header.indexOf(name);
    if (index < 0) {
      throw new Error(`No encuentro la columna "${name}" en balance/cartas.csv.`);
    }
    return index;
  };

  const idColumn = column('ID');
  const nameColumn = column('Nombre');
  const publisherColumn = column('Editorial');
  const alignmentColumn = column('Alineación');

  const cards: CatalogCard[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(';');
    const id = Number(cells[idColumn]);
    const stats = BALANCE_BASELINE[id];
    if (!Number.isInteger(id) || !stats) continue;

    const ficha = fichas[String(id)] ?? {};
    if (Object.keys(ficha).length > 0) withFicha += 1;

    const hero: Hero = {
      id,
      name: cells[nameColumn] ?? `Hero ${id}`,
      fullName: ficha.fullName ?? '',
      publisher: cells[publisherColumn] ?? 'Independiente',
      alignment: cells[alignmentColumn] ?? 'neutral',
      imageUrl: '',
      stats: {
        intelligence: stats.intelligence ?? 0,
        strength: stats.strength ?? 0,
        speed: stats.speed ?? 0,
        durability: stats.durability ?? 0,
        power: 50,
        combat: stats.combat ?? 0,
      },
      firstAppearance: '',
      aliases: ficha.aliases ?? [],
      occupation: ficha.occupation ?? '',
      base: '',
      groupAffiliation: ficha.groupAffiliation ?? '',
      appearance: {
        gender: '',
        race: '',
        height: '',
        weight: '',
        eyeColor: '',
        hairColor: '',
      },
    };

    cards.push({
      hero,
      rarity: frozenRarityOf(id) ?? 'common',
      ability: abilityOf(id),
      power: heroPower(hero),
    });
  }

  console.log(`Ficha de tipos: ${withFicha}/${cards.length} cartas con contexto completo.`);

  return cards;
}

const catalog = loadCatalog();
const catalogById = new Map(catalog.map((card) => [card.hero.id, card]));
const byPower = (a: CatalogCard, b: CatalogCard): number => b.power - a.power;

const ssrPool = catalog.filter((card) => card.rarity === 'SSR').sort(byPower);
const srPool = catalog.filter((card) => card.rarity === 'SR').sort(byPower);
const commonPool = catalog.filter((card) => card.rarity === 'common').sort(byPower);
const abilityPool = catalog.filter((card) => card.ability !== null).sort(byPower);
const plainCommonPool = commonPool.filter((card) => card.ability === null);

function hashString(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function bestPerAbility(): CatalogCard[] {
  return ABILITY_IDS.map((ability) => {
    const family = abilityPool.filter((card) => card.ability === ability).sort(byPower);
    if (family.length === 0) {
      throw new Error(`No hay cartas con la habilidad ${ability}.`);
    }
    return family[0];
  });
}

function uniqueDeck(cards: CatalogCard[]): CatalogCard[] {
  const seen = new Set<number>();
  return cards.filter((card) => {
    if (seen.has(card.hero.id)) return false;
    seen.add(card.hero.id);
    return true;
  });
}

function fillDeck(cards: CatalogCard[]): CatalogCard[] {
  const result = uniqueDeck(cards);
  if (result.length >= GAME.deckSize) return result.slice(0, GAME.deckSize);

  const chosen = new Set(result.map((card) => card.hero.id));
  for (const card of [...catalog].sort(byPower)) {
    if (result.length >= GAME.deckSize) break;
    if (chosen.has(card.hero.id)) continue;
    chosen.add(card.hero.id);
    result.push(card);
  }
  return result;
}

function buildPreset(name: Exclude<PresetName, 'custom'>, rng: Rng): CatalogCard[] {
  switch (name) {
    case 'control':
      return fillDeck([
        ...ssrPool.slice(0, 1),
        ...srPool.slice(0, 9),
        ...plainCommonPool.slice(0, 20),
      ]);
    case 'abilities5':
      return fillDeck([
        ...ssrPool.slice(0, 1),
        ...srPool.slice(0, 9),
        ...bestPerAbility(),
        ...plainCommonPool.slice(0, 15),
      ]);
    case 'abilities17':
      return fillDeck([
        ...ssrPool.slice(0, 1),
        ...srPool.slice(0, 9),
        ...abilityPool,
        ...plainCommonPool.slice(0, 3),
      ]);
    case 'top':
      return fillDeck([...catalog].sort(byPower).slice(0, GAME.deckSize));
    case 'random':
      return fillDeck([
        ...sample(ssrPool, 1, rng),
        ...sample(srPool, 9, rng),
        ...sample(commonPool, 20, rng),
      ]);
    default:
      throw new Error(`Preset desconocido: ${String(name)}.`);
  }
}

function buildCustomDeck(ids: number[]): CatalogCard[] {
  const seen = new Set<number>();
  const cards: CatalogCard[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const card = catalogById.get(id);
    if (!card) {
      throw new Error(`El ID ${id} no está en el catálogo (balance/cartas.csv).`);
    }
    seen.add(id);
    cards.push(card);
  }
  if (cards.length < GAME.handSize) {
    throw new Error(
      `El mazo custom necesita al menos ${GAME.handSize} cartas distintas (tiene ${cards.length}).`,
    );
  }
  if (cards.length < GAME.deckSize) {
    console.warn(
      `Mazo custom: ${cards.length} cartas (menos de ${GAME.deckSize}). No es un mazo legal; al robar siempre las mismas, los resultados pueden ser extremos.`,
    );
  }
  if (cards.length > GAME.deckSize) {
    console.warn(
      `Mazo custom: ${cards.length} cartas, se usan las primeras ${GAME.deckSize}.`,
    );
  }
  return cards.slice(0, GAME.deckSize);
}

function buildDeck(name: string, ids: number[] | null, rng: Rng): CatalogCard[] {
  if (name === 'custom') {
    if (!ids || ids.length === 0) {
      throw new Error('El mazo custom necesita --ids o --player-ids/--opponent-ids.');
    }
    return buildCustomDeck(ids);
  }
  if (!isPresetName(name) || name === 'custom') {
    throw new Error(`Mazo desconocido: ${name}. Usa --help para ver los presets.`);
  }
  return buildPreset(name, rng);
}

// ---------------------------------------------------------------------------
// Simulación.
// ---------------------------------------------------------------------------

function randomMove(
  state: MatchState,
  player: PlayerId,
  rng: Rng,
): { cardUid: string; slotIndex: number } {
  const slots = getEmptySlots(state, player);
  const cards = state.hands[player];
  return {
    cardUid: cards[Math.floor(rng() * cards.length)].uid,
    slotIndex: slots[Math.floor(rng() * slots.length)],
  };
}

function playMatch(
  playerDeck: CatalogCard[],
  opponentDeck: CatalogCard[],
  options: {
    target: number;
    seed: number;
    playerStyle: Style;
    opponentStyle: Style;
    typeRules: TypeRules | null;
  },
): MatchState {
  const rng = mulberry32(options.seed);
  let state = createMatch({
    playerDeck: playerDeck.map((card) => card.hero),
    opponentDeck: opponentDeck.map((card) => card.hero),
    target: options.target,
    rng,
    typeRules: options.typeRules,
  });

  let guard = 0;
  while (state.phase !== 'matchOver' && guard < 5000) {
    guard += 1;
    if (state.phase === 'placing') {
      const actor = state.turn;
      const style = actor === 'player' ? options.playerStyle : options.opponentStyle;
      const move =
        style === 'random'
          ? randomMove(state, actor, rng)
          : chooseAiMove(state, actor, rng);
      if (!move) {
        throw new Error(`Sin jugada para ${actor} en el combate ${state.combatNumber}.`);
      }
      state = placeCard(state, actor, move.cardUid, move.slotIndex);
    } else if (state.phase === 'revealing') {
      state = revealCombat(state);
    } else if (state.phase === 'combatResult') {
      state = nextCombat(state, rng);
    }
  }

  return state;
}

// ---------------------------------------------------------------------------
// Agregación de métricas.
// ---------------------------------------------------------------------------

interface DuelTally {
  appearances: number;
  wins: number;
  losses: number;
  draws: number;
}

interface QualityStats extends DuelTally {
  playerValueSum: number;
  opponentValueSum: number;
}

interface AbilityStats {
  player: DuelTally;
  opponent: DuelTally;
  playerNotes: number;
  opponentNotes: number;
  playerEffect: DuelTally;
  opponentEffect: DuelTally;
}

interface CardStats extends DuelTally {
  side: PlayerId;
  id: number;
  name: string;
  rarity: Rarity;
  ability: AbilityId | null;
  type: HeroType;
  typeSource: HeroTypeSource;
  diffSum: number;
}

interface MatchRow {
  game: number;
  seed: number;
  winner: PlayerId | 'draw';
  combats: number;
  playerCombatWins: number;
  opponentCombatWins: number;
  margin: number;
  playerFormationCombats: number;
  opponentFormationCombats: number;
  playerDuelWins: number;
  opponentDuelWins: number;
  drawnDuels: number;
}

interface Aggregate {
  matches: number;
  playerWins: number;
  opponentWins: number;
  draws: number;
  combats: number;
  playerCombatWins: number;
  opponentCombatWins: number;
  drawnCombats: number;
  duels: number;
  playerDuelWins: number;
  opponentDuelWins: number;
  drawnDuels: number;
  decisiveMarginSum: number;
  decisiveMarginCount: number;
  finalMargins: Map<number, number>;
  combatCounts: Map<number, number>;
  quality: Map<QualityId, QualityStats>;
  slot: Map<number, DuelTally>;
  ability: Map<AbilityId, AbilityStats>;
  card: Map<string, CardStats>;
  typeMatchup: Map<string, DuelTally>;
  typeEdge: {
    advantage: DuelTally;
    disadvantage: DuelTally;
    neutral: DuelTally;
  };
  formation: {
    player: DuelTally;
    opponent: DuelTally;
    both: DuelTally;
    neither: DuelTally;
  };
  matchRows: MatchRow[];
}

function emptyTally(): DuelTally {
  return { appearances: 0, wins: 0, losses: 0, draws: 0 };
}

function emptyQualityStats(): QualityStats {
  return { ...emptyTally(), playerValueSum: 0, opponentValueSum: 0 };
}

function emptyAbilityStats(): AbilityStats {
  return {
    player: emptyTally(),
    opponent: emptyTally(),
    playerNotes: 0,
    opponentNotes: 0,
    playerEffect: emptyTally(),
    opponentEffect: emptyTally(),
  };
}

function emptyAbilityCounts(): Record<AbilityId, number> {
  const counts = {} as Record<AbilityId, number>;
  for (const ability of ABILITY_IDS) counts[ability] = 0;
  return counts;
}

function addOutcome(tally: DuelTally, winner: DuelWinner, side: PlayerId): void {
  tally.appearances += 1;
  if (winner === side) tally.wins += 1;
  else if (winner === 'draw') tally.draws += 1;
  else tally.losses += 1;
}

function createAggregate(): Aggregate {
  const quality = new Map<QualityId, QualityStats>();
  for (const id of ACTIVE_QUALITIES) quality.set(id, emptyQualityStats());

  const ability = new Map<AbilityId, AbilityStats>();
  for (const id of ABILITY_IDS) ability.set(id, emptyAbilityStats());

  const slot = new Map<number, DuelTally>();
  for (let index = 0; index < GAME.duelCount; index += 1) {
    slot.set(index, emptyTally());
  }

  return {
    matches: 0,
    playerWins: 0,
    opponentWins: 0,
    draws: 0,
    combats: 0,
    playerCombatWins: 0,
    opponentCombatWins: 0,
    drawnCombats: 0,
    duels: 0,
    playerDuelWins: 0,
    opponentDuelWins: 0,
    drawnDuels: 0,
    decisiveMarginSum: 0,
    decisiveMarginCount: 0,
    finalMargins: new Map(),
    combatCounts: new Map(),
    quality,
    slot,
    ability,
    card: new Map(),
    typeMatchup: new Map(),
    typeEdge: {
      advantage: emptyTally(),
      disadvantage: emptyTally(),
      neutral: emptyTally(),
    },
    formation: {
      player: emptyTally(),
      opponent: emptyTally(),
      both: emptyTally(),
      neither: emptyTally(),
    },
    matchRows: [],
  };
}

function noteHas(note: string | null, text: string): boolean {
  return Boolean(note && note.includes(text));
}

/**
 * Las notas se escriben en el lado que recibe el efecto, no en el lado dueño
 * de la habilidad. Sabotaje es el caso especial: `Sabotaje −2` en una nota
 * significa que el rival tiene la carta; `Sabotaje: no puede ganar` es la
 * restricción de la propia carta. El resto (Muro, Ráfaga, Líder, Ancla) lo
 * causa la carta de ese mismo lado.
 *
 * Se usa un set por dueño para contar como máximo un efecto de cada habilidad
 * por duelo, aunque la nota mencione dos cosas de la misma carta.
 */
function recordNotes(
  aggregate: Aggregate,
  result: {
    playerAbilityNote: string | null;
    opponentAbilityNote: string | null;
    winner: DuelWinner;
  },
): void {
  const playerOwned = new Set<AbilityId>();
  const opponentOwned = new Set<AbilityId>();

  const collect = (note: string | null, side: PlayerId): void => {
    if (!note) return;
    const own = side === 'player' ? playerOwned : opponentOwned;
    const rival = side === 'player' ? opponentOwned : playerOwned;
    if (noteHas(note, 'Sabotaje −')) rival.add('sabotaje');
    if (noteHas(note, 'Sabotaje: no puede ganar')) own.add('sabotaje');
    if (noteHas(note, 'Muro')) own.add('muro');
    if (noteHas(note, 'Ráfaga')) own.add('rafaga');
    if (noteHas(note, 'Líder')) own.add('lider');
    if (noteHas(note, 'Ancla')) own.add('ancla');
  };

  collect(result.playerAbilityNote, 'player');
  collect(result.opponentAbilityNote, 'opponent');

  for (const ability of playerOwned) {
    const stats = aggregate.ability.get(ability);
    if (!stats) continue;
    stats.playerNotes += 1;
    addOutcome(stats.playerEffect, result.winner, 'player');
  }
  for (const ability of opponentOwned) {
    const stats = aggregate.ability.get(ability);
    if (!stats) continue;
    stats.opponentNotes += 1;
    addOutcome(stats.opponentEffect, result.winner, 'opponent');
  }
}

function recordCard(
  aggregate: Aggregate,
  result: {
    playerCard: { hero: Hero };
    opponentCard: { hero: Hero };
    playerValue: number;
    opponentValue: number;
    winner: DuelWinner;
  },
  side: PlayerId,
  typeRules: TypeRules | null,
): void {
  const hero = side === 'player' ? result.playerCard.hero : result.opponentCard.hero;
  const key = `${side}:${hero.id}`;
  const typeInfo = heroTypeInfo(hero, typeRules ?? undefined);
  const stats = aggregate.card.get(key) ?? {
    ...emptyTally(),
    side,
    id: hero.id,
    name: hero.name,
    rarity: frozenRarityOf(hero.id) ?? 'common',
    ability: abilityOf(hero.id),
    type: typeInfo.type,
    typeSource: typeInfo.source,
    diffSum: 0,
  };
  addOutcome(stats, result.winner, side);
  stats.diffSum +=
    side === 'player'
      ? result.playerValue - result.opponentValue
      : result.opponentValue - result.playerValue;
  aggregate.card.set(key, stats);
}

function recordMatch(
  aggregate: Aggregate,
  state: MatchState,
  game: number,
  seed: number,
): void {
  const winner: PlayerId | 'draw' = state.winner ?? 'draw';
  aggregate.matches += 1;
  if (winner === 'player') aggregate.playerWins += 1;
  else if (winner === 'opponent') aggregate.opponentWins += 1;
  else aggregate.draws += 1;

  const playerCombatWins = state.combatWins.player;
  const opponentCombatWins = state.combatWins.opponent;
  const margin = playerCombatWins - opponentCombatWins;
  aggregate.finalMargins.set(margin, (aggregate.finalMargins.get(margin) ?? 0) + 1);
  aggregate.combatCounts.set(
    state.history.length,
    (aggregate.combatCounts.get(state.history.length) ?? 0) + 1,
  );

  let playerFormationCombats = 0;
  let opponentFormationCombats = 0;
  let playerDuelWins = 0;
  let opponentDuelWins = 0;
  let drawnDuels = 0;

  for (const combat of state.history) {
    aggregate.combats += 1;
    if (combat.winner === 'player') aggregate.playerCombatWins += 1;
    else if (combat.winner === 'opponent') aggregate.opponentCombatWins += 1;
    else aggregate.drawnCombats += 1;

    const playerFormation = combat.results.some((result) => result.playerBonus > 0);
    const opponentFormation = combat.results.some((result) => result.opponentBonus > 0);
    if (playerFormation) {
      playerFormationCombats += 1;
      addOutcome(aggregate.formation.player, combat.winner, 'player');
    }
    if (opponentFormation) {
      opponentFormationCombats += 1;
      addOutcome(aggregate.formation.opponent, combat.winner, 'player');
    }
    if (playerFormation && opponentFormation) {
      addOutcome(aggregate.formation.both, combat.winner, 'player');
    }
    if (!playerFormation && !opponentFormation) {
      addOutcome(aggregate.formation.neither, combat.winner, 'player');
    }

    for (const result of combat.results) {
      aggregate.duels += 1;
      if (result.winner === 'player') {
        playerDuelWins += 1;
        aggregate.playerDuelWins += 1;
      } else if (result.winner === 'opponent') {
        opponentDuelWins += 1;
        aggregate.opponentDuelWins += 1;
      } else {
        drawnDuels += 1;
        aggregate.drawnDuels += 1;
      }

      if (result.winner !== 'draw') {
        aggregate.decisiveMarginSum += Math.abs(
          result.playerValue - result.opponentValue,
        );
        aggregate.decisiveMarginCount += 1;
      }

      const quality = aggregate.quality.get(result.quality);
      if (quality) {
        addOutcome(quality, result.winner, 'player');
        quality.playerValueSum += result.playerValue;
        quality.opponentValueSum += result.opponentValue;
      }

      const slot = aggregate.slot.get(result.slotIndex);
      if (slot) addOutcome(slot, result.winner, 'player');

      if (result.playerAbility) {
        const stats = aggregate.ability.get(result.playerAbility);
        if (stats) addOutcome(stats.player, result.winner, 'player');
      }
      if (result.opponentAbility) {
        const stats = aggregate.ability.get(result.opponentAbility);
        if (stats) addOutcome(stats.opponent, result.winner, 'opponent');
      }

      if (state.typeRules) {
        const playerType = typeOf(result.playerCard.hero, state.typeRules);
        const opponentType = typeOf(result.opponentCard.hero, state.typeRules);
        const key = `${playerType}|${opponentType}`;
        const tally = aggregate.typeMatchup.get(key) ?? emptyTally();
        addOutcome(tally, result.winner, 'player');
        aggregate.typeMatchup.set(key, tally);

        const advantage = typeAdvantage(playerType, opponentType);
        const bucket =
          advantage > 0
            ? aggregate.typeEdge.advantage
            : advantage < 0
              ? aggregate.typeEdge.disadvantage
              : aggregate.typeEdge.neutral;
        addOutcome(bucket, result.winner, 'player');
      }

      recordNotes(aggregate, result);
      recordCard(aggregate, result, 'player', state.typeRules);
      recordCard(aggregate, result, 'opponent', state.typeRules);
    }
  }

  aggregate.matchRows.push({
    game,
    seed,
    winner,
    combats: state.history.length,
    playerCombatWins,
    opponentCombatWins,
    margin,
    playerFormationCombats,
    opponentFormationCombats,
    playerDuelWins,
    opponentDuelWins,
    drawnDuels,
  });
}

// ---------------------------------------------------------------------------
// Resumen de mazos.
// ---------------------------------------------------------------------------

interface DeckSummary {
  name: string;
  size: number;
  rarity: Record<Rarity, number>;
  abilities: Record<AbilityId, number>;
  stats: Record<QualityId, number>;
  types: Record<HeroType, number>;
  typeSources: Record<HeroTypeSource, number>;
  power: number;
  groups: { label: string; count: number; chance: number }[];
  formationChance: number;
}

function combinations(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let index = 1; index <= k; index += 1) {
    result = (result * (n - k + index)) / index;
  }
  return result;
}

function formationChance(count: number, size: number): number {
  if (count < GAME.duelCount || size < GAME.duelCount) return 0;
  return (
    (combinations(count, GAME.duelCount) /
      combinations(size, GAME.duelCount)) *
    100
  );
}

function originOf(hero: Hero): string {
  if (/marvel/i.test(hero.publisher)) return 'Marvel';
  if (/\bdc\b/i.test(hero.publisher)) return 'DC';
  return 'Otros';
}

function alignmentLabel(alignment: string): string {
  const value = alignment.trim().toLowerCase();
  if (value.startsWith('h')) return 'Héroe';
  if (value.startsWith('v')) return 'Villano';
  return 'Neutral';
}

function summarizeDeck(
  name: string,
  cards: CatalogCard[],
  typeOptions?: TypeAssignmentOptions,
): DeckSummary {
  const rarity: Record<Rarity, number> = { SSR: 0, SR: 0, common: 0 };
  const abilities = emptyAbilityCounts();
  const stats = {} as Record<QualityId, number>;
  for (const quality of ACTIVE_QUALITIES) stats[quality] = 0;

  const types = {} as Record<HeroType, number>;
  for (const type of HERO_TYPE_IDS) types[type] = 0;
  const typeSources: Record<HeroTypeSource, number> = {
    manual: 0,
    heuristic: 0,
    default: 0,
    random: 0,
  };

  let power = 0;
  const groups = new Map<string, number>();

  for (const card of cards) {
    rarity[card.rarity] += 1;
    if (card.ability) abilities[card.ability] += 1;
    for (const quality of ACTIVE_QUALITIES) {
      stats[quality] += getStat(card.hero, quality);
    }
    power += card.power;

    const typeInfo = heroTypeInfo(card.hero, typeOptions);
    types[typeInfo.type] += 1;
    typeSources[typeInfo.source] += 1;

    const label = `${originOf(card.hero)} · ${alignmentLabel(card.hero.alignment)}`;
    groups.set(label, (groups.get(label) ?? 0) + 1);
  }

  const size = cards.length;
  for (const quality of ACTIVE_QUALITIES) {
    stats[quality] = size > 0 ? stats[quality] / size : 0;
  }

  const groupRows = [...groups.entries()]
    .map(([label, count]) => ({
      label,
      count,
      chance: formationChance(count, size),
    }))
    .sort((a, b) => b.count - a.count);

  return {
    name,
    size,
    rarity,
    abilities,
    stats,
    types,
    typeSources,
    power: size > 0 ? power / size : 0,
    groups: groupRows,
    formationChance: groupRows.reduce((sum, group) => sum + group.chance, 0),
  };
}

// ---------------------------------------------------------------------------
// Informes.
// ---------------------------------------------------------------------------

function rate(wins: number, appearances: number): number {
  return appearances > 0 ? (wins / appearances) * 100 : 0;
}

function pct(value: number): string {
  return `${value.toFixed(1)} %`;
}

function num(value: number, digits = 2): string {
  return value.toFixed(digits);
}

function signed(value: number, digits = 1): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`;
}

function tallyText(tally: DuelTally): string {
  return `${tally.wins}-${tally.losses}-${tally.draws}`;
}

function winrate(aggregate: Aggregate): number {
  return rate(aggregate.playerWins, aggregate.matches);
}

function cardWinrate(card: CardStats): number {
  return rate(card.wins, card.appearances);
}

function cardDiff(card: CardStats): number {
  return card.appearances > 0 ? card.diffSum / card.appearances : 0;
}

function distributionText(
  values: Map<number, number>,
  total: number,
  withSign = false,
): string {
  if (values.size === 0) return 'sin datos';
  return [...values.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([key, count]) => {
      const label = withSign ? `${key >= 0 ? '+' : ''}${key}` : String(key);
      return `${label}: ${count} (${pct(rate(count, total))})`;
    })
    .join(' · ');
}

function typeDistributionText(summary: DeckSummary): string {
  return (
    HERO_TYPE_IDS.filter((type) => summary.types[type] > 0)
      .map((type) => `${HERO_TYPE_DEFINITIONS[type].name} ${summary.types[type]}`)
      .join(' · ') || 'sin datos'
  );
}

function typeSourceText(summary: DeckSummary): string {
  const labels: [HeroTypeSource, string][] = [
    ['manual', 'manual'],
    ['heuristic', 'heurística'],
    ['default', 'defecto'],
    ['random', 'aleatoria'],
  ];
  return (
    labels
      .filter(([source]) => summary.typeSources[source] > 0)
      .map(([source, label]) => `${label} ${summary.typeSources[source]}`)
      .join(' · ') || 'sin datos'
  );
}

function deckReport(summary: DeckSummary, showTypes = false): string {
  const abilityText =
    ABILITY_IDS.filter((ability) => summary.abilities[ability] > 0)
      .map(
        (ability) =>
          `${ABILITY_DEFINITIONS[ability].name} ${summary.abilities[ability]}`,
      )
      .join(' · ') || 'ninguna';
  const statText = ACTIVE_QUALITIES.map(
    (quality) =>
      `${QUALITY_BY_ID[quality].short} ${num(summary.stats[quality], 1)}`,
  ).join(' · ');
  const total = ACTIVE_QUALITIES.reduce(
    (sum, quality) => sum + summary.stats[quality],
    0,
  );
  const groups =
    summary.groups
      .filter((group) => group.count >= GAME.duelCount)
      .map((group) => `${group.label} ${group.count} (${pct(group.chance)})`)
      .join(' · ') || 'ninguno con 5+ cartas';

  const lines = [
    `### ${summary.name}`,
    '',
    `- **Cartas:** ${summary.size} · **Rareza:** ${summary.rarity.SSR} SSR / ${summary.rarity.SR} SR / ${summary.rarity.common} comunes`,
    `- **Habilidades:** ${abilityText}`,
    `- **Stats medios:** ${statText} · **Total** ${num(total, 1)}`,
    `- **Poder medio:** ${num(summary.power, 1)}`,
    `- **Grupos con formación (5+):** ${groups}`,
    `- **Prob. de formación por combate:** ${pct(summary.formationChance)}`,
  ];
  if (showTypes) {
    lines.push(`- **Tipos:** ${typeDistributionText(summary)}`);
    lines.push(`- **Origen de tipos:** ${typeSourceText(summary)}`);
  }
  lines.push('');
  return lines.join('\n');
}

interface SingleReportArgs {
  options: CliOptions;
  playerDeck: CatalogCard[];
  opponentDeck: CatalogCard[];
  playerSummary: DeckSummary;
  opponentSummary: DeckSummary;
  aggregate: Aggregate;
  typeRules: TypeRules | null;
}

function buildSingleReport(args: SingleReportArgs): string {
  const { options, aggregate, playerDeck, opponentDeck, typeRules } = args;
  const matches = aggregate.matches;
  const wr = winrate(aggregate);
  const duelDecisive = aggregate.playerDuelWins + aggregate.opponentDuelWins;
  const avgCombats = matches > 0 ? aggregate.combats / matches : 0;
  const avgFinalMargin =
    matches > 0
      ? [...aggregate.finalMargins.entries()].reduce(
          (sum, [margin, count]) => sum + margin * count,
          0,
        ) / matches
      : 0;
  const avgDecisiveMargin =
    aggregate.decisiveMarginCount > 0
      ? aggregate.decisiveMarginSum / aggregate.decisiveMarginCount
      : 0;
  const playerIds = new Set(playerDeck.map((card) => card.hero.id));
  const opponentIds = new Set(opponentDeck.map((card) => card.hero.id));
  const mirror =
    playerDeck.length === opponentDeck.length &&
    playerDeck.every((card) => opponentIds.has(card.hero.id)) &&
    opponentDeck.every((card) => playerIds.has(card.hero.id));

  const lines: string[] = [];
  lines.push('# Simulador de partidas');
  lines.push('');
  lines.push(
    `Generado: ${new Date().toISOString().slice(0, 10)} · Catálogo: ${catalog.length} cartas · Semilla: ${options.seed}`,
  );
  lines.push('');

  lines.push('## Resumen');
  lines.push('');
  lines.push(
    `- **Partidas:** ${matches} · **Objetivo:** ${options.target} combates · **Estilos:** jugador ${options.playerStyle} / rival ${options.opponentStyle}`,
  );
  lines.push(
    `- **Enfrentamiento:** ${options.player} vs ${options.opponent}${mirror ? ' · espejo' : ''}`,
  );
  if (typeRules) {
    lines.push(
      `- **Tipos:** ${typeRules.mode === 'random' ? 'asignación aleatoria (control)' : 'asignación temática'} · ventaja ±${typeRules.bonus} · semilla de tipos ${typeRules.seed ?? 0}`,
    );
  }
  lines.push('');
  lines.push('| Métrica | Valor |');
  lines.push('|---|---:|');
  lines.push(
    `| Victorias jugador | ${aggregate.playerWins} (${pct(rate(aggregate.playerWins, matches))}) |`,
  );
  lines.push(
    `| Victorias rival | ${aggregate.opponentWins} (${pct(rate(aggregate.opponentWins, matches))}) |`,
  );
  lines.push(
    `| Empates | ${aggregate.draws} (${pct(rate(aggregate.draws, matches))}) |`,
  );
  lines.push(`| Combates por partida | ${num(avgCombats)} |`);
  lines.push(
    `| Winrate de combate | ${pct(rate(aggregate.playerCombatWins, aggregate.combats))} (${aggregate.playerCombatWins}-${aggregate.opponentCombatWins}-${aggregate.drawnCombats}) |`,
  );
  lines.push(
    `| Winrate de duelo | ${pct(rate(aggregate.playerDuelWins, aggregate.duels))} (${aggregate.playerDuelWins}-${aggregate.opponentDuelWins}-${aggregate.drawnDuels}) |`,
  );
  lines.push(
    `| Winrate de combate decisivo | ${pct(rate(aggregate.playerCombatWins, aggregate.playerCombatWins + aggregate.opponentCombatWins))} (${aggregate.playerCombatWins}-${aggregate.opponentCombatWins}) |`,
  );
  lines.push(
    `| Winrate de duelo decisivo | ${pct(rate(aggregate.playerDuelWins, duelDecisive))} (${aggregate.playerDuelWins}-${aggregate.opponentDuelWins}) |`,
  );
  lines.push(
    `| Empates de duelo | ${pct(rate(aggregate.drawnDuels, aggregate.duels))} |`,
  );
  lines.push(`| Duelos decisivos | ${duelDecisive} |`);
  lines.push(`| Margen decisivo medio | ${num(avgDecisiveMargin, 1)} puntos |`);
  lines.push(`| Diferencia final media | ${signed(avgFinalMargin)} combates |`);
  lines.push('');
  lines.push(
    '> El winrate de combate/duelo cuenta todos los enfrentamientos; el decisivo excluye los empates. En este formato los empates son frecuentes, así que el winrate de partida puede ser bastante mayor que el de combate.',
  );
  lines.push('');

  lines.push('## Distribución');
  lines.push('');
  lines.push(
    `- **Margen final (combates ganados − perdidos):** ${distributionText(aggregate.finalMargins, matches, true)}`,
  );
  lines.push(
    `- **Combates jugados:** ${distributionText(aggregate.combatCounts, matches)}`,
  );
  lines.push('');

  lines.push('## Cualidades');
  lines.push('');
  lines.push(
    '| Cualidad | Duelos | V-D-E | WR jugador | Empates | Valor medio jugador | Valor medio rival |',
  );
  lines.push('|---|---:|---:|---:|---:|---:|---:|');
  for (const quality of ACTIVE_QUALITIES) {
    const stats = aggregate.quality.get(quality) ?? emptyQualityStats();
    lines.push(
      `| ${QUALITY_BY_ID[quality].label} | ${stats.appearances} | ${tallyText(stats)} | ${pct(rate(stats.wins, stats.appearances))} | ${pct(rate(stats.draws, stats.appearances))} | ${num(stats.appearances > 0 ? stats.playerValueSum / stats.appearances : 0, 1)} | ${num(stats.appearances > 0 ? stats.opponentValueSum / stats.appearances : 0, 1)} |`,
    );
  }
  lines.push('');

  lines.push('## Posiciones');
  lines.push('');
  lines.push('| Hueco | Duelos | V-D-E | WR jugador | Empates |');
  lines.push('|---|---:|---:|---:|---:|');
  for (let slot = 0; slot < GAME.duelCount; slot += 1) {
    const stats = aggregate.slot.get(slot) ?? emptyTally();
    lines.push(
      `| Hueco ${slot + 1} | ${stats.appearances} | ${tallyText(stats)} | ${pct(rate(stats.wins, stats.appearances))} | ${pct(rate(stats.draws, stats.appearances))} |`,
    );
  }
  lines.push('');

  lines.push('## Habilidades');
  lines.push('');
  lines.push(
    '| Habilidad | Apar. jugador | WR jugador | Duelos con nota | WR con nota | Apar. rival | WR rival | Duelos con nota rival |',
  );
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const ability of ABILITY_IDS) {
    const stats = aggregate.ability.get(ability) ?? emptyAbilityStats();
    lines.push(
      `| ${ABILITY_DEFINITIONS[ability].name} | ${stats.player.appearances} | ${pct(rate(stats.player.wins, stats.player.appearances))} | ${stats.playerNotes} | ${pct(rate(stats.playerEffect.wins, stats.playerEffect.appearances))} | ${stats.opponent.appearances} | ${pct(rate(stats.opponent.wins, stats.opponent.appearances))} | ${stats.opponentNotes} |`,
    );
  }
  lines.push('');
  lines.push(
    '> **WR con nota** mide los duelos donde apareció una nota causada por una carta del jugador. No es comparable entre habilidades: Muro convierte una derrota en empate (0 % por definición), Ancla convierte un empate en victoria, Ráfaga y Líder suman valor, y Sabotaje mezcla la penalización a los vecinos con su propia restricción.',
  );
  lines.push('');

  lines.push('## Formación');
  lines.push('');
  lines.push('| Situación | Combates | V-D-E | WR jugador |');
  lines.push('|---|---:|---:|---:|');
  const formationRows: [string, DuelTally][] = [
    ['Jugador con formación', aggregate.formation.player],
    ['Rival con formación', aggregate.formation.opponent],
    ['Ambos', aggregate.formation.both],
    ['Ninguno', aggregate.formation.neither],
  ];
  for (const [label, tally] of formationRows) {
    lines.push(
      `| ${label} | ${tally.appearances} | ${tallyText(tally)} | ${pct(rate(tally.wins, tally.appearances))} |`,
    );
  }
  lines.push('');

  if (typeRules) {
    lines.push('## Tipos');
    lines.push('');
    lines.push('| Situación de tipo | Duelos | V-D-E | WR jugador | Empates |');
    lines.push('|---|---:|---:|---:|---:|');
    const edgeRows: [string, DuelTally][] = [
      ['Jugador con ventaja', aggregate.typeEdge.advantage],
      ['Neutral', aggregate.typeEdge.neutral],
      ['Jugador con desventaja', aggregate.typeEdge.disadvantage],
    ];
    for (const [label, tally] of edgeRows) {
      lines.push(
        `| ${label} | ${tally.appearances} | ${tallyText(tally)} | ${pct(rate(tally.wins, tally.appearances))} | ${pct(rate(tally.draws, tally.appearances))} |`,
      );
    }
    lines.push('');
    lines.push('### Matriz por tipo');
    lines.push('');
    lines.push(
      `| Jugador \\ Rival | ${HERO_TYPE_IDS.map((type) => HERO_TYPE_DEFINITIONS[type].name).join(' | ')} |`,
    );
    lines.push(`|---|${HERO_TYPE_IDS.map(() => '---:').join('|')}|`);
    for (const playerType of HERO_TYPE_IDS) {
      const cells = HERO_TYPE_IDS.map((opponentType) => {
        const tally = aggregate.typeMatchup.get(`${playerType}|${opponentType}`);
        if (!tally || tally.appearances === 0) return '—';
        return `${pct(rate(tally.wins, tally.appearances))} (${tally.appearances})`;
      });
      lines.push(
        `| **${HERO_TYPE_DEFINITIONS[playerType].name}** | ${cells.join(' | ')} |`,
      );
    }
    lines.push('');
    lines.push(
      '> Cada celda es el winrate del jugador y, entre paréntesis, los duelos entre esos dos tipos. `—` significa que no se cruzaron.',
    );
    lines.push('');
  }

  lines.push('## Cartas del jugador');
  lines.push('');
  lines.push(
    '| Carta | Tipo | Rareza | Habilidad | Duelos | V-D-E | WR | Dif. media (a favor) |',
  );
  lines.push('|---|---|---|---|---:|---:|---:|---:|');
  const playerCards = [...aggregate.card.values()]
    .filter((card) => card.side === 'player')
    .sort(
      (a, b) =>
        b.appearances - a.appearances || cardWinrate(b) - cardWinrate(a),
    );
  for (const card of playerCards.slice(0, 12)) {
    lines.push(
      `| ${card.name} | ${HERO_TYPE_DEFINITIONS[card.type].name} | ${card.rarity} | ${card.ability ? ABILITY_DEFINITIONS[card.ability].name : '—'} | ${card.appearances} | ${tallyText(card)} | ${pct(cardWinrate(card))} | ${signed(cardDiff(card))} |`,
    );
  }
  lines.push('');

  const minAppearances = Math.max(10, Math.floor(matches / 5));
  const ranked = playerCards
    .filter((card) => card.appearances >= minAppearances)
    .sort((a, b) => cardWinrate(b) - cardWinrate(a));
  if (ranked.length > 0) {
    const best = ranked.slice(0, 5);
    const worst = ranked.slice(-5).reverse();
    lines.push(
      `**Mejores con ${minAppearances}+ duelos:** ${best
        .map((card) => `${card.name} (${pct(cardWinrate(card))})`)
        .join(' · ')}`,
    );
    lines.push('');
    lines.push(
      `**Peores con ${minAppearances}+ duelos:** ${worst
        .map((card) => `${card.name} (${pct(cardWinrate(card))})`)
        .join(' · ')}`,
    );
    lines.push('');
  }

  lines.push('## Mazos');
  lines.push('');
  lines.push(deckReport(args.playerSummary, Boolean(typeRules)));
  lines.push(deckReport(args.opponentSummary, Boolean(typeRules)));

  lines.push('## Lectura');
  lines.push('');
  if (wr >= 45 && wr <= 55) {
    lines.push('- El enfrentamiento está parejo (banda 45-55 %).');
  } else if (wr > 55) {
    lines.push(`- El mazo jugador tiene ventaja: ${pct(wr)} de victorias.`);
  } else {
    lines.push(`- El mazo rival tiene ventaja: el jugador gana ${pct(wr)}.`);
  }
  if (mirror) {
    if (Math.abs(wr - 50) > 5) {
      lines.push(
        `- Aviso: es un espejo y se aleja de 50 % (${pct(wr)}). Revisa el tamaño de muestra o la simulación.`,
      );
    } else {
      lines.push('- Espejo dentro de ±5 %: el motor y la IA son simétricos.');
    }
  }
  const duelDrawRate = rate(aggregate.drawnDuels, aggregate.duels);
  if (duelDrawRate > 15) {
    lines.push(
      `- Muchos empates de duelo (${pct(duelDrawRate)}): las cartas están muy igualadas.`,
    );
  }
  const formationRate = rate(aggregate.formation.player.appearances, aggregate.combats);
  if (formationRate < 1) {
    lines.push(
      '- La formación casi no aparece: los mazos no están agrupados por editorial y alineación.',
    );
  }
  const playerFormationWr = rate(
    aggregate.formation.player.wins,
    aggregate.formation.player.appearances,
  );
  if (aggregate.formation.player.appearances > 0 && playerFormationWr >= 90) {
    lines.push(
      `- La formación es decisiva cuando aparece: ${pct(playerFormationWr)} de combates ganados en ${aggregate.formation.player.appearances} combates.`,
    );
  }
  lines.push('');

  lines.push('## Archivos');
  lines.push('');
  lines.push(
    `- \`resultados.md\` — este informe.\n- \`partidas.csv\` — una fila por partida.\n- \`cartas.csv\` — rendimiento por carta y lado.\n- \`habilidades.csv\` — apariciones, notas y winrate por habilidad.\n- \`cualidades.csv\` — rendimiento por cualidad.\n- \`posiciones.csv\` — rendimiento por hueco.`,
  );
  if (typeRules) {
    lines.push(
      '- `tipos.csv` — matriz de duelos por tipo.\n- `tipos-ventaja.csv` — rendimiento cuando el jugador tiene ventaja, desventaja o está neutral.',
    );
  }
  lines.push('');

  return lines.join('\n');
}

interface CompareCell {
  player: Exclude<PresetName, 'custom'>;
  opponent: Exclude<PresetName, 'custom'>;
  aggregate: Aggregate;
}

interface CompareReportArgs {
  options: CliOptions;
  presets: Exclude<PresetName, 'custom'>[];
  perCell: number;
  cells: CompareCell[];
  summaries: Map<PresetName, DeckSummary>;
  typeRules: TypeRules | null;
}

function buildCompareReport(args: CompareReportArgs): string {
  const { options, presets, perCell, cells, summaries, typeRules } = args;
  const byPair = new Map<string, CompareCell>();
  for (const cell of cells) byPair.set(`${cell.player}|${cell.opponent}`, cell);

  const lines: string[] = [];
  lines.push('# Matriz de enfrentamientos');
  lines.push('');
  lines.push(
    `Generado: ${new Date().toISOString().slice(0, 10)} · Catálogo: ${catalog.length} cartas · Semilla: ${options.seed}`,
  );
  lines.push(
    `- **Partidas por celda:** ${perCell} · **Objetivo:** ${options.target} combates · **Estilos:** jugador ${options.playerStyle} / rival ${options.opponentStyle}`,
  );
  if (typeRules) {
    lines.push(
      `- **Tipos:** ${typeRules.mode === 'random' ? 'asignación aleatoria' : 'asignación temática'} · ventaja ±${typeRules.bonus} · semilla ${typeRules.seed ?? 0}`,
    );
  }
  lines.push('- **Filas:** mazo del jugador. **Columnas:** mazo del rival. **Valor:** winrate del jugador.');
  lines.push('');

  lines.push('## Composición de los mazos');
  lines.push('');
  lines.push(
    '| Mazo | Cartas | SSR | SR | Común | Habilidades | Total medio | Formación |',
  );
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const preset of presets) {
    const summary = summaries.get(preset);
    if (!summary) continue;
    const total = ACTIVE_QUALITIES.reduce(
      (sum, quality) => sum + summary.stats[quality],
      0,
    );
    const abilityCount = ABILITY_IDS.reduce(
      (sum, ability) => sum + summary.abilities[ability],
      0,
    );
    lines.push(
      `| ${preset} | ${summary.size} | ${summary.rarity.SSR} | ${summary.rarity.SR} | ${summary.rarity.common} | ${abilityCount} | ${num(total, 1)} | ${pct(summary.formationChance)} |`,
    );
  }
  lines.push('');

  if (typeRules) {
    lines.push('## Tipos de los mazos');
    lines.push('');
    for (const preset of presets) {
      const summary = summaries.get(preset);
      if (!summary) continue;
      lines.push(`- **${preset}:** ${typeDistributionText(summary)} · ${typeSourceText(summary)}`);
    }
    lines.push('');
  }

  lines.push('## Matriz de winrate');
  lines.push('');
  lines.push(`| Jugador \\ Rival | ${presets.join(' | ')} |`);
  lines.push(`|---|${presets.map(() => '---:').join('|')}|`);
  for (const player of presets) {
    const values = presets.map((opponent) => {
      const cell = byPair.get(`${player}|${opponent}`);
      return cell ? pct(winrate(cell.aggregate)) : '—';
    });
    lines.push(`| **${player}** | ${values.join(' | ')} |`);
  }
  lines.push('');

  lines.push('## Mejores y peores cruces');
  lines.push('');
  for (const player of presets) {
    const rivals = cells.filter(
      (cell) => cell.player === player && cell.opponent !== player,
    );
    if (rivals.length === 0) continue;
    const best = rivals.reduce((a, b) =>
      winrate(a.aggregate) >= winrate(b.aggregate) ? a : b,
    );
    const worst = rivals.reduce((a, b) =>
      winrate(a.aggregate) <= winrate(b.aggregate) ? a : b,
    );
    lines.push(
      `- **${player}:** mejor vs ${best.opponent} (${pct(winrate(best.aggregate))}) · peor vs ${worst.opponent} (${pct(winrate(worst.aggregate))})`,
    );
  }
  lines.push('');

  const diagonals = presets
    .map((preset) => byPair.get(`${preset}|${preset}`))
    .filter((cell): cell is CompareCell => Boolean(cell));
  const badMirrors = diagonals.filter(
    (cell) => Math.abs(winrate(cell.aggregate) - 50) > 5,
  );
  lines.push('## Simetría');
  lines.push('');
  if (badMirrors.length > 0) {
    lines.push(
      `> Aviso: ${badMirrors
        .map((cell) => cell.player)
        .join(', ')} se aleja(n) de 50 % en el espejo. Revisa el tamaño de muestra.`,
    );
  } else {
    lines.push('> Todos los espejos están dentro de ±5 %: el motor y la IA son simétricos.');
  }
  lines.push('');

  lines.push('## Archivos');
  lines.push('');
  lines.push(
    `- \`matriz.md\` — este informe.\n- \`matriz.csv\` — una fila por celda con victorias, derrotas, empates y combates medios.`,
  );
  lines.push('');

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// CSV y ejecución.
// ---------------------------------------------------------------------------

function csvCell(value: string | number): string {
  const text = String(value);
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function writeCsv(
  path: string,
  header: string[],
  rows: (string | number)[][],
): void {
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(';'));
  writeFileSync(path, `\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}

function writeSingleMode(options: CliOptions): void {
  const typeRules = typeRulesOf(options);
  const typeOptions = typeRules ?? undefined;
  const playerDeck = buildDeck(
    options.player,
    options.playerIds,
    mulberry32(options.seed ^ hashString(`player:${options.player}`)),
  );
  const opponentDeck = buildDeck(
    options.opponent,
    options.opponentIds,
    mulberry32(options.seed ^ hashString(`opponent:${options.opponent}`)),
  );
  const playerSummary = summarizeDeck(options.player, playerDeck, typeOptions);
  const opponentSummary = summarizeDeck(options.opponent, opponentDeck, typeOptions);
  const aggregate = createAggregate();

  for (let index = 0; index < options.games; index += 1) {
    const seed = options.seed + index;
    const state = playMatch(playerDeck, opponentDeck, {
      target: options.target,
      seed,
      playerStyle: options.playerStyle,
      opponentStyle: options.opponentStyle,
      typeRules,
    });
    recordMatch(aggregate, state, index + 1, seed);
  }

  mkdirSync(options.out, { recursive: true });
  const reportPath = join(options.out, 'resultados.md');
  writeFileSync(
    reportPath,
    buildSingleReport({
      options,
      playerDeck,
      opponentDeck,
      playerSummary,
      opponentSummary,
      aggregate,
      typeRules,
    }),
    'utf8',
  );

  writeCsv(
    join(options.out, 'partidas.csv'),
    [
      'Partida',
      'Semilla',
      'Ganador',
      'Combates',
      'Combates jugador',
      'Combates rival',
      'Margen',
      'Formación jugador',
      'Formación rival',
      'Duelos jugador',
      'Duelos rival',
      'Duelos empatados',
    ],
    aggregate.matchRows.map((row) => [
      row.game,
      row.seed,
      row.winner,
      row.combats,
      row.playerCombatWins,
      row.opponentCombatWins,
      row.margin,
      row.playerFormationCombats,
      row.opponentFormationCombats,
      row.playerDuelWins,
      row.opponentDuelWins,
      row.drawnDuels,
    ]),
  );

  const cardRows = [...aggregate.card.values()]
    .sort(
      (a, b) =>
        a.side.localeCompare(b.side) ||
        b.appearances - a.appearances ||
        cardWinrate(b) - cardWinrate(a),
    )
    .map((card) => [
      card.side,
      card.id,
      card.name,
      HERO_TYPE_DEFINITIONS[card.type].name,
      card.rarity,
      card.ability ? ABILITY_DEFINITIONS[card.ability].name : '',
      card.appearances,
      card.wins,
      card.losses,
      card.draws,
      num(cardWinrate(card), 1),
      num(cardDiff(card), 2),
    ]);
  writeCsv(
    join(options.out, 'cartas.csv'),
    [
      'Lado',
      'ID',
      'Nombre',
      'Tipo',
      'Rareza',
      'Habilidad',
      'Duelos',
      'Victorias',
      'Derrotas',
      'Empates',
      'Winrate',
      'Dif. media (a favor)',
    ],
    cardRows,
  );

  const abilityRows = ABILITY_IDS.map((ability) => {
    const stats = aggregate.ability.get(ability) ?? emptyAbilityStats();
    return [
      ABILITY_DEFINITIONS[ability].name,
      stats.player.appearances,
      stats.player.wins,
      stats.player.losses,
      stats.player.draws,
      num(rate(stats.player.wins, stats.player.appearances), 1),
      stats.playerEffect.appearances,
      num(rate(stats.playerEffect.wins, stats.playerEffect.appearances), 1),
      stats.opponent.appearances,
      stats.opponent.wins,
      stats.opponent.losses,
      stats.opponent.draws,
      num(rate(stats.opponent.wins, stats.opponent.appearances), 1),
      stats.opponentEffect.appearances,
      num(rate(stats.opponentEffect.wins, stats.opponentEffect.appearances), 1),
    ];
  });
  writeCsv(
    join(options.out, 'habilidades.csv'),
    [
      'Habilidad',
      'Apariciones jugador',
      'Victorias jugador',
      'Derrotas jugador',
      'Empates jugador',
      'Winrate jugador',
      'Duelos con nota jugador',
      'Winrate con nota jugador',
      'Apariciones rival',
      'Victorias rival',
      'Derrotas rival',
      'Empates rival',
      'Winrate rival',
      'Duelos con nota rival',
      'Winrate con nota rival',
    ],
    abilityRows,
  );

  const qualityRows = ACTIVE_QUALITIES.map((quality) => {
    const stats = aggregate.quality.get(quality) ?? emptyQualityStats();
    return [
      QUALITY_BY_ID[quality].id,
      QUALITY_BY_ID[quality].label,
      stats.appearances,
      stats.wins,
      stats.losses,
      stats.draws,
      num(rate(stats.wins, stats.appearances), 1),
      num(
        stats.appearances > 0 ? stats.playerValueSum / stats.appearances : 0,
        2,
      ),
      num(
        stats.appearances > 0 ? stats.opponentValueSum / stats.appearances : 0,
        2,
      ),
    ];
  });
  writeCsv(
    join(options.out, 'cualidades.csv'),
    [
      'Cualidad',
      'Etiqueta',
      'Duelos',
      'Victorias',
      'Derrotas',
      'Empates',
      'Winrate jugador',
      'Valor medio jugador',
      'Valor medio rival',
    ],
    qualityRows,
  );

  const slotRows = Array.from({ length: GAME.duelCount }, (_, slot) => {
    const stats = aggregate.slot.get(slot) ?? emptyTally();
    return [
      slot + 1,
      stats.appearances,
      stats.wins,
      stats.losses,
      stats.draws,
      num(rate(stats.wins, stats.appearances), 1),
    ];
  });
  writeCsv(
    join(options.out, 'posiciones.csv'),
    ['Hueco', 'Duelos', 'Victorias', 'Derrotas', 'Empates', 'Winrate jugador'],
    slotRows,
  );

  if (typeRules) {
    const typeRows: (string | number)[][] = [];
    for (const playerType of HERO_TYPE_IDS) {
      for (const opponentType of HERO_TYPE_IDS) {
        const tally = aggregate.typeMatchup.get(`${playerType}|${opponentType}`);
        if (!tally || tally.appearances === 0) continue;
        typeRows.push([
          HERO_TYPE_DEFINITIONS[playerType].name,
          HERO_TYPE_DEFINITIONS[opponentType].name,
          typeEdgeLabel(typeAdvantage(playerType, opponentType)),
          tally.appearances,
          tally.wins,
          tally.losses,
          tally.draws,
          num(rate(tally.wins, tally.appearances), 1),
        ]);
      }
    }
    writeCsv(
      join(options.out, 'tipos.csv'),
      [
        'Tipo jugador',
        'Tipo rival',
        'Ventaja',
        'Duelos',
        'Victorias',
        'Derrotas',
        'Empates',
        'Winrate jugador',
      ],
      typeRows,
    );

    const edgeRows: [string, DuelTally][] = [
      ['Ventaja', aggregate.typeEdge.advantage],
      ['Neutral', aggregate.typeEdge.neutral],
      ['Desventaja', aggregate.typeEdge.disadvantage],
    ];
    writeCsv(
      join(options.out, 'tipos-ventaja.csv'),
      ['Situación', 'Duelos', 'Victorias', 'Derrotas', 'Empates', 'Winrate jugador'],
      edgeRows.map(([label, tally]) => [
        label,
        tally.appearances,
        tally.wins,
        tally.losses,
        tally.draws,
        num(rate(tally.wins, tally.appearances), 1),
      ]),
    );
  }

  const wr = winrate(aggregate);
  const avgCombats =
    aggregate.matches > 0 ? aggregate.combats / aggregate.matches : 0;
  console.log(
    `Simulador · ${options.games} partidas · semilla ${options.seed} · objetivo ${options.target}`,
  );
  console.log(
    `Jugador ${options.player} vs ${options.opponent} · estilos ${options.playerStyle}/${options.opponentStyle}`,
  );
  if (typeRules) {
    console.log(
      `Tipos: ${typeRules.mode === 'random' ? 'aleatorios' : 'temáticos'} ±${typeRules.bonus} · semilla ${typeRules.seed ?? 0}`,
    );
  }
  console.log(
    `Resultado: ${aggregate.playerWins}-${aggregate.opponentWins}-${aggregate.draws} · WR ${pct(wr)}`,
  );
  console.log(
    `Combates/partida ${num(avgCombats)} · WR combate bruto ${pct(rate(aggregate.playerCombatWins, aggregate.combats))} · WR duelo ${pct(rate(aggregate.playerDuelWins, aggregate.duels))}`,
  );
  console.log(`Informe: ${reportPath}`);
}

function writeCompareMode(options: CliOptions): void {
  const requested = options.presets ?? CONFIG.comparePresets;
  const unique = [...new Set(requested)];
  for (const preset of unique) {
    if (!isPresetName(preset) || preset === 'custom') {
      throw new Error(
        `Preset no válido para --compare: ${preset}. Usa control, abilities5, abilities17, top o random.`,
      );
    }
  }
  const presets = unique as Exclude<PresetName, 'custom'>[];
  if (presets.length < 2) {
    throw new Error('La matriz necesita al menos 2 presets.');
  }

  const perCell =
    options.compareGames ?? Math.min(options.games, CONFIG.compareGames);
  if (perCell < 1) {
    throw new Error('--compare-games debe ser al menos 1.');
  }

  const typeRules = typeRulesOf(options);
  const typeOptions = typeRules ?? undefined;
  const decks = new Map<Exclude<PresetName, 'custom'>, CatalogCard[]>();
  const summaries = new Map<PresetName, DeckSummary>();
  for (const preset of presets) {
    const deck = fillDeck(
      buildPreset(preset, mulberry32(options.seed ^ hashString(preset))),
    );
    decks.set(preset, deck);
    summaries.set(preset, summarizeDeck(preset, deck, typeOptions));
  }
  const deckOf = (name: Exclude<PresetName, 'custom'>): CatalogCard[] => {
    const deck = decks.get(name);
    if (!deck) throw new Error(`Falta el mazo ${name}.`);
    return deck;
  };

  const cells: CompareCell[] = [];
  let cellIndex = 0;
  for (const player of presets) {
    for (const opponent of presets) {
      const aggregate = createAggregate();
      for (let index = 0; index < perCell; index += 1) {
        const seed =
          options.seed + 1_000_000 + cellIndex * (perCell + 1) + index;
        const state = playMatch(deckOf(player), deckOf(opponent), {
          target: options.target,
          seed,
          playerStyle: options.playerStyle,
          opponentStyle: options.opponentStyle,
          typeRules,
        });
        recordMatch(aggregate, state, index + 1, seed);
      }
      cells.push({ player, opponent, aggregate });
      cellIndex += 1;
    }
  }

  mkdirSync(options.out, { recursive: true });
  const reportPath = join(options.out, 'matriz.md');
  writeFileSync(
    reportPath,
    buildCompareReport({ options, presets, perCell, cells, summaries, typeRules }),
    'utf8',
  );

  const byPair = new Map<string, CompareCell>();
  for (const cell of cells) byPair.set(`${cell.player}|${cell.opponent}`, cell);

  writeCsv(
    join(options.out, 'matriz.csv'),
    [
      'Jugador',
      'Rival',
      'Partidas',
      'Victorias',
      'Derrotas',
      'Empates',
      'Winrate',
      'Combates medios',
    ],
    cells.map((cell) => [
      cell.player,
      cell.opponent,
      cell.aggregate.matches,
      cell.aggregate.playerWins,
      cell.aggregate.opponentWins,
      cell.aggregate.draws,
      num(winrate(cell.aggregate), 1),
      num(
        cell.aggregate.matches > 0
          ? cell.aggregate.combats / cell.aggregate.matches
          : 0,
        2,
      ),
    ]),
  );

  console.log(
    `Matriz ${presets.length}×${presets.length} · ${perCell} partidas por celda · semilla ${options.seed} · objetivo ${options.target}`,
  );
  const header = ['', ...presets]
    .map((value) => value.padEnd(11))
    .join(' ');
  console.log(header);
  for (const player of presets) {
    const values = presets.map((opponent) => {
      const cell = byPair.get(`${player}|${opponent}`);
      return (cell ? pct(winrate(cell.aggregate)) : '—')
        .padStart(8)
        .padEnd(11);
    });
    console.log([player.padEnd(11), ...values].join(' '));
  }
  console.log(`Informe: ${reportPath}`);
}

// ---------------------------------------------------------------------------
// A/B de tipos: sin capa, temático a varios bonus y control aleatorio.
// ---------------------------------------------------------------------------

interface ScenarioSpec {
  key: string;
  label: string;
  detail: string;
  rules: TypeRules | null;
}

interface ScenarioMetrics {
  key: string;
  label: string;
  detail: string;
  typeRules: TypeRules | null;
  matches: number;
  playerWins: number;
  opponentWins: number;
  draws: number;
  matchWinrate: number;
  combats: number;
  avgCombats: number;
  combatDecisiveWinrate: number;
  duelWinrate: number;
  duelDrawRate: number;
  avgDuelMargin: number;
}

function metricsOf(
  spec: ScenarioSpec,
  aggregate: Aggregate,
): ScenarioMetrics {
  const decisiveCombats =
    aggregate.playerCombatWins + aggregate.opponentCombatWins;
  return {
    key: spec.key,
    label: spec.label,
    detail: spec.detail,
    typeRules: spec.rules,
    matches: aggregate.matches,
    playerWins: aggregate.playerWins,
    opponentWins: aggregate.opponentWins,
    draws: aggregate.draws,
    matchWinrate: winrate(aggregate),
    combats: aggregate.combats,
    avgCombats:
      aggregate.matches > 0 ? aggregate.combats / aggregate.matches : 0,
    combatDecisiveWinrate:
      decisiveCombats > 0
        ? (aggregate.playerCombatWins / decisiveCombats) * 100
        : 0,
    duelWinrate: rate(aggregate.playerDuelWins, aggregate.duels),
    duelDrawRate: rate(aggregate.drawnDuels, aggregate.duels),
    avgDuelMargin:
      aggregate.decisiveMarginCount > 0
        ? aggregate.decisiveMarginSum / aggregate.decisiveMarginCount
        : 0,
  };
}

function typesCompareScenarios(options: CliOptions): ScenarioSpec[] {
  const bonuses = options.typeBonuses ?? CONFIG.typeBonuses;
  const typeSeed = options.typeSeed ?? options.seed;
  const scenarios: ScenarioSpec[] = [
    {
      key: 'base',
      label: 'Sin tipos',
      detail: 'Motor actual, sin capa de tipos.',
      rules: null,
    },
  ];

  for (const bonus of bonuses) {
    scenarios.push({
      key: `tematico-${bonus}`,
      label: `Temático ±${bonus}`,
      detail: 'Mapa manual + heurística temática.',
      rules: { bonus, mode: 'thematic', seed: typeSeed },
    });
  }

  scenarios.push({
    key: `aleatorio-${options.typeBonus}`,
    label: `Aleatorio ±${options.typeBonus} (control)`,
    detail: 'Misma tabla, tipos al azar: aísla el efecto de la asignación.',
    rules: { bonus: options.typeBonus, mode: 'random', seed: typeSeed },
  });

  return scenarios;
}

function buildTypesReport(
  options: CliOptions,
  metrics: ScenarioMetrics[],
  aggregates: Map<string, Aggregate>,
): string {
  const base = metrics.find((metric) => metric.key === 'base') ?? metrics[0];
  const lines: string[] = [];
  lines.push('# A/B de tipos');
  lines.push('');
  lines.push(
    `Generado: ${new Date().toISOString().slice(0, 10)} · Catálogo: ${catalog.length} cartas · Semilla: ${options.seed}`,
  );
  lines.push(
    `- **Enfrentamiento:** ${options.player} vs ${options.opponent} · **Partidas por escenario:** ${options.games}`,
  );
  lines.push(
    `- **Objetivo:** ${options.target} combates · **Estilos:** jugador ${options.playerStyle} / rival ${options.opponentStyle}`,
  );
  lines.push(
    `- **Semilla de tipos:** ${options.typeSeed ?? options.seed} · **Bonus del control aleatorio:** ±${options.typeBonus}`,
  );
  lines.push('');
  lines.push(
    'Todos los escenarios usan las mismas semillas de partida y los mismos mazos; solo cambia la capa de tipos.',
  );
  lines.push('');
  lines.push('## Resumen');
  lines.push('');
  lines.push(
    '| Escenario | WR partida | Δ WR partida | WR combate decisivo | WR duelo | Δ WR duelo | Empates duelo | Margen medio | Combates/partida |',
  );
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const metric of metrics) {
    const isBase = metric.key === 'base';
    lines.push(
      `| ${metric.label} | ${pct(metric.matchWinrate)} | ${
        isBase ? '—' : signed(metric.matchWinrate - base.matchWinrate)
      } | ${pct(metric.combatDecisiveWinrate)} | ${pct(metric.duelWinrate)} | ${
        isBase ? '—' : signed(metric.duelWinrate - base.duelWinrate)
      } | ${pct(metric.duelDrawRate)} | ${num(metric.avgDuelMargin, 2)} | ${num(metric.avgCombats)} |`,
    );
  }
  lines.push('');
  lines.push(
    '> Δ se mide contra «Sin tipos». Un buen sistema de tipos debería separarse del control aleatorio y no solo del motor base.',
  );
  lines.push('');

  lines.push('## Ventaja de tipo por escenario');
  lines.push('');
  for (const metric of metrics) {
    if (!metric.typeRules) continue;
    const aggregate = aggregates.get(metric.key);
    if (!aggregate) continue;
    lines.push(`### ${metric.label}`);
    lines.push('');
    lines.push(`- **Asignación:** ${metric.detail}`);
    lines.push('| Situación | Duelos | V-D-E | WR jugador | Empates |');
    lines.push('|---|---:|---:|---:|---:|');
    const rows: [string, DuelTally][] = [
      ['Con ventaja', aggregate.typeEdge.advantage],
      ['Neutral', aggregate.typeEdge.neutral],
      ['Con desventaja', aggregate.typeEdge.disadvantage],
    ];
    for (const [label, tally] of rows) {
      lines.push(
        `| ${label} | ${tally.appearances} | ${tallyText(tally)} | ${pct(rate(tally.wins, tally.appearances))} | ${pct(rate(tally.draws, tally.appearances))} |`,
      );
    }
    lines.push('');
  }

  lines.push('## Cómo leerlo');
  lines.push('');
  lines.push(
    '- La columna de ventaja de tipo separa los duelos donde el jugador pega fuerte (+) de los que pega flojo (−).',
  );
  lines.push(
    '- Si el temático se parece al aleatorio, el efecto visible viene de la tabla (cualquier par de tipos), no de la asignación temática.',
  );
  lines.push(
    '- Si el temático no se separa del control aleatorio en `Δ WR`, el sistema no está moviendo la aguja y conviene subir el bonus o revisar el mapa.',
  );
  lines.push('');
  lines.push('## Archivos');
  lines.push('');
  lines.push(
    '- `tipos.md` — este informe.\n- `tipos-comparacion.csv` — una fila por escenario con los mismos números.',
  );
  lines.push('');
  return lines.join('\n');
}

function writeTypesCompareCsv(
  options: CliOptions,
  metrics: ScenarioMetrics[],
  aggregates: Map<string, Aggregate>,
): void {
  const rows = metrics.map((metric) => {
    const aggregate = aggregates.get(metric.key);
    const edge = aggregate?.typeEdge;
    return [
      metric.label,
      metric.typeRules
        ? metric.typeRules.mode === 'random'
          ? 'aleatoria'
          : 'temática'
        : 'sin tipos',
      metric.typeRules ? metric.typeRules.bonus : 0,
      metric.matches,
      metric.playerWins,
      metric.opponentWins,
      metric.draws,
      num(metric.matchWinrate, 1),
      num(metric.combatDecisiveWinrate, 1),
      num(metric.duelWinrate, 1),
      num(metric.duelDrawRate, 1),
      num(metric.avgDuelMargin, 2),
      edge?.advantage.appearances ?? 0,
      edge ? num(rate(edge.advantage.wins, edge.advantage.appearances), 1) : '',
      edge?.neutral.appearances ?? 0,
      edge ? num(rate(edge.neutral.wins, edge.neutral.appearances), 1) : '',
      edge?.disadvantage.appearances ?? 0,
      edge
        ? num(rate(edge.disadvantage.wins, edge.disadvantage.appearances), 1)
        : '',
    ];
  });

  writeCsv(
    join(options.out, 'tipos-comparacion.csv'),
    [
      'Escenario',
      'Asignación',
      'Bonus',
      'Partidas',
      'Victorias',
      'Derrotas',
      'Empates',
      'WR partida',
      'WR combate decisivo',
      'WR duelo',
      'Empates duelo',
      'Margen medio duelo',
      'Duelos con ventaja',
      'WR con ventaja',
      'Duelos neutrales',
      'WR neutral',
      'Duelos con desventaja',
      'WR con desventaja',
    ],
    rows,
  );
}

function writeTypesCompare(options: CliOptions): void {
  if (options.compare) {
    throw new Error('--types-compare no se puede combinar con --compare.');
  }
  if (options.typeBonus < 0) {
    throw new Error('--type-bonus debe ser 0 o más.');
  }

  const playerDeck = buildDeck(
    options.player,
    options.playerIds,
    mulberry32(options.seed ^ hashString(`player:${options.player}`)),
  );
  const opponentDeck = buildDeck(
    options.opponent,
    options.opponentIds,
    mulberry32(options.seed ^ hashString(`opponent:${options.opponent}`)),
  );

  const scenarios = typesCompareScenarios(options);
  const metrics: ScenarioMetrics[] = [];
  const aggregates = new Map<string, Aggregate>();

  for (const spec of scenarios) {
    const aggregate = createAggregate();
    for (let index = 0; index < options.games; index += 1) {
      const seed = options.seed + index;
      const state = playMatch(playerDeck, opponentDeck, {
        target: options.target,
        seed,
        playerStyle: options.playerStyle,
        opponentStyle: options.opponentStyle,
        typeRules: spec.rules,
      });
      recordMatch(aggregate, state, index + 1, seed);
    }
    aggregates.set(spec.key, aggregate);
    metrics.push(metricsOf(spec, aggregate));
  }

  mkdirSync(options.out, { recursive: true });
  const reportPath = join(options.out, 'tipos.md');
  writeFileSync(reportPath, buildTypesReport(options, metrics, aggregates), 'utf8');
  writeTypesCompareCsv(options, metrics, aggregates);

  const base = metrics.find((metric) => metric.key === 'base') ?? metrics[0];
  console.log(
    `A/B de tipos · ${options.games} partidas por escenario · semilla ${options.seed} · objetivo ${options.target}`,
  );
  console.log(
    `Jugador ${options.player} vs ${options.opponent} · estilos ${options.playerStyle}/${options.opponentStyle}`,
  );
  for (const metric of metrics) {
    const delta =
      metric.key === 'base'
        ? ''
        : ` · Δ partida ${signed(metric.matchWinrate - base.matchWinrate)} · Δ duelo ${signed(metric.duelWinrate - base.duelWinrate)}`;
    console.log(
      `${metric.label.padEnd(24)} WR partida ${pct(metric.matchWinrate)} · WR duelo ${pct(metric.duelWinrate)}${delta}`,
    );
  }
  console.log(`Informe: ${reportPath}`);
}

function main(): void {
  const options = parseCli(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }
  if (options.games < 1) {
    throw new Error('--games debe ser al menos 1.');
  }
  if (options.seed < 0) {
    throw new Error('--seed debe ser 0 o más.');
  }
  if (options.target < 1) {
    throw new Error('--target debe ser al menos 1.');
  }
  if (options.typesCompare) writeTypesCompare(options);
  else if (options.compare) writeCompareMode(options);
  else writeSingleMode(options);
}

try {
  main();
} catch (error) {
  console.error(`Error: ${(error as Error).message}`);
  process.exit(1);
}



