/**
 * Valida la capa de balance antes de sembrar o desplegar.
 * Ejecutar con: npm run balance:check
 */
import { BALANCE_BASELINE, BALANCE_BASELINE_VERSION, FROZEN_SR, FROZEN_SSR } from '../src/data/balanceBaseline';
import {
  BALANCE_OVERRIDES,
  BALANCE_OVERRIDES_VERSION,
  applyBalanceOverride,
  applyStatsOverride,
  validateBalanceOverrides,
} from '../src/data/balanceOverrides';
import { HAS_FROZEN_RARITY, frozenRarityOf } from '../src/data/balanceTiers';

const base = {
  id: 1,
  stats: {
    intelligence: 50,
    strength: 50,
    speed: 50,
    durability: 50,
    power: 50,
    combat: 50,
  },
};

const once = applyStatsOverride(base, { intelligence: 250, combat: -5 });
const twice = applyStatsOverride(once, { intelligence: 250, combat: -5 });
const noChange = applyStatsOverride(base, { intelligence: 50 });
const invalid = applyStatsOverride(base, { speed: Number.NaN });

const resolved = applyBalanceOverride(base);
const resolvedTwice = applyBalanceOverride(resolved);
const baselineEntry = BALANCE_BASELINE[base.id];

const baselineIds = Object.keys(BALANCE_BASELINE).map(Number);
const frozenIds = [...FROZEN_SSR, ...FROZEN_SR];
const missingFrozen = frozenIds.filter((id) => !(id in BALANCE_BASELINE));

const checks: [string, boolean][] = [
  ['limita por arriba a 100', once.stats.intelligence === 100],
  ['limita por abajo a 0', once.stats.combat === 0],
  ['no muta la entrada', base.stats.intelligence === 50],
  ['es idempotente', JSON.stringify(once.stats) === JSON.stringify(twice.stats)],
  ['devuelve la misma referencia si no cambia nada', noChange === base],
  ['ignora valores no finitos', invalid === base],
  ['aplica la línea base', Boolean(baselineEntry) && resolved.stats.intelligence === baselineEntry?.intelligence],
  ['la línea base es idempotente', JSON.stringify(resolved.stats) === JSON.stringify(resolvedTwice.stats)],
  ['la línea base tiene 563 cartas', baselineIds.length === 563],
  ['los IDs de la línea base son válidos', baselineIds.every((id) => Number.isInteger(id) && id > 0)],
  ['la rareza congelada está activa', HAS_FROZEN_RARITY],
  ['hay 6 SSR congelados', FROZEN_SSR.length === 6],
  ['hay 42 SR congelados', FROZEN_SR.length === 42],
  ['todos los IDs congelados existen en la línea base', missingFrozen.length === 0],
  ['un SSR congelado se reconoce', frozenRarityOf(FROZEN_SSR[0] ?? -1) === 'SSR'],
  ['un SR congelado se reconoce', frozenRarityOf(FROZEN_SR[0] ?? -1) === 'SR'],
  ['una carta común no tiene rareza', frozenRarityOf(1) === null],
];

const problems = validateBalanceOverrides();
const manualCount = Object.keys(BALANCE_OVERRIDES).length;

console.log(
  `Balance (línea base ${BALANCE_BASELINE_VERSION}, overrides manuales ${BALANCE_OVERRIDES_VERSION}): ` +
    `${baselineIds.length} cartas base, ${manualCount} manuales, ` +
    `${FROZEN_SSR.length} SSR y ${FROZEN_SR.length} SR congelados.`,
);

let failed = false;
for (const [label, ok] of checks) {
  console.log(`  ${ok ? 'OK ' : 'FALLO'} · ${label}`);
  if (!ok) failed = true;
}

if (problems.length > 0) {
  console.error(`Se encontraron ${problems.length} problemas de formato:`);
  for (const problem of problems) console.error(`  - ${problem}`);
  failed = true;
}

if (failed) {
  process.exitCode = 1;
} else {
  console.log('Capa de balance válida.');
}
