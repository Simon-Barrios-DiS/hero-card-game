/**
 * Tipos temáticos de carta.
 *
 * No salen de los stats: son una capa de identidad pensada para el juego
 * (estilo Pokémon). Cada carta tiene un tipo y la tabla de ventajas vive en
 * `src/game/typeChart.ts`.
 *
 * La asignación es, en este orden:
 *  1. Mapa manual para las cartas icónicas (las que más se juegan y las que
 *     tienen habilidad).
 *  2. Heurística por nombre / ocupación / grupo / alias.
 *  3. `humano` por defecto.
 *
 * El mapa se indexa por ID de héroe, igual que `heroAbilities.ts`, para no
 * migrar la base de datos ni añadir campos a `Hero`.
 */
import type { Hero } from '../game/types';

export const HERO_TYPE_IDS = [
  'cosmico',
  'divino',
  'magico',
  'tecnologia',
  'humano',
  'mutante',
] as const;

export type HeroType = (typeof HERO_TYPE_IDS)[number];

export interface HeroTypeDefinition {
  id: HeroType;
  name: string;
  short: string;
  description: string;
  color: string;
}

export const HERO_TYPE_DEFINITIONS: Record<HeroType, HeroTypeDefinition> = {
  cosmico: {
    id: 'cosmico',
    name: 'Cósmico',
    short: 'COS',
    description: 'Entidades cósmicas, espacio y poder de escala universal.',
    color: '#8B5CF6',
  },
  divino: {
    id: 'divino',
    name: 'Divino',
    short: 'DIV',
    description: 'Dioses, semidioses, campeones divinos y seres solares.',
    color: '#F6C453',
  },
  magico: {
    id: 'magico',
    name: 'Mágico',
    short: 'MAG',
    description: 'Magia, ocultismo, demonios y energía sobrenatural.',
    color: '#E879F9',
  },
  tecnologia: {
    id: 'tecnologia',
    name: 'Tecnología',
    short: 'TEC',
    description: 'Máquinas, cyborgs, armaduras y ciencia aplicada.',
    color: '#38BDF8',
  },
  humano: {
    id: 'humano',
    name: 'Humano',
    short: 'HUM',
    description: 'Humanos excepcionales: habilidad, entrenamiento y determinación.',
    color: '#F97316',
  },
  mutante: {
    id: 'mutante',
    name: 'Mutante',
    short: 'MUT',
    description: 'Mutantes, metahumanos y seres alterados genéticamente.',
    color: '#22C55E',
  },
};

export const DEFAULT_HERO_TYPE: HeroType = 'humano';

function group(ids: Record<HeroType, number[]>): Readonly<Record<number, HeroType>> {
  const map: Record<number, HeroType> = {};
  for (const type of HERO_TYPE_IDS) {
    for (const id of ids[type]) map[id] = type;
  }
  return map;
}

/**
 * Cartas icónicas, agrupadas por tipo.
 *
 * Es deliberadamente editable: si una carta no encaja, muévela de lista.
 * El resto del catálogo se resuelve con la heurística de abajo.
 */
export const HERO_TYPES = group({
  cosmico: [
    80, // Beyonder
    426, // Man of Miracles
    503, // One-Above-All
    517, // Phoenix
    150, // Captain Atom
    459, // Mister Mxyzptlk
    273, // Galactus
    496, // Nova
    497, // Nova
    655, // Thanos
    32, // Anti-Monitor
    410, // Living Tribunal
    425, // Magus
    5, // Abraxas
    252, // Fallen One II
    631, // Stardust
    583, // Sentry
    709, // Watcher
    233, // Dr Manhattan
    157, // Captain Marvel (Binary)
    598, // Silver Surfer
    42, // Ardina
    235, // Ego
    12, // Air-Walker
    388, // Kilowog
    601, // Sinestro
    29, // Annihilus
    306, // Hal Jordan
    265, // Flash II (Black Racer)
    285, // Gladiator
    305, // Guy Gardner
    397, // Kyle Rayner
    360, // Jessica Cruz
    600, // Simon Baz
    3, // Abin Sur
    632, // Starfire
    633, // Stargirl
    256, // Fin Fang Foom
    14, // Alan Scott
    18, // Alien
    533, // Q
  ],
  divino: [
    524, // Power Girl
    643, // Supergirl
    338, // Hyperion
    613, // Spectre
    686, // Vegeta
    644, // Superman
    659, // Thor
    95, // Black Adam
    156, // Captain Marvel (Shazam)
    642, // Superboy-Prime
    38, // Aquaman
    278, // General Zod
    637, // Steppenwolf
    81, // Big Barda
    204, // Darkseid
    289, // Goku
    641, // Superboy
    93, // Bizarro
    325, // Hercules
    720, // Wonder Woman
    498, // Odin
    660, // Thor Girl
    43, // Ares
    49, // Atlas (DC)
    253, // Faora
    594, // Sif
    664, // Thunderstrike
    218, // Destroyer
    308, // Hancock
    79, // Beta Ray Bill
    506, // Osiris
    151, // Captain Britain
    160, // Captain Planet
    120, // Bloodaxe
    321, // Hela
    444, // Mera
    396, // Krypto
    439, // Maxima
    158, // Captain Marvel II
    436, // Match
    679, // Ultragirl
    348, // Isis
    315, // Hawkgirl
    37, // Aqualad
    607, // Snowbird
    470, // Moon Knight
    602, // Siren (Hila, hermana gemela de Mera)
    288, // Gog (viejo dios de DC, hermano de Magog)
  ],
  magico: [
    174, // Cheetah III
    232, // Dormammu
    167, // Century
    574, // Sauron (Tolkien)
    612, // Spawn
    645, // Swamp Thing
    414, // Loki
    443, // Mephisto
    485, // Naruto Uzumaki
    374, // Juggernaut
    428, // Man-Thing
    212, // Deadman
    542, // Raven
    226, // Doctor Strange
    579, // Scarlet Witch
    246, // Etrigan
    322, // Hellboy
    109, // Blackout
    418, // Luke Skywalker
    729, // Yoda
    472, // Morlun
    398, // Kylo Ren
    609, // Solomon Grundy
    667, // Tigra
    310, // Harry Potter
    555, // Rey
    345, // Iron Fist
    323, // Hellcat
  ],
  tecnologia: [
    195, // Cyborg Superman
    136, // Brainiac
    20, // Amazo
    346, // Iron Man
    697, // Vision
    703, // War Machine
    680, // Ultron
    635, // Steel
    379, // Kang
    435, // Master Chief
    651, // T-850
    222, // Doctor Doom
    652, // T-X
    649, // T-1000
    463, // MODOK
    30, // Ant-Man
    275, // Gamora
    705, // Warlock
    194, // Cyborg
    405, // Lex Luthor
    445, // Metallo
    347, // Iron Monger
    225, // Doctor Octopus
    299, // Green Goblin
    421, // Mach-IV
    400, // Lady Deathstrike
    342, // Indigo
    430, // Mandarin
    471, // Moonstone
    105, // Black Manta
    177, // Citizen Steel
    693, // Vindicator
    526, // Predator
    551, // Red Tornado
    215, // Deathlok
    487, // Nebula
    78, // Ben 10
    152, // Captain Cold
    320, // Heat Wave
    726, // Yellowjacket
    118, // Blizzard II
    87, // Bionic Woman
    53, // Atom II
    457, // Mister Freeze
    392, // Klaw
    202, // Darkhawk
    210, // Data
    591, // Shocker
    708, // Wasp
  ],
  humano: [
    502, // One Punch Man
    216, // Deathstroke
    70, // Batman
    69, // Batman
    71, // Batman II (Nightwing)
    63, // Batgirl
    60, // Bane
    176, // Chuck Norris
    538, // Ra's Al Ghul
    558, // Riddler
    550, // Red Skull
    357, // Jean-Luc Picard
    353, // James T. Kirk
    149, // Captain America
    106, // Black Panther
    373, // Judge Dredd
    508, // Ozymandias
    309, // Harley Quinn
    355, // Jason Bourne
    72, // Battlestar
  ],
  mutante: [
    230, // Doomsday
    332, // Hulk
    432, // Martian Manhunter
    690, // Venompool
    35, // Apocalypse
    96, // Black Bolt
    589, // She-Hulk
    620, // Spider-Man
    4, // Abomination
    34, // Anti-Venom
    724, // X-Man
    162, // Carnage
    481, // Namor
    504, // Onslaught
    687, // Venom
    213, // Deadpool
    247, // Evil Deadpool
    423, // Magneto
    185, // Colossus
    658, // Thing
    672, // Toxin
    717, // Wolverine
    460, // Mister Sinister
    547, // Red Hulk
    575, // Savage Dragon
    671, // Toxin
    723, // X-23
    23, // Angel
    75, // Beast
    221, // Doc Samson
    336, // Hybrid
    455, // Miss Martian
    595, // Silk
    619, // Spider-Gwen
    11, // Agent Zero
    231, // Doppelganger
    570, // Sabretooth
    527, // Professor X
    401, // Leader
    178, // Claire Bennet
    475, // Mr Immortal
    419, // Luna
    384, // Kid Flash
    209, // Dash
    196, // Cyclops
    719, // Wonder Man
    413, // Lobo
    269, // Franklin Richards
    536, // Quicksilver
    339, // Iceman
    241, // Emma Frost
    145, // Cable
    148, // Cannonball
    335, // Husk
    707, // Warpath
    588, // Shatterstar
    582, // Sebastian Shaw
    433, // Marvel Girl
    623, // Spider-Woman
    618, // Spider-Girl
    577, // Scarlet Spider
    578, // Scarlet Spider II
    581, // Scorpion
    689, // Venom III
    688, // Venom II
    294, // Gorilla Grodd
    284, // Giganta
    390, // King Shark
    236, // Elastigirl
    57, // Azazel
    56, // Aurora
    271, // Frenzy
    416, // Luke Cage
    572, // Sandman
    584, // Shadow King
    590, // She-Thing
    6, // Absorbing Man
    48, // Atlas (Goliath)
    484, // Namorita
    303, // Groot
    28, // Animal Man
    2, // Abe Sapien
    39, // Arachne
    45, // Armor
    119, // Blob
    605, // Skaar
    677, // Triton
    228, // Donatello
    404, // Leonardo
    287, // Godzilla
    389, // King Kong
    15, // Alex Mercer
    350, // Jack of Hearts
    476, // Mr Incredible
    429, // Man-Wolf
    483, // Namora
    528, // Professor Zoom
    351, // Jack-Jack
    361, // Jessica Jones
    543, // Ray
    666, // Tiger Shark
    135, // Box IV
    259, // Firestar
    296, // Gravity
    114, // Bling!
    206, // Darkstar
    220, // DL Hawkins
    371, // Jolt
    376, // Justice
    522, // Poison Ivy
    337, // Hydro-Man
    408, // Lightning Lord
    437, // Matt Parkman
    521, // Plastique
    592, // Shriek
    647, // Sylar
    636, // Stephanie Powell
    387, // Killer Frost
    692, // Vibe
    696, // Violet Parr
    257, // Firebird
    531, // Purple Man
    539, // Rachel Pirzad
    440, // Maya Herrera
    488, // Negasonic Teenage Warhead
    493, // Nina Theroux
    277, // Gary Bell
    200, // Daphne Powell
    365, // JJ Powell
    147, // Cameron Hicks
    239, // Elle Bishop
    449, // Micah Sanders
    84, // Bill Harken
    97, // Black Canary
    240, // Elongated Man
    634, // Static
    180, // Cloak
    198, // Dagger
    7, // Adam Monroe
    492, // Niki Sanders
    103, // Black Lightning
    731, // Zoom
    139, // Brundlefly
    469, // Monica Dawson
    364, // Jim Powell
    665, // Thundra (Femizon modificada genéticamente)
  ],
});

export type HeroTypeSource = 'manual' | 'heuristic' | 'default' | 'random';

export interface HeroTypeInfo {
  type: HeroType;
  source: HeroTypeSource;
}

export type TypeAssignmentMode = 'thematic' | 'random';

export interface TypeAssignmentOptions {
  mode?: TypeAssignmentMode;
  /** Semilla de la asignación aleatoria. */
  seed?: number;
}

export type HeroTypeSubject = Pick<Hero, 'id' | 'name'> &
  Partial<Pick<Hero, 'fullName' | 'occupation' | 'groupAffiliation' | 'aliases'>>;

interface TypeKeywordRule {
  type: HeroType;
  pattern: RegExp;
}

/**
 * Pistas de contexto: ocupación, grupo y alias.
 *
 * Se evalúan antes que las pistas de nombre porque una pertenencia explícita
 * («X-Men», «Inhumans», «New Gods») identifica mejor que un alias suelto.
 * Son frases específicas a propósito: el contexto menciona a otros personajes
 * («Lex Luthor», «Green Lantern») y las palabras genéricas dan falsos positivos.
 */
const CONTEXT_KEYWORDS: readonly TypeKeywordRule[] = [
  {
    type: 'mutante',
    pattern:
      /\b(?:x-men|x-force|x-factor|generation x|new mutants|brotherhood of (?:evil )?mutants|marauders|acolytes|morlocks|inhumans?|weapon x|hellfire club|fallen angels|x-corporation|x-statix|mutant|mutants|metahuman|mutate|hulk family)\b/i,
  },
  {
    type: 'cosmico',
    pattern:
      /\b(?:green lantern corps|nova corps|guardians of the galaxy|herald of galactus|celestial|eternals?|cosmic being|starjammers)\b/i,
  },
  {
    type: 'divino',
    pattern:
      /\b(?:asgardians?|olympians?|amazons?|amazonian|themyscira|new gods?|atlantean|pantheon|goddess)\b/i,
  },
  {
    type: 'magico',
    pattern:
      /\b(?:vampire|vampiric|undead|zombie|demonic|infernal|occult|mystic|sorcer(?:er|ess)|slayer|necromancy|witchcraft|hellspawn)\b/i,
  },
  {
    type: 'tecnologia',
    pattern:
      /\b(?:robot|android|cyborg|artificial intelligence|ai|power(?:ed)? armor|armor suit|supercomputer|nanotech|neural interface)\b/i,
  },
];

/**
 * Pistas de nombre. Solo miran `name` y `fullName`: son listas de personajes
 * icónicos y comodines temáticos, no vocabulario de ocupación.
 * Las palabras cortas van con `\b` para no marcar media palabra.
 */
const NAME_KEYWORDS: readonly TypeKeywordRule[] = [
  {
    type: 'cosmico',
    pattern:
      /\b(?:cosmic|cosmos|galactus|silver surfer|phoenix|eternity|infinity|celestial|herald|quasar|star-?lord|stardust|air-?walker|beyonder|living tribunal|watcher|anti-?monitor|thanos|annihilus|ego|abraxas|dr\.?\s*manhattan|doctor manhattan|captain atom|sentry|gladiator|starfire|nova|green lantern|black racer|star ?girl|star ?man|firelord)\b/i,
  },
  {
    type: 'divino',
    pattern:
      /\b(?:gods?|goddess|angels?|divine|heaven|holy|olympus|asgard|thor|odin|zeus|apollo|hercules|ares|athena|artemis|spectre|krypton|superman|supergirl|superboy|power girl|shazam|black adam|captain marvel|wonder woman|aquaman|mera|valkyrie|sif|hela|hancock|captain planet|captain britain|beta ray bill|thunderstrike|bloodaxe|destroyer|isis|osiris|goku|vegeta|saiyan|new gods?|hawkgirl|ultragirl|match|ymir)\b/i,
  },
  {
    type: 'magico',
    pattern:
      /\b(?:magic|magician|sorcerer|sorceress|witch|wizard|mage|warlock|demon|devil|hell|inferno|necromancer|druid|shaman|spirit|ghost|phantom|curse|spawn|mephisto|dormammu|loki|enchantress|constantine|zatanna|doctor fate|etrigan|man-?thing|swamp thing|deadman|raven|sauron|juggernaut|chakra|ninja|jedi|sith|darth|yoda|luke skywalker|naruto|hellboy|cheetah|scarlet witch|doctor strange|shadow king|blackout|demogoblin|morbius)\b/i,
  },
  {
    type: 'tecnologia',
    pattern:
      /\b(?:robot|cyborg|android|machine|mech|tech|iron man|war machine|ultron|brainiac|amazo|vision|kang|lex luthor|metallo|steel|iron monger|doctor octopus|octopus|master chief|terminator|t-\d+|predator|doctor doom|green goblin|hobgoblin|sinestro|hal jordan|kyle rayner|guy gardner|john stewart|kilowog|abin sur|jessica cruz|simon baz|vindicator|citizen steel|mach-iv|forge|blue beetle|booster gold|modok|ant-?man|gamora|warlock|transformer|optimus prime|megatron|robocop|mandarin|moonstone|indigo|red tornado|living brain)\b/i,
  },
  {
    type: 'mutante',
    pattern:
      /\b(?:mutant|mutate|x-men|xavier|magneto|wolverine|cyclops|jean grey|marvel girl|beast|iceman|colossus|rogue|gambit|jubilee|nightcrawler|shadowcat|kitty pryde|emma frost|sabretooth|deadpool|domino|cable|x-23|namor|black bolt|inhuman|martian|miss martian|flash|kid flash|impulse|dash|quicksilver|gorilla grodd|animal man|beast boy|doomsday|bizarro|clone|savage dragon|king kong|godzilla|maxima|lobo|venom|scarlet spider|toxin|anti-?venom|arachne|giganta|king shark|hulk|she-?hulk|abomination|spider|symbiote|carnage|apocalypse|mister sinister|juggernaut|blob|donatello|leonardo|michelangelo|raphael|splinter|tmnt|elastigirl|mr\.?\s*fantastic|mister fantastic|human torch|invisible woman|franklin richards|firestorm|vixen|bumblebee|luke cage|absorbing man|she-thing|namorita|sandman|rhino|lizard|killer croc|man-?bat|sasquatch|electro|molten man|plastic man|swarm)\b/i,
  },
];

function joinFields(parts: (string | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

/** Nombre y nombre completo: pistas de personaje. */
function nameText(hero: HeroTypeSubject): string {
  return joinFields([hero.name, hero.fullName]);
}

/** Ocupación, grupo y alias: pistas de pertenencia y origen. */
function contextText(hero: HeroTypeSubject): string {
  return joinFields([hero.occupation, hero.groupAffiliation, ...(hero.aliases ?? [])]);
}

function classify(hero: HeroTypeSubject): HeroTypeInfo {
  const context = contextText(hero);
  for (const rule of CONTEXT_KEYWORDS) {
    if (rule.pattern.test(context)) return { type: rule.type, source: 'heuristic' };
  }

  const name = nameText(hero);
  for (const rule of NAME_KEYWORDS) {
    if (rule.pattern.test(name)) return { type: rule.type, source: 'heuristic' };
  }

  return { type: DEFAULT_HERO_TYPE, source: 'default' };
}

function hashType(heroId: number, seed: number): HeroType {
  let value = Math.imul(heroId ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  value ^= Math.imul(seed + 0x165667b1, 0xc2b2ae35) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d) >>> 0;
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b) >>> 0;
  value ^= value >>> 16;
  return HERO_TYPE_IDS[(value >>> 0) % HERO_TYPE_IDS.length];
}

const heuristicCache = new Map<string, HeroTypeInfo>();
const randomCache = new Map<string, HeroTypeInfo>();

/**
 * Clave de caché del modo temático. Incluye el texto clasificable para que una
 * llamada con solo el nombre y otra con la ficha completa no compartan
 * resultado. El mapa manual no se cachea: es una búsqueda directa.
 */
function heuristicKey(heroId: number, text: string): string {
  return `${heroId}\u0000${text}`;
}

/** Vacía las cachés de tipos. Útil para scripts que comparan asignaciones. */
export function clearHeroTypeCache(): void {
  heuristicCache.clear();
  randomCache.clear();
}

/**
 * Tipo de una carta y de dónde salió. En modo `random` se ignora el mapa y se
 * reparte de forma determinista con la semilla: sirve de control en el A/B.
 */
export function heroTypeInfo(
  hero: HeroTypeSubject,
  options?: TypeAssignmentOptions,
): HeroTypeInfo {
  if (options?.mode === 'random') {
    const seed = options.seed ?? 0;
    const key = `${seed}:${hero.id}`;
    const cached = randomCache.get(key);
    if (cached) return cached;
    const info: HeroTypeInfo = { type: hashType(hero.id, seed), source: 'random' };
    randomCache.set(key, info);
    return info;
  }

  const manual = HERO_TYPES[hero.id];
  if (manual) return { type: manual, source: 'manual' };

  const key = heuristicKey(hero.id, `${nameText(hero)}\u0001${contextText(hero)}`);
  const cached = heuristicCache.get(key);
  if (cached) return cached;

  const info = classify(hero);
  heuristicCache.set(key, info);
  return info;
}

export function typeOf(
  hero: HeroTypeSubject,
  options?: TypeAssignmentOptions,
): HeroType {
  return heroTypeInfo(hero, options).type;
}
