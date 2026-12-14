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
import type { TranscriptPayload } from '../../types/youtube';
import {
  extractVideoVocabulary,
  generateVideoClozeQuestions,
} from '../videoLearning';
import { findLocalVocabMatch, findLocalVocabMatches } from '../wordMatcher';
import {
  clearClientLookupCache,
  fetchYouTubeTranscript,
  LOOKUP_CACHE_STORAGE_KEY,
  lookupWordMeaning,
  YouTubeApiError,
} from '../youtubeApi';
import {
  findActivePlaybackPosition,
  parseYouTubeCaptions,
} from '../youtubeTiming';
import type { Json3Transcript } from '../youtubeTiming';
import { parseYouTubeUrl } from '../youtubeUrl';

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

function assertStrictWordMonotonicity(
  words: ReadonlyArray<{ startMs: number; endMs: number }>,
): void {
  for (let i = 0; i < words.length; i += 1) {
    expect(words[i].endMs).toBeGreaterThanOrEqual(words[i].startMs + 1);
    expect(words[i].startMs).toBeLessThan(words[i].endMs);
    if (i + 1 < words.length) {
      expect(words[i].endMs).toBeLessThanOrEqual(words[i + 1].startMs);
    }
  }
}

describe('Acceptance: YouTube URL parsing and validation', () => {
  it.each([
    {
      label: 'standard watch URL',
      input: 'https://www.youtube.com/watch?v=HldJZwfcGbQ',
      videoId: 'HldJZwfcGbQ',
      startSeconds: undefined,
    },
    {
      label: 'youtu.be short URL with ?t=',
      input: 'https://youtu.be/4-eDoThe6qo?t=95s',
      videoId: '4-eDoThe6qo',
      startSeconds: 95,
    },
    {
      label: 'shorts URL',
      input: 'https://www.youtube.com/shorts/AbCdEfGh_12',
      videoId: 'AbCdEfGh_12',
      startSeconds: undefined,
    },
    {
      label: 'embed URL on youtube-nocookie with ?start=',
      input: 'https://www.youtube-nocookie.com/embed/4-eDoThe6qo?start=120',
      videoId: '4-eDoThe6qo',
      startSeconds: 120,
    },
    {
      label: 'live URL',
      input: 'https://youtube.com/live/XyZ12345678?t=1m35s',
      videoId: 'XyZ12345678',
      startSeconds: 95,
    },
    {
      label: 'mobile subdomain with #t=',
      input: 'https://m.youtube.com/watch?v=HldJZwfcGbQ#t=42',
      videoId: 'HldJZwfcGbQ',
      startSeconds: 42,
    },
    {
      label: 'music subdomain',
      input: 'https://music.youtube.com/watch?v=4-eDoThe6qo',
      videoId: '4-eDoThe6qo',
      startSeconds: undefined,
    },
    {
      label: 'scheme-less watch URL',
      input: 'youtube.com/watch?v=HldJZwfcGbQ&t=1h2m3s',
      videoId: 'HldJZwfcGbQ',
      startSeconds: 3723,
    },
    {
      label: 'raw 11-character video ID with whitespace',
      input: '  HldJZwfcGbQ  ',
      videoId: 'HldJZwfcGbQ',
      startSeconds: undefined,
    },
  ])('accepts $label', ({ input, videoId, startSeconds }) => {
    const parsed = parseYouTubeUrl(input);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.videoId).toBe(videoId);
      expect(parsed.startSeconds).toBe(startSeconds);
      expect(parsed.canonicalUrl).toContain(videoId);
    }
  });

  it.each([
    { label: 'empty string', input: '', code: 'EMPTY_URL' },
    { label: 'whitespace only', input: '   \t\n ', code: 'EMPTY_URL' },
    {
      label: 'non-YouTube host',
      input: 'https://vimeo.com/123456789',
      code: 'INVALID_YOUTUBE_URL',
    },
    {
      label: 'spoofed YouTube prefix domain',
      input: 'https://youtube.com.example.com/watch?v=HldJZwfcGbQ',
      code: 'INVALID_YOUTUBE_URL',
    },
    {
      label: 'javascript scheme',
      input: 'javascript:alert(1)',
      code: 'INVALID_YOUTUBE_URL',
    },
    {
      label: 'short raw ID',
      input: 'too_short',
      code: 'INVALID_VIDEO_ID',
    },
    {
      label: 'watch URL missing v param',
      input: 'https://www.youtube.com/watch?list=PL123',
      code: 'INVALID_VIDEO_ID',
    },
    {
      label: 'malformed shorts ID',
      input: 'https://www.youtube.com/shorts/abc',
      code: 'INVALID_VIDEO_ID',
    },
  ])('rejects $label with $code', ({ input, code }) => {
    const parsed = parseYouTubeUrl(input);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.code).toBe(code);
    }
  });
});

describe('Acceptance: Transcript retrieval, timing sync, and API contracts', () => {
  beforeEach(() => {
    clearTranscriptCache();
    clearWordLookupCache();
    const memoryStorage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: memoryStorage });
    vi.stubGlobal('localStorage', memoryStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('parses ASR json3 with rolling overlaps, colliding offsets, and punctuation, and tracks playback monotonically', async () => {
    const asrJson3: Json3Transcript = {
      events: [
        { tStartMs: 400, dDurationMs: 800, segs: [{ utf8: '[Musik]' }] },
        {
          tStartMs: 2000,
          dDurationMs: 3600,
          segs: [
            { utf8: 'Hallo' },
            { utf8: ' ,', tOffsetMs: 220 },
            { utf8: ' ich', tOffsetMs: 450 },
            { utf8: ' lerne', tOffsetMs: 450 },
            { utf8: ' heute', tOffsetMs: 950 },
          ],
        },
        {
          tStartMs: 3400,
          segs: [
            { utf8: 'Deutsch', tOffsetMs: 0 },
            { utf8: '!', tOffsetMs: 350 },
          ],
        },
        {
          tStartMs: 12000,
          dDurationMs: 1400,
          segs: [
            { utf8: 'Das', tOffsetMs: 0 },
            { utf8: ' ist', tOffsetMs: 300 },
            { utf8: ' gut.', tOffsetMs: 650 },
          ],
        },
      ],
    };

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('youtube.com/watch')) {
        return new Response('"INNERTUBE_API_KEY":"KEY_ASR"', { status: 200 });
      }
      if (url.includes('youtubei/v1/player')) {
        return jsonResponse({
          playabilityStatus: { status: 'OK' },
          videoDetails: {
            videoId: 'HldJZwfcGbQ',
            title: 'Alle lernen Deutsch falsch',
            author: 'Deutsch Hub',
            lengthSeconds: '420',
          },
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: [
                {
                  languageCode: 'de',
                  kind: 'asr',
                  baseUrl: 'https://www.youtube.com/api/timedtext?v=HldJZwfcGbQ&lang=de',
                },
              ],
            },
          },
        });
      }
      if (url.includes('api/timedtext') && url.includes('fmt=json3')) {
        return jsonResponse(asrJson3);
      }
      return new Response('Not found', { status: 404 });
    };

    const serviceRes = await handleYouTubeTranscriptRequest('HldJZwfcGbQ', {
      fetchImpl: mockFetch,
      bypassCache: true,
    });

    expect(serviceRes.ok).toBe(true);
    if (!serviceRes.ok) return;

    const payload = serviceRes.data;
    expect(payload.videoId).toBe('HldJZwfcGbQ');
    expect(payload.isAutoGenerated).toBe(true);
    expect(payload.timingSource).toBe('word');
    expect(payload.hasEnglishTrack).toBe(false);
    assertStrictWordMonotonicity(payload.flatWords);

    expect(payload.segments).toHaveLength(3);
    expect(payload.segments[0].isNonSpeech).toBe(true);
    expect(payload.segments[1].text).toBe('Hallo, ich lerne heute Deutsch!');
    expect(payload.segments[1].words[0].cleanWord).toBe('Hallo');
    expect(payload.segments[1].words[0].text).toBe('Hallo,');

    const lastWordSeg1 =
      payload.segments[1].words[payload.segments[1].words.length - 1];
    expect(lastWordSeg1.text).toBe('Deutsch!');
    expect(lastWordSeg1.cleanWord).toBe('Deutsch');
    // Silence gap before 12000ms must clear highlight long before 12000ms
    expect(lastWordSeg1.endMs).toBeLessThan(6000);

    // Simulated playback timestamps advance monotonically across words and clear in silence
    const sampleTimes = [100, 600, 2050, 2460, 2800, 3000, 3500, 8000, 12100, 12400, 20000];
    let prevWordIndex = -1;
    const seenWordIndices: number[] = [];

    for (const t of sampleTimes) {
      const pos = findActivePlaybackPosition(payload.segments, payload.flatWords, t);
      if (pos.wordIndex !== -1) {
        expect(pos.wordIndex).toBeGreaterThanOrEqual(prevWordIndex);
        prevWordIndex = pos.wordIndex;
        seenWordIndices.push(pos.wordIndex);
      }
    }

    expect(seenWordIndices.length).toBeGreaterThanOrEqual(5);
    expect(
      findActivePlaybackPosition(payload.segments, payload.flatWords, 8000),
    ).toEqual({ segmentIndex: -1, wordIndex: -1 });
    expect(
      findActivePlaybackPosition(payload.segments, payload.flatWords, 20000),
    ).toEqual({ segmentIndex: -1, wordIndex: -1 });
  });

  it('prefers manual German over ASR, estimates word timings, aligns English cues, and caches server responses', async () => {
    let fetchCount = 0;
    const mockFetch: typeof fetch = async (input) => {
      fetchCount += 1;
      const url = String(input);
      if (url.includes('youtube.com/watch')) {
        return new Response('"INNERTUBE_API_KEY":"KEY_MAN"', { status: 200 });
      }
      if (url.includes('youtubei/v1/player')) {
        return jsonResponse({
          playabilityStatus: { status: 'OK' },
          videoDetails: {
            videoId: '4-eDoThe6qo',
            title: 'Nicos Weg A1',
            author: 'DW Deutsch',
            lengthSeconds: '360',
          },
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: [
                {
                  languageCode: 'de',
                  kind: 'asr',
                  baseUrl: 'https://www.youtube.com/api/timedtext?v=4-eDoThe6qo&lang=de&kind=asr',
                },
                {
                  languageCode: 'de',
                  baseUrl: 'https://www.youtube.com/api/timedtext?v=4-eDoThe6qo&lang=de&manual=1',
                },
                {
                  languageCode: 'en',
                  baseUrl: 'https://www.youtube.com/api/timedtext?v=4-eDoThe6qo&lang=en',
                },
              ],
            },
          },
        });
      }
      if (url.includes('lang=de') && url.includes('manual=1') && url.includes('fmt=json3')) {
        return jsonResponse({
          events: [
            {
              tStartMs: 1000,
              dDurationMs: 2200,
              segs: [{ utf8: 'Wo ist mein Bahnhof?' }],
            },
            {
              tStartMs: 3500,
              dDurationMs: 2000,
              segs: [{ utf8: 'Dort drüben links.' }],
            },
          ],
        });
      }
      if (url.includes('lang=en') && url.includes('fmt=json3')) {
        return jsonResponse({
          events: [
            {
              tStartMs: 1100,
              dDurationMs: 2000,
              segs: [{ utf8: 'Where is my train station?' }],
            },
            {
              tStartMs: 3600,
              dDurationMs: 1800,
              segs: [{ utf8: 'Over there on the left.' }],
            },
          ],
        });
      }
      return new Response('Unexpected URL', { status: 404 });
    };

    const first = await handleYouTubeTranscriptRequest(
      'https://youtu.be/4-eDoThe6qo?t=10',
      { fetchImpl: mockFetch },
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    expect(first.data.isAutoGenerated).toBe(false);
    expect(first.data.timingSource).toBe('estimated');
    expect(first.data.hasEnglishTrack).toBe(true);
    expect(first.data.segments).toHaveLength(2);
    expect(first.data.segments[0].englishText).toBe('Where is my train station?');
    expect(first.data.segments[1].englishText).toBe('Over there on the left.');
    assertStrictWordMonotonicity(first.data.flatWords);

    const callsAfterFirst = fetchCount;
    const second = await handleYouTubeTranscriptRequest('4-eDoThe6qo', {
      fetchImpl: mockFetch,
    });
    expect(second.ok).toBe(true);
    expect(fetchCount).toBe(callsAfterFirst);
  });

  it('falls back from IOS to ANDROID Innertube client and parses srv3 XML captions', async () => {
    const requestedClients: string[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('youtube.com/watch')) {
        return new Response('"INNERTUBE_API_KEY":"KEY_FB"', { status: 200 });
      }
      if (url.includes('youtubei/v1/player')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          context?: { client?: { clientName?: string } };
        };
        const clientName = body.context?.client?.clientName ?? 'UNKNOWN';
        requestedClients.push(clientName);

        if (clientName === 'IOS') {
          return jsonResponse({
            playabilityStatus: { status: 'OK' },
            captions: {
              playerCaptionsTracklistRenderer: {
                captionTracks: [
                  {
                    languageCode: 'de-DE',
                    baseUrl: 'https://www.youtube.com/api/timedtext?client=ios&lang=de-DE',
                  },
                ],
              },
            },
          });
        }

        return jsonResponse({
          playabilityStatus: { status: 'OK' },
          videoDetails: {
            videoId: 'AbCdEfGh_12',
            title: 'Android Fallback',
            author: 'Tester',
            lengthSeconds: '90',
          },
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: [
                {
                  languageCode: 'de-DE',
                  kind: 'asr',
                  baseUrl: 'https://www.youtube.com/api/timedtext?client=android&lang=de-DE',
                },
              ],
            },
          },
        });
      }
      if (url.includes('client=ios')) {
        return new Response('', { status: 200 });
      }
      if (url.includes('client=android') && url.includes('fmt=json3')) {
        return new Response('not json', { status: 200 });
      }
      if (url.includes('client=android') && url.includes('fmt=srv3')) {
        return new Response(
          '<timedtext format="3"><body><p t="1000" d="1800"><s>Ich</s><s t="300"> wei&#223;</s><s t="700"> alles.</s></p></body></timedtext>',
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    };

    const res = await handleYouTubeTranscriptRequest('AbCdEfGh_12', {
      fetchImpl: mockFetch,
      bypassCache: true,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(requestedClients).toEqual(['IOS', 'ANDROID']);
      expect(res.data.timingSource).toBe('word');
      expect(res.data.segments[0].text).toBe('Ich weiß alles.');
      expect(res.data.flatWords[1].startMs).toBe(1300);
    }
  });

  it('classifies LOGIN_REQUIRED as 502, NO_GERMAN_CAPTIONS as 404, VIDEO_UNAVAILABLE as 404, and propagates client errors', async () => {
    const loginBlockedFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('youtube.com/watch')) {
        return new Response('"INNERTUBE_API_KEY":"KEY_BLK"', { status: 200 });
      }
      if (url.includes('youtubei/v1/player')) {
        return jsonResponse({
          playabilityStatus: {
            status: 'LOGIN_REQUIRED',
            reason: 'Sign in to confirm you are not a bot',
          },
        });
      }
      return new Response('', { status: 404 });
    };

    const loginRes = await handleYouTubeTranscriptRequest('HldJZwfcGbQ', {
      fetchImpl: loginBlockedFetch,
      bypassCache: true,
    });
    expect(loginRes).toMatchObject({
      ok: false,
      status: 502,
      error: { code: 'TRANSCRIPT_FETCH_FAILED' },
    });

    const noGermanFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('youtube.com/watch')) {
        return new Response('"INNERTUBE_API_KEY":"KEY_NOG"', { status: 200 });
      }
      if (url.includes('youtubei/v1/player')) {
        return jsonResponse({
          playabilityStatus: { status: 'OK' },
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: [
                { languageCode: 'en', baseUrl: 'https://www.youtube.com/api/timedtext?lang=en' },
                { languageCode: 'fr', baseUrl: 'https://www.youtube.com/api/timedtext?lang=fr' },
              ],
            },
          },
        });
      }
      return new Response('', { status: 404 });
    };

    const noDeRes = await handleYouTubeTranscriptRequest('4-eDoThe6qo', {
      fetchImpl: noGermanFetch,
      bypassCache: true,
    });
    expect(noDeRes).toMatchObject({
      ok: false,
      status: 404,
      error: {
        code: 'NO_GERMAN_CAPTIONS',
        availableLanguages: ['en', 'fr'],
      },
    });

    const unavailableFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('youtube.com/watch')) {
        return new Response('"INNERTUBE_API_KEY":"KEY_UNAV"', { status: 200 });
      }
      if (url.includes('youtubei/v1/player')) {
        return jsonResponse({
          playabilityStatus: {
            status: 'UNPLAYABLE',
            reason: 'Video unavailable',
          },
        });
      }
      return new Response('', { status: 404 });
    };

    const unavRes = await handleYouTubeTranscriptRequest('XyZ12345678', {
      fetchImpl: unavailableFetch,
      bypassCache: true,
    });
    expect(unavRes).toMatchObject({
      ok: false,
      status: 404,
      error: { code: 'VIDEO_UNAVAILABLE' },
    });

    const badIdRes = await handleYouTubeTranscriptRequest('not-valid');
    expect(badIdRes).toMatchObject({
      ok: false,
      status: 400,
      error: { code: 'INVALID_VIDEO_ID' },
    });

    // Client fetchYouTubeTranscript contract
    await expect(
      fetchYouTubeTranscript('https://example.org/watch?v=HldJZwfcGbQ'),
    ).rejects.toMatchObject({
      code: 'INVALID_YOUTUBE_URL',
    });

    const apiReject = fetchYouTubeTranscript('https://youtu.be/4-eDoThe6qo', {
      fetchImpl: async () =>
        jsonResponse(
          {
            error: 'No German captions',
            code: 'NO_GERMAN_CAPTIONS',
            availableLanguages: ['en'],
          },
          404,
        ),
    });
    await expect(apiReject).rejects.toBeInstanceOf(YouTubeApiError);
    await expect(apiReject).rejects.toMatchObject({
      code: 'NO_GERMAN_CAPTIONS',
      status: 404,
      availableLanguages: ['en'],
    });
  });
});

describe('Acceptance: Word meaning lookup across Tier 1, Tier 2, and Tier 3 fallback', () => {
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

  it('Tier 1 ESZETT matcher prioritizes exact case for homographs and enriches compounds', () => {
    const lowerSie = findLocalVocabMatch('sie');
    const upperSie = findLocalVocabMatch('Sie');
    expect(lowerSie?.german).toBe('sie');
    expect(lowerSie?.english.toLowerCase()).toContain('she');
    expect(upperSie?.german).toBe('Sie');
    expect(upperSie?.english.toLowerCase()).toContain('formal');

    const morgenAll = findLocalVocabMatches('Morgen');
    expect(morgenAll.length).toBeGreaterThanOrEqual(2);
    expect(morgenAll[0].german).toBe('Morgen');
    expect(morgenAll[0].article).toBe('der');
    expect(morgenAll[1].german).toBe('morgen');

    const bahnhof = findLocalVocabMatch('Bahnhof');
    expect(bahnhof?.compoundParts?.length).toBe(2);
  });

  it('Tier 2 Wiktionary sanitization, single lemma follow-up, MyMemory fallback, and query validation', async () => {
    expect(
      sanitizeWiktionaryHtml(
        '<style>.hidden{display:none}</style><script>bad()</script><span>zu <b>lernen</b> &amp; &#252;ben</span>',
      ),
    ).toBe('zu lernen & üben');

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/Gelernt')) {
        return new Response('Not found', { status: 404 });
      }
      if (url.endsWith('/gelernt')) {
        return jsonResponse({
          de: [
            {
              partOfSpeech: 'Verb',
              definitions: [{ definition: 'past participle of <i>lernen</i>' }],
            },
          ],
        });
      }
      if (url.endsWith('/lernen')) {
        return jsonResponse({
          de: [
            {
              partOfSpeech: 'Verb',
              definitions: [{ definition: 'to learn, to study' }],
            },
          ],
        });
      }
      if (url.includes('en.wiktionary.org')) {
        return new Response('Not found', { status: 404 });
      }
      if (url.includes('api.mymemory.translated.net')) {
        return jsonResponse({
          responseStatus: 200,
          responseData: { translatedText: 'learning German' },
        });
      }
      return new Response('Error', { status: 500 });
    };

    const wiktRes = await handleWordLookupRequest('Gelernt', 'word', {
      fetchImpl: mockFetch,
      includeUserAgent: true,
    });
    expect(wiktRes.ok).toBe(true);
    if (wiktRes.ok) {
      expect(wiktRes.data.source).toBe('wiktionary');
      expect(wiktRes.data.lemma).toBe('lernen');
      expect(wiktRes.data.entries[0].definitions).toEqual(['to learn, to study']);
    }

    const mmRes = await handleWordLookupRequest('Deutschlernen', 'word', {
      fetchImpl: mockFetch,
    });
    expect(mmRes.ok).toBe(true);
    if (mmRes.ok) {
      expect(mmRes.data.source).toBe('mymemory');
      expect(mmRes.data.translation).toBe('learning German');
    }

    const invalid = await handleWordLookupRequest('', 'word');
    expect(invalid).toMatchObject({
      ok: false,
      status: 400,
      error: { code: 'INVALID_QUERY' },
    });
  });

  it('Tier 3 browser CORS fallback omits User-Agent, caches remote data without localMatch, and propagates dual failures', async () => {
    const headerLog: Array<{ url: string; hasUserAgent: boolean }> = [];
    const corsFallbackFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      headerLog.push({ url, hasUserAgent: headers.has('User-Agent') });

      if (url.startsWith('/api/word-lookup')) {
        return new Response('Service unavailable', { status: 502 });
      }
      if (url.includes('en.wiktionary.org/api/rest_v1/page/definition/Haus')) {
        return jsonResponse({
          de: [
            {
              partOfSpeech: 'Noun',
              definitions: [{ definition: 'house' }],
            },
          ],
        });
      }
      return new Response('Not found', { status: 404 });
    };

    const result = await lookupWordMeaning('Haus', 'word', {
      fetchImpl: corsFallbackFetch,
    });
    expect(result.source).toBe('wiktionary');
    expect(result.entries[0].definitions).toEqual(['house']);
    expect(result.localMatch?.german).toBe('Haus');

    const wiktCall = headerLog.find((entry) =>
      entry.url.includes('en.wiktionary.org'),
    );
    expect(wiktCall).toBeDefined();
    expect(wiktCall?.hasUserAgent).toBe(false);

    const rawStorage = window.localStorage.getItem(LOOKUP_CACHE_STORAGE_KEY);
    expect(rawStorage).not.toBeNull();
    expect(rawStorage).not.toContain('localMatch');

    // Out-of-deck word fails cleanly when both server and CORS fallback fail
    const totalFailureFetch: typeof fetch = async () => {
      throw new Error('Offline');
    };
    const failLookup = lookupWordMeaning('Donaudampfschifffahrtsgesellschaft', 'word', {
      fetchImpl: totalFailureFetch,
      skipCache: true,
    });
    await expect(failLookup).rejects.toBeInstanceOf(YouTubeApiError);
    await expect(failLookup).rejects.toMatchObject({
      code: 'LOOKUP_FAILED',
      status: 502,
    });

    // In-deck ESZETT word still succeeds via Tier 1 local fallback even when offline
    const offlineLocal = await lookupWordMeaning('Bahnhof', 'word', {
      fetchImpl: totalFailureFetch,
      skipCache: true,
    });
    expect(offlineLocal.source).toBe('local');
    expect(offlineLocal.localMatch?.german).toBe('Bahnhof');
    expect(offlineLocal.entries[0].definitions[0]).toBeTruthy();

    clearClientLookupCache();
  });
});

describe('Acceptance: Video learning features (Vocab extraction and Cloze quiz)', () => {
  it('extracts ranked vocabulary and generates valid cloze questions from parsed German transcripts', () => {
    const parsed = parseYouTubeCaptions(
      {
        events: [
          { tStartMs: 300, dDurationMs: 700, segs: [{ utf8: '[Musik]' }] },
          {
            tStartMs: 1500,
            dDurationMs: 2500,
            segs: [{ utf8: 'Guten Morgen, mein „Freund“!' }],
          },
          {
            tStartMs: 4200,
            dDurationMs: 2300,
            segs: [{ utf8: 'Wir lernen heute Deutsch am Bahnhof.' }],
          },
          {
            tStartMs: 6800,
            dDurationMs: 2200,
            segs: [{ utf8: 'Morgen lernen alle Kinder zusammen.' }],
          },
          {
            tStartMs: 9300,
            dDurationMs: 2100,
            segs: [{ utf8: 'Das Quantenphysikbuch liegt auf dem Tisch.' }],
          },
        ],
      },
      {
        isAutoGenerated: false,
        englishPayload: `<transcript>
          <text start="1.5" dur="2.5">Good morning, my friend!</text>
          <text start="4.2" dur="2.3">Today we are learning German at the train station.</text>
          <text start="6.8" dur="2.2">Tomorrow all children learn together.</text>
          <text start="9.3" dur="2.1">The quantum physics book is on the table.</text>
        </transcript>`,
      },
    );

    const payload: TranscriptPayload = {
      videoId: 'ACCEPT12345',
      title: 'Deutsch im Alltag',
      author: 'Studio DE',
      durationSeconds: 120,
      languageCode: 'de',
      isAutoGenerated: false,
      timingSource: parsed.timingSource,
      hasEnglishTrack: true,
      segments: parsed.segments,
      flatWords: parsed.flatWords,
    };

    const vocab = extractVideoVocabulary(payload);
    expect(vocab.length).toBeGreaterThanOrEqual(8);
    expect(vocab.some((item) => item.cleanWord === 'Musik')).toBe(false);

    const lernenItem = vocab.find((item) => item.localMatch?.german === 'lernen');
    expect(lernenItem?.count).toBe(2);

    const firstMatchedIdx = vocab.findIndex((item) => Boolean(item.localMatch));
    const unmatchedIdx = vocab.findIndex((item) =>
      item.word.includes('Quantenphysikbuch'),
    );
    expect(firstMatchedIdx).toBe(0);
    expect(unmatchedIdx).toBeGreaterThan(firstMatchedIdx);

    const cloze = generateVideoClozeQuestions(payload, {
      maxQuestions: 5,
      seed: 101,
    });
    expect(cloze.length).toBeGreaterThanOrEqual(3);

    for (const q of cloze) {
      expect(q.fullText).not.toContain('[Musik]');
      expect(q.promptText).toContain('_____');
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options.map((opt) => opt.toLowerCase())).size).toBe(4);
      expect(q.options[q.correctIndex].toLowerCase()).toBe(
        q.targetWord.toLowerCase(),
      );
      expect(q.endMs).toBeGreaterThan(q.startMs);
      expect(q.englishText).toBeTruthy();

      // Verify punctuation around blank is preserved if targetDisplayText had punctuation
      const prefixMatch = /^[^A-Za-z\u00C0-\u024F\u1E00-\u1EFF]+/.exec(
        q.targetDisplayText,
      );
      const suffixMatch = /[^A-Za-z\u00C0-\u024F\u1E00-\u1EFF]+$/.exec(
        q.targetDisplayText,
      );
      const expectedMaskedToken = `${prefixMatch?.[0] ?? ''}_____${suffixMatch?.[0] ?? ''}`;
      expect(q.promptText).toContain(expectedMaskedToken);
    }
  });
});
