/**
 * Laboratorio de valores: normalización por cualidad, forma y roles.
 *
 * Este módulo es puro y vive en `scripts/` a propósito: no lo usa el motor, solo
 * el generador del libro de balance y el generador de la línea base. Sirve para
 * responder tres preguntas antes de tocar una sola carta:
 *
 *  1. ¿Cómo queda el catálogo si cada cualidad se lleva a una escala común?
 *  2. ¿Qué forma tiene cada carta (especialista, cubretodo, base...)?
 *  3. ¿Qué carta necesita qué ajuste?
 *
 * La normalización es un z-score por cualidad: cada valor se mide en desviaciones
 * respecto a la media de ESA cualidad y se recoloca en una escala objetivo. Así
 * un 70 significa lo mismo en INT que en FUE, y un `-6` de habilidad vale igual
 * en cualquier duelo.
 *
 * `shapeStats` es el pase de forma que se aplica después de normalizar:
 *  - recorta los cubretodos (suelo ≥ 70),
 *  - limita la cobertura a tres cualidades,
 *  - da un pico a las cartas sin identidad,
 *  - sube el suelo de los especialistas a 25-30.
 *
 * Nada de esto se aplica solo: el libro enseña la propuesta y el pase se aplica
 * después, en `src/data/balanceBaseline.ts` y `src/data/balanceOverrides.ts`.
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

/** Umbrales de rareza actuales. La rareza se congela durante el pase. */
export const RARITY_SSR = 96;
export const RARITY_SR = 80;

export type RarityTier = 'SSR' | 'SR' | 'Común';

export interface QualityScale {
  mean: number;
  sd: number;
}

export type QualityScales = Record<ActiveStatKey, QualityScale>;

export type RoleId =
  | 'Cubretodo'
  | 'Cristal'
  | 'Triple'
  | 'Dual'
  | 'Especialista'
  | 'Versátil'
  | 'Equilibrado'
  | 'Base';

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
  'Triple',
  'Dual',
  'Especialista',
  'Versátil',
  'Equilibrado',
  'Base',
];

export const ROLE_DESCRIPTIONS: Record<RoleId, string> = {
  Cubretodo: 'Suelo alto: cubre las cinco cualidades. Objetivo del pase: que no quede ninguna.',
  Cristal: 'Pico extremo y suelo muy bajo: gana su duelo o es una carta muerta.',
  Triple: 'Cubre tres cualidades con las otras dos por debajo de 70. Ancla flexible de mazo.',
  Dual: 'Cubre dos cualidades. Pieza de relleno con dos funciones claras.',
  Especialista: 'Un pico claro y un hueco explotable: rango ≥ 40 con cobertura ≤ 1.',
  Versátil: 'Una cualidad fuerte y sin hueco grande: rango < 40 con cobertura 1.',
  Equilibrado: 'Plano y sólido: sin pico ni agujero (rango ≤ 20 y suelo ≥ 40).',
  Base: 'Ninguna cualidad llega a 70 y el rango es < 40. Candidata a nicho o habilidad.',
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

/** Rareza que producirían estos stats con los umbrales actuales. */
export function rarityOfStats(stats: ActiveStats): RarityTier {
  const rating = Math.round(
    ACTIVE_STAT_KEYS.reduce((total, key) => total + stats[key], 0) / ACTIVE_STAT_KEYS.length,
  );
  if (rating >= RARITY_SSR) return 'SSR';
  if (rating >= RARITY_SR) return 'SR';
  return 'Común';
}

/**
 * Clasifica la FORMA de la carta. Los umbrales están pensados para la escala
 * normalizada (media 52, desviación 18), no para los valores crudos.
 */
export function classifyRole(stats: ActiveStats): RoleId {
  const profile = profileOf(stats);
  if (profile.floor >= 70) return 'Cubretodo';
  if (profile.peak >= 90 && profile.floor <= 20) return 'Cristal';
  if (profile.coverage >= 3) return 'Triple';
  if (profile.coverage === 2) return 'Dual';
  if (profile.spread >= 40) return 'Especialista';
  if (profile.spread <= 20 && profile.floor >= 40) return 'Equilibrado';
  if (profile.coverage === 1) return 'Versátil';
  return 'Base';
}

/** Jitter determinista por ID: evita que dos cartas gemelas queden idénticas. */
const jitter = (seed: number, base: number, span: number): number =>
  base + (Math.abs(Math.trunc(seed)) % span);

/** Índices ordenados de mayor a menor; los empates conservan el orden original. */
function rankedIndices(values: readonly number[]): number[] {
  return values
    .map((value, index) => ({ value, index }))
    .sort((a, b) => b.value - a.value || a.index - b.index)
    .map((entry) => entry.index);
}

/**
 * Pase de forma sobre una carta ya normalizada. No muta la entrada.
 *
 * Reglas, en orden:
 *  1. Cubretodo (suelo ≥ 70): el suelo baja a 40-50 y el segundo más bajo a
 *     52-60. Deja de cubrir las cinco cualidades.
 *  2. Cobertura ≥ 4: la cuarta cualidad se limita a 60 y la quinta a 55.
 *  3. Pico < 65: la cualidad más alta sube a 68-72 para dar un nicho.
 *  4. Suelo jugable: si el rango es ≥ 35, todo lo que quede por debajo de
 *     25-30 sube a ese suelo. El pico no se toca.
 */
export function shapeStats(stats: ActiveStats, seed: number): ActiveStats {
  const values = ACTIVE_STAT_KEYS.map((key) => stats[key]);
  const shaped = [...values];

  // 1. Cubretodo: dos debilidades reales, sin compensar.
  let ranked = rankedIndices(shaped);
  if (Math.min(...shaped) >= COVERAGE_THRESHOLD) {
    shaped[ranked[4]!] = jitter(seed, 40, 11);
    if (shaped[ranked[3]!]! >= COVERAGE_THRESHOLD) {
      shaped[ranked[3]!] = jitter(seed >> 1, 52, 9);
    }
  }

  // 2. Cobertura alta: recortar la cuarta y la quinta.
  ranked = rankedIndices(shaped);
  if (shaped.filter((value) => value >= COVERAGE_THRESHOLD).length >= 4) {
    shaped[ranked[3]!] = Math.min(shaped[ranked[3]!]!, 60);
    shaped[ranked[4]!] = Math.min(shaped[ranked[4]!]!, 55);
  }

  // 3. Pico bajo: dar un nicho antes de tocar el suelo.
  if (Math.max(...shaped) < 65) {
    ranked = rankedIndices(shaped);
    shaped[ranked[0]!] = Math.max(shaped[ranked[0]!]!, jitter(seed, 68, 5));
  }

  // 4. Suelo jugable: subir todo lo que quede por debajo del objetivo.
  const peak = Math.max(...shaped);
  const floor = Math.min(...shaped);
  if (peak >= 65 && peak - floor >= 35) {
    const target = jitter(seed, 25, 6);
    for (let index = 0; index < shaped.length; index += 1) {
      if (shaped[index]! < target) shaped[index] = target;
    }
  }

  const result = {} as ActiveStats;
  ACTIVE_STAT_KEYS.forEach((key, index) => {
    result[key] = clampStat(shaped[index]!);
  });
  return result;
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

/** Acción recomendada, derivada de forma y banderas. */
export function actionOf(stats: ActiveStats): string {
  const profile = profileOf(stats);
  const role = classifyRole(stats);
  if (role === 'Cubretodo') return 'Recortar suelo; dejar 1-2 picos';
  if (role === 'Cristal') return 'Subir suelo a 25-30; mantener pico';
  if (profile.peak < 55) return 'Pico bajo: subir pico o dar habilidad';
  if (profile.floor < 25) return 'Subir suelo a 25-30';
  if (role === 'Base') return 'Dar nicho o habilidad: ningún stat llega a 70';
  if (profile.total < 180) return 'Carta floja: subir suelo o dar habilidad';
  if (profile.spread <= 15) return 'Dar identidad: un pico 80-90';
  if (profile.coverage >= 4) return 'Vigilar cobertura: recortar 4ª/5ª';
  return 'Mantener';
}

/** Resumen agregado para la cabecera de la hoja. */
export interface ValueLabSummary {
  rolesActual: Record<RoleId, number>;
  rolesNormalized: Record<RoleId, number>;
  rolesFinal: Record<RoleId, number>;
  flags: Record<string, number>;
  actions: Record<string, number>;
  totalActual: { p10: number; p50: number; p90: number };
  totalNormalized: { p10: number; p50: number; p90: number };
  totalFinal: { p10: number; p50: number; p90: number };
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

const totalDistribution = (cards: readonly ActiveStats[]) => {
  const totals = cards.map((stats) => profileOf(stats).total);
  return {
    p10: percentile(totals, 10),
    p50: percentile(totals, 50),
    p90: percentile(totals, 90),
  };
};

export function summarize(
  actual: readonly ActiveStats[],
  normalized: readonly ActiveStats[],
  final: readonly ActiveStats[],
): ValueLabSummary {
  const rolesActual = emptyRoleCount();
  const rolesNormalized = emptyRoleCount();
  const rolesFinal = emptyRoleCount();
  const flags: Record<string, number> = {};
  const actions: Record<string, number> = {};

  actual.forEach((stats, index) => {
    rolesActual[classifyRole(stats)] += 1;

    const candidate = normalized[index];
    if (candidate) rolesNormalized[classifyRole(candidate)] += 1;

    const result = final[index];
    if (!result) return;
    rolesFinal[classifyRole(result)] += 1;
    for (const flag of flagsOf(result)) flags[flag] = (flags[flag] ?? 0) + 1;
    const action = actionOf(result);
    actions[action] = (actions[action] ?? 0) + 1;
  });

  const changedCards = actual.filter((stats, index) => {
    const result = final[index];
    return (
      result !== undefined &&
      ACTIVE_STAT_KEYS.some((key) => stats[key] !== result[key])
    );
  }).length;

  return {
    rolesActual,
    rolesNormalized,
    rolesFinal,
    flags,
    actions,
    totalActual: totalDistribution(actual),
    totalNormalized: totalDistribution(normalized),
    totalFinal: totalDistribution(final),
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
