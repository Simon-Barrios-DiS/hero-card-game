/**
 * Genera el libro de balance de cartas a partir del catálogo real.
 *
 * Uso: npm run balance:export
 *
 * Salidas:
 *  - balance/heroes-balance.xlsx  (libro de trabajo con 8 hojas)
 *  - balance/cartas.csv           (misma tabla de cartas, para Excel/Sheets)
 *
 * El catálogo se lee del Worker desplegado (GET /v1/catalog). Para usar otro
 * entorno: API_URL=http://localhost:8787 npm run balance:export
 */
import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Workbook } from 'exceljs';
import type { Cell, CellValue, DataValidation, Row, Worksheet } from 'exceljs';
import { applyBalanceOverride } from '../src/data/balanceOverrides';

type StatKey = 'intelligence' | 'strength' | 'speed' | 'durability' | 'combat';
type NumericStats = Record<StatKey, number>;

interface ApiHero {
  id: number;
  name: string;
  fullName?: string;
  publisher: string;
  alignment: string;
  stats: Partial<Record<StatKey | 'power', number>>;
}

interface Card {
  id: number;
  name: string;
  fullName: string;
  publisher: string;
  origin: string;
  alignment: string;
  alignmentLabel: string;
  group: string;
  rarity: 'SSR' | 'SR' | 'Común';
  stats: NumericStats;
  power: number;
  rating: number;
  sum: number;
  max: number;
  min: number;
  spread: number;
  best: string;
  worst: string;
  percentile: number;
  z: number;
  status: string;
}

const API_URL = (process.env.API_URL ?? 'https://heroes-api.heroes-server.workers.dev').replace(
  /\/+$/,
  '',
);
const BALANCE_DIR = join(process.cwd(), 'balance');
const XLSX_PATH = join(BALANCE_DIR, 'heroes-balance.xlsx');
const CSV_PATH = join(BALANCE_DIR, 'cartas.csv');

/** Las cinco cualidades que puntúan hoy en el motor. */
const ACTIVE_STATS: { key: StatKey; label: string; short: string }[] = [
  { key: 'intelligence', label: 'Inteligencia', short: 'INT' },
  { key: 'strength', label: 'Fuerza', short: 'FUE' },
  { key: 'speed', label: 'Velocidad', short: 'VEL' },
  { key: 'durability', label: 'Resistencia', short: 'RES' },
  { key: 'combat', label: 'Combate', short: 'CBT' },
];

/** Umbrales actuales de rareza sobre la media puntuada. */
const RARITY_SSR = 96;
const RARITY_SR = 80;
/** Reglas de mazo vigentes. */
const DECK_SIZE = 30;
const HAND_SIZE = 5;
const DECK_LIMITS = { SSR: 1, SR: 9, Común: 20 } as const;

const COLORS = {
  ink: 'FF0B1222',
  inkSoft: 'FF1A2743',
  accent: 'FF38E1FF',
  accentSoft: 'FFD9F6FF',
  gold: 'FFFFD166',
  goldSoft: 'FFFFF3CC',
  green: 'FF32E6A3',
  greenSoft: 'FFD8F9EC',
  red: 'FFFF5A5F',
  redSoft: 'FFFFE1E3',
  blueSoft: 'FFE3ECFF',
  paper: 'FFF7F9FD',
  stripe: 'FFF1F4FA',
  border: 'FFDCE3F0',
  muted: 'FF6B7A99',
  white: 'FFFFFFFF',
  editable: 'FFFFFBEB',
  editableHeader: 'FFB45309',
};

const thinBorder = {
  top: { style: 'thin' as const, color: { argb: COLORS.border } },
  left: { style: 'thin' as const, color: { argb: COLORS.border } },
  bottom: { style: 'thin' as const, color: { argb: COLORS.border } },
  right: { style: 'thin' as const, color: { argb: COLORS.border } },
};

// ---------------------------------------------------------------------------
// Datos y métricas
// ---------------------------------------------------------------------------

async function fetchCatalog(): Promise<ApiHero[]> {
  const url = `${API_URL}/v1/catalog`;
  console.log(`Leyendo catálogo: ${url}`);
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`El catálogo respondió HTTP ${response.status}.`);
  }
  const payload = (await response.json()) as {
    data?: { heroes?: ApiHero[]; count?: number };
  };
  const heroes = payload.data?.heroes;
  if (!Array.isArray(heroes) || heroes.length === 0) {
    throw new Error('El catálogo llegó vacío o con un formato inesperado.');
  }
  return heroes;
}

const clampStat = (value: unknown): number => {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, Math.round(number)));
};

function statsOf(hero: ApiHero): NumericStats {
  const { stats } = applyBalanceOverride({
    id: hero.id,
    stats: {
      intelligence: clampStat(hero.stats.intelligence),
      strength: clampStat(hero.stats.strength),
      speed: clampStat(hero.stats.speed),
      durability: clampStat(hero.stats.durability),
      power: clampStat(hero.stats.power),
      combat: clampStat(hero.stats.combat),
    },
  });
  return {
    intelligence: stats.intelligence,
    strength: stats.strength,
    speed: stats.speed,
    durability: stats.durability,
    combat: stats.combat,
  };
}

const ratingOf = (stats: NumericStats): number =>
  Math.round(
    ACTIVE_STATS.reduce((total, quality) => total + stats[quality.key], 0) /
      ACTIVE_STATS.length,
  );

function originOf(publisher: string): string {
  if (/marvel/i.test(publisher)) return 'Marvel';
  if (/\bdc\b/i.test(publisher)) return 'DC';
  return 'Otros';
}

export function alignmentLabelOf(alignment: string): string {
  const value = alignment.trim().toLowerCase();
  if (value === 'good') return 'Héroe';
  if (value === 'bad') return 'Villano';
  if (value === 'neutral') return 'Neutral';
  return alignment.trim() || 'Sin alineación';
}

function rarityOf(rating: number): Card['rarity'] {
  if (rating >= RARITY_SSR) return 'SSR';
  if (rating >= RARITY_SR) return 'SR';
  return 'Común';
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((total, value) => total + value, 0) / values.length;
}

/** Percentil con interpolación lineal (equivalente a PERCENTILE.INC). */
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

function stdev(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const avg = mean(values);
  const variance =
    values.reduce((total, value) => total + (value - avg) ** 2, 0) /
    (values.length - 1);
  return Math.sqrt(variance);
}

function pearson(a: readonly number[], b: readonly number[]): number {
  const avgA = mean(a);
  const avgB = mean(b);
  let numerator = 0;
  let denominatorA = 0;
  let denominatorB = 0;
  for (let index = 0; index < a.length; index += 1) {
    const deltaA = (a[index] ?? 0) - avgA;
    const deltaB = (b[index] ?? 0) - avgB;
    numerator += deltaA * deltaB;
    denominatorA += deltaA ** 2;
    denominatorB += deltaB ** 2;
  }
  const denominator = Math.sqrt(denominatorA * denominatorB);
  return denominator === 0 ? 0 : numerator / denominator;
}

function buildCards(heroes: readonly ApiHero[]): Card[] {
  const base = heroes.map((hero) => {
    const stats = statsOf(hero);
    const rating = ratingOf(stats);
    const values = ACTIVE_STATS.map((quality) => stats[quality.key]);
    let best = ACTIVE_STATS[0]!;
    let worst = ACTIVE_STATS[0]!;
    for (const quality of ACTIVE_STATS) {
      if (stats[quality.key] > stats[best.key]) best = quality;
      if (stats[quality.key] < stats[worst.key]) worst = quality;
    }
    const origin = originOf(hero.publisher);
    const alignmentLabel = alignmentLabelOf(hero.alignment);
    return {
      id: hero.id,
      name: hero.name,
      fullName: hero.fullName ?? '',
      publisher: hero.publisher,
      origin,
      alignment: hero.alignment.trim().toLowerCase(),
      alignmentLabel,
      group: `${origin} · ${alignmentLabel}`,
      rarity: rarityOf(rating),
      stats,
      power: clampStat(hero.stats.power),
      rating,
      sum: values.reduce((total, value) => total + value, 0),
      max: Math.max(...values),
      min: Math.min(...values),
      spread: Math.max(...values) - Math.min(...values),
      best: best.label,
      worst: worst.label,
      percentile: 0,
      z: 0,
      status: '',
    } satisfies Card;
  });

  const ratings = base.map((card) => card.rating);
  const avg = mean(ratings);
  const deviation = stdev(ratings);
  const sorted = [...ratings].sort((a, b) => a - b);

  for (const card of base) {
    let below = 0;
    let equal = 0;
    for (const value of sorted) {
      if (value < card.rating) below += 1;
      else if (value === card.rating) equal += 1;
    }
    card.percentile = ((below + equal / 2) / sorted.length) * 100;
    card.z = deviation === 0 ? 0 : (card.rating - avg) / deviation;

    const anyMax = ACTIVE_STATS.some((quality) => card.stats[quality.key] === 100);
    if (card.z >= 2) card.status = 'Outlier alto';
    else if (card.z <= -2) card.status = 'Outlier bajo';
    else if (anyMax) card.status = 'Techo (100)';
    else card.status = '';
  }

  return base.sort(
    (a, b) => b.rating - a.rating || a.name.localeCompare(b.name, 'es'),
  );
}

function combinations(n: number, k: number): number {
  if (k < 0 || n < k) return 0;
  let result = 1;
  for (let index = 1; index <= k; index += 1) {
    result = (result * (n - k + index)) / index;
  }
  return result;
}

/** Probabilidad de que una mano de 5 salga entera de un grupo con N cartas. */
const formationProbability = (n: number): number => {
  const total = combinations(DECK_SIZE, HAND_SIZE);
  return total === 0 ? 0 : combinations(n, HAND_SIZE) / total;
};

// ---------------------------------------------------------------------------
// Utilidades de Excel
// ---------------------------------------------------------------------------

function fill(cell: Cell, argb: string): void {
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } };
}

function styleHeaderRow(row: Row, color = COLORS.ink): void {
  row.height = 32;
  row.eachCell({ includeEmpty: true }, (cell) => {
    fill(cell, color);
    cell.font = { bold: true, color: { argb: COLORS.white }, size: 10 };
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'center',
      wrapText: true,
    };
    cell.border = thinBorder;
  });
}

function section(ws: Worksheet, row: number, text: string, lastColumn: number): void {
  ws.mergeCells(row, 1, row, lastColumn);
  const cell = ws.getCell(row, 1);
  cell.value = text;
  fill(cell, COLORS.inkSoft);
  cell.font = { bold: true, color: { argb: COLORS.white }, size: 11 };
  cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(row).height = 24;
}

function paragraph(
  ws: Worksheet,
  row: number,
  text: string,
  lastColumn: number,
  height = 46,
): void {
  ws.mergeCells(row, 1, row, lastColumn);
  const cell = ws.getCell(row, 1);
  cell.value = text;
  cell.font = { size: 10, color: { argb: 'FF24314D' } };
  cell.alignment = { vertical: 'top', wrapText: true, indent: 1 };
  ws.getRow(row).height = height;
}

function labelValue(
  ws: Worksheet,
  row: number,
  column: number,
  label: string,
  value: string | number,
  format?: string,
): void {
  const labelCell = ws.getCell(row, column);
  labelCell.value = label;
  labelCell.font = { size: 10, color: { argb: COLORS.muted } };
  labelCell.alignment = { vertical: 'middle' };

  const valueCell = ws.getCell(row, column + 1);
  valueCell.value = value;
  valueCell.font = { bold: true, size: 11, color: { argb: COLORS.ink } };
  valueCell.alignment = { vertical: 'middle', horizontal: 'left' };
  if (format) valueCell.numFmt = format;
}

interface DataValidationsApi {
  add(range: string, validation: DataValidation): void;
}

/**
 * ExcelJS 4.4 implementa `worksheet.dataValidations` pero no lo declara en sus
 * tipos. Este acceso centraliza el cast para no repetirlo por todo el script.
 */
function validations(ws: Worksheet): DataValidationsApi {
  return (ws as unknown as { dataValidations: DataValidationsApi }).dataValidations;
}

function csvCell(value: unknown): string {
  const text = String(value ?? '');
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// ---------------------------------------------------------------------------
// Conservar el trabajo manual al regenerar
// ---------------------------------------------------------------------------

type Primitive = string | number | boolean | null;

interface CardEdit {
  review: string;
  decision: string;
  priority: string;
  notes: string;
  propInt: number | null;
  propStr: number | null;
  propSpd: number | null;
  propDur: number | null;
  propCbt: number | null;
}

interface PreviousWorkbook {
  edits: Map<number, CardEdit>;
  simulations: Record<string, Primitive>[];
  changes: Record<string, Primitive>[];
}

function primitive(value: CellValue): Primitive {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('result' in value && value.result !== undefined) {
      return primitive(value.result as CellValue);
    }
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join('');
    }
    if ('text' in value && typeof value.text === 'string') return value.text;
    return null;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  return null;
}

const normalizeHeader = (value: Primitive): string =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();

const textOf = (value: Primitive): string => (value == null ? '' : String(value));

const numberOrNull = (value: Primitive): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }
  return null;
};

function headerColumns(ws: Worksheet, headerRow: number): Map<string, number> {
  const columns = new Map<string, number>();
  ws.getRow(headerRow).eachCell({ includeEmpty: false }, (cell, column) => {
    const header = normalizeHeader(primitive(cell.value));
    if (header) columns.set(header, column);
  });
  return columns;
}

function findColumn(columns: Map<string, number>, prefix: string): number | undefined {
  for (const [header, column] of columns) {
    if (header === prefix || header.startsWith(prefix)) return column;
  }
  return undefined;
}

function readSheetRows(
  ws: Worksheet | undefined,
  headerRow: number,
): Record<string, Primitive>[] {
  if (!ws) return [];
  const columns = headerColumns(ws, headerRow);
  const entries = [...columns.entries()];
  const rows: Record<string, Primitive>[] = [];
  for (let rowNumber = headerRow + 1; rowNumber <= ws.rowCount; rowNumber += 1) {
    const row = ws.getRow(rowNumber);
    const values: Record<string, Primitive> = {};
    let hasValue = false;
    for (const [header, column] of entries) {
      const value = primitive(row.getCell(column).value);
      values[header] = value;
      if (value !== null && value !== '') hasValue = true;
    }
    if (hasValue) rows.push(values);
  }
  return rows;
}

/**
 * Lee el libro anterior (si existe) para conservar lo que se escribe a mano:
 * evaluaciones, propuestas, registro de simulaciones y changelog.
 */
async function readPreviousWorkbook(): Promise<PreviousWorkbook | null> {
  try {
    await access(XLSX_PATH);
  } catch {
    return null;
  }

  try {
    const wb = new Workbook();
    await wb.xlsx.readFile(XLSX_PATH);

    const edits = new Map<number, CardEdit>();
    const cardsSheet = wb.getWorksheet('Cartas');
    if (cardsSheet) {
      const columns = headerColumns(cardsSheet, 1);
      const idColumn = findColumn(columns, 'ID');
      const reviewColumn = findColumn(columns, 'Evaluación');
      const decisionColumn = findColumn(columns, 'Decisión');
      const priorityColumn = findColumn(columns, 'Prioridad');
      const notesColumn = findColumn(columns, 'Notas');
      const propIntColumn = findColumn(columns, 'Prop. INT');
      const propStrColumn = findColumn(columns, 'Prop. FUE');
      const propSpdColumn = findColumn(columns, 'Prop. VEL');
      const propDurColumn = findColumn(columns, 'Prop. RES');
      const propCbtColumn = findColumn(columns, 'Prop. CBT');

      if (idColumn) {
        for (let rowNumber = 2; rowNumber <= cardsSheet.rowCount; rowNumber += 1) {
          const row = cardsSheet.getRow(rowNumber);
          const id = numberOrNull(primitive(row.getCell(idColumn).value));
          if (id === null || !Number.isInteger(id)) continue;

          const edit: CardEdit = {
            review: textOf(
              reviewColumn ? primitive(row.getCell(reviewColumn).value) : null,
            ),
            decision: textOf(
              decisionColumn ? primitive(row.getCell(decisionColumn).value) : null,
            ),
            priority: textOf(
              priorityColumn ? primitive(row.getCell(priorityColumn).value) : null,
            ),
            notes: textOf(notesColumn ? primitive(row.getCell(notesColumn).value) : null),
            propInt: numberOrNull(
              propIntColumn ? primitive(row.getCell(propIntColumn).value) : null,
            ),
            propStr: numberOrNull(
              propStrColumn ? primitive(row.getCell(propStrColumn).value) : null,
            ),
            propSpd: numberOrNull(
              propSpdColumn ? primitive(row.getCell(propSpdColumn).value) : null,
            ),
            propDur: numberOrNull(
              propDurColumn ? primitive(row.getCell(propDurColumn).value) : null,
            ),
            propCbt: numberOrNull(
              propCbtColumn ? primitive(row.getCell(propCbtColumn).value) : null,
            ),
          };

          const hasEdit =
            edit.review ||
            edit.decision ||
            edit.priority ||
            edit.notes ||
            edit.propInt !== null ||
            edit.propStr !== null ||
            edit.propSpd !== null ||
            edit.propDur !== null ||
            edit.propCbt !== null;

          if (hasEdit) edits.set(id, edit);
        }
      }
    }

    return {
      edits,
      simulations: readSheetRows(wb.getWorksheet('Simulaciones'), 4),
      changes: readSheetRows(wb.getWorksheet('Cambios'), 4),
    };
  } catch (error) {
    console.warn(
      'No se pudo leer el libro anterior; se generará uno nuevo sin conservar ediciones.',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

// ---------------------------------------------------------------------------
// Hoja: Instrucciones
// ---------------------------------------------------------------------------

function buildInstructions(wb: Workbook): void {
  const ws = wb.addWorksheet('Instrucciones', {
    properties: { tabColor: { argb: COLORS.accent } },
    views: [{ state: 'frozen', ySplit: 2 }],
  });
  ws.columns = [
    { width: 26 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
  ];

  ws.mergeCells('A1:H1');
  const title = ws.getCell('A1');
  title.value = 'BALANCE DE CARTAS · HERO CARD GAME';
  fill(title, COLORS.ink);
  title.font = { bold: true, size: 18, color: { argb: COLORS.white } };
  title.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 40;

  ws.mergeCells('A2:H2');
  const subtitle = ws.getCell('A2');
  subtitle.value = `Catálogo real (${API_URL}/v1/catalog) · genera este libro con: npm run balance:export`;
  subtitle.font = { size: 9, color: { argb: COLORS.muted } };
  subtitle.alignment = { vertical: 'middle', indent: 1 };

  let row = 4;
  section(ws, row, '1. QUÉ ES ESTE LIBRO', 8);
  row += 1;
  paragraph(
    ws,
    row,
    'Es el taller de balance: una foto del catálogo, un laboratorio para probar mazos y un registro para cambiar cartas poco a poco sin perder el hilo. Las hojas Cartas, Resumen y Formaciones se regeneran desde el catálogo; las columnas amarillas de Cartas, la hoja Mazos, Simulaciones y Cambios son tuyas.',
    8,
    58,
  );

  row += 2;
  section(ws, row, '2. CÓMO REGENERARLO', 8);
  row += 1;
  paragraph(
    ws,
    row,
    'npm run balance:export  ·  vuelve a leer el Worker y reescribe balance/heroes-balance.xlsx y balance/cartas.csv. Se conservan tus evaluaciones, propuestas, notas, simulaciones y cambios (se leen del libro anterior por ID de carta). Aun así, guarda una copia antes de un cambio grande. Para trabajar con el servidor local: API_URL=http://localhost:8787 npm run balance:export',
    8,
    64,
  );

  row += 2;
  section(ws, row, '3. FLUJO DE TRABAJO RECOMENDADO', 8);
  row += 1;
  const steps = [
    '1) Mira el Resumen: medias, percentiles, outliers y grupos de formación. Detecta los problemas estructurales antes de tocar cartas.',
    '2) Elige un lote pequeño (5-10 cartas) y anótalo en Cambios. Un cambio masivo hace imposible saber qué movió la aguja.',
    '3) En Cartas, marca Evaluación (S/A/B/C/D), Decisión (Subir/Bajar/Mantener) y Prioridad. Usa Notas para el motivo.',
    '4) Simula antes y después con el mismo escenario. Anota la corrida en Simulaciones (winrate, combates, duelos).',
    '5) Si el cambio convence, aplícalo en los datos del juego y anota la fila en Cambios como Aplicado.',
    '6) Repite: un lote por iteración. Si el winrate se sale de la banda objetivo, revierte ese lote, no el balance entero.',
  ];
  for (const step of steps) {
    paragraph(ws, row, step, 8, 32);
    row += 1;
  }

  row += 1;
  section(ws, row, '4. QUÉ HACE CADA HOJA', 8);
  row += 1;
  const sheets: [string, string][] = [
    ['Cartas', 'Las 563 cartas con sus 5 cualidades, media, percentil, z-score y estado. Columnas amarillas editables: evaluación, decisión, prioridad, notas y valores propuestos (con su media y Δ).'],
    ['Resumen', 'Dashboard del catálogo: distribución por cualidad, rareza, editorial/alineación, correlaciones, top/bottom y alertas.'],
    ['Formaciones', 'Cuántas cartas hay por grupo (editorial + alineación) y la probabilidad de robar una mano de 5 del mismo grupo.'],
    ['Mazos', 'Laboratorio: escribe 30 nombres y calcula media, suma, cuotas de rareza, formación y si el mazo cumple las reglas.'],
    ['Simulaciones', 'Registro de corridas (fecha, escenario, partidas, winrate). Incluye la línea base medida.'],
    ['Cambios', 'Changelog de ajustes: qué carta, qué cualidad, antes/después, motivo y resultado.'],
  ];
  for (const [name, description] of sheets) {
    const nameCell = ws.getCell(row, 1);
    nameCell.value = name;
    nameCell.font = { bold: true, size: 10, color: { argb: COLORS.ink } };
    nameCell.alignment = { vertical: 'middle', indent: 1 };
    fill(nameCell, COLORS.paper);
    ws.mergeCells(row, 2, row, 8);
    const descriptionCell = ws.getCell(row, 2);
    descriptionCell.value = description;
    descriptionCell.font = { size: 10, color: { argb: 'FF24314D' } };
    descriptionCell.alignment = { vertical: 'middle', wrapText: true, indent: 1 };
    fill(descriptionCell, COLORS.paper);
    ws.getRow(row).height = 28;
    row += 1;
  }

  row += 1;
  section(ws, row, '5. REGLAS DEL JUEGO QUE MÁS AFECTAN AL BALANCE', 8);
  row += 1;
  const rules = [
    ['Puntuación', 'Cada duelo compara UNA cualidad. La media de la carta (INT, FUE, VEL, RES, CBT) es solo el número que se muestra; no decide el duelo.'],
    ['Rareza', `SSR si la media es >= ${RARITY_SSR}; SR si es >= ${RARITY_SR}; el resto es común. Los umbrales son una palanca de diseño.`],
    ['Mazo', `30 cartas distintas: ${DECK_LIMITS.SSR} SSR, ${DECK_LIMITS.SR} SR y ${DECK_LIMITS.Común} comunes. Una carta fuerte desplaza a otra de su tramo.`],
    ['Mano', 'Cada combate reparte 5 cartas al azar del mazo y se colocan en 5 duelos con cualidades sorteadas.'],
    ['Formación', 'Si las 5 cartas de la mano comparten editorial (Marvel/DC/Otros) y alineación, todas suman +5 en cada duelo.'],
    ['Victoria', 'Gana el combate quien se lleva 3 de los 5 duelos. La partida clásica es a 10 combates; la rápida, a 3.'],
  ];
  for (const [label, description] of rules) {
    const labelCell = ws.getCell(row, 1);
    labelCell.value = label;
    labelCell.font = { bold: true, size: 10, color: { argb: COLORS.ink } };
    labelCell.alignment = { vertical: 'middle', indent: 1 };
    fill(labelCell, COLORS.paper);
    ws.mergeCells(row, 2, row, 8);
    const descriptionCell = ws.getCell(row, 2);
    descriptionCell.value = description;
    descriptionCell.font = { size: 10, color: { argb: 'FF24314D' } };
    descriptionCell.alignment = { vertical: 'middle', wrapText: true, indent: 1 };
    fill(descriptionCell, COLORS.paper);
    ws.getRow(row).height = 30;
    row += 1;
  }

  row += 1;
  section(ws, row, '6. LEYENDA DE COLUMNAS DE LA HOJA CARTAS', 8);
  row += 1;
  const legend: [string, string][] = [
    ['Rank / ID', 'Posición por media y número de héroe en el catálogo.'],
    ['Media', 'Promedio redondeado de las 5 cualidades activas. Es el valor que muestra la carta.'],
    ['Suma', 'Suma de las 5 cualidades. Más informativa que la media para duelos concretos.'],
    ['Máx / Mín / Rango', 'Cualidad más alta, más baja y diferencia. Un rango alto = carta especialista; bajo = carta plana.'],
    ['Percentil', 'Porcentaje del catálogo con media igual o menor. 99 = top 1%.'],
    ['Z-score', 'Desviación respecto a la media del catálogo. |z| >= 2 es un outlier estadístico.'],
    ['Estado', 'Outlier alto/bajo o Techo (alguna cualidad en 100). Sirve para detectar valores extremos.'],
    ['Evaluación', 'Tu nota de diseño: S (referencia), A (fuerte), B (correcta), C (floja), D (revisar).'],
    ['Decisión', 'Subir, Bajar o Mantener. No implica que ya se haya aplicado.'],
    ['Prioridad', 'Alta/Media/Baja para ordenar el trabajo.'],
    ['Notas', 'Motivo del cambio o comportamiento observado.'],
    ['Prop. INT..CBT', 'Valores propuestos. Déjalos vacíos si no vas a cambiar la carta.'],
    ['Media prop. / Δ Media', 'Media de los valores propuestos y diferencia contra la media actual. Se calcula sola.'],
  ];
  for (const [label, description] of legend) {
    const labelCell = ws.getCell(row, 1);
    labelCell.value = label;
    labelCell.font = { bold: true, size: 10, color: { argb: COLORS.ink } };
    labelCell.alignment = { vertical: 'middle', indent: 1 };
    fill(labelCell, COLORS.paper);
    ws.mergeCells(row, 2, row, 8);
    const descriptionCell = ws.getCell(row, 2);
    descriptionCell.value = description;
    descriptionCell.font = { size: 10, color: { argb: 'FF24314D' } };
    descriptionCell.alignment = { vertical: 'middle', wrapText: true, indent: 1 };
    fill(descriptionCell, COLORS.paper);
    ws.getRow(row).height = 26;
    row += 1;
  }

  row += 1;
  section(ws, row, '7. BUENAS PRÁCTICAS', 8);
  row += 1;
  const advice = [
    'No juzgues una carta solo por su media: mira su rango, su mejor cualidad y qué cualidades cubre el mazo donde entra.',
    'Prioriza techos y suelos: las cualidades en 100 tapan diseño (no se pueden subir más) y los ceros hacen cartas injugables.',
    'Un +5 de formación vale mucho más en cartas de 30-50 que en cartas de 90: mide el bonus contra la media del grupo.',
    'Cambia una cosa por iteración. Si tocas stats y umbrales de rareza a la vez, no sabrás qué causó el efecto.',
    'La banda sana de una simulación IA vs IA es 45-55% de victorias. Fuera de 40-60% hay un problema estructural.',
    'El objetivo no es que todas las cartas sean iguales, sino que las decisiones del jugador importen más que la carta que le tocó.',
  ];
  for (const tip of advice) {
    paragraph(ws, row, `• ${tip}`, 8, 32);
    row += 1;
  }

  row += 1;
  section(ws, row, '8. PLAN SUGERIDO POR FASES', 8);
  row += 1;
  const phases: [string, string][] = [
    ['Fase 0 · Instrumentar', 'Este libro + línea base de simulación. Sin cambios de datos todavía.'],
    ['Fase 1 · Outliers', 'Revisar cartas con |z| >= 2, techos en 100 y suelos en 0-10. Ajustes pequeños (±3 a ±8).'],
    ['Fase 2 · Arquetipos', 'Dar identidad a especialistas (velocidad, fuerza, técnica) y evitar cartas planas que sean siempre mejores.'],
    ['Fase 3 · Formaciones', 'Decidir si el +5 debe escalar o si los grupos minoritarios necesitan más cartas.'],
    ['Fase 4 · Economía', 'Sobres, duplicados y recompensas. Solo cuando el combate ya esté estable.'],
  ];
  for (const [label, description] of phases) {
    const labelCell = ws.getCell(row, 1);
    labelCell.value = label;
    labelCell.font = { bold: true, size: 10, color: { argb: COLORS.ink } };
    labelCell.alignment = { vertical: 'middle', indent: 1 };
    fill(labelCell, COLORS.paper);
    ws.mergeCells(row, 2, row, 8);
    const descriptionCell = ws.getCell(row, 2);
    descriptionCell.value = description;
    descriptionCell.font = { size: 10, color: { argb: 'FF24314D' } };
    descriptionCell.alignment = { vertical: 'middle', wrapText: true, indent: 1 };
    fill(descriptionCell, COLORS.paper);
    ws.getRow(row).height = 26;
    row += 1;
  }
}

// ---------------------------------------------------------------------------
// Hoja: Datos (auxiliar oculta para fórmulas)
// ---------------------------------------------------------------------------

function buildDataSheet(wb: Workbook, cards: readonly Card[]): number {
  const ws = wb.addWorksheet('Datos');
  ws.state = 'hidden';
  ws.columns = [
    { header: 'id', key: 'id', width: 8 },
    { header: 'nombre', key: 'name', width: 30 },
    { header: 'editorial', key: 'publisher', width: 20 },
    { header: 'origen', key: 'origin', width: 10 },
    { header: 'alineacion', key: 'alignmentLabel', width: 12 },
    { header: 'grupo', key: 'group', width: 22 },
    { header: 'rareza', key: 'rarity', width: 10 },
    { header: 'INT', key: 'int', width: 7 },
    { header: 'FUE', key: 'str', width: 7 },
    { header: 'VEL', key: 'spd', width: 7 },
    { header: 'RES', key: 'dur', width: 7 },
    { header: 'CBT', key: 'cbt', width: 7 },
    { header: 'POD', key: 'pod', width: 7 },
    { header: 'media', key: 'rating', width: 8 },
    { header: 'suma', key: 'sum', width: 8 },
    { header: 'percentil', key: 'percentile', width: 10 },
    { header: 'z', key: 'z', width: 8 },
    { header: 'mejor', key: 'best', width: 14 },
    { header: 'peor', key: 'worst', width: 14 },
    { header: 'estado', key: 'status', width: 14 },
  ];

  for (const card of cards) {
    ws.addRow({
      id: card.id,
      name: card.name,
      publisher: card.publisher,
      origin: card.origin,
      alignmentLabel: card.alignmentLabel,
      group: card.group,
      rarity: card.rarity,
      int: card.stats.intelligence,
      str: card.stats.strength,
      spd: card.stats.speed,
      dur: card.stats.durability,
      cbt: card.stats.combat,
      pod: card.power,
      rating: card.rating,
      sum: card.sum,
      percentile: Number(card.percentile.toFixed(1)),
      z: Number(card.z.toFixed(2)),
      best: card.best,
      worst: card.worst,
      status: card.status,
    });
  }

  return cards.length + 1;
}

// ---------------------------------------------------------------------------
// Hoja: Cartas
// ---------------------------------------------------------------------------

function buildCardsSheet(
  wb: Workbook,
  cards: readonly Card[],
  edits?: Map<number, CardEdit>,
): void {
  const ws = wb.addWorksheet('Cartas', {
    properties: { tabColor: { argb: COLORS.gold } },
    views: [{ state: 'frozen', xSplit: 3, ySplit: 1 }],
  });

  ws.columns = [
    { header: 'Rank', key: 'rank', width: 6 },
    { header: 'ID', key: 'id', width: 6 },
    { header: 'Nombre', key: 'name', width: 26 },
    { header: 'Nombre completo', key: 'fullName', width: 30 },
    { header: 'Editorial', key: 'publisher', width: 18 },
    { header: 'Origen', key: 'origin', width: 9 },
    { header: 'Alineación', key: 'alignmentLabel', width: 11 },
    { header: 'Grupo (formación)', key: 'group', width: 22 },
    { header: 'Rareza', key: 'rarity', width: 9 },
    { header: 'INT', key: 'int', width: 6 },
    { header: 'FUE', key: 'str', width: 6 },
    { header: 'VEL', key: 'spd', width: 6 },
    { header: 'RES', key: 'dur', width: 6 },
    { header: 'CBT', key: 'cbt', width: 6 },
    { header: 'POD*', key: 'pod', width: 6 },
    { header: 'Media', key: 'rating', width: 7 },
    { header: 'Suma', key: 'sum', width: 7 },
    { header: 'Máx', key: 'max', width: 6 },
    { header: 'Mín', key: 'min', width: 6 },
    { header: 'Rango', key: 'spread', width: 7 },
    { header: 'Mejor', key: 'best', width: 14 },
    { header: 'Peor', key: 'worst', width: 14 },
    { header: 'Percentil', key: 'percentile', width: 9 },
    { header: 'Z-score', key: 'z', width: 8 },
    { header: 'Estado', key: 'status', width: 13 },
    { header: 'Evaluación\n(S/A/B/C/D)', key: 'review', width: 11 },
    { header: 'Decisión\n(Subir/Bajar)', key: 'decision', width: 11 },
    { header: 'Prioridad', key: 'priority', width: 10 },
    { header: 'Notas', key: 'notes', width: 42 },
    { header: 'Prop. INT', key: 'propInt', width: 8 },
    { header: 'Prop. FUE', key: 'propStr', width: 8 },
    { header: 'Prop. VEL', key: 'propSpd', width: 8 },
    { header: 'Prop. RES', key: 'propDur', width: 8 },
    { header: 'Prop. CBT', key: 'propCbt', width: 8 },
    { header: 'Media prop.', key: 'propRating', width: 9 },
    { header: 'Δ Media', key: 'delta', width: 8 },
  ];

  const header = ws.getRow(1);
  styleHeaderRow(header);
  for (const column of [
    'review',
    'decision',
    'priority',
    'notes',
    'propInt',
    'propStr',
    'propSpd',
    'propDur',
    'propCbt',
  ]) {
    const cell = header.getCell(column);
    fill(cell, COLORS.editableHeader);
    cell.note = 'Columna editable: tu evaluación no se pierde al ordenar o filtrar.';
  }

  const editableKeys = new Set(['review', 'decision', 'priority', 'notes']);
  cards.forEach((card, index) => {
    const edit = edits?.get(card.id);
    const row = ws.addRow({
      rank: index + 1,
      id: card.id,
      name: card.name,
      fullName: card.fullName,
      publisher: card.publisher,
      origin: card.origin,
      alignmentLabel: card.alignmentLabel,
      group: card.group,
      rarity: card.rarity,
      int: card.stats.intelligence,
      str: card.stats.strength,
      spd: card.stats.speed,
      dur: card.stats.durability,
      cbt: card.stats.combat,
      pod: card.power,
      rating: card.rating,
      sum: card.sum,
      max: card.max,
      min: card.min,
      spread: card.spread,
      best: card.best,
      worst: card.worst,
      percentile: Number(card.percentile.toFixed(1)),
      z: Number(card.z.toFixed(2)),
      status: card.status,
      review: edit?.review ?? '',
      decision: edit?.decision ?? '',
      priority: edit?.priority ?? '',
      notes: edit?.notes ?? '',
      propInt: edit?.propInt ?? null,
      propStr: edit?.propStr ?? null,
      propSpd: edit?.propSpd ?? null,
      propDur: edit?.propDur ?? null,
      propCbt: edit?.propCbt ?? null,
      propRating: null,
      delta: null,
    });

    row.height = 18;
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = thinBorder;
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.font = { size: 9, color: { argb: 'FF24314D' } };
      if (index % 2 === 1) fill(cell, COLORS.stripe);
    });

    row.getCell('name').alignment = { vertical: 'middle', horizontal: 'left' };
    row.getCell('name').font = { size: 9, bold: true, color: { argb: COLORS.ink } };
    row.getCell('fullName').alignment = { vertical: 'middle', horizontal: 'left' };
    row.getCell('group').alignment = { vertical: 'middle', horizontal: 'left' };
    row.getCell('best').alignment = { vertical: 'middle', horizontal: 'left' };
    row.getCell('worst').alignment = { vertical: 'middle', horizontal: 'left' };

    row.getCell('percentile').numFmt = '0.0';
    row.getCell('z').numFmt = '0.00';

    const rarityCell = row.getCell('rarity');
    if (card.rarity === 'SSR') {
      fill(rarityCell, COLORS.goldSoft);
      rarityCell.font = { size: 9, bold: true, color: { argb: 'FF7A4A00' } };
    } else if (card.rarity === 'SR') {
      fill(rarityCell, COLORS.accentSoft);
      rarityCell.font = { size: 9, bold: true, color: { argb: 'FF00506B' } };
    }

    const statusCell = row.getCell('status');
    if (card.status === 'Outlier alto') {
      fill(statusCell, COLORS.redSoft);
      statusCell.font = { size: 9, bold: true, color: { argb: 'FF9B1C22' } };
    } else if (card.status === 'Outlier bajo') {
      fill(statusCell, COLORS.blueSoft);
      statusCell.font = { size: 9, bold: true, color: { argb: 'FF1E3A8A' } };
    } else if (card.status) {
      fill(statusCell, COLORS.goldSoft);
      statusCell.font = { size: 9, bold: true, color: { argb: 'FF7A4A00' } };
    }

    for (const key of editableKeys) {
      const cell = row.getCell(key);
      fill(cell, COLORS.editable);
      cell.alignment = {
        vertical: 'middle',
        horizontal: key === 'notes' ? 'left' : 'center',
        wrapText: key === 'notes',
      };
    }

    const excelRow = index + 2;
    for (const key of ['propInt', 'propStr', 'propSpd', 'propDur', 'propCbt']) {
      const cell = row.getCell(key);
      fill(cell, COLORS.editable);
      cell.numFmt = '0';
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    }
    const propRating = row.getCell('propRating');
    propRating.value = {
      formula: `IF(COUNT(AD${excelRow}:AH${excelRow})=0,"",ROUND(AVERAGE(AD${excelRow}:AH${excelRow}),0))`,
    };
    propRating.numFmt = '0';
    propRating.alignment = { vertical: 'middle', horizontal: 'center' };
    propRating.font = { size: 9, bold: true, color: { argb: COLORS.ink } };

    const delta = row.getCell('delta');
    delta.value = {
      formula: `IF(AI${excelRow}="","",AI${excelRow}-P${excelRow})`,
    };
    delta.numFmt = '+0;-0;0';
    delta.alignment = { vertical: 'middle', horizontal: 'center' };
    delta.font = { size: 9, bold: true, color: { argb: COLORS.ink } };
  });

  const lastRow = cards.length + 1;
  ws.autoFilter = { from: 'A1', to: `AJ${lastRow}` };

  ws.addConditionalFormatting({
    ref: `P2:P${lastRow}`,
    rules: [
      {
        type: 'colorScale',
        priority: 1,
        cfvo: [
          { type: 'min' },
          { type: 'percentile', value: 50 },
          { type: 'max' },
        ],
        color: [
          { argb: 'FFFF8A8F' },
          { argb: 'FFFFE7A3' },
          { argb: 'FF7FE7C0' },
        ],
      },
    ],
  });

  ws.addConditionalFormatting({
    ref: `W2:W${lastRow}`,
    rules: [
      {
        type: 'colorScale',
        priority: 2,
        cfvo: [
          { type: 'num', value: 0 },
          { type: 'num', value: 50 },
          { type: 'num', value: 100 },
        ],
        color: [
          { argb: 'FFFFFFFF' },
          { argb: 'FFD9F6FF' },
          { argb: 'FF7FE7C0' },
        ],
      },
    ],
  });

  ws.addConditionalFormatting({
    ref: `AJ2:AJ${lastRow}`,
    rules: [
      {
        type: 'colorScale',
        priority: 3,
        cfvo: [
          { type: 'num', value: -20 },
          { type: 'num', value: 0 },
          { type: 'num', value: 20 },
        ],
        color: [
          { argb: 'FFFF8A8F' },
          { argb: 'FFFFFFFF' },
          { argb: 'FF7FE7C0' },
        ],
      },
    ],
  });

  validations(ws).add(`Z2:Z${lastRow}`, {
    type: 'list',
    allowBlank: true,
    formulae: ['"S,A,B,C,D,Revisar"'],
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: 'Evaluación',
    error: 'Usa S, A, B, C, D o Revisar.',
    showInputMessage: true,
    promptTitle: 'Evaluación',
    prompt: 'S = referencia, A = fuerte, B = correcta, C = floja, D = revisar.',
  });

  validations(ws).add(`AA2:AA${lastRow}`, {
    type: 'list',
    allowBlank: true,
    formulae: ['"Subir,Bajar,Mantener"'],
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: 'Decisión',
    error: 'Usa Subir, Bajar o Mantener.',
  });

  validations(ws).add(`AB2:AB${lastRow}`, {
    type: 'list',
    allowBlank: true,
    formulae: ['"Alta,Media,Baja"'],
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: 'Prioridad',
    error: 'Usa Alta, Media o Baja.',
  });

  header.getCell('pod').note =
    'POD existe en los datos pero todavía no se juega (cualidad inactiva).';
  header.getCell('rating').note =
    'Media redondeada de INT, FUE, VEL, RES y CBT. Define la rareza.';
  header.getCell('status').note =
    'Outlier alto/bajo si |z| >= 2. Techo si alguna cualidad está en 100.';
}

// ---------------------------------------------------------------------------
// Hoja: Resumen
// ---------------------------------------------------------------------------

function buildSummarySheet(wb: Workbook, cards: readonly Card[]): void {
  const ws = wb.addWorksheet('Resumen', {
    properties: { tabColor: { argb: COLORS.green } },
    views: [{ state: 'frozen', ySplit: 2 }],
  });
  ws.columns = [
    { width: 4 },
    { width: 26 },
    { width: 11 },
    { width: 11 },
    { width: 11 },
    { width: 11 },
    { width: 11 },
    { width: 11 },
    { width: 11 },
    { width: 11 },
    { width: 11 },
    { width: 11 },
    { width: 11 },
  ];

  ws.mergeCells('A1:M1');
  const title = ws.getCell('A1');
  title.value = 'RESUMEN DEL CATÁLOGO';
  fill(title, COLORS.ink);
  title.font = { bold: true, size: 18, color: { argb: COLORS.white } };
  title.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 38;

  const ratings = cards.map((card) => card.rating);
  const avgRating = mean(ratings);
  const total = cards.length;
  const counts = {
    SSR: cards.filter((card) => card.rarity === 'SSR').length,
    SR: cards.filter((card) => card.rarity === 'SR').length,
    Común: cards.filter((card) => card.rarity === 'Común').length,
  };
  const groupCounts = new Map<string, Card[]>();
  for (const card of cards) {
    const list = groupCounts.get(card.group) ?? [];
    list.push(card);
    groupCounts.set(card.group, list);
  }
  const groups = [...groupCounts.entries()].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'es'),
  );

  section(ws, 4, 'INDICADORES', 13);
  const kpis: [string, string | number][] = [
    ['Cartas', total],
    ['SSR', counts.SSR],
    ['SR', counts.SR],
    ['Comunes', counts['Común']],
    ['Editoriales', new Set(cards.map((card) => card.publisher)).size],
    ['Alineaciones', new Set(cards.map((card) => card.alignmentLabel)).size],
    ['Grupos de formación', groups.length],
    ['Media del catálogo', Number(avgRating.toFixed(2))],
    ['Mediana', Number(percentile(ratings, 50).toFixed(2))],
    ['Desviación típica', Number(stdev(ratings).toFixed(2))],
    ['P90', Number(percentile(ratings, 90).toFixed(2))],
    ['P99', Number(percentile(ratings, 99).toFixed(2))],
    ['Máximo', Math.max(...ratings)],
    ['Cartas con media >= 90', cards.filter((card) => card.rating >= 90).length],
    ['Cartas con media >= 96', cards.filter((card) => card.rating >= RARITY_SSR).length],
    ['Cartas con media < 50', cards.filter((card) => card.rating < 50).length],
    [
      'Con alguna cualidad = 100',
      cards.filter((card) => ACTIVE_STATS.some((quality) => card.stats[quality.key] === 100))
        .length,
    ],
    ['Outliers |z| >= 2', cards.filter((card) => Math.abs(card.z) >= 2).length],
  ];

  for (let index = 0; index < kpis.length; index += 1) {
    const kpi = kpis[index]!;
    const row = 5 + Math.floor(index / 3);
    const column = 2 + (index % 3) * 4;
    labelValue(ws, row, column, kpi[0], kpi[1]);
  }

  let row = 13;
  section(ws, row, 'DISTRIBUCIÓN POR CUALIDAD (5 activas + POD inactiva)', 13);
  row += 1;
  const qualityHeader = [
    'Cualidad',
    'Media',
    'Mediana',
    'Desv.',
    'P10',
    'P25',
    'P75',
    'P90',
    'P99',
    'Máx',
    '=100',
    '<20',
  ];
  qualityHeader.forEach((label, index) => {
    const cell = ws.getCell(row, 2 + index);
    cell.value = label;
    fill(cell, COLORS.inkSoft);
    cell.font = { bold: true, size: 9, color: { argb: COLORS.white } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder;
  });
  row += 1;

  const qualityRows: { label: string; values: number[]; active: boolean }[] = ACTIVE_STATS.map(
    (quality) => ({
      label: quality.label,
      values: cards.map((card) => card.stats[quality.key]),
      active: true,
    }),
  );
  qualityRows.push({
    label: 'Poder (inactiva)',
    values: cards.map((card) => card.power),
    active: false,
  });

  for (const quality of qualityRows) {
    const values = quality.values;
    const rowValues = [
      quality.label,
      Number(mean(values).toFixed(1)),
      Number(percentile(values, 50).toFixed(0)),
      Number(stdev(values).toFixed(1)),
      Number(percentile(values, 10).toFixed(0)),
      Number(percentile(values, 25).toFixed(0)),
      Number(percentile(values, 75).toFixed(0)),
      Number(percentile(values, 90).toFixed(0)),
      Number(percentile(values, 99).toFixed(0)),
      Math.max(...values),
      values.filter((value) => value === 100).length,
      values.filter((value) => value < 20).length,
    ];
    rowValues.forEach((value, index) => {
      const cell = ws.getCell(row, 2 + index);
      cell.value = value;
      cell.font = { size: 9, color: { argb: quality.active ? 'FF24314D' : COLORS.muted } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: index === 0 ? 'left' : 'center',
      };
      cell.border = thinBorder;
      if (!quality.active) fill(cell, COLORS.stripe);
    });
    row += 1;
  }

  row += 1;
  section(ws, row, 'RAREZA', 13);
  row += 1;
  ['Rareza', 'Cartas', '%', 'Media mín.', 'Media máx.'].forEach((label, index) => {
    const cell = ws.getCell(row, 2 + index);
    cell.value = label;
    fill(cell, COLORS.inkSoft);
    cell.font = { bold: true, size: 9, color: { argb: COLORS.white } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = thinBorder;
  });
  row += 1;
  for (const rarity of ['SSR', 'SR', 'Común'] as const) {
    const subset = cards.filter((card) => card.rarity === rarity);
    const values = subset.map((card) => card.rating);
    const rowValues = [
      rarity,
      subset.length,
      Number(((subset.length / total) * 100).toFixed(1)),
      values.length ? Math.min(...values) : 0,
      values.length ? Math.max(...values) : 0,
    ];
    rowValues.forEach((value, index) => {
      const cell = ws.getCell(row, 2 + index);
      cell.value = value;
      cell.font = { size: 9, color: { argb: 'FF24314D' } };
      cell.alignment = { vertical: 'middle', horizontal: index === 0 ? 'left' : 'center' };
      cell.border = thinBorder;
      if (rarity === 'SSR' && index === 0) fill(cell, COLORS.goldSoft);
      if (rarity === 'SR' && index === 0) fill(cell, COLORS.accentSoft);
    });
    row += 1;
  }

  row += 1;
  section(ws, row, 'GRUPOS DE FORMACIÓN (editorial + alineación)', 13);
  row += 1;
  ['Grupo', 'Cartas', '%', 'Media prom.', 'Mejor media', '¿Mazo de 5?'].forEach(
    (label, index) => {
      const cell = ws.getCell(row, 2 + index);
      cell.value = label;
      fill(cell, COLORS.inkSoft);
      cell.font = { bold: true, size: 9, color: { argb: COLORS.white } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = thinBorder;
    },
  );
  row += 1;
  for (const [group, members] of groups) {
    const rowValues = [
      group,
      members.length,
      Number(((members.length / total) * 100).toFixed(1)),
      Number(mean(members.map((card) => card.rating)).toFixed(1)),
      Math.max(...members.map((card) => card.rating)),
      members.length >= HAND_SIZE ? 'Sí' : 'No',
    ];
    rowValues.forEach((value, index) => {
      const cell = ws.getCell(row, 2 + index);
      cell.value = value;
      cell.font = { size: 9, color: { argb: 'FF24314D' } };
      cell.alignment = { vertical: 'middle', horizontal: index === 0 ? 'left' : 'center' };
      cell.border = thinBorder;
    });
    row += 1;
  }

  row += 1;
  section(ws, row, 'CORRELACIÓN ENTRE CUALIDADES (Pearson)', 13);
  row += 1;
  const correlation = ACTIVE_STATS.map((left) =>
    ACTIVE_STATS.map((right) =>
      Number(
        pearson(
          cards.map((card) => card.stats[left.key]),
          cards.map((card) => card.stats[right.key]),
        ).toFixed(2),
      ),
    ),
  );
  const corrStart = row;
  ws.getCell(row, 2).value = '';
  ACTIVE_STATS.forEach((quality, index) => {
    const cell = ws.getCell(row, 3 + index);
    cell.value = quality.short;
    fill(cell, COLORS.inkSoft);
    cell.font = { bold: true, size: 9, color: { argb: COLORS.white } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = thinBorder;
  });
  row += 1;
  correlation.forEach((values, index) => {
    const labelCell = ws.getCell(row, 2);
    labelCell.value = ACTIVE_STATS[index]!.short;
    fill(labelCell, COLORS.inkSoft);
    labelCell.font = { bold: true, size: 9, color: { argb: COLORS.white } };
    labelCell.alignment = { vertical: 'middle', horizontal: 'center' };
    labelCell.border = thinBorder;
    values.forEach((value, columnIndex) => {
      const cell = ws.getCell(row, 3 + columnIndex);
      cell.value = value;
      cell.numFmt = '0.00';
      cell.font = { size: 9, color: { argb: 'FF24314D' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = thinBorder;
    });
    row += 1;
  });
  ws.addConditionalFormatting({
    ref: `C${corrStart + 1}:G${row - 1}`,
    rules: [
      {
        type: 'colorScale',
        priority: 1,
        cfvo: [
          { type: 'num', value: -1 },
          { type: 'num', value: 0 },
          { type: 'num', value: 1 },
        ],
        color: [
          { argb: 'FFFF8A8F' },
          { argb: 'FFFFFFFF' },
          { argb: 'FF7FE7C0' },
        ],
      },
    ],
  });

  row += 1;
  section(ws, row, 'TOP 15 POR MEDIA', 13);
  row += 1;
  const topHeader = ['#', 'Carta', 'Media', 'Rareza', 'Grupo'];
  topHeader.forEach((label, index) => {
    const cell = ws.getCell(row, 2 + index);
    cell.value = label;
    fill(cell, COLORS.inkSoft);
    cell.font = { bold: true, size: 9, color: { argb: COLORS.white } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = thinBorder;
  });
  row += 1;
  const topStart = row;
  cards.slice(0, 15).forEach((card, index) => {
    const values = [index + 1, card.name, card.rating, card.rarity, card.group];
    values.forEach((value, columnIndex) => {
      const cell = ws.getCell(row, 2 + columnIndex);
      cell.value = value;
      cell.font = { size: 9, color: { argb: 'FF24314D' } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: columnIndex === 1 || columnIndex === 4 ? 'left' : 'center',
      };
      cell.border = thinBorder;
    });
    row += 1;
  });
  ws.addConditionalFormatting({
    ref: `D${topStart}:D${row - 1}`,
    rules: [
      {
        type: 'colorScale',
        priority: 1,
        cfvo: [{ type: 'min' }, { type: 'max' }],
        color: [{ argb: 'FFFFE7A3' }, { argb: 'FF7FE7C0' }],
      },
    ],
  });

  row += 1;
  section(ws, row, 'BOTTOM 15 POR MEDIA', 13);
  row += 1;
  topHeader.forEach((label, index) => {
    const cell = ws.getCell(row, 2 + index);
    cell.value = label;
    fill(cell, COLORS.inkSoft);
    cell.font = { bold: true, size: 9, color: { argb: COLORS.white } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = thinBorder;
  });
  row += 1;
  cards
    .slice(-15)
    .reverse()
    .forEach((card, index) => {
      const values = [index + 1, card.name, card.rating, card.rarity, card.group];
      values.forEach((value, columnIndex) => {
        const cell = ws.getCell(row, 2 + columnIndex);
        cell.value = value;
        cell.font = { size: 9, color: { argb: 'FF24314D' } };
        cell.alignment = {
          vertical: 'middle',
          horizontal: columnIndex === 1 || columnIndex === 4 ? 'left' : 'center',
        };
        cell.border = thinBorder;
      });
      row += 1;
    });

  row += 1;
  section(ws, row, 'ALERTAS AUTOMÁTICAS', 13);
  row += 1;
  const ceilingCards = cards.filter((card) =>
    ACTIVE_STATS.every((quality) => card.stats[quality.key] >= 80),
  ).length;
  const zeroCards = cards.filter((card) =>
    ACTIVE_STATS.some((quality) => card.stats[quality.key] <= 5),
  ).length;
  const alerts = [
    `${cards.filter((card) => card.z >= 2).length} cartas con z >= +2 (posible techo de poder).`,
    `${cards.filter((card) => card.z <= -2).length} cartas con z <= -2 (posible carta injugable).`,
    `${cards.filter((card) => ACTIVE_STATS.some((q) => card.stats[q.key] === 100)).length} cartas con alguna cualidad en 100 (sin margen de crecimiento).`,
    `${ceilingCards} cartas con TODAS las cualidades activas >= 80 (perfil plano y dominante).`,
    `${zeroCards} cartas con alguna cualidad <= 5 (especialistas extremos).`,
    `${groups.filter(([, members]) => members.length < HAND_SIZE).length} grupos de formación con menos de 5 cartas (no pueden formar mano completa).`,
  ];
  for (const alert of alerts) {
    paragraph(ws, row, `• ${alert}`, 13, 24);
    row += 1;
  }
}

// ---------------------------------------------------------------------------
// Hoja: Formaciones
// ---------------------------------------------------------------------------

function buildFormationsSheet(wb: Workbook, cards: readonly Card[]): void {
  const ws = wb.addWorksheet('Formaciones', {
    properties: { tabColor: { argb: 'FFA78BFA' } },
    views: [{ state: 'frozen', ySplit: 2 }],
  });
  ws.columns = [
    { width: 4 },
    { width: 26 },
    { width: 12 },
    { width: 14 },
    { width: 18 },
    { width: 42 },
  ];

  ws.mergeCells('A1:F1');
  const title = ws.getCell('A1');
  title.value = 'FORMACIONES: ¿MERECE LA PENA ALINEAR?';
  fill(title, COLORS.ink);
  title.font = { bold: true, size: 16, color: { argb: COLORS.white } };
  title.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 36;

  paragraph(
    ws,
    3,
    'La formación da +5 a las 5 cartas cuando todas comparten editorial (Marvel/DC/Otros) y alineación (Héroe/Neutral/Villano). Para que sea fiable, el mazo necesita suficientes cartas del mismo grupo: la mano se roba al azar en cada combate.',
    6,
    46,
  );

  const groupCounts = new Map<string, Card[]>();
  for (const card of cards) {
    const list = groupCounts.get(card.group) ?? [];
    list.push(card);
    groupCounts.set(card.group, list);
  }
  const groups = [...groupCounts.entries()].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'es'),
  );

  section(ws, 5, 'CARTAS DISPONIBLES POR GRUPO', 6);
  const header = ws.getRow(6);
  ['Grupo', 'Cartas', '% catálogo', '¿Mano de 5?', 'Lectura'].forEach((label, index) => {
    const cell = header.getCell(2 + index);
    cell.value = label;
    fill(cell, COLORS.inkSoft);
    cell.font = { bold: true, size: 9, color: { argb: COLORS.white } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder;
  });
  header.height = 26;

  let row = 7;
  for (const [group, members] of groups) {
    const enough = members.length >= HAND_SIZE;
    const values = [
      group,
      members.length,
      Number(((members.length / cards.length) * 100).toFixed(1)),
      enough ? 'Sí' : 'No',
      enough
        ? 'Puede formar una mano completa.'
        : `Faltan ${HAND_SIZE - members.length} cartas para una mano.`,
    ];
    values.forEach((value, index) => {
      const cell = ws.getCell(row, 2 + index);
      cell.value = value;
      cell.font = { size: 9, color: { argb: 'FF24314D' } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: index === 0 || index === 4 ? 'left' : 'center',
      };
      cell.border = thinBorder;
    });
    if (!enough) {
      for (let column = 2; column <= 6; column += 1) {
        ws.getCell(row, column).font = { size: 9, color: { argb: COLORS.red } };
      }
    }
    row += 1;
  }

  row += 1;
  section(ws, row, 'PROBABILIDAD DE ROBAR UNA MANO DE 5 DEL MISMO GRUPO', 6);
  row += 1;
  ['N cartas del grupo en el mazo', 'P(mano de 5)', '1 de cada X manos', 'Lectura'].forEach(
    (label, index) => {
      const cell = ws.getCell(row, 2 + index);
      cell.value = label;
      fill(cell, COLORS.inkSoft);
      cell.font = { bold: true, size: 9, color: { argb: COLORS.white } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = thinBorder;
    },
  );
  ws.getRow(row).height = 30;
  row += 1;

  const probabilityStart = row;
  for (let n = HAND_SIZE; n <= DECK_SIZE; n += 1) {
    const probability = formationProbability(n);
    const reading =
      probability < 0.01
        ? 'Irrelevante: no planifiques la formación.'
        : probability < 0.05
          ? 'Situacional: sale de vez en cuando.'
          : probability < 0.12
            ? 'Viable: ya se puede planificar.'
            : 'Fuerte: el mazo puede jugar a formación.';
    const values = [
      n,
      Number((probability * 100).toFixed(2)),
      probability > 0 ? `1 de cada ${Math.round(1 / probability)}` : '—',
      reading,
    ];
    values.forEach((value, index) => {
      const cell = ws.getCell(row, 2 + index);
      cell.value = value;
      cell.font = { size: 9, color: { argb: 'FF24314D' } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: index === 0 || index === 3 ? (index === 0 ? 'center' : 'left') : 'center',
      };
      cell.border = thinBorder;
      if (index === 1) cell.numFmt = '0.00"%"';
    });
    row += 1;
  }

  ws.addConditionalFormatting({
    ref: `C${probabilityStart}:C${row - 1}`,
    rules: [
      {
        type: 'colorScale',
        priority: 1,
        cfvo: [{ type: 'min' }, { type: 'max' }],
        color: [{ argb: 'FFFFE7A3' }, { argb: 'FF7FE7C0' }],
      },
    ],
  });

  row += 1;
  paragraph(
    ws,
    row,
    'Fórmula: P = C(N,5) / C(30,5). N es cuántas cartas de ese grupo llevas en el mazo de 30. Cada combate reparte una mano nueva, así que en una partida clásica (10 combates) tienes 10 oportunidades, pero solo 5 cartas por mano. Un grupo con 10 cartas en el mazo da ~0,8% por mano: en 10 combates, ~8%.',
    6,
    62,
  );
}

// ---------------------------------------------------------------------------
// Hoja: Mazos
// ---------------------------------------------------------------------------

function buildDecksSheet(wb: Workbook, cards: readonly Card[], dataLastRow: number): void {
  const ws = wb.addWorksheet('Mazos', {
    properties: { tabColor: { argb: COLORS.accent } },
    views: [{ state: 'frozen', xSplit: 1, ySplit: 5 }],
  });
  ws.columns = [
    { width: 4 },
    { width: 30 },
    { width: 18 },
    { width: 12 },
    { width: 10 },
    { width: 7 },
    { width: 7 },
    { width: 7 },
    { width: 7 },
    { width: 7 },
    { width: 8 },
    { width: 24 },
    { width: 2 },
    { width: 24 },
    { width: 10 },
    { width: 12 },
    { width: 10 },
  ];

  ws.mergeCells('B2:L2');
  const title = ws.getCell('B2');
  title.value = 'LABORATORIO DE MAZOS';
  fill(title, COLORS.ink);
  title.font = { bold: true, size: 16, color: { argb: COLORS.white } };
  title.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(2).height = 34;

  ws.mergeCells('B3:L3');
  const help = ws.getCell('B3');
  help.value =
    'Escribe los 30 nombres exactos en la columna B. Las columnas C-L se rellenan solas. El resumen de la derecha valida las cuotas y calcula la formación.';
  help.font = { size: 9, color: { argb: COLORS.muted } };
  help.alignment = { vertical: 'middle', indent: 1 };

  const headers = [
    'Nombre',
    'Editorial',
    'Alineación',
    'Rareza',
    'INT',
    'FUE',
    'VEL',
    'RES',
    'CBT',
    'Media',
    'Grupo',
  ];
  const headerRow = ws.getRow(5);
  headers.forEach((label, index) => {
    const cell = headerRow.getCell(2 + index);
    cell.value = label;
    fill(cell, COLORS.inkSoft);
    cell.font = { bold: true, size: 9, color: { argb: COLORS.white } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder;
  });
  headerRow.height = 26;

  const nameRange = `Datos!$B$2:$B$${dataLastRow}`;
  const lookup = (column: string, targetRow: number): { formula: string } => ({
    formula: `IFERROR(INDEX(Datos!$${column}$2:$${column}$${dataLastRow},MATCH($B${targetRow},${nameRange},0)),"")`,
  });

  for (let index = 0; index < DECK_SIZE; index += 1) {
    const rowNumber = 6 + index;
    const row = ws.getRow(rowNumber);
    const numberCell = row.getCell(1);
    numberCell.value = index + 1;
    numberCell.font = { size: 9, bold: true, color: { argb: COLORS.muted } };
    numberCell.alignment = { vertical: 'middle', horizontal: 'center' };
    numberCell.border = thinBorder;

    const nameCell = row.getCell(2);
    nameCell.font = { size: 9, color: { argb: COLORS.ink } };
    nameCell.alignment = { vertical: 'middle', horizontal: 'left' };
    nameCell.border = thinBorder;
    nameCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.editable } };

    const formulaCells: [number, string][] = [
      [3, 'C'],
      [4, 'E'],
      [5, 'G'],
      [6, 'H'],
      [7, 'I'],
      [8, 'J'],
      [9, 'K'],
      [10, 'L'],
      [11, 'N'],
      [12, 'F'],
    ];
    for (const [column, dataColumn] of formulaCells) {
      const cell = row.getCell(column);
      cell.value = lookup(dataColumn, rowNumber);
      cell.font = { size: 9, color: { argb: 'FF24314D' } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: column === 3 || column === 12 ? 'left' : 'center',
      };
      cell.border = thinBorder;
    }
    row.height = 18;
  }

  const totalRow = ws.getRow(37);
  const totalLabel = totalRow.getCell(2);
  totalLabel.value = 'TOTALES / MEDIA';
  totalLabel.font = { bold: true, size: 9, color: { argb: COLORS.ink } };
  fill(totalLabel, COLORS.paper);
  totalLabel.border = thinBorder;
  totalLabel.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  for (const column of [6, 7, 8, 9, 10]) {
    const cell = totalRow.getCell(column);
    const letter = ['F', 'G', 'H', 'I', 'J'][column - 6];
    cell.value = { formula: `SUM(${letter}6:${letter}35)` };
    cell.font = { bold: true, size: 9, color: { argb: COLORS.ink } };
    fill(cell, COLORS.paper);
    cell.border = thinBorder;
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  }
  const totalAverage = totalRow.getCell(11);
  totalAverage.value = { formula: 'IFERROR(AVERAGE(K6:K35),"")' };
  totalAverage.font = { bold: true, size: 9, color: { argb: COLORS.ink } };
  fill(totalAverage, COLORS.paper);
  totalAverage.border = thinBorder;
  totalAverage.alignment = { vertical: 'middle', horizontal: 'center' };
  totalAverage.numFmt = '0.0';
  totalRow.height = 20;

  // Resumen a la derecha.
  ws.mergeCells('N4:Q4');
  const summaryTitle = ws.getCell('N4');
  summaryTitle.value = 'RESUMEN DEL MAZO';
  fill(summaryTitle, COLORS.inkSoft);
  summaryTitle.font = { bold: true, size: 11, color: { argb: COLORS.white } };
  summaryTitle.alignment = { vertical: 'middle', indent: 1 };

  const summaryRows: [string, string | { formula: string }, string?][] = [
    ['Cartas válidas', { formula: 'COUNT($K$6:$K$35)' }],
    ['Media del mazo', { formula: 'IFERROR(AVERAGE($K$6:$K$35),"")' }, '0.0'],
    ['Suma de medias', { formula: 'IFERROR(SUM($K$6:$K$35),0)' }],
    [
      'Cumple reglas',
      { formula: 'IF(AND(O5=30,O11=1,O12=9,O13=20),"Sí","No")' },
    ],
  ];
  let summaryRow = 5;
  for (const [label, value, format] of summaryRows) {
    labelValue(ws, summaryRow, 14, label, value as string | number, format);
    summaryRow += 1;
  }

  const rarityHeader = ws.getRow(10);
  ['Rareza', 'Cartas', 'Límite', 'Estado'].forEach((label, index) => {
    const cell = rarityHeader.getCell(14 + index);
    cell.value = label;
    fill(cell, COLORS.paper);
    cell.font = { bold: true, size: 9, color: { argb: COLORS.muted } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = thinBorder;
  });

  const rarities: [string, number][] = [
    ['SSR', DECK_LIMITS.SSR],
    ['SR', DECK_LIMITS.SR],
    ['Común', DECK_LIMITS['Común']],
  ];
  rarities.forEach(([rarity, limit], index) => {
    const rowNumber = 11 + index;
    const label = ws.getCell(rowNumber, 14);
    label.value = rarity;
    label.font = { size: 9, color: { argb: COLORS.ink } };
    label.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    label.border = thinBorder;

    const count = ws.getCell(rowNumber, 15);
    count.value = { formula: `COUNTIF($E$6:$E$35,"${rarity}")` };
    count.font = { size: 9, color: { argb: COLORS.ink } };
    count.alignment = { vertical: 'middle', horizontal: 'center' };
    count.border = thinBorder;

    const limitCell = ws.getCell(rowNumber, 16);
    limitCell.value = limit;
    limitCell.font = { size: 9, color: { argb: COLORS.muted } };
    limitCell.alignment = { vertical: 'middle', horizontal: 'center' };
    limitCell.border = thinBorder;

    const state = ws.getCell(rowNumber, 17);
    state.value = { formula: `IF(O${rowNumber}=P${rowNumber},"OK","Ajustar")` };
    state.font = { size: 9, color: { argb: COLORS.ink } };
    state.alignment = { vertical: 'middle', horizontal: 'center' };
    state.border = thinBorder;
  });

  const totalCellRow = 14;
  const totalLabelCell = ws.getCell(totalCellRow, 14);
  totalLabelCell.value = 'Total';
  totalLabelCell.font = { bold: true, size: 9, color: { argb: COLORS.ink } };
  totalLabelCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  totalLabelCell.border = thinBorder;
  const totalCount = ws.getCell(totalCellRow, 15);
  totalCount.value = { formula: 'SUM(O11:O13)' };
  totalCount.font = { bold: true, size: 9, color: { argb: COLORS.ink } };
  totalCount.alignment = { vertical: 'middle', horizontal: 'center' };
  totalCount.border = thinBorder;
  const totalLimit = ws.getCell(totalCellRow, 16);
  totalLimit.value = DECK_SIZE;
  totalLimit.font = { bold: true, size: 9, color: { argb: COLORS.muted } };
  totalLimit.alignment = { vertical: 'middle', horizontal: 'center' };
  totalLimit.border = thinBorder;
  const totalState = ws.getCell(totalCellRow, 17);
  totalState.value = { formula: 'IF(O14=P14,"OK","Ajustar")' };
  totalState.font = { bold: true, size: 9, color: { argb: COLORS.ink } };
  totalState.alignment = { vertical: 'middle', horizontal: 'center' };
  totalState.border = thinBorder;

  // Grupos de formación presentes en el mazo.
  const groupSets = new Set(cards.map((card) => card.group));
  const groups = [...groupSets].sort((a, b) => a.localeCompare(b, 'es'));

  ws.mergeCells('N16:Q16');
  const groupTitle = ws.getCell('N16');
  groupTitle.value = 'FORMACIÓN POR GRUPO';
  fill(groupTitle, COLORS.inkSoft);
  groupTitle.font = { bold: true, size: 10, color: { argb: COLORS.white } };
  groupTitle.alignment = { vertical: 'middle', indent: 1 };

  ['Grupo', 'Cartas', 'P(mano de 5)'].forEach((label, index) => {
    const cell = ws.getCell(17, 14 + index);
    cell.value = label;
    fill(cell, COLORS.paper);
    cell.font = { bold: true, size: 9, color: { argb: COLORS.muted } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = thinBorder;
  });

  groups.forEach((group, index) => {
    const rowNumber = 18 + index;
    const label = ws.getCell(rowNumber, 14);
    label.value = group;
    label.font = { size: 9, color: { argb: COLORS.ink } };
    label.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    label.border = thinBorder;

    const count = ws.getCell(rowNumber, 15);
    count.value = { formula: `COUNTIF($L$6:$L$35,"${group}")` };
    count.font = { size: 9, color: { argb: COLORS.ink } };
    count.alignment = { vertical: 'middle', horizontal: 'center' };
    count.border = thinBorder;

    const probability = ws.getCell(rowNumber, 16);
    probability.value = {
      formula: `IF(O${rowNumber}<5,0,COMBIN(O${rowNumber},5)/COMBIN(30,5))`,
    };
    probability.numFmt = '0.0%';
    probability.font = { size: 9, color: { argb: COLORS.ink } };
    probability.alignment = { vertical: 'middle', horizontal: 'center' };
    probability.border = thinBorder;
  });

  ws.addConditionalFormatting({
    ref: 'K6:K35',
    rules: [
      {
        type: 'colorScale',
        priority: 1,
        cfvo: [{ type: 'min' }, { type: 'percentile', value: 50 }, { type: 'max' }],
        color: [
          { argb: 'FFFF8A8F' },
          { argb: 'FFFFE7A3' },
          { argb: 'FF7FE7C0' },
        ],
      },
    ],
  });
}

// ---------------------------------------------------------------------------
// Hoja: Simulaciones
// ---------------------------------------------------------------------------

function buildSimulationsSheet(
  wb: Workbook,
  preserved: Record<string, Primitive>[] = [],
): void {
  const ws = wb.addWorksheet('Simulaciones', {
    properties: { tabColor: { argb: 'FF32E6A3' } },
    views: [{ state: 'frozen', xSplit: 0, ySplit: 3 }],
  });
  ws.columns = [
    { width: 4 },
    { width: 13 },
    { width: 30 },
    { width: 20 },
    { width: 20 },
    { width: 10 },
    { width: 12 },
    { width: 12 },
    { width: 10 },
    { width: 11 },
    { width: 13 },
    { width: 14 },
    { width: 40 },
  ];

  ws.mergeCells('B2:M2');
  const title = ws.getCell('B2');
  title.value = 'REGISTRO DE SIMULACIONES';
  fill(title, COLORS.ink);
  title.font = { bold: true, size: 16, color: { argb: COLORS.white } };
  title.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(2).height = 34;

  const headers = [
    'Fecha',
    'Escenario',
    'Mazo A',
    'Mazo B',
    'Partidas',
    'Victorias A',
    'Victorias B',
    'Empates',
    'Winrate A',
    'Combates/partida',
    'Duelos/combate',
    'Notas',
  ];
  const header = ws.getRow(4);
  headers.forEach((label, index) => {
    const cell = header.getCell(2 + index);
    cell.value = label;
    fill(cell, COLORS.inkSoft);
    cell.font = { bold: true, size: 9, color: { argb: COLORS.white } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder;
  });
  header.height = 30;

  const baselineScenario = 'Línea base · 40 héroes semilla · mezcla rápida/clásica';
  const baseline = [
    '2026-11-30',
    baselineScenario,
    'IA (jugador)',
    'IA (rival)',
    250,
    92,
    158,
    0,
    0.368,
    13.27,
    1.99,
    'npm run simulate 250 · motor e IA OK',
  ];
  baseline.forEach((value, index) => {
    const cell = ws.getCell(5, 2 + index);
    cell.value = value;
    cell.font = { size: 9, color: { argb: 'FF24314D' } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: index === 1 || index === 2 || index === 3 || index === 11 ? 'left' : 'center',
      wrapText: index === 1 || index === 11,
    };
    cell.border = thinBorder;
    if (index === 8) cell.numFmt = '0.0%';
  });
  fill(ws.getCell(5, 2), COLORS.greenSoft);
  ws.getRow(5).height = 30;

  const extraRows = preserved.filter(
    (row) => normalizeHeader(row.Escenario ?? null) !== baselineScenario,
  );

  for (let rowNumber = 6; rowNumber <= 35; rowNumber += 1) {
    const row = ws.getRow(rowNumber);
    const values = extraRows[rowNumber - 6];
    headers.forEach((header, index) => {
      const cell = row.getCell(2 + index);
      cell.border = thinBorder;
      cell.font = { size: 9, color: { argb: 'FF24314D' } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: index === 1 || index === 2 || index === 3 || index === 11 ? 'left' : 'center',
        wrapText: index === 1 || index === 11,
      };
      if (index === 0 || index === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: COLORS.editable },
        };
      }
      if (values) {
        const value = values[header];
        if (value !== null && value !== undefined && value !== '') {
          cell.value = value;
        }
      }
      if (header === 'Winrate A') cell.numFmt = '0.0%';
    });
    row.height = 20;
  }

  ws.mergeCells('B38:M38');
  const note = ws.getCell('B38');
  note.value =
    'Banda sana IA vs IA: 45-55% de victorias. Fuera de 40-60% hay un problema estructural (mazos, cualidades o bonus de formación). Anota siempre el mismo escenario para poder comparar.';
  note.font = { size: 9, color: { argb: COLORS.muted } };
  note.alignment = { vertical: 'top', wrapText: true, indent: 1 };
  ws.getRow(38).height = 34;
}

// ---------------------------------------------------------------------------
// Hoja: Cambios
// ---------------------------------------------------------------------------

function buildChangesSheet(
  wb: Workbook,
  preserved: Record<string, Primitive>[] = [],
): void {
  const ws = wb.addWorksheet('Cambios', {
    properties: { tabColor: { argb: COLORS.gold } },
    views: [{ state: 'frozen', ySplit: 3 }],
  });
  ws.columns = [
    { width: 4 },
    { width: 13 },
    { width: 24 },
    { width: 14 },
    { width: 10 },
    { width: 10 },
    { width: 38 },
    { width: 15 },
    { width: 15 },
    { width: 12 },
  ];

  ws.mergeCells('B2:J2');
  const title = ws.getCell('B2');
  title.value = 'CHANGELOG DE BALANCE';
  fill(title, COLORS.ink);
  title.font = { bold: true, size: 16, color: { argb: COLORS.white } };
  title.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(2).height = 34;

  const headers = [
    'Fecha',
    'Carta',
    'Cualidad',
    'Antes',
    'Después',
    'Motivo',
    'Simulación antes',
    'Simulación después',
    'Estado',
  ];
  const header = ws.getRow(4);
  headers.forEach((label, index) => {
    const cell = header.getCell(2 + index);
    cell.value = label;
    fill(cell, COLORS.inkSoft);
    cell.font = { bold: true, size: 9, color: { argb: COLORS.white } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder;
  });
  header.height = 28;

  const example = [
    '2026-11-30',
    '(ejemplo) A-Bomb',
    'Fuerza',
    100,
    92,
    'Techo en 100: no deja margen de crecimiento. Bajar 8 y compensar con RES.',
    '36.8%',
    '—',
    'EJEMPLO',
  ];
  example.forEach((value, index) => {
    const cell = ws.getCell(5, 2 + index);
    cell.value = value;
    cell.font = { size: 9, italic: true, color: { argb: COLORS.muted } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: index === 2 || index === 5 ? 'left' : 'center',
      wrapText: index === 2 || index === 5,
    };
    cell.border = thinBorder;
  });
  fill(ws.getCell(5, 2), COLORS.stripe);
  ws.getRow(5).height = 30;

  const extraRows = preserved.filter(
    (row) => normalizeHeader(row.Estado ?? null).toUpperCase() !== 'EJEMPLO',
  );

  for (let rowNumber = 6; rowNumber <= 80; rowNumber += 1) {
    const row = ws.getRow(rowNumber);
    const values = extraRows[rowNumber - 6];
    headers.forEach((header, index) => {
      const cell = row.getCell(2 + index);
      cell.border = thinBorder;
      cell.font = { size: 9, color: { argb: 'FF24314D' } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: index === 2 || index === 5 ? 'left' : 'center',
        wrapText: index === 2 || index === 5,
      };
      if (values) {
        const value = values[header];
        if (value !== null && value !== undefined && value !== '') {
          cell.value = value;
        }
      }
    });
    row.height = 20;
  }

  validations(ws).add('D6:D80', {
    type: 'list',
    allowBlank: true,
    formulae: ['"Inteligencia,Fuerza,Velocidad,Resistencia,Combate,Poder"'],
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: 'Cualidad',
    error: 'Elige una de las seis cualidades.',
  });
  validations(ws).add('J6:J80', {
    type: 'list',
    allowBlank: true,
    formulae: ['"Propuesto,Simulado,Aplicado,Descartado"'],
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: 'Estado',
    error: 'Usa Propuesto, Simulado, Aplicado o Descartado.',
  });

  ws.mergeCells('B83:J83');
  const note = ws.getCell('B83');
  note.value =
    'Regla de oro: un lote de 5-10 cartas por iteración. Si algo se rompe, revierte ese lote completo en lugar de compensar con más cambios.';
  note.font = { size: 9, color: { argb: COLORS.muted } };
  note.alignment = { vertical: 'top', wrapText: true, indent: 1 };
  ws.getRow(83).height = 28;
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

function buildCsv(cards: readonly Card[]): string {
  const header = [
    'Rank',
    'ID',
    'Nombre',
    'Nombre completo',
    'Editorial',
    'Origen',
    'Alineación',
    'Grupo',
    'Rareza',
    'INT',
    'FUE',
    'VEL',
    'RES',
    'CBT',
    'POD',
    'Media',
    'Suma',
    'Máx',
    'Mín',
    'Rango',
    'Mejor',
    'Peor',
    'Percentil',
    'Z-score',
    'Estado',
    'Evaluación',
    'Decisión',
    'Prioridad',
    'Notas',
  ];
  const lines = [header.map(csvCell).join(';')];
  cards.forEach((card, index) => {
    const row = [
      index + 1,
      card.id,
      card.name,
      card.fullName,
      card.publisher,
      card.origin,
      card.alignmentLabel,
      card.group,
      card.rarity,
      card.stats.intelligence,
      card.stats.strength,
      card.stats.speed,
      card.stats.durability,
      card.stats.combat,
      card.power,
      card.rating,
      card.sum,
      card.max,
      card.min,
      card.spread,
      card.best,
      card.worst,
      card.percentile.toFixed(1),
      card.z.toFixed(2),
      card.status,
      '',
      '',
      '',
      '',
    ];
    lines.push(row.map(csvCell).join(';'));
  });
  // BOM para que Excel abra los acentos correctamente.
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const heroes = await fetchCatalog();
  const cards = buildCards(heroes);
  const previous = await readPreviousWorkbook();

  await mkdir(BALANCE_DIR, { recursive: true });

  const workbook = new Workbook();
  workbook.creator = 'Hero Card Game · balance:export';
  workbook.created = new Date();
  workbook.modified = new Date();
  workbook.calcProperties.fullCalcOnLoad = true;

  buildInstructions(workbook);
  const dataLastRow = buildDataSheet(workbook, cards);
  buildCardsSheet(workbook, cards, previous?.edits);
  buildSummarySheet(workbook, cards);
  buildFormationsSheet(workbook, cards);
  buildDecksSheet(workbook, cards, dataLastRow);
  buildSimulationsSheet(workbook, previous?.simulations);
  buildChangesSheet(workbook, previous?.changes);

  await workbook.xlsx.writeFile(XLSX_PATH);
  await writeFile(CSV_PATH, buildCsv(cards), 'utf8');

  const groups = new Set(cards.map((card) => card.group));
  console.log(`Cartas analizadas: ${cards.length}`);
  console.log(`Grupos de formación: ${groups.size}`);
  console.log(`Media del catálogo: ${mean(cards.map((card) => card.rating)).toFixed(2)}`);
  console.log(`SSR: ${cards.filter((card) => card.rarity === 'SSR').length}`);
  console.log(`Outliers |z| >= 2: ${cards.filter((card) => Math.abs(card.z) >= 2).length}`);
  console.log(`Libro: ${XLSX_PATH}`);
  console.log(`CSV:   ${CSV_PATH}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
