/**
 * Simulación específica de habilidades.
 *
 * Mide el paquete realista de 5 cartas (una por familia) contra el mejor mazo
 * legal del catálogo completo, con las cuotas de rareza congeladas. El paquete
 * de 17 cartas se reporta como diagnóstico: paga tanto en stats que sirve para
 * ver el límite superior, no como mazo recomendado.
 *
 * Ejecutar con: npm run abilities:simulate [partidas]
 */
import { readFileSync } from 'node:fs';
import {
  createMatch,
  nextCombat,
  placeCard,
  revealCombat,
} from '../src/game/engine';
import { chooseAiMove } from '../src/game/ai';
import { GAME } from '../src/game/config';
import { heroPower } from '../src/game/qualities';
import { frozenRarityOf } from '../src/data/balanceTiers';
import { mulberry32, type Rng } from '../src/game/random';
import { ABILITY_IDS, type AbilityId } from '../src/game/abilities';
import { BALANCE_BASELINE } from '../src/data/balanceBaseline';
import { HERO_ABILITIES } from '../src/data/heroAbilities';
import type { Hero, MatchState, PlayerId } from '../src/game/types';

/** Catálogo completo desde el CSV del libro de balance. */
function loadCatalog(): Hero[] {
  const text = readFileSync('balance/cartas.csv', 'utf8').replace(/^\uFEFF/, '');
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0].split(';');
  const column = (name: string) => header.indexOf(name);
  const idColumn = column('ID');
  const nameColumn = column('Nombre');
  const publisherColumn = column('Editorial');
  const alignmentColumn = column('Alineación');

  const heroes: Hero[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(';');
    const id = Number(cells[idColumn]);
    const stats = BALANCE_BASELINE[id];
    if (!stats) continue;
    heroes.push({
      id,
      name: cells[nameColumn] ?? `Hero ${id}`,
      fullName: '',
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
    });
  }
  return heroes;
}

const catalog = loadCatalog();
const abilityCards = catalog.filter((hero) => HERO_ABILITIES[hero.id]);
const others = catalog.filter((hero) => !HERO_ABILITIES[hero.id]);
const byPower = (a: Hero, b: Hero) => heroPower(b) - heroPower(a);

const ssr = others.filter((hero) => frozenRarityOf(hero.id) === 'SSR').sort(byPower);
const sr = others.filter((hero) => frozenRarityOf(hero.id) === 'SR').sort(byPower);
const common = others.filter((hero) => frozenRarityOf(hero.id) === null).sort(byPower);

/** 1 SSR + 9 SR + N cartas de habilidad + (20-N) mejores comunes. */
function deck(cards: readonly Hero[]): Hero[] {
  const count = cards.length;
  return [
    ...ssr.slice(0, 1),
    ...sr.slice(0, 9),
    ...cards,
    ...common.slice(0, 20 - count),
  ].slice(0, GAME.deckSize);
}

const byAbility = ABILITY_IDS.map((id) =>
  abilityCards
    .filter((hero) => HERO_ABILITIES[hero.id] === id)
    .sort(byPower),
);
const picks = (perFamily: number) =>
  byAbility.flatMap((family) => family.slice(0, perFamily));

const control = deck([]);
const fiveDeck = deck(picks(1));
const seventeenDeck = deck(abilityCards);

/** Copia con IDs desplazados: mismos stats y metadatos, sin habilidad. */
function cloneDeck(cards: readonly Hero[]): Hero[] {
  return cards.map((hero) => ({
    ...hero,
    id: hero.id + 100000,
    name: `${hero.name} (eco)`,
  }));
}

interface MatchResult {
  winner: PlayerId | null;
  combats: number;
  activations: Map<AbilityId, number>;
}

function playMatch(
  playerDeck: readonly Hero[],
  opponentDeck: readonly Hero[],
  seed: number,
): MatchResult {
  const rng: Rng = mulberry32(seed);
  let state: MatchState = createMatch({
    playerDeck,
    opponentDeck,
    target: GAME.quickMatchTarget,
    rng,
  });
  const activations = new Map<AbilityId, number>();
  let guard = 0;

  while (state.phase !== 'matchOver' && guard < 3000) {
    guard += 1;
    if (state.phase === 'placing') {
      const actor = state.turn;
      const move = chooseAiMove(state, actor, rng);
      if (!move) throw new Error(`Sin jugada para ${actor}`);
      state = placeCard(state, actor, move.cardUid, move.slotIndex);
    } else if (state.phase === 'revealing') {
      state = revealCombat(state);
      for (const result of state.results ?? []) {
        // Las habilidades de soporte (Líder, Sabotaje) dejan la nota en los
        // duelos vecinos, no en el suyo. Contamos por nota para no perderlas.
        const notes = [result.playerAbilityNote, result.opponentAbilityNote]
          .filter((note): note is string => Boolean(note))
          .join(' · ');
        const count = (ability: AbilityId) => {
          if (notes.length === 0) return;
          activations.set(ability, (activations.get(ability) ?? 0) + 1);
        };
        if (notes.includes('Sabotaje −') || notes.includes('Sabotaje: no puede ganar')) {
          count('sabotaje');
        }
        if (notes.includes('Muro: derrota salvada')) count('muro');
        if (notes.includes('Ráfaga +')) count('rafaga');
        if (notes.includes('Líder +')) count('lider');
        if (
          notes.includes('Ancla +') ||
          notes.includes('Ancla: gana el empate') ||
          notes.includes('Ancla: ignora Sabotaje')
        ) {
          count('ancla');
        }
      }
    } else if (state.phase === 'combatResult') {
      state = nextCombat(state, rng);
    }
  }

  return { winner: state.winner, combats: state.combatNumber, activations };
}

interface Series {
  player: number;
  opponent: number;
  draw: number;
  activations: Map<AbilityId, number>;
  averageCombats: number;
}

function runSeries(
  playerDeck: readonly Hero[],
  opponentDeck: readonly Hero[],
  count: number,
  seedBase: number,
): Series {
  const series: Series = {
    player: 0,
    opponent: 0,
    draw: 0,
    activations: new Map<AbilityId, number>(),
    averageCombats: 0,
  };
  let combats = 0;

  for (let index = 0; index < count; index += 1) {
    const result = playMatch(playerDeck, opponentDeck, seedBase + index);
    if (result.winner === 'player') series.player += 1;
    else if (result.winner === 'opponent') series.opponent += 1;
    else series.draw += 1;
    combats += result.combats;
    for (const [ability, hits] of result.activations) {
      series.activations.set(ability, (series.activations.get(ability) ?? 0) + hits);
    }
  }

  series.averageCombats = count > 0 ? combats / count : 0;
  return series;
}

function rate(series: Series): number {
  const played = series.player + series.opponent + series.draw;
  return played > 0 ? (series.player / played) * 100 : 0;
}

function report(title: string, series: Series): void {
  console.log(
    `${title.padEnd(36)} ${rate(series).toFixed(1).padStart(5)} %  ·  ` +
      `${series.player}-${series.opponent}-${series.draw}`,
  );
}

const runs = Number(process.argv[2] ?? 300);

console.log(
  `Catálogo ${catalog.length} · habilidad ${abilityCards.length} · ` +
    `SSR ${ssr.length} · SR ${sr.length} · comunes ${common.length}`,
);
console.log(`Paquete de 5: ${picks(1).map((hero) => hero.name).join(', ')}`);
console.log('');

const fiveVsControl = runSeries(fiveDeck, control, runs, 5000);
const fiveVsEcho = runSeries(fiveDeck, cloneDeck(fiveDeck), runs, 7000);
const seventeenVsControl = runSeries(seventeenDeck, control, runs, 9000);
const mirror = runSeries(fiveDeck, fiveDeck, Math.min(runs, 200), 11000);

console.log(`Partidas por serie: ${runs}`);
console.log('');
report('5 cartas vs control (mazo real)', fiveVsControl);
report('5 cartas vs eco (efecto neto)', fiveVsEcho);
report('17 cartas vs control (diagnóstico)', seventeenVsControl);
report('Espejo 5 cartas', mirror);
console.log('');
console.log(
  `Combates por partida (5 vs control): ${fiveVsControl.averageCombats.toFixed(2)}`,
);
console.log('');
console.log('Activaciones por habilidad (5 cartas vs control):');
for (const ability of ABILITY_IDS) {
  console.log(`  ${ability.padEnd(9)} ${fiveVsControl.activations.get(ability) ?? 0}`);
}
console.log('');

const fiveRate = rate(fiveVsControl);
const mirrorRate = rate(mirror);
let failed = false;

if (fiveRate < 45) {
  console.log('Lectura: el paquete paga de más. Las habilidades apenas compensan sus stats.');
} else if (fiveRate <= 78) {
  console.log('Lectura: sanas. El paquete de 5 da ventaja sin dominar el formato.');
} else {
  console.log('Lectura: dominantes. Baja el efecto o sube el coste en stats.');
  failed = true;
}

if (Math.abs(mirrorRate - 50) > 10) {
  console.error(
    `Fallo de simetría: el espejo de 5 cartas da ${mirrorRate.toFixed(1)} %, debería rondar 50 %.`,
  );
  failed = true;
}

if (!Number.isFinite(fiveRate)) {
  console.error('Winrate no finito: revisa el bucle de simulación.');
  failed = true;
}

if (failed) process.exit(1);
