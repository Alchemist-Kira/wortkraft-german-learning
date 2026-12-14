import { decodeHtmlEntities } from '../../src/lib/youtubeTiming.js';
import type {
  ApiErrorResponse,
  WordLookupResult,
  WordMeaningEntry,
} from '../../src/types/youtube';

const EDGE_PUNCT_REGEX =
  /^[\s"'„“”‚‘’«»‹›()[\]{}.,!?;:…–—-]+|[\s"'„“”‚‘’«»‹›()[\]{}.,!?;:…–—-]+$/g;

function normalizeGermanToken(raw: string): string {
  return raw.trim().replace(EDGE_PUNCT_REGEX, '').trim();
}

const MAX_CACHE_ENTRIES = 500;
const CACHE_TTL_MS = 30 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 6000;
const SERVER_USER_AGENT =
  'WortkraftGermanLearning/1.0 (https://github.com/Alchemist-Kira/wortkraft-german-learning)';

const MAX_WORD_LENGTH = 120;
const MAX_SENTENCE_LENGTH = 500;

export type LookupMode = 'word' | 'sentence';

export interface RemoteLookupOptions {
  includeUserAgent?: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export type WordLookupServiceResult =
  | { ok: true; status: 200; data: WordLookupResult }
  | { ok: false; status: 400 | 502; error: ApiErrorResponse };

interface WiktionaryDefinitionItem {
  definition?: string;
}

interface WiktionaryLanguageSection {
  partOfSpeech?: string;
  definitions?: WiktionaryDefinitionItem[];
}

interface WiktionaryResponseBody {
  de?: WiktionaryLanguageSection[];
}

interface MyMemoryResponseBody {
  responseStatus?: number;
  responseData?: {
    translatedText?: string;
  };
}

interface CacheRecord {
  result: WordLookupResult;
  expiresAt: number;
}

const lookupCache = new Map<string, CacheRecord>();

export function clearWordLookupCache(): void {
  lookupCache.clear();
}

function getCachedLookup(key: string, nowMs: number): WordLookupResult | null {
  const entry = lookupCache.get(key);
  if (!entry) return null;

  if (entry.expiresAt <= nowMs) {
    lookupCache.delete(key);
    return null;
  }

  lookupCache.delete(key);
  lookupCache.set(key, entry);
  return entry.result;
}

function setCachedLookup(key: string, result: WordLookupResult, nowMs: number): void {
  if (lookupCache.has(key)) {
    lookupCache.delete(key);
  } else if (lookupCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = lookupCache.keys().next().value;
    if (oldestKey !== undefined) {
      lookupCache.delete(oldestKey);
    }
  }

  lookupCache.set(key, {
    result,
    expiresAt: nowMs + CACHE_TTL_MS,
  });
}

/**
 * Strips <style> and <script> blocks BEFORE stripping remaining HTML tags
 * and decoding HTML entities. Output is always plain text.
 */
export function sanitizeWiktionaryHtml(html: string): string {
  if (!html) return '';
  let cleaned = html;
  let prev: string;
  do {
    prev = cleaned;
    cleaned = cleaned
      .replace(/<(?:[a-zA-Z][^<>]*<)*style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
      .replace(/<(?:[a-zA-Z][^<>]*<)*script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ');
  } while (cleaned !== prev);

  const withoutTags = cleaned.replace(/<[^>]+>/g, ' ');
  const decoded = decodeHtmlEntities(withoutTags);
  return decoded
    .replace(/\s+/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+([.,;:!?)\]])/g, '$1')
    .trim();
}

export function extractGermanWiktionaryEntries(
  body: WiktionaryResponseBody | null | undefined,
): WordMeaningEntry[] {
  if (!body || !Array.isArray(body.de)) return [];

  const entries: WordMeaningEntry[] = [];
  for (const section of body.de) {
    if (!section || !Array.isArray(section.definitions)) continue;
    const partOfSpeech = sanitizeWiktionaryHtml(section.partOfSpeech ?? '') || 'word';
    const defs: string[] = [];
    const seen = new Set<string>();

    for (const defItem of section.definitions) {
      if (!defItem || typeof defItem.definition !== 'string') continue;
      const cleaned = sanitizeWiktionaryHtml(defItem.definition);
      if (!cleaned || seen.has(cleaned)) continue;
      seen.add(cleaned);
      defs.push(cleaned);
      if (defs.length >= 4) break;
    }

    if (defs.length > 0) {
      entries.push({ partOfSpeech, definitions: defs });
    }
  }

  return entries;
}

const INFLECTION_STUB_REGEX =
  /^(?:(?:a|the)\s+)?(?:(?:past|present)\s+participle|plural|singular|inflection|comparative(?:\s+degree)?|superlative(?:\s+degree)?|(?:first|second|third)-person[^.;:]*|imperative[^.;:]*|simple\s+past[^.;:]*|preterite[^.;:]*|subjunctive[^.;:]*|indicative[^.;:]*|alternative\s+(?:spelling|form)|diminutive|genitive[^.;:]*|dative[^.;:]*|accusative[^.;:]*|nominative[^.;:]*)\s+of\s+([A-Za-z\u00C0-\u024F\u1E00-\u1EFF-]+)(?:\b|$)/i;

export function detectInflectionLemma(
  entries: WordMeaningEntry[],
  queriedWord: string,
): { lemma: string; note: string } | null {
  if (entries.length === 0) return null;

  const firstDef = entries[0]?.definitions[0];
  if (!firstDef) return null;

  const allDefsAreStubs = entries.every((entry) =>
    entry.definitions.every((def) => INFLECTION_STUB_REGEX.test(def)),
  );
  if (!allDefsAreStubs) return null;

  const match = INFLECTION_STUB_REGEX.exec(firstDef);
  const candidate = match?.[1]?.trim();
  if (!candidate) return null;
  if (candidate.toLowerCase() === queriedWord.toLowerCase()) return null;

  return {
    lemma: candidate,
    note: firstDef,
  };
}

function buildRequestHeaders(includeUserAgent: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (includeUserAgent) {
    headers['User-Agent'] = SERVER_USER_AGENT;
  }
  return headers;
}

function createCaseFallbackVariant(term: string): string | null {
  if (!term) return null;
  const first = term.charAt(0);
  const lowerFirst = first.toLowerCase();
  const upperFirst = first.toUpperCase();

  if (first === upperFirst && first !== lowerFirst) {
    return `${lowerFirst}${term.slice(1)}`;
  }
  if (first === lowerFirst && first !== upperFirst) {
    return `${upperFirst}${term.slice(1)}`;
  }
  return null;
}

async function fetchSingleWiktionaryTerm(
  term: string,
  options: RemoteLookupOptions,
): Promise<{ ok: true; entries: WordMeaningEntry[] } | { ok: false; notFound: boolean }> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? UPSTREAM_TIMEOUT_MS;
  const headers = buildRequestHeaders(Boolean(options.includeUserAgent));

  const tryFetch = async (
    candidate: string,
  ): Promise<{ ok: true; entries: WordMeaningEntry[] } | { ok: false; notFound: boolean }> => {
    const url = `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(candidate)}`;
    const res = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 404) {
      return { ok: false, notFound: true };
    }
    if (!res.ok) {
      return { ok: false, notFound: false };
    }

    const data = (await res.json()) as WiktionaryResponseBody;
    const entries = extractGermanWiktionaryEntries(data);
    if (entries.length === 0) {
      return { ok: false, notFound: true };
    }
    return { ok: true, entries };
  };

  const primary = await tryFetch(term);
  if (primary.ok || !primary.notFound) {
    return primary;
  }

  const alt = createCaseFallbackVariant(term);
  if (!alt || alt === term) {
    return primary;
  }

  return tryFetch(alt);
}

export async function fetchWiktionaryGerman(
  term: string,
  options: RemoteLookupOptions = {},
): Promise<{
  entries: WordMeaningEntry[];
  lemma?: string;
  inflectionNote?: string;
  hadUpstreamError: boolean;
}> {
  let primary:
    | { ok: true; entries: WordMeaningEntry[] }
    | { ok: false; notFound: boolean };
  try {
    primary = await fetchSingleWiktionaryTerm(term, options);
  } catch {
    return { entries: [], hadUpstreamError: true };
  }

  if (!primary.ok) {
    return { entries: [], hadUpstreamError: !primary.notFound };
  }

  const stub = detectInflectionLemma(primary.entries, term);
  if (!stub) {
    return { entries: primary.entries, hadUpstreamError: false };
  }

  // At most 1 follow-up lemma resolution
  try {
    const followUp = await fetchSingleWiktionaryTerm(stub.lemma, options);
    if (followUp.ok && followUp.entries.length > 0) {
      return {
        entries: followUp.entries,
        lemma: stub.lemma,
        inflectionNote: stub.note,
        hadUpstreamError: false,
      };
    }
  } catch {
    // Non-fatal: keep the inflection stub entry
  }

  return {
    entries: primary.entries,
    lemma: stub.lemma,
    inflectionNote: stub.note,
    hadUpstreamError: false,
  };
}

export async function fetchMyMemoryTranslation(
  query: string,
  options: RemoteLookupOptions = {},
): Promise<{ translation?: string; hadUpstreamError: boolean }> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? UPSTREAM_TIMEOUT_MS;
  const headers = buildRequestHeaders(Boolean(options.includeUserAgent));

  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(query)}&langpair=de|en`;
    const res = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      return { hadUpstreamError: true };
    }

    const body = (await res.json()) as MyMemoryResponseBody;
    const rawText = body?.responseData?.translatedText;
    if (typeof rawText !== 'string') {
      return { hadUpstreamError: false };
    }

    const decoded = sanitizeWiktionaryHtml(rawText);
    if (
      !decoded ||
      decoded.toUpperCase().includes('MYMEMORY WARNING') ||
      decoded.toUpperCase() === 'NO QUERY SPECIFIED'
    ) {
      return { hadUpstreamError: false };
    }

    return { translation: decoded, hadUpstreamError: false };
  } catch {
    return { hadUpstreamError: true };
  }
}

export function validateLookupQuery(
  rawQuery: string | null | undefined,
  rawMode: string | null | undefined,
):
  | { ok: true; query: string; cleanWord: string; mode: LookupMode }
  | { ok: false; error: ApiErrorResponse } {
  const modeInput = (rawMode ?? 'word').trim().toLowerCase();
  if (modeInput !== 'word' && modeInput !== 'sentence') {
    return {
      ok: false,
      error: {
        error: 'Invalid lookup mode. Expected "word" or "sentence".',
        code: 'INVALID_QUERY',
      },
    };
  }

  const trimmed = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (!trimmed) {
    return {
      ok: false,
      error: {
        error: 'Query parameter "word" is required.',
        code: 'INVALID_QUERY',
      },
    };
  }

  const maxLen = modeInput === 'sentence' ? MAX_SENTENCE_LENGTH : MAX_WORD_LENGTH;
  if (trimmed.length > maxLen) {
    return {
      ok: false,
      error: {
        error: `Query exceeds maximum length of ${maxLen} characters for ${modeInput} mode.`,
        code: 'INVALID_QUERY',
      },
    };
  }

  const cleanWord =
    modeInput === 'word' ? normalizeGermanToken(trimmed) : trimmed;
  if (!cleanWord) {
    return {
      ok: false,
      error: {
        error: 'Please select a valid German word to look up.',
        code: 'INVALID_QUERY',
      },
    };
  }

  return {
    ok: true,
    query: trimmed,
    cleanWord,
    mode: modeInput,
  };
}

/**
 * Performs remote dictionary + translation lookup (Wiktionary + MyMemory).
 * Reused by both server handler (with includeUserAgent: true) and browser
 * Tier 3 fallback (with includeUserAgent: false).
 */
export async function performRemoteWordLookup(
  query: string,
  cleanWord: string,
  mode: LookupMode,
  options: RemoteLookupOptions = {},
): Promise<{ ok: true; data: WordLookupResult } | { ok: false; error: ApiErrorResponse }> {
  if (mode === 'sentence') {
    const myMemory = await fetchMyMemoryTranslation(query, options);
    if (myMemory.hadUpstreamError && !myMemory.translation) {
      return {
        ok: false,
        error: {
          error: 'Translation service is temporarily unavailable.',
          code: 'LOOKUP_FAILED',
        },
      };
    }

    return {
      ok: true,
      data: {
        query,
        cleanWord,
        entries: [],
        ...(myMemory.translation ? { translation: myMemory.translation } : {}),
        source: myMemory.translation ? 'mymemory' : 'fallback',
      },
    };
  }

  const wikt = await fetchWiktionaryGerman(cleanWord, options);
  if (wikt.entries.length > 0) {
    return {
      ok: true,
      data: {
        query,
        cleanWord,
        ...(wikt.lemma ? { lemma: wikt.lemma } : {}),
        ...(wikt.inflectionNote ? { inflectionNote: wikt.inflectionNote } : {}),
        entries: wikt.entries,
        source: 'wiktionary',
      },
    };
  }

  const myMemory = await fetchMyMemoryTranslation(cleanWord, options);
  if (myMemory.translation) {
    return {
      ok: true,
      data: {
        query,
        cleanWord,
        entries: [],
        translation: myMemory.translation,
        source: 'mymemory',
      },
    };
  }

  if (wikt.hadUpstreamError || myMemory.hadUpstreamError) {
    return {
      ok: false,
      error: {
        error: 'Dictionary and translation services are temporarily unavailable.',
        code: 'LOOKUP_FAILED',
      },
    };
  }

  return {
    ok: true,
    data: {
      query,
      cleanWord,
      entries: [],
      source: 'fallback',
    },
  };
}

export async function handleWordLookupRequest(
  rawWord: string | null | undefined,
  rawMode: string | null | undefined = 'word',
  options: RemoteLookupOptions & { now?: () => number; bypassCache?: boolean } = {},
): Promise<WordLookupServiceResult> {
  const validated = validateLookupQuery(rawWord, rawMode);
  if (!validated.ok) {
    return {
      ok: false,
      status: 400,
      error: validated.error,
    };
  }

  const { query, cleanWord, mode } = validated;
  const cacheKey = `${mode}:${cleanWord}`;
  const nowFn = options.now ?? (() => Date.now());
  const nowMs = nowFn();

  if (!options.bypassCache) {
    const cached = getCachedLookup(cacheKey, nowMs);
    if (cached) {
      return {
        ok: true,
        status: 200,
        data: { ...cached, query },
      };
    }
  }

  const result = await performRemoteWordLookup(query, cleanWord, mode, {
    includeUserAgent: options.includeUserAgent ?? true,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
  });

  if (!result.ok) {
    return {
      ok: false,
      status: 502,
      error: result.error,
    };
  }

  if (result.data.entries.length > 0 || result.data.translation) {
    setCachedLookup(cacheKey, result.data, nowMs);
  }

  return {
    ok: true,
    status: 200,
    data: result.data,
  };
}
