/**
 * Laboratorio de valores: normalización por cualidad y clasificación de cartas.
 *
 * Este módulo es puro y vive en `scripts/` a propósito: no lo usa el motor, solo
 * el generador del libro de balance. Sirve para responder tres preguntas antes
 * de tocar una sola carta:
 *
 *  1. ¿Cómo queda el catálogo si cada cualidad se lleva a una escala común?
 *  2. ¿Qué forma tiene cada carta (especialista, cubretodo, plana...)?
 *  3. ¿Qué carta necesita qué ajuste en el primer lote?
 *
 * La normalización es un z-score por cualidad: cada valor se mide en desviaciones
 * respecto a la media de ESA cualidad y se recoloca en una escala objetivo. Así
 * un 70 significa lo mismo en INT que en FUE, y un `-10` de habilidad vale igual
 * en cualquier duelo.
 *
 * Nada de esto se aplica solo: el libro enseña la propuesta y el pase se aplica
 * después, en `src/data/balanceOverrides.ts`.
 */

export const ACTIVE_STAT_KEYS = [
  'intelligence',
  'strength',
  'speed',
  'durability',
  'combat',
] as const;

export type ActiveStatKey = (typeof ACTIVE_STAT_KEYS)[number];
export type ActiveStats = Record<ActiveStatKey, number>;

/** Escala objetivo común para las cinco cualidades. */
export const TARGET_MEAN = 52;
export const TARGET_SD = 18;

/** A partir de aquí una cualidad cuenta como "cubierta" en un mazo. */
export const COVERAGE_THRESHOLD = 70;

/** Umbrales de nivel por suma de las cinco cualidades. */
export const LEVEL_LOW = 220;
export const LEVEL_HIGH = 340;

export interface QualityScale {
  mean: number;
  sd: number;
}

export type QualityScales = Record<ActiveStatKey, QualityScale>;

export type RoleId =
  | 'Cubretodo'
  | 'Cristal'
  | 'Especialista'
  | 'Dual'
  | 'Equilibrado'
  | 'Híbrido';

export type LevelId = 'Bajo' | 'Medio' | 'Alto';

export interface ValueProfile {
  /** Suma de las cinco cualidades. */
  total: number;
  /** Cualidad más alta. */
  peak: number;
  /** Cualidad más baja. */
  floor: number;
  /** peak - floor. */
  spread: number;
  /** Cuántas cualidades llegan a COVERAGE_THRESHOLD. */
  coverage: number;
  level: LevelId;
}

export const ROLE_ORDER: readonly RoleId[] = [
  'Cubretodo',
  'Cristal',
  'Especialista',
  'Dual',
  'Equilibrado',
  'Híbrido',
];

export const ROLE_DESCRIPTIONS: Record<RoleId, string> = {
  Cubretodo: 'Suelo alto: no tiene debilidades y se puede colocar en cualquier duelo.',
  Cristal: 'Pico extremo y suelo muy bajo: gana su duelo o es una carta muerta.',
  Especialista: 'Un pico claro y un hueco explotable. Rango ≥ 40, pico ≥ 65 y cobertura ≤ 2.',
  Dual: 'Cubre dos cualidades con las cinco en un rango manejable.',
  Equilibrado: 'Plano y sólido: sin pico, sin agujero, con suelo >= 40. Rango <= 20.',
  Híbrido: 'Forma intermedia: ni especialista ni cubretodo. Candidata a rediseño.',
};

const round1 = (value: number): number => Math.round(value * 10) / 10;

const mean = (values: readonly number[]): number =>
  values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;

/** Desviación típica muestral, igual que el resto del libro. */
const stdev = (values: readonly number[]): number => {
  if (values.length < 2) return 0;
  const avg = mean(values);
  const variance =
    values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
};

const clampStat = (value: number): number =>
  Math.max(0, Math.min(100, Math.round(value)));

/** Mide media y desviación de cada cualidad en el catálogo de entrada. */
export function measureScales(cards: readonly ActiveStats[]): QualityScales {
  const scales = {} as QualityScales;
  for (const key of ACTIVE_STAT_KEYS) {
    const values = cards.map((card) => card[key]);
    scales[key] = {
      mean: mean(values),
      sd: stdev(values),
    };
  }
  return scales;
}

/**
 * Lleva una carta a la escala común. Es determinista y no muta la entrada.
 * Si una cualidad no tiene dispersión, cae en la media objetivo.
 */
export function normalizeStats(
  stats: ActiveStats,
  scales: QualityScales,
  target: QualityScale = { mean: TARGET_MEAN, sd: TARGET_SD },
): ActiveStats {
  const normalized = {} as ActiveStats;
  for (const key of ACTIVE_STAT_KEYS) {
    const scale = scales[key];
    const z = scale.sd === 0 ? 0 : (stats[key] - scale.mean) / scale.sd;
    normalized[key] = clampStat(target.mean + target.sd * z);
  }
  return normalized;
}

export function levelOf(total: number): LevelId {
  if (total < LEVEL_LOW) return 'Bajo';
  if (total >= LEVEL_HIGH) return 'Alto';
  return 'Medio';
}

export function profileOf(stats: ActiveStats): ValueProfile {
  const values = ACTIVE_STAT_KEYS.map((key) => stats[key]);
  const total = values.reduce((sum, value) => sum + value, 0);
  const peak = Math.max(...values);
  const floor = Math.min(...values);
  return {
    total,
    peak,
    floor,
    spread: peak - floor,
    coverage: values.filter((value) => value >= COVERAGE_THRESHOLD).length,
    level: levelOf(total),
  };
}

/**
 * Clasifica la FORMA de la carta. Los umbrales están pensados para la escala
 * normalizada (media 52, desviación 18), no para los valores crudos.
 */
export function classifyRole(stats: ActiveStats): RoleId {
  const profile = profileOf(stats);
  if (profile.floor >= 70) return 'Cubretodo';
  if (profile.peak >= 90 && profile.floor <= 20) return 'Cristal';
  if (profile.spread >= 40 && profile.peak >= 65 && profile.coverage <= 2)
    return 'Especialista';
  if (profile.coverage >= 2) return 'Dual';
  if (profile.spread <= 20 && profile.floor >= 40) return 'Equilibrado';
  return 'Híbrido';
}

/** Banderas de diagnóstico, legibles en la hoja. */
export function flagsOf(stats: ActiveStats): string[] {
  const profile = profileOf(stats);
  const flags: string[] = [];
  if (profile.floor >= 70) flags.push('Cubretodo');
  else if (profile.floor >= 60) flags.push('Sin debilidad');
  if (profile.floor >= 75) flags.push('Dominante');
  if (profile.peak < 55) flags.push('Pico bajo');
  if (ACTIVE_STAT_KEYS.some((key) => stats[key] === 100)) flags.push('Techo 100');
  if (ACTIVE_STAT_KEYS.some((key) => stats[key] <= 5)) flags.push('Suelo 0');
  if (profile.coverage === 5) flags.push('Cobertura total');
  if (profile.spread <= 15) flags.push('Plano');
  return flags;
}

/** Acción recomendada para el primer lote, derivada de forma y banderas. */
export function actionOf(stats: ActiveStats): string {
  const profile = profileOf(stats);
  const role = classifyRole(stats);
  if (role === 'Cubretodo') return 'Recortar suelo; dejar 1-2 picos';
  if (profile.peak < 55) return 'Pico bajo: subir pico o dar habilidad';
  if (profile.total < 200) return 'Subir suelo o convertir en soporte';
  if (role === 'Cristal') return 'Subir suelo a 20-30; mantener pico';
  if (role === 'Especialista' && profile.floor < 30) return 'Subir suelo a 25-30';
  if (profile.spread <= 15) return 'Dar identidad: un pico 85-95';
  if (profile.coverage >= 4) return 'Vigilar cobertura: recortar 4ª/5ª';
  return 'Mantener';
}

/** Resumen agregado para la cabecera de la hoja. */
export interface ValueLabSummary {
  scales: QualityScales;
  rolesBefore: Record<RoleId, number>;
  rolesAfter: Record<RoleId, number>;
  flags: Record<string, number>;
  actions: Record<string, number>;
  totalBefore: { p10: number; p50: number; p90: number };
  totalAfter: { p10: number; p50: number; p90: number };
  changedCards: number;
}

const emptyRoleCount = (): Record<RoleId, number> =>
  Object.fromEntries(ROLE_ORDER.map((role) => [role, 0])) as Record<RoleId, number>;

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const position = ((sorted.length - 1) * p) / 100;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower] ?? 0;
  const weight = position - lower;
  return (sorted[lower] ?? 0) * (1 - weight) + (sorted[upper] ?? 0) * weight;
}

export function summarize(
  cards: readonly ActiveStats[],
  proposed: readonly ActiveStats[],
  scales: QualityScales,
): ValueLabSummary {
  const rolesBefore = emptyRoleCount();
  const rolesAfter = emptyRoleCount();
  const flags: Record<string, number> = {};
  const actions: Record<string, number> = {};

  cards.forEach((stats, index) => {
    rolesBefore[classifyRole(stats)] += 1;
    const candidate = proposed[index];
    if (!candidate) return;
    rolesAfter[classifyRole(candidate)] += 1;
    for (const flag of flagsOf(candidate)) flags[flag] = (flags[flag] ?? 0) + 1;
    const action = actionOf(candidate);
    actions[action] = (actions[action] ?? 0) + 1;
  });

  const totalsBefore = cards.map((stats) => profileOf(stats).total);
  const totalsAfter = proposed.map((stats) => profileOf(stats).total);
  const changedCards = cards.filter((stats, index) => {
    const candidate = proposed[index];
    return candidate !== undefined && ACTIVE_STAT_KEYS.some((key) => stats[key] !== candidate[key]);
  }).length;

  return {
    scales,
    rolesBefore,
    rolesAfter,
    flags,
    actions,
    totalBefore: {
      p10: percentile(totalsBefore, 10),
      p50: percentile(totalsBefore, 50),
      p90: percentile(totalsBefore, 90),
    },
    totalAfter: {
      p10: percentile(totalsAfter, 10),
      p50: percentile(totalsAfter, 50),
      p90: percentile(totalsAfter, 90),
    },
    changedCards,
  };
}

/** Texto compacto para la cabecera: "INT 64,5±20,0 → 52±18". */
export function describeScales(scales: QualityScales, short: Record<ActiveStatKey, string>): string {
  return ACTIVE_STAT_KEYS.map((key) => {
    const scale = scales[key];
    return `${short[key]} ${round1(scale.mean)}±${round1(scale.sd)} → ${TARGET_MEAN}±${TARGET_SD}`;
  }).join('  ·  ');
}
