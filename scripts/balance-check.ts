/**
 * Valida la capa de balance antes de sembrar o desplegar.
 * Ejecutar con: npm run balance:check
 */
import {
  BALANCE_OVERRIDES,
  BALANCE_OVERRIDES_VERSION,
  applyStatsOverride,
  validateBalanceOverrides,
} from '../src/data/balanceOverrides';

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

const checks: [string, boolean][] = [
  ['limita por arriba a 100', once.stats.intelligence === 100],
  ['limita por abajo a 0', once.stats.combat === 0],
  ['no muta la entrada', base.stats.intelligence === 50],
  ['es idempotente', JSON.stringify(once.stats) === JSON.stringify(twice.stats)],
  ['devuelve la misma referencia si no cambia nada', noChange === base],
  ['ignora valores no finitos', invalid === base],
];

const problems = validateBalanceOverrides();
const count = Object.keys(BALANCE_OVERRIDES).length;

console.log(`Overrides de balance (versión ${BALANCE_OVERRIDES_VERSION}): ${count} cartas.`);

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
  console.log('Capa de overrides válida.');
}
