import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  clearWordLookupCache,
  handleWordLookupRequest,
  sanitizeWiktionaryHtml,
} from '../../../api/_lib/wordLookup';
import {
  clearTranscriptCache,
  handleYouTubeTranscriptRequest,
} from '../../../api/_lib/youtubeTranscript';
import {
  clearClientLookupCache,
  fetchYouTubeTranscript,
  LOOKUP_CACHE_STORAGE_KEY,
  lookupWordMeaning,
  YouTubeApiError,
} from '../youtubeApi';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('wordLookup server & client fallback', () => {
  beforeEach(() => {
    clearWordLookupCache();
    clearTranscriptCache();
    const memoryStorage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: memoryStorage });
    vi.stubGlobal('localStorage', memoryStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('strips <style> and <script> blocks before tags and decodes HTML entities', () => {
    const raw =
      '<style>.mw-parser-output .ib-brac{color:#333}</style>' +
      '<span>to <b>learn</b> &amp; &#252;ben</span>' +
      '<script>console.log("xss")</script>' +
      ' (<i>gro&szlig;</i>)';

    expect(sanitizeWiktionaryHtml(raw)).toBe('to learn & üben (groß)');
  });

  it('validates query bounds and returns 400 INVALID_QUERY on bad input', async () => {
    const empty = await handleWordLookupRequest('', 'word');
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.status).toBe(400);
      expect(empty.error.code).toBe('INVALID_QUERY');
    }

    const punctOnly = await handleWordLookupRequest('...', 'word');
    expect(punctOnly.ok).toBe(false);
    if (!punctOnly.ok) {
      expect(punctOnly.status).toBe(400);
      expect(punctOnly.error.code).toBe('INVALID_QUERY');
    }

    const tooLongWord = await handleWordLookupRequest('a'.repeat(121), 'word');
    expect(tooLongWord.ok).toBe(false);
    if (!tooLongWord.ok) {
      expect(tooLongWord.status).toBe(400);
      expect(tooLongWord.error.code).toBe('INVALID_QUERY');
    }

    const tooLongSentence = await handleWordLookupRequest('x'.repeat(501), 'sentence');
    expect(tooLongSentence.ok).toBe(false);
    if (!tooLongSentence.ok) {
      expect(tooLongSentence.status).toBe(400);
      expect(tooLongSentence.error.code).toBe('INVALID_QUERY');
    }

    const badMode = await handleWordLookupRequest('Hallo', 'paragraph');
    expect(badMode.ok).toBe(false);
    if (!badMode.ok) {
      expect(badMode.status).toBe(400);
      expect(badMode.error.code).toBe('INVALID_QUERY');
    }
  });

  it('resolves German Wiktionary entries with case retry, User-Agent on server, and single lemma follow-up', async () => {
    const calls: Array<{ url: string; userAgent?: string }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, userAgent: headers.get('User-Agent') ?? undefined });

      if (url.endsWith('/Gelernt')) {
        return new Response('Not found', { status: 404 });
      }
      if (url.endsWith('/gelernt')) {
        return jsonResponse({
          de: [
            {
              partOfSpeech: 'Verb',
              definitions: [
                {
                  definition:
                    '<style>.form{display:inline}</style><span>past participle of <i>lernen</i></span>',
                },
              ],
            },
          ],
        });
      }
      if (url.endsWith('/lernen')) {
        return jsonResponse({
          de: [
            {
              partOfSpeech: 'Verb',
              definitions: [
                { definition: 'to learn, to study' },
                { definition: 'to acquire knowledge' },
              ],
            },
          ],
        });
      }
      return new Response('Unexpected', { status: 500 });
    };

    const res = await handleWordLookupRequest('Gelernt', 'word', {
      fetchImpl: mockFetch,
      includeUserAgent: true,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.source).toBe('wiktionary');
      expect(res.data.lemma).toBe('lernen');
      expect(res.data.inflectionNote).toBe('past participle of lernen');
      expect(res.data.entries[0].definitions).toEqual([
        'to learn, to study',
        'to acquire knowledge',
      ]);
    }

    expect(calls).toHaveLength(3);
    expect(calls.every((c) => Boolean(c.userAgent?.includes('WortkraftGermanLearning')))).toBe(
      true,
    );
  });

  it('falls back to MyMemory when Wiktionary returns 404 and supports sentence mode', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('en.wiktionary.org')) {
        return new Response('Not found', { status: 404 });
      }
      if (url.includes('api.mymemory.translated.net')) {
        return jsonResponse({
          responseStatus: 200,
          responseData: {
            translatedText: 'learning German &amp; reading',
          },
        });
      }
      return new Response('Unexpected', { status: 500 });
    };

    const wordRes = await handleWordLookupRequest('Deutschlernen', 'word', {
      fetchImpl: mockFetch,
    });
    expect(wordRes.ok).toBe(true);
    if (wordRes.ok) {
      expect(wordRes.data.source).toBe('mymemory');
      expect(wordRes.data.translation).toBe('learning German & reading');
      expect(wordRes.data.entries).toEqual([]);
    }

    const sentRes = await handleWordLookupRequest(
      'Ich lerne heute Deutsch.',
      'sentence',
      { fetchImpl: mockFetch, bypassCache: true },
    );
    expect(sentRes.ok).toBe(true);
    if (sentRes.ok) {
      expect(sentRes.data.source).toBe('mymemory');
      expect(sentRes.data.translation).toBe('learning German & reading');
    }
  });

  it('returns 502 LOOKUP_FAILED when upstream services fail', async () => {
    const failingFetch: typeof fetch = async () => {
      throw new Error('Network error');
    };

    const res = await handleWordLookupRequest('Hausaufgaben', 'word', {
      fetchImpl: failingFetch,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(502);
      expect(res.error.code).toBe('LOOKUP_FAILED');
    }
  });

  it('falls back to Tier 3 CORS without sending User-Agent and never caches localMatch in localStorage', async () => {
    const seenHeaders: Array<{ url: string; hasUserAgent: boolean }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      seenHeaders.push({ url, hasUserAgent: headers.has('User-Agent') });

      if (url.startsWith('/api/word-lookup')) {
        // Simulate static hosting returning HTML index page
        return new Response('<!doctype html><html></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      if (url.includes('en.wiktionary.org/api/rest_v1/page/definition/Haus')) {
        return jsonResponse({
          de: [
            {
              partOfSpeech: 'Noun',
              definitions: [{ definition: 'house, building' }],
            },
          ],
        });
      }
      return new Response('Not found', { status: 404 });
    };

    const result = await lookupWordMeaning('Haus', 'word', { fetchImpl: mockFetch });
    expect(result.source).toBe('wiktionary');
    expect(result.entries[0].definitions).toEqual(['house, building']);
    // Tier 1 ESZETT match attached fresh
    expect(result.localMatch).toBeDefined();
    expect(result.localMatch?.german).toBe('Haus');

    // Browser CORS calls MUST NOT send User-Agent
    const wiktCall = seenHeaders.find((c) => c.url.includes('en.wiktionary.org'));
    expect(wiktCall).toBeDefined();
    expect(wiktCall?.hasUserAgent).toBe(false);

    // localStorage cache must NOT persist localMatch
    const rawCache = window.localStorage.getItem(LOOKUP_CACHE_STORAGE_KEY);
    expect(rawCache).not.toBeNull();
    expect(rawCache).not.toContain('localMatch');

    // Second call uses localStorage cache without network fetch, yet still computes fresh localMatch
    const noFetch: typeof fetch = async () => {
      throw new Error('Should not hit network on cache hit');
    };
    const cachedResult = await lookupWordMeaning('Haus', 'word', { fetchImpl: noFetch });
    expect(cachedResult.entries[0].definitions).toEqual(['house, building']);
    expect(cachedResult.localMatch?.german).toBe('Haus');

    clearClientLookupCache();
    expect(window.localStorage.getItem(LOOKUP_CACHE_STORAGE_KEY)).toBeNull();
  });

  it('classifies LOGIN_REQUIRED as 502 TRANSCRIPT_FETCH_FAILED and surfaces API/URL errors', async () => {
    const loginBlockedFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('youtube.com/watch')) {
        return new Response('"INNERTUBE_API_KEY":"TEST_KEY"', { status: 200 });
      }
      if (url.includes('youtubei/v1/player')) {
        return jsonResponse({
          playabilityStatus: {
            status: 'LOGIN_REQUIRED',
            reason: 'Sign in to confirm you are not a bot',
          },
        });
      }
      return new Response('Not found', { status: 404 });
    };

    const blockedRes = await handleYouTubeTranscriptRequest('HldJZwfcGbQ', {
      fetchImpl: loginBlockedFetch,
      bypassCache: true,
    });
    expect(blockedRes.ok).toBe(false);
    if (!blockedRes.ok) {
      expect(blockedRes.status).toBe(502);
      expect(blockedRes.error.code).toBe('TRANSCRIPT_FETCH_FAILED');
    }

    // Client fetchYouTubeTranscript rejects invalid URL before network and surfaces API errors cleanly
    await expect(fetchYouTubeTranscript('https://vimeo.com/123')).rejects.toMatchObject({
      code: 'INVALID_YOUTUBE_URL',
    });

    const apiErrorFetch: typeof fetch = async () =>
      jsonResponse(
        {
          error: 'No German captions',
          code: 'NO_GERMAN_CAPTIONS',
          availableLanguages: ['en', 'fr'],
        },
        404,
      );

    await expect(
      fetchYouTubeTranscript('https://www.youtube.com/watch?v=HldJZwfcGbQ', {
        fetchImpl: apiErrorFetch,
      }),
    ).rejects.toBeInstanceOf(YouTubeApiError);
  });

  it('prioritizes manual German captions over ASR captions', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('youtube.com/watch')) {
        return new Response('"INNERTUBE_API_KEY":"MANUAL_KEY"', { status: 200 });
      }
      if (url.includes('youtubei/v1/player')) {
        return jsonResponse({
          playabilityStatus: { status: 'OK' },
          videoDetails: {
            videoId: '4-eDoThe6qo',
            title: 'Manual Captions Test',
            author: 'DW',
            lengthSeconds: '90',
          },
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: [
                {
                  languageCode: 'de',
                  kind: 'asr',
                  baseUrl: 'https://www.youtube.com/api/timedtext?lang=de&kind=asr',
                },
                {
                  languageCode: 'de-DE',
                  baseUrl: 'https://www.youtube.com/api/timedtext?lang=de-DE',
                },
              ],
            },
          },
        });
      }
      if (url.includes('lang=de-DE') && url.includes('fmt=json3')) {
        return jsonResponse({
          events: [
            {
              tStartMs: 1000,
              dDurationMs: 2000,
              segs: [{ utf8: 'Guten Tag!' }],
            },
          ],
        });
      }
      if (url.includes('kind=asr')) {
        throw new Error('ASR track should not be fetched when manual German track exists');
      }
      return new Response('Not found', { status: 404 });
    };

    const res = await handleYouTubeTranscriptRequest('4-eDoThe6qo', {
      fetchImpl: mockFetch,
      bypassCache: true,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.languageCode).toBe('de-DE');
      expect(res.data.isAutoGenerated).toBe(false);
      expect(res.data.segments[0].text).toBe('Guten Tag!');
    }
  });
});
