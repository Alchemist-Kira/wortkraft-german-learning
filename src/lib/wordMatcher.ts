import { COMPOUND_PARTS } from '../data/compounds';
import { WORDS } from '../data/words';
import type { CompoundPart, WordEntry } from '../types/vocab';
import type { LocalVocabMatch } from '../types/youtube';

const EDGE_PUNCT_REGEX =
  /^[\s"'„“”‚‘’«»‹›()[\]{}.,!?;:…–—-]+|[\s"'„“”‚‘’«»‹›()[\]{}.,!?;:…–—-]+$/g;

const INSEPARABLE_PREFIXES = [
  'be',
  'emp',
  'ent',
  'er',
  'ge',
  'miss',
  'ver',
  'zer',
];

const IRREGULAR_VERB_FORMS: Record<string, string[]> = {
  sein: ['bin', 'bist', 'ist', 'sind', 'seid', 'war', 'warst', 'waren', 'wart', 'gewesen', 'sei', 'wäre', 'wären'],
  haben: ['habe', 'hab', 'hast', 'hat', 'habt', 'hatte', 'hattest', 'hatten', 'hattet', 'gehabt', 'hätte', 'hätten'],
  werden: ['werde', 'wirst', 'wird', 'werdet', 'wurde', 'wurdest', 'wurden', 'wurdet', 'geworden', 'würde', 'würden'],
  können: ['kann', 'kannst', 'könnt', 'konnte', 'konntest', 'konnten', 'konntet', 'gekonnt', 'könnte', 'könnten'],
  müssen: ['muss', 'musst', 'müsst', 'musste', 'musstest', 'mussten', 'musstet', 'gemusst', 'müsste', 'müssten'],
  wollen: ['will', 'willst', 'wollt', 'wollte', 'wolltest', 'wollten', 'wolltet', 'gewollt'],
  sollen: ['soll', 'sollst', 'sollt', 'sollte', 'solltest', 'sollten', 'solltet', 'gesollt'],
  dürfen: ['darf', 'darfst', 'dürft', 'durfte', 'durftest', 'durften', 'durftet', 'gedurft', 'dürfte', 'dürften'],
  mögen: ['mag', 'magst', 'mögt', 'mochte', 'mochtest', 'mochten', 'mochtet', 'gemocht', 'möchte', 'möchtest', 'möchten', 'möchtet'],
  wissen: ['weiß', 'weisst', 'weißt', 'wisst', 'wusste', 'wusstest', 'wussten', 'wusstet', 'gewusst'],
  tun: ['tue', 'tust', 'tut', 'tat', 'tatst', 'taten', 'tatet', 'getan'],
  gehen: ['gehe', 'gehst', 'geht', 'ging', 'gingst', 'gingen', 'gingt', 'gegangen'],
  kommen: ['komme', 'kommst', 'kommt', 'kam', 'kamst', 'kamen', 'kamt', 'gekommen'],
  sehen: ['sehe', 'siehst', 'sieht', 'seht', 'sah', 'sahst', 'sahen', 'saht', 'gesehen'],
  sprechen: ['spreche', 'sprichst', 'spricht', 'sprecht', 'sprach', 'sprachst', 'sprachen', 'spracht', 'gesprochen'],
  essen: ['esse', 'isst', 'esst', 'aß', 'aßt', 'aßen', 'gegessen'],
  trinken: ['trinke', 'trinkst', 'trinkt', 'trank', 'trankst', 'tranken', 'getrunken'],
  lesen: ['lese', 'liest', 'lest', 'las', 'last', 'lasen', 'gelesen'],
  schreiben: ['schreibe', 'schreibst', 'schreibt', 'schrieb', 'schrieben', 'geschrieben'],
  schlafen: ['schlafe', 'schläfst', 'schläft', 'schlaft', 'schlief', 'schliefen', 'geschlafen'],
  fahren: ['fahre', 'fährst', 'fährt', 'fahrt', 'fuhr', 'fuhren', 'gefahren'],
  laufen: ['laufe', 'läufst', 'läuft', 'lauft', 'lief', 'liefen', 'gelaufen'],
  fliegen: ['fliege', 'fliegst', 'fliegt', 'flog', 'flogen', 'geflogen'],
  bleiben: ['bleibe', 'bleibst', 'bleibt', 'blieb', 'blieben', 'geblieben'],
  stehen: ['stehe', 'stehst', 'steht', 'stand', 'standen', 'gestanden'],
  verstehen: ['verstehe', 'verstehst', 'versteht', 'verstand', 'verstanden'],
  sitzen: ['sitze', 'sitzt', 'saß', 'saßen', 'gesessen'],
  liegen: ['liege', 'liegst', 'liegt', 'lag', 'lagen', 'gelegen'],
  nehmen: ['nehme', 'nimmst', 'nimmt', 'nehmt', 'nahm', 'nahmen', 'genommen'],
  geben: ['gebe', 'gibst', 'gibt', 'gebt', 'gab', 'gaben', 'gegeben'],
  finden: ['finde', 'findest', 'findet', 'fand', 'fanden', 'gefunden'],
  helfen: ['helfe', 'hilfst', 'hilft', 'helft', 'half', 'halfen', 'geholfen'],
  denken: ['denke', 'denkst', 'denkt', 'dachte', 'dachten', 'gedacht'],
  kennen: ['kenne', 'kennst', 'kennt', 'kannte', 'kannten', 'gekannt'],
  bringen: ['bringe', 'bringst', 'bringt', 'brachte', 'brachten', 'gebracht'],
  bekommen: ['bekomme', 'bekommst', 'bekommt', 'bekam', 'bekamen'],
  beginnen: ['beginne', 'beginnst', 'beginnt', 'begann', 'begannen', 'begonnen'],
  vergessen: ['vergesse', 'vergisst', 'vergesst', 'vergaß', 'vergaßen'],
  tragen: ['trage', 'trägst', 'trägt', 'tragt', 'trug', 'trugen', 'getragen'],
  waschen: ['wasche', 'wäschst', 'wäscht', 'wascht', 'wusch', 'wuschen', 'gewaschen'],
  schließen: ['schließe', 'schließt', 'schließt', 'schloss', 'schlossen', 'geschlossen'],
  singen: ['singe', 'singst', 'singt', 'sang', 'sangen', 'gesungen'],
  treffen: ['treffe', 'triffst', 'trifft', 'trefft', 'traf', 'trafen', 'getroffen'],
  verlieren: ['verliere', 'verlierst', 'verliert', 'verlor', 'verloren'],
  halten: ['halte', 'hältst', 'hält', 'haltet', 'hielt', 'hielten', 'gehalten'],
  lassen: ['lasse', 'lässt', 'lasst', 'ließ', 'ließen', 'gelassen'],
  heißen: ['heiße', 'heißt', 'hieß', 'hießen', 'geheißen'],
  rufen: ['rufe', 'rufst', 'ruft', 'rief', 'riefen', 'gerufen'],
  fallen: ['falle', 'fällst', 'fällt', 'fallt', 'fiel', 'fielen', 'gefallen'],
  schneiden: ['schneide', 'schneidest', 'schneidet', 'schnitt', 'schnitten', 'geschnitten'],
  backen: ['backe', 'bäckst', 'bäckt', 'backst', 'backt', 'buk', 'gebacken'],
  einladen: ['lade', 'lädst', 'lädt', 'lud', 'eingeladen'],
  aufstehen: ['stehe', 'aufgestanden'],
  fernsehen: ['siehst', 'sieht', 'ferngesehen'],
  anrufen: ['angerufen'],
  aufhören: ['aufgehört'],
  aufräumen: ['aufgeräumt'],
  anziehen: ['angezogen'],
  mitbringen: ['mitgebracht'],
};

const SEPARABLE_PREFIXES = [
  'zurück',
  'zusammen',
  'auf',
  'aus',
  'ein',
  'mit',
  'vor',
  'an',
  'ab',
  'be',
  'fern',
  'los',
  'weg',
];

function stripEdgePunctuation(raw: string): string {
  return raw.replace(EDGE_PUNCT_REGEX, '');
}

function addToMap<K>(map: Map<K, WordEntry[]>, key: K, entry: WordEntry): void {
  const list = map.get(key);
  if (list) {
    if (!list.includes(entry)) {
      list.push(entry);
    }
  } else {
    map.set(key, [entry]);
  }
}

function isInseparableVerb(infinitiveLower: string): boolean {
  if (infinitiveLower.endsWith('ieren')) return true;
  return INSEPARABLE_PREFIXES.some(
    (prefix) =>
      infinitiveLower.startsWith(prefix) &&
      infinitiveLower.length > prefix.length + 2,
  );
}

function generateRegularVerbForms(infinitiveLower: string): string[] {
  const forms: string[] = [];
  if (infinitiveLower.includes(' ')) return forms;

  let stem = '';
  if (infinitiveLower.endsWith('en')) {
    stem = infinitiveLower.slice(0, -2);
  } else if (
    infinitiveLower.endsWith('eln') ||
    infinitiveLower.endsWith('ern')
  ) {
    stem = infinitiveLower.slice(0, -1);
  } else {
    return forms;
  }

  if (stem.length < 2) return forms;

  const needsE = /(?:d|t|chn|ffn|gn|tm)$/.test(stem);
  const sibilantEnd = /(?:s|ß|z|x|tz)$/.test(stem);

  forms.push(`${stem}e`);
  forms.push(sibilantEnd ? `${stem}t` : needsE ? `${stem}est` : `${stem}st`);
  forms.push(needsE ? `${stem}et` : `${stem}t`);

  // Präteritum weak
  const preteriteStem = needsE ? `${stem}ete` : `${stem}te`;
  forms.push(preteriteStem, `${preteriteStem}st`, `${preteriteStem}n`, `${preteriteStem}t`);

  // Partizip II weak
  let separablePrefix = '';
  let baseInf = infinitiveLower;
  let baseStem = stem;
  for (const pref of SEPARABLE_PREFIXES) {
    if (
      pref !== 'be' &&
      infinitiveLower.startsWith(pref) &&
      infinitiveLower.length > pref.length + 3
    ) {
      separablePrefix = pref;
      baseInf = infinitiveLower.slice(pref.length);
      baseStem = baseInf.endsWith('en') ? baseInf.slice(0, -2) : baseInf.slice(0, -1);
      break;
    }
  }

  if (separablePrefix && baseStem.length >= 2) {
    const baseNeedsE = /(?:d|t|chn|ffn|gn|tm)$/.test(baseStem);
    forms.push(
      `${separablePrefix}ge${baseStem}${baseNeedsE ? 'et' : 't'}`,
    );
  } else if (!isInseparableVerb(infinitiveLower)) {
    forms.push(`ge${stem}${needsE ? 'et' : 't'}`);
  } else {
    forms.push(`${stem}${needsE ? 'et' : 't'}`);
  }

  return forms;
}

function generateNounInflections(entry: WordEntry): string[] {
  const forms: string[] = [];
  const lower = entry.german.toLowerCase();
  if (!lower || lower.includes(' ')) return forms;

  // Genitive / dative singular
  if (!lower.endsWith('s') && !lower.endsWith('ß')) {
    forms.push(`${lower}s`, `${lower}es`);
  } else {
    forms.push(`${lower}es`);
  }
  forms.push(`${lower}e`, `${lower}n`, `${lower}en`);

  // Dative plural (e.g. Kinder -> Kindern, Tage -> Tagen)
  if (entry.plural) {
    const pluralLower = entry.plural.toLowerCase();
    if (!pluralLower.endsWith('n') && !pluralLower.endsWith('s')) {
      forms.push(`${pluralLower}n`);
    }
  }

  return forms;
}

function generateAdjectiveOrPronounInflections(entry: WordEntry): string[] {
  const forms: string[] = [];
  const lower = entry.german.toLowerCase();
  if (!lower || lower.includes(' ')) return forms;

  const base = lower.endsWith('e') ? lower.slice(0, -1) : lower;
  if (base.length < 2) return forms;

  forms.push(`${base}e`, `${base}en`, `${base}er`, `${base}es`, `${base}em`);
  if (entry.pos === 'adj') {
    forms.push(`${base}ste`, `${base}sten`, `${base}ster`, `${base}stes`);
  }

  return forms;
}

// Build static indices once from WORDS + COMPOUND_PARTS
const exactMap = new Map<string, WordEntry[]>();
const lowerMap = new Map<string, WordEntry[]>();
const pluralExactMap = new Map<string, WordEntry[]>();
const pluralLowerMap = new Map<string, WordEntry[]>();
const stemLowerMap = new Map<string, WordEntry[]>();
const ssFallbackMap = new Map<string, WordEntry[]>();
const compoundLowerMap = new Map<string, CompoundPart[]>();

for (const [key, parts] of Object.entries(COMPOUND_PARTS)) {
  compoundLowerMap.set(key.toLowerCase(), parts);
}

for (const entry of WORDS) {
  addToMap(exactMap, entry.german, entry);
  addToMap(lowerMap, entry.german.toLowerCase(), entry);

  if (entry.german.includes('ß')) {
    addToMap(ssFallbackMap, entry.german.replace(/ß/g, 'ss').toLowerCase(), entry);
  }

  if (entry.plural) {
    addToMap(pluralExactMap, entry.plural, entry);
    addToMap(pluralLowerMap, entry.plural.toLowerCase(), entry);
    if (entry.plural.includes('ß')) {
      addToMap(
        ssFallbackMap,
        entry.plural.replace(/ß/g, 'ss').toLowerCase(),
        entry,
      );
    }
  }

  const lower = entry.german.toLowerCase();
  if (entry.pos === 'verb') {
    for (const form of generateRegularVerbForms(lower)) {
      addToMap(stemLowerMap, form, entry);
    }
    const irregular = IRREGULAR_VERB_FORMS[lower];
    if (irregular) {
      for (const form of irregular) {
        addToMap(stemLowerMap, form, entry);
      }
    }
  } else if (entry.pos === 'noun') {
    for (const form of generateNounInflections(entry)) {
      addToMap(stemLowerMap, form, entry);
    }
  } else if (entry.pos === 'adj' || entry.pos === 'pronoun') {
    for (const form of generateAdjectiveOrPronounInflections(entry)) {
      addToMap(stemLowerMap, form, entry);
    }
  }
}

function getCompoundPartsFor(
  token: string,
  entry: WordEntry,
): CompoundPart[] | undefined {
  return (
    COMPOUND_PARTS[entry.german] ??
    COMPOUND_PARTS[token] ??
    compoundLowerMap.get(entry.german.toLowerCase()) ??
    compoundLowerMap.get(token.toLowerCase())
  );
}

function toLocalVocabMatch(
  entry: WordEntry,
  matchedBy: LocalVocabMatch['matchedBy'],
  token: string,
): LocalVocabMatch {
  const compoundParts = getCompoundPartsFor(token, entry);
  return {
    wordId: entry.id,
    german: entry.german,
    ...(entry.article ? { article: entry.article } : {}),
    ...(entry.plural ? { plural: entry.plural } : {}),
    english: entry.english,
    ipa: entry.ipa,
    phonetic: entry.phonetic,
    pos: entry.pos,
    level: entry.level,
    exampleDe: entry.exampleDe,
    exampleEn: entry.exampleEn,
    matchedBy,
    ...(compoundParts ? { compoundParts } : {}),
  };
}

/**
 * Returns ranked local ESZETT dictionary matches for a German word token.
 * Exact-case matches always rank strictly ahead of case-insensitive matches
 * so German case homographs (e.g., "sie" vs "Sie", "morgen" vs "Morgen")
 * are resolved accurately.
 */
export function findLocalVocabMatches(rawWord: string): LocalVocabMatch[] {
  const cleaned = stripEdgePunctuation(rawWord.trim());
  if (!cleaned) return [];

  const lower = cleaned.toLowerCase();
  const seenIds = new Set<number>();
  const results: LocalVocabMatch[] = [];

  const pushBucket = (
    entries: WordEntry[] | undefined,
    matchedBy: LocalVocabMatch['matchedBy'],
  ) => {
    if (!entries) return;
    for (const entry of entries) {
      if (seenIds.has(entry.id)) continue;
      seenIds.add(entry.id);
      results.push(toLocalVocabMatch(entry, matchedBy, cleaned));
    }
  };

  // Tier 1: Exact case matches
  pushBucket(exactMap.get(cleaned), 'exact');
  pushBucket(pluralExactMap.get(cleaned), 'plural');

  // Tier 2: Case-insensitive exact & plural matches
  pushBucket(lowerMap.get(lower), 'exact');
  pushBucket(pluralLowerMap.get(lower), 'plural');

  // Tier 3: Conservative inflections verified against WORDS
  pushBucket(stemLowerMap.get(lower), 'stem');

  // Tier 4: Swiss/ASR ss <-> ß fallback
  if (lower.includes('ss')) {
    pushBucket(ssFallbackMap.get(lower), 'exact');
  }

  return results;
}

/**
 * Finds the best local ESZETT dictionary match for a German token,
 * or null if the token is not present in the local vocabulary deck.
 */
export function findLocalVocabMatch(rawWord: string): LocalVocabMatch | null {
  const matches = findLocalVocabMatches(rawWord);
  return matches.length > 0 ? matches[0] : null;
}

/**
 * Normalizes a German token for dictionary/cache keys (strips edge punctuation).
 */
export function normalizeGermanToken(rawWord: string): string {
  return stripEdgePunctuation(rawWord.trim());
}
