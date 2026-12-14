import {
  performRemoteWordLookup,
  validateLookupQuery,
  type LookupMode,
} from '../../api/_lib/wordLookup';
import type {
  ApiErrorResponse,
  TranscriptPayload,
  WordLookupResult,
} from '../types/youtube';
import { findLocalVocabMatch } from './wordMatcher';
import { parseYouTubeUrl } from './youtubeUrl';

export const LOOKUP_CACHE_STORAGE_KEY = 'wortkraft_v1_lookup_cache';
export const MAX_CLIENT_LOOKUP_CACHE = 400;

export class YouTubeApiError extends Error {
  readonly code: ApiErrorResponse['code'];
  readonly status?: number;
  readonly availableLanguages?: string[];

  constructor(
    message: string,
    code: ApiErrorResponse['code'],
    options?: { status?: number; availableLanguages?: string[] },
  ) {
    super(message);
    this.name = 'YouTubeApiError';
    this.code = code;
    this.status = options?.status;
    this.availableLanguages = options?.availableLanguages;
  }
}

type CachedLookupEntry = Omit<WordLookupResult, 'localMatch'>;

interface StoredLookupRecord {
  key: string;
  data: CachedLookupEntry;
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

function readClientLookupCache(): StoredLookupRecord[] {
  const storage = getSafeLocalStorage();
  if (!storage) return [];

  try {
    const raw = storage.getItem(LOOKUP_CACHE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];

    return parsed.filter(
      (item): item is StoredLookupRecord =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as StoredLookupRecord).key === 'string' &&
        Boolean((item as StoredLookupRecord).data) &&
        typeof (item as StoredLookupRecord).data.cleanWord === 'string' &&
        Array.isArray((item as StoredLookupRecord).data.entries),
    );
  } catch {
    return [];
  }
}

function writeClientLookupCache(records: StoredLookupRecord[]): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;

  try {
    const bounded = records.slice(-MAX_CLIENT_LOOKUP_CACHE);
    storage.setItem(LOOKUP_CACHE_STORAGE_KEY, JSON.stringify(bounded));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

function getCachedClientLookup(key: string): CachedLookupEntry | null {
  const records = readClientLookupCache();
  const idx = records.findIndex((r) => r.key === key);
  if (idx === -1) return null;

  const hit = records[idx];
  if (idx !== records.length - 1) {
    records.splice(idx, 1);
    records.push(hit);
    writeClientLookupCache(records);
  }

  return hit.data;
}

function saveClientLookup(key: string, result: WordLookupResult): void {
  if (result.entries.length === 0 && !result.translation) return;

  // Never persist ESZETT localMatch inside wortkraft_v1_lookup_cache
  const { localMatch: _omit, ...remoteOnly } = result;
  void _omit;

  const records = readClientLookupCache().filter((r) => r.key !== key);
  records.push({ key, data: remoteOnly });
  writeClientLookupCache(records);
}

export function clearClientLookupCache(): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(LOOKUP_CACHE_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export async function fetchYouTubeTranscript(
  urlOrId: string,
  options?: { fetchImpl?: typeof fetch },
): Promise<TranscriptPayload> {
  const parsedUrl = parseYouTubeUrl(urlOrId);
  if (!parsedUrl.ok) {
    throw new YouTubeApiError(parsedUrl.error, parsedUrl.code);
  }

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  let res: Response;
  try {
    res = await fetchImpl(
      `/api/youtube-transcript?v=${encodeURIComponent(parsedUrl.videoId)}`,
      {
        headers: { Accept: 'application/json' },
      },
    );
  } catch {
    throw new YouTubeApiError(
      'Unable to reach the transcript service. Check your connection and try again.',
      'TRANSCRIPT_FETCH_FAILED',
    );
  }

  const contentType = res.headers.get('content-type') ?? '';
  let body: unknown = null;
  try {
    if (contentType.includes('application/json') || contentType === '') {
      body = await res.json();
    } else {
      const text = await res.text();
      body = text.trim().startsWith('{') ? JSON.parse(text) : null;
    }
  } catch {
    body = null;
  }

function extractErrorMessage(body: unknown, fallback: string): string {
  if (!body || typeof body !== 'object') return fallback;
  const record = body as Record<string, unknown>;
  if (typeof record.error === 'string' && record.error.trim()) {
    return record.error.trim();
  }
  if (record.error && typeof record.error === 'object') {
    const nested = record.error as Record<string, unknown>;
    if (typeof nested.message === 'string' && nested.message.trim()) {
      return nested.message.trim();
    }
  }
  if (typeof record.message === 'string' && record.message.trim()) {
    return record.message.trim();
  }
  return fallback;
}

  if (!res.ok) {
    const errBody = body as Partial<ApiErrorResponse> | null;
    throw new YouTubeApiError(
      extractErrorMessage(body, `Transcript request failed (${res.status}).`),
      typeof errBody?.code === 'string' ? errBody.code : 'TRANSCRIPT_FETCH_FAILED',
      {
        status: res.status,
        availableLanguages: Array.isArray(errBody?.availableLanguages)
          ? errBody.availableLanguages
          : undefined,
      },
    );
  }

  const payload = body as TranscriptPayload | null;
  if (
    !payload ||
    typeof payload.videoId !== 'string' ||
    !Array.isArray(payload.segments) ||
    !Array.isArray(payload.flatWords)
  ) {
    throw new YouTubeApiError(
      'Transcript service returned an unexpected response.',
      'TRANSCRIPT_FETCH_FAILED',
      { status: res.status },
    );
  }

  return payload;
}

export async function lookupWordMeaning(
  word: string,
  mode: LookupMode = 'word',
  options?: { fetchImpl?: typeof fetch; skipCache?: boolean },
): Promise<WordLookupResult> {
  const validated = validateLookupQuery(word, mode);
  if (!validated.ok) {
    throw new YouTubeApiError(validated.error.error, validated.error.code, {
      status: 400,
    });
  }

  // Always compute Tier 1 ESZETT match fresh on the client
  const localMatch =
    mode === 'word' ? findLocalVocabMatch(validated.cleanWord) : null;

  const cacheKey = `${mode}:${mode === 'word' ? validated.cleanWord : validated.query}`;

  if (!options?.skipCache) {
    const cached = getCachedClientLookup(cacheKey);
    if (cached) {
      return {
        ...cached,
        query: validated.query,
        ...(localMatch ? { localMatch } : {}),
      };
    }
  }

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const queryValue = mode === 'word' ? validated.cleanWord : validated.query;

  // Tier 2: Serverless /api/word-lookup
  let shouldFallbackToCors = false;
  try {
    const res = await fetchImpl(
      `/api/word-lookup?word=${encodeURIComponent(queryValue)}&mode=${mode}`,
      {
        headers: { Accept: 'application/json' },
      },
    );

    if (res.status === 400) {
      let errMsg = 'Invalid lookup query.';
      try {
        const errJson = (await res.json()) as ApiErrorResponse;
        if (errJson?.error) errMsg = errJson.error;
      } catch {
        // Use fallback message
      }
      throw new YouTubeApiError(errMsg, 'INVALID_QUERY', { status: 400 });
    }

    if (res.ok) {
      let data: WordLookupResult | null = null;
      try {
        const rawText = await res.text();
        if (rawText.trim().startsWith('{')) {
          data = JSON.parse(rawText) as WordLookupResult;
        }
      } catch {
        data = null;
      }

      if (
        data &&
        typeof data.cleanWord === 'string' &&
        Array.isArray(data.entries) &&
        typeof data.source === 'string'
      ) {
        saveClientLookup(cacheKey, data);
        if (
          data.entries.length === 0 &&
          !data.translation &&
          localMatch
        ) {
          return {
            query: validated.query,
            cleanWord: validated.cleanWord,
            entries: [
              {
                partOfSpeech: localMatch.pos,
                definitions: [localMatch.english],
              },
            ],
            source: 'local',
            localMatch,
          };
        }
        return {
          ...data,
          query: validated.query,
          ...(localMatch ? { localMatch } : {}),
        };
      }
    }

    shouldFallbackToCors = true;
  } catch (err) {
    if (err instanceof YouTubeApiError) {
      throw err;
    }
    shouldFallbackToCors = true;
  }

  // Tier 3: Direct CORS fallback (NEVER sends User-Agent header)
  if (shouldFallbackToCors) {
    const remote = await performRemoteWordLookup(
      validated.query,
      validated.cleanWord,
      mode,
      {
        includeUserAgent: false,
        fetchImpl,
      },
    );

    if (remote.ok) {
      saveClientLookup(cacheKey, remote.data);

      if (
        remote.data.entries.length === 0 &&
        !remote.data.translation &&
        localMatch
      ) {
        return {
          query: validated.query,
          cleanWord: validated.cleanWord,
          entries: [
            {
              partOfSpeech: localMatch.pos,
              definitions: [localMatch.english],
            },
          ],
          source: 'local',
          localMatch,
        };
      }

      return {
        ...remote.data,
        ...(localMatch ? { localMatch } : {}),
      };
    }

    if (localMatch) {
      return {
        query: validated.query,
        cleanWord: validated.cleanWord,
        entries: [
          {
            partOfSpeech: localMatch.pos,
            definitions: [localMatch.english],
          },
        ],
        source: 'local',
        localMatch,
      };
    }

    throw new YouTubeApiError(remote.error.error, remote.error.code, {
      status: 502,
    });
  }

  throw new YouTubeApiError(
    'Word meaning lookup failed.',
    'LOOKUP_FAILED',
  );
}
