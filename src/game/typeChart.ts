/**
 * Tabla de tipos.
 *
 * Ciclo: Cósmico → Divino → Mágico → Tecnología → Humano → Mutante → Cósmico.
 * Cada tipo gana a los dos siguientes y pierde contra los dos anteriores.
 * El tipo opuesto (tres posiciones más allá) es neutral.
 *
 * Con la tabla aprobada:
 *  - Cósmico gana a Divino y Mágico; pierde con Humano y Mutante.
 *  - Divino gana a Mágico y Tecnología; pierde con Cósmico y Mutante.
 *  - Mágico gana a Tecnología y Humano; pierde con Cósmico y Divino.
 *  - Tecnología gana a Humano y Mutante; pierde con Divino y Mágico.
 *  - Humano gana a Mutante y Cósmico; pierde con Mágico y Tecnología.
 *  - Mutante gana a Cósmico y Divino; pierde con Tecnología y Humano.
 *
 * Pares neutrales: Cósmico–Tecnología, Divino–Humano, Mágico–Mutante.
 *
 * La ventaja suma o resta `bonus` puntos antes del clamp 0-100. Es una capa
 * opcional: si no se pasa `TypeRules`, el motor se comporta como siempre.
 */
import {
  HERO_TYPE_IDS,
  type HeroType,
  type TypeAssignmentOptions,
} from '../data/heroTypes';

export const TYPE_ORDER: readonly HeroType[] = HERO_TYPE_IDS;

export type TypeAdvantage = -1 | 0 | 1;

export type TypeChart = Record<HeroType, Record<HeroType, TypeAdvantage>>;

function buildTypeChart(): TypeChart {
  const chart = {} as TypeChart;
  for (const attacker of HERO_TYPE_IDS) {
    chart[attacker] = {} as Record<HeroType, TypeAdvantage>;
    for (const defender of HERO_TYPE_IDS) chart[attacker][defender] = 0;
  }

  HERO_TYPE_IDS.forEach((attacker, index) => {
    for (const offset of [1, 2]) {
      const defender = HERO_TYPE_IDS[(index + offset) % HERO_TYPE_IDS.length];
      chart[attacker][defender] = 1;
      chart[defender][attacker] = -1;
    }
  });

  return chart;
}

export const TYPE_CHART: TypeChart = buildTypeChart();

export function typeAdvantage(
  attacker: HeroType,
  defender: HeroType,
): TypeAdvantage {
  return TYPE_CHART[attacker]?.[defender] ?? 0;
}

export interface TypeRules extends TypeAssignmentOptions {
  /** Puntos que suma una ventaja (y resta una desventaja). */
  bonus: number;
}

export const DEFAULT_TYPE_RULES: TypeRules = {
  bonus: 3,
  mode: 'thematic',
  seed: 0,
};

/** Ajuste de valor del atacante contra el defensor. */
export function typeDelta(
  attacker: HeroType,
  defender: HeroType,
  rules: TypeRules,
): number {
  return typeAdvantage(attacker, defender) * rules.bonus;
}

/** Texto corto para informes: ventaja (+), desventaja (−) o neutral (=). */
export function typeEdgeLabel(advantage: TypeAdvantage): '+' | '−' | '=' {
  if (advantage > 0) return '+';
  if (advantage < 0) return '−';
  return '=';
}
