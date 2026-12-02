import { applyBalanceOverride } from '../../../src/data/balanceOverrides';
import type { HeroAppearanceJson, HeroStatsJson } from '../db/schema';
import type { heroes } from '../db/schema';

export interface Hero {
  id: number;
  name: string;
  fullName: string;
  publisher: string;
  alignment: string;
  imageUrl: string;
  stats: HeroStatsJson;
  firstAppearance: string;
  aliases: string[];
  occupation: string;
  base: string;
  groupAffiliation: string;
  appearance: HeroAppearanceJson;
}

export type HeroRow = typeof heroes.$inferSelect;

const IMAGE_CDN =
  'https://cdn.jsdelivr.net/gh/akabab/superhero-api@0.3.0/api/images/md';

type UnknownRecord = Record<string, unknown>;

const asRecord = (value: unknown): UnknownRecord =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : {};

const cleanString = (value: unknown, fallback = '—'): string => {
  if (typeof value !== 'string' && typeof value !== 'number') return fallback;
  const text = String(value).trim();
  if (!text || text === '-' || text === 'No alter egos found.') return fallback;
  return text;
};

const cleanOptional = (value: unknown): string => cleanString(value, '');

const cleanList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => cleanOptional(item))
    .filter((item) => item.length > 0)
    .slice(0, 8);
};

const toStat = (value: unknown): number => {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, Math.round(number)));
};

const normalizePublisher = (value: unknown): string => {
  const text = cleanOptional(value);
  if (/marvel/i.test(text)) return 'Marvel Comics';
  if (/\bdc\b/i.test(text)) return 'DC Comics';
  return text || 'Independiente';
};

const normalizeAlignment = (value: unknown): string => {
  const text = cleanOptional(value).toLowerCase();
  if (text.includes('good')) return 'good';
  if (text.includes('bad')) return 'bad';
  return 'neutral';
};

export const slugify = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

function joinMeasure(value: unknown): string {
  if (Array.isArray(value)) {
    const items = value
      .map((item) => cleanOptional(item))
      .filter(Boolean)
      .slice(0, 2);
    return items.length > 0 ? items.join(' / ') : '—';
  }
  return cleanString(value);
}

export function normalizeRemoteHero(rawValue: unknown): Hero | null {
  const raw = asRecord(rawValue);
  const id = Number(raw.id);
  const name = cleanOptional(raw.name);
  if (!Number.isInteger(id) || id <= 0 || !name) return null;

  const powerstats = asRecord(raw.powerstats);
  const biography = asRecord(raw.biography);
  const appearance = asRecord(raw.appearance);
  const work = asRecord(raw.work);
  const connections = asRecord(raw.connections);
  const images = asRecord(raw.images);
  const officialImage = asRecord(raw.image);

  const imageUrl =
    cleanOptional(images.md) ||
    cleanOptional(officialImage.url) ||
    `${IMAGE_CDN}/${id}-${slugify(name)}.jpg`;

  return applyBalanceOverride({
    id,
    name,
    fullName: cleanOptional(biography.fullName),
    publisher: normalizePublisher(biography.publisher),
    alignment: normalizeAlignment(biography.alignment),
    imageUrl,
    stats: {
      intelligence: toStat(powerstats.intelligence),
      strength: toStat(powerstats.strength),
      speed: toStat(powerstats.speed),
      durability: toStat(powerstats.durability),
      power: toStat(powerstats.power),
      combat: toStat(powerstats.combat),
    },
    firstAppearance: cleanString(biography.firstAppearance),
    aliases: cleanList(biography.aliases),
    occupation: cleanString(work.occupation),
    base: cleanString(work.base),
    groupAffiliation: cleanString(connections.groupAffiliation),
    appearance: {
      gender: cleanString(appearance.gender),
      race: cleanString(appearance.race),
      height: joinMeasure(appearance.height),
      weight: joinMeasure(appearance.weight),
      eyeColor: cleanString(appearance.eyeColor),
      hairColor: cleanString(appearance.hairColor),
    },
  });
}

export function heroRowToApi(row: HeroRow): Hero {
  return applyBalanceOverride({
    id: row.id,
    name: row.name,
    fullName: row.fullName,
    publisher: row.publisher,
    alignment: row.alignment,
    imageUrl: row.imageUrl,
    stats: row.stats,
    firstAppearance: row.firstAppearance,
    aliases: row.aliases,
    occupation: row.occupation,
    base: row.base,
    groupAffiliation: row.groupAffiliation,
    appearance: row.appearance,
  });
}
